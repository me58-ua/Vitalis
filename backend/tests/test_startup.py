import unittest
from threading import Event
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


class StartupTests(unittest.TestCase):
    def test_health_is_available_while_background_jobs_wait_for_io(self):
        release = Event()
        started = [Event() for _ in range(3)]
        finished = [Event() for _ in range(3)]

        def wait_for_io(index):
            started[index].set()
            release.wait(timeout=10)
            finished[index].set()

        with (
            patch("app.main._dispatch_notifications", side_effect=lambda: wait_for_io(0)),
            patch("app.main._expire_video_no_shows", side_effect=lambda: wait_for_io(1)),
            patch("app.main._process_privacy_blocks", side_effect=lambda: wait_for_io(2)),
            TestClient(app) as client,
        ):
            try:
                for event in started:
                    self.assertTrue(event.wait(timeout=5))
                self.assertEqual(client.get("/health").json(), {"status": "ok"})
                self.assertFalse(any(event.is_set() for event in finished))
            finally:
                release.set()
