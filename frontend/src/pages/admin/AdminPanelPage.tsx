import { translate, appLocale } from '../../i18n/language';
import { Link } from 'react-router-dom';
import { getAdminMonthlyMetrics, getUpcomingAppointments } from '../../api/admin';
import { GrowthBadge } from '../../components/GrowthBadge';
import { AdminActivityChart } from '../../components/AdminActivityChart';
import { AppointmentInfo } from '../../components/AppointmentSummary';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import refresh from '../../assets/figma/admin/refresh.svg';
import users from '../../assets/figma/admin/users.svg';
import appointments from '../../assets/figma/admin/appointments.svg';

export function AdminPanelPage() {
  const state = useAdminQuery(getAdminMonthlyMetrics);
  const upcoming = useAdminQuery(getUpcomingAppointments);
  const monthLink = state.data ? `/adminPanel/gestionCitas?from_date=${state.data.month_start_date}&to_date=${state.data.month_end_date}` : '/adminPanel/gestionCitas';
  const metrics = [
    { label: translate("Total de usuarios"), value: state.data?.users.total, growth: state.data?.users, note: translate("Todas las cuentas registradas") },
    { label: translate("Pacientes"), value: state.data?.patients.total, growth: state.data?.patients, note: translate("Cuentas con rol de paciente") },
    { label: translate("Profesionales"), value: state.data?.professionals.total, growth: state.data?.professionals, note: translate("Cuentas con rol profesional") },
  ];
  return <main id="contenido" className="admin-main">
    <div className="admin-page-heading"><div><p className="admin-eyebrow">{translate("RESUMEN GENERAL")}</p><h1>{translate("Panel de Administración")}</h1></div>
      <button className="button primary admin-refresh" disabled={state.loading || upcoming.loading} onClick={() => { state.retry(); upcoming.retry(); }}><img src={refresh} alt="" />{state.loading || upcoming.loading ? translate("Actualizando…") : translate("Actualizar datos")}</button></div>
    {state.error && <div className="error-state" role="alert"><p>{state.error}</p><button className="text-button" onClick={state.retry}>{translate("Reintentar")}</button></div>}
    <section className="admin-metrics" aria-label={translate("Resumen de usuarios y citas")} aria-busy={state.loading}>
      {metrics.map((metric) => <article className="admin-metric" key={metric.label}><div className="admin-metric-top"><span className="admin-metric-icon"><img src={users} alt="" /></span><GrowthBadge metric={metric.growth} /></div><h2>{metric.label}</h2><p className="admin-metric-value">{state.loading ? '…' : metric.value === undefined ? '—' : metric.value.toLocaleString(appLocale())}</p><p>{metric.note}</p></article>)}
      <article className="admin-metric"><Link className="admin-metric-link" to={monthLink}><div className="admin-metric-top"><span className="admin-metric-icon"><img src={appointments} alt="" /></span><GrowthBadge metric={state.data?.appointments} appointments /></div><h2>{translate("Citas totales (mes)")}</h2><p className="admin-metric-value">{state.loading ? '…' : state.data?.appointments.total ?? '—'}</p><p>{translate("Programadas este mes, incluidas las anuladas")}</p></Link></article>
    </section>
    <p className="admin-metrics-help">{translate("Indicadores: altas de usuarios y citas del mes en curso frente al mes anterior completo. Si el mes anterior no tiene registros, se muestra «Sin base».")}</p>
    {state.loading && <p role="status" className="admin-loading">{translate("Cargando los datos del servidor…")}</p>}
    <section className="admin-card admin-upcoming" aria-labelledby="upcoming-title" aria-busy={upcoming.loading}>
      <Link className="admin-upcoming-heading" to="/adminPanel/gestionCitas?upcoming_month=true"><h2 id="upcoming-title">{translate("Citas confirmadas de este mes")}</h2><strong className="admin-metric-value">{upcoming.loading ? '…' : upcoming.data?.total ?? '—'}</strong></Link>
      <p>{translate("Próximas citas confirmadas, hasta fin de mes · Europe/Madrid.")}</p>
      {upcoming.loading && <p role="status">{translate("Cargando próximas citas…")}</p>}
      {upcoming.error && <div role="alert" className="error-state"><p>{upcoming.error}</p><button className="text-button" onClick={upcoming.retry}>{translate("Reintentar")}</button></div>}
      {upcoming.data?.total === 0 && <p>{translate("No hay próximas citas este mes.")}</p>}
      {upcoming.data && <ul className="admin-upcoming-list">{upcoming.data.appointments.map(item => <li key={item.id}><Link to="/adminPanel/gestionCitas?upcoming_month=true"><AppointmentInfo item={item} /></Link></li>)}</ul>}
      <Link to="/adminPanel/gestionCitas">{translate("Gestionar todas las citas →")}</Link>
    </section>
    <div className="admin-insights"><section className="admin-card admin-activity"><h2>{translate("Crecimiento de actividad")}</h2><p>{translate("Citas programadas y nuevas altas por mes · Europe/Madrid")}</p>{state.data ? <AdminActivityChart data={state.data} /> : <p role="status">{state.loading ? translate("Cargando actividad…") : translate("No se pudo cargar la actividad mensual. Reintenta la consulta.")}</p>}</section>
      <section className="admin-card admin-alerts"><h2>{translate("Alertas del sistema")}</h2><div className="admin-unavailable"><strong>{translate("Información no disponible")}</strong><p>{translate("Las alertas del sistema todavía no están disponibles. Puedes consultar las acciones registradas en la auditoría.")}</p></div><Link to="/adminPanel/auditoria">{translate("Consultar auditoría →")}</Link></section></div>
  </main>;
}
