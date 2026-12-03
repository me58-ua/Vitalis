import { translate } from '../../i18n/language';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { listVideoAppointments, consultationError } from '../../api/consultations';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { appointmentDate, appointmentStatuses } from '../../components/AppointmentSummary';
import { madridDay } from '../../utils/agenda';
import '../../styles/videoconsulta.css';

export function VideoConsultationsIndexPage() {
  const state = useAdminQuery(listVideoAppointments, consultationError);
  const { retry } = state;
  useEffect(() => {
    const interval = window.setInterval(retry, 30_000);
    return () => window.clearInterval(interval);
  }, [retry]);
  return <main id="contenido" className="consultation-main"><header className="consultation-heading"><div><p className="admin-eyebrow">{translate("ATENCIÓN A DISTANCIA")}</p><h1>{translate("Videoconsultas")}</h1><p>{translate("Conéctate dentro de la primera hora desde el inicio previsto de la cita.")}</p></div><Link className="button secondary" to="/professionalDashboard/agenda">{translate("Ver agenda")}</Link></header>
    {state.loading && <p role="status">{translate("Cargando videoconsultas…")}</p>}{state.error && <div className="error-state" role="alert"><p>{state.error}</p><button onClick={state.retry}>{translate("Reintentar")}</button></div>}
    {state.data && <>{state.data.length === 0 && <p>{translate("No tienes videoconsultas confirmadas sin finalizar.")}</p>}<ul className="consultation-list">{state.data.map(item => <li key={item.id}><div><h2>{item.patient_name}</h2><p>{appointmentDate(item.start_time)} · {appointmentStatuses()[item.status]}</p><p>{item.appointment_reason || translate("Motivo no indicado")}</p></div><Link className="button primary" to={`/professionalDashboard/videoconsulta/${encodeURIComponent(item.id)}?fecha=${madridDay(item.start_time)}`}>{translate("Atender videoconsulta")}</Link></li>)}</ul></>}
  </main>;
}
