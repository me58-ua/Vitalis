import { translate } from './language';

const englishNotifications: Record<string, readonly [string, string]> = {
  new_message: ['New message', 'You have a new message about your appointment.'],
  appointment_confirmed: ['Appointment confirmed', 'Your appointment has been confirmed.'],
  appointment_cancelled: ['Appointment cancelled', 'Your appointment has been cancelled.'],
  appointment_rescheduled: ['Appointment updated', 'Your appointment time has changed.'],
  appointment_reminder_24h: ['Appointment reminder', 'You have an appointment tomorrow.'],
  appointment_reminder_1h: ['Appointment reminder', 'You have an appointment in one hour.'],
  appointment_follow_up: ['Update about your appointment', 'Your healthcare professional shared information about your appointment. Open the appointment details to view it.'],
  spontaneous_chat_message: ['New chat message', 'A patient sent you a message in instant chat.'],
  professional_registration_pending: ['New professional awaiting approval', 'Review the registration in User management.'],
  professional_profile_change_pending: ['Profile change awaiting approval', 'Review the request in User management.'],
  risks_calculated: ['Risk assessment complete', 'Open Vitalis to view the results of your health risk assessment.'],
  late_prescription_approved: ['Late prescription approved', 'The prescription is now linked to the appointment and available to the patient.'],
};

export function notificationText(item: { type: string; title: string; message: string }, language: 'es' | 'en') {
  if (language === 'es') return item;
  if (item.type === 'late_prescription_pending') {
    return {
      title: 'Urgent · Late prescription request',
      message: item.message.replace(/^Profesional: /, 'Professional: ').replace(/\nMotivo de la demora: /, '\nReason for the delay: '),
    };
  }
  if (item.type.startsWith('risk_')) {
    return {
      title: 'Review recommended',
      message: 'Based on your profile, we recommend booking a review. Open Vitalis for details. This is not a diagnosis.',
    };
  }
  const copy = englishNotifications[item.type];
  if (!copy) return { title: translate(item.title), message: translate(item.message) };
  const name = item.message.split(/ ha solicitado| se ha registrado/)[0];
  const isProfessionalReview = item.type === 'professional_registration_pending' || item.type === 'professional_profile_change_pending';
  return {
    title: copy[0],
    message: isProfessionalReview && name !== item.message ? `${name} · ${copy[1]}` : copy[1],
  };
}
