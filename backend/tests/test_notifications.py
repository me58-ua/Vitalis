import json
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from pydantic import SecretStr

from app.models import EmailStatus
from app.services.email_service import send_product_notification_email
from app.services.notification_dispatcher import NotificationDispatcher
from app.services.notification_service import NotificationService


class FakeNotificationRepository:
    def __init__(self):
        self.items = []

    def find_duplicate(self, recipient_id, notification_type, entity_id, scheduled_for):
        return next(
            (
                item for item in self.items
                if (item.recipient_id, item.type, item.entity_id, item.scheduled_for)
                == (recipient_id, notification_type, entity_id, scheduled_for)
            ),
            None,
        )

    def create(self, notification):
        notification.id = uuid.uuid4()
        notification.created_at = notification.scheduled_for or datetime.now(timezone.utc)
        self.items.append(notification)
        return notification

    def find_recent(self, recipient_id, notification_type, entity_id, since):
        return next(
            (
                item for item in self.items
                if item.recipient_id == recipient_id
                and item.type == notification_type
                and item.entity_id == entity_id
                and item.created_at > since
            ),
            None,
        )

    def find_recent_by_type(self, recipient_id, notification_type, since):
        return next(
            (
                item for item in self.items
                if item.recipient_id == recipient_id
                and item.type == notification_type
                and item.created_at >= since
            ),
            None,
        )

    def due_for_email(self, now, max_attempts=3):
        return [
            item for item in self.items
            if item.email_required
            and item.email_status in (EmailStatus.PENDING, EmailStatus.FAILED)
            and item.scheduled_for <= now
            and item.email_attempts < max_attempts
        ]

    def update_email_result(self, notification, status, attempts, sent_at):
        notification.email_status = status
        notification.email_attempts = attempts
        notification.sent_at = sent_at
        return notification


