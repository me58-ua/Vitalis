import { translate } from '../i18n/language';
import type { AppointmentSummary } from '../types/api';
import { dateTimeFormat as formatter } from '../utils/dateTime';

export const appointmentStatuses = () => ({ confirmed: translate("Confirmada"), cancelled: translate("Anulada"), completed: translate("Finalizada"), no_show: translate("No presentado"), noshow_professional: translate("Profesional no presentado") });
export const appointmentTypes = () => ({ video: translate("Videoconsulta"), in_person: translate("Presencial") });
export function appointmentDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? translate("Fecha no disponible") : formatter.format(date);
}
export function AppointmentInfo({ item }: { item: AppointmentSummary }) {
  return <><strong>{item.patient_name}</strong><span>{translate("Profesional:")} {item.professional_name}</span><time dateTime={item.start_time}>{appointmentDate(item.start_time)}</time><span>{appointmentTypes()[item.type]} · {appointmentStatuses()[item.status]}</span></>;
}