class NotificationTests(unittest.TestCase):
    def test_brevo_sends_notification_over_https_when_configured(self):
        with (
            patch("app.services.email_service.settings.BREVO_API_KEY", SecretStr("test-key")),
            patch("app.services.email_service.settings.BREVO_FROM_EMAIL", "sender@example.invalid"),
            patch("app.services.email_service.urlopen") as post,
            patch("app.services.email_service.SMTP") as smtp,
        ):
            post.return_value.__enter__.return_value.status = 201
            sent = send_product_notification_email(
                "patient@example.invalid", "Cita confirmada", "Dirección de la consulta: Calle Mayor 12",
            )
        self.assertTrue(sent)
        smtp.assert_not_called()
        request = post.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.get_header("Api-key"), "test-key")
        payload = json.loads(request.data)
        self.assertEqual(payload["sender"]["email"], "sender@example.invalid")
        self.assertEqual(payload["to"], [{"email": "patient@example.invalid"}])
        self.assertEqual(payload["subject"], "Cita confirmada")
        self.assertIn("Calle Mayor 12", payload["htmlContent"])

    @patch("app.services.notification_dispatcher.send_product_notification_email", return_value=True)
    def test_calculation_completion_creates_one_app_notice_and_one_email(self, send):
        patient_id = uuid.uuid4()
        notification = self.service.notify_risks_calculated(self.recipient_id, patient_id)
        self.assertEqual(len(self.repository.items), 1)
        self.assertEqual(notification.type, "risks_calculated")
        self.assertEqual(notification.entity_id, patient_id)
        self.assertIsNone(notification.read_at)
        self.assertTrue(notification.email_required)
        self.assertEqual(notification.email_status, EmailStatus.PENDING)
        users = SimpleNamespace(get_by_id=lambda _: SimpleNamespace(email="patient@example.com"))
        dispatcher = NotificationDispatcher(self.repository, users)
        dispatcher.run_once()
        dispatcher.run_once()
        send.assert_called_once()
        self.assertEqual(notification.email_status, EmailStatus.SENT)
        self.assertEqual(len(self.repository.items), 1)

    def test_professional_review_notifies_all_admins_in_app(self):
        admins = [uuid.uuid4(), uuid.uuid4()]
        self.repository.active_admin_ids = lambda: admins
        professional = SimpleNamespace(id=uuid.uuid4(), name="Profesional de prueba")
        for profile_change in (False, True):
            self.service.notify_professional_review(professional, profile_change=profile_change)
        self.assertEqual(len(self.repository.items), 4)
        self.assertEqual({item.recipient_id for item in self.repository.items}, set(admins))
        self.assertEqual({item.type for item in self.repository.items}, {
            "professional_registration_pending", "professional_profile_change_pending",
        })
        for item in self.repository.items:
            self.assertEqual(item.entity_id, professional.id)
            self.assertIn(professional.name, item.message)
            self.assertFalse(item.email_required)
            self.assertIsNone(item.read_at)

    def setUp(self):
        self.recipient_id = uuid.uuid4()
        self.appointment_id = uuid.uuid4()
        self.repository = FakeNotificationRepository()
        self.service = NotificationService(self.repository, max_email_attempts=2)

    def test_deduplicates_same_event(self):
        first = self.service.notify(
            self.recipient_id,
            "appointment_reminder_24h",
            entity="appointment",
            entity_id=self.appointment_id,
            scheduled_for=datetime(2026, 10, 6, tzinfo=timezone.utc),
        )
        second = self.service.notify(
            self.recipient_id,
            "appointment_reminder_24h",
            entity="appointment",
            entity_id=self.appointment_id,
            scheduled_for=first.scheduled_for,
        )
        self.assertIs(first, second)
        self.assertEqual(len(self.repository.items), 1)

    def test_chat_notifications_are_throttled_for_ten_minutes(self):
        first = self.service.notify_chat_throttled(
            self.recipient_id, self.appointment_id, datetime(2026, 10, 5, 10, tzinfo=timezone.utc)
        )
        second = self.service.notify_chat_throttled(
            self.recipient_id, self.appointment_id, datetime(2026, 10, 5, 10, 9, tzinfo=timezone.utc)
        )
        third = self.service.notify_chat_throttled(
            self.recipient_id, self.appointment_id, datetime(2026, 10, 5, 10, 10, tzinfo=timezone.utc)
        )
        self.assertIsNotNone(first)
        self.assertIsNone(second)
        self.assertIsNotNone(third)

    def test_dispatcher_retries_until_limit(self):
        notification = self.service.notify(
            self.recipient_id,
            "new_message",
            entity="appointment",
            entity_id=self.appointment_id,
            scheduled_for=datetime(2026, 10, 5, tzinfo=timezone.utc),
            email_required=True,
        )
        users = SimpleNamespace(get_by_id=lambda _: SimpleNamespace(email="person@example.com"))
        dispatcher = NotificationDispatcher(self.repository, users, max_attempts=2)
        with patch("app.services.notification_dispatcher.send_product_notification_email", return_value=False):
            dispatcher.run_once(datetime(2026, 10, 5, 1, tzinfo=timezone.utc))
            dispatcher.run_once(datetime(2026, 10, 5, 2, tzinfo=timezone.utc))
            dispatcher.run_once(datetime(2026, 10, 5, 3, tzinfo=timezone.utc))
        self.assertEqual(notification.email_attempts, 2)
        self.assertEqual(notification.email_status, EmailStatus.FAILED)

    def test_dispatcher_creates_only_reminders_inside_window(self):
        appointment = SimpleNamespace(
            id=self.appointment_id,
            patient_id=self.recipient_id,
            professional_id=uuid.uuid4(),
            status="confirmed",
            type="video",
            start_time=datetime(2026, 10, 6, 12, tzinfo=timezone.utc),
        )
        appointments = SimpleNamespace(
            list_upcoming=lambda start, end: [appointment],
            get_appointment=lambda _: appointment,
        )
        users = SimpleNamespace(get_by_id=lambda _: SimpleNamespace(email="person@example.com"))
        dispatcher = NotificationDispatcher(self.repository, users, appointments)
        with patch("app.services.email_service._send_email", return_value=True) as send:
            dispatcher.run_once(datetime(2026, 10, 5, 12, tzinfo=timezone.utc))
        self.assertEqual(send.call_count, 2)
        for (_, _, html), _ in send.call_args_list:
            self.assertNotIn("Dirección de la consulta", html)
        self.assertEqual(len(self.repository.items), 2)

    def test_in_person_confirmation_and_reminders_render_the_doctors_address(self):
        now = datetime(2026, 10, 5, 12, tzinfo=timezone.utc)
        appointment = SimpleNamespace(
            id=self.appointment_id, patient_id=self.recipient_id, professional_id=uuid.uuid4(),
            status="confirmed", type="in_person", start_time=now + timedelta(hours=24),
        )
        self.service.notify(
            appointment.patient_id, "appointment_confirmed", entity="appointment",
            entity_id=appointment.id, scheduled_for=now, email_required=True,
        )
        appointments = SimpleNamespace(
            list_upcoming=lambda start, end: [appointment],
            get_appointment=lambda _: appointment,
        )
        accounts = {
            appointment.patient_id: SimpleNamespace(email="patient@example.invalid"),
            appointment.professional_id: SimpleNamespace(
                email="doctor@example.invalid",
                professional_profile=SimpleNamespace(practice_address="Calle Mayor 12 & 14"),
            ),
        }
        dispatcher = NotificationDispatcher(self.repository, SimpleNamespace(get_by_id=accounts.get), appointments)
        with patch("app.services.email_service._send_email", return_value=True) as send:
            dispatcher.run_once(now)
            dispatcher.run_once(appointment.start_time - timedelta(hours=1))
            patient_emails = [
                (subject, html) for (recipient, subject, html), _ in send.call_args_list
                if recipient == accounts[appointment.patient_id].email
            ]
        self.assertEqual([subject for subject, _ in patient_emails], [
            "Cita confirmada", "Recordatorio de cita", "Recordatorio de cita",
        ])
        for _, html in patient_emails:
            self.assertIn("Calle Mayor 12 &amp; 14", html)

    def test_professional_email_opt_out_keeps_in_app_notice_and_skips_queued_mail(self):
        now = datetime(2026, 11, 9, tzinfo=timezone.utc)
        notification = self.service.notify(self.recipient_id, 'new_message', email_required=True, scheduled_for=now)
        profile = SimpleNamespace(email_notifications_enabled=False)
        users = SimpleNamespace(get_by_id=lambda _: SimpleNamespace(email='doctor@example.invalid', professional_profile=profile))
        dispatcher = NotificationDispatcher(self.repository, users)
        with patch('app.services.notification_dispatcher.send_product_notification_email') as send:
            self.assertEqual(dispatcher.run_once(now), 1)
            send.assert_not_called()
            profile.email_notifications_enabled = True
            self.assertEqual(dispatcher.run_once(now), 0)
        self.assertEqual(len(self.repository.items), 1)
        self.assertEqual(notification.email_status, EmailStatus.NOT_APPLICABLE)
        self.assertEqual(notification.email_attempts, 0)
        self.assertIsNone(notification.read_at)

    def test_risk_notifications_are_private_and_deduplicated_for_thirty_days(self):
        first = self.service.notify_risk(
            self.recipient_id, "family_huntington", "recommend_appointment",
            datetime(2026, 10, 1, tzinfo=timezone.utc),
        )
        second = self.service.notify_risk(
            self.recipient_id, "family_huntington", "recommend_appointment",
            datetime(2026, 10, 30, tzinfo=timezone.utc),
        )
        third = self.service.notify_risk(
            self.recipient_id, "family_huntington", "recommend_appointment",
            datetime(2026, 11, 1, tzinfo=timezone.utc),
        )
        self.assertIsNotNone(first)
        self.assertIsNone(second)
        self.assertIsNotNone(third)
        self.assertTrue(first.email_required)
        self.assertNotIn("Huntington", first.message)

    def test_info_risk_notification_does_not_require_email(self):
        notification = self.service.notify_risk(
            self.recipient_id, "bmi", "info",
            datetime(2026, 10, 1, tzinfo=timezone.utc),
        )
        self.assertFalse(notification.email_required)


if __name__ == "__main__":
    unittest.main()
