import { translate } from '../../i18n/language';
import { useEffect, useRef, useState } from 'react';
import { useProfessionalTimeBlocks } from '../../hooks/useProfessionalTimeBlocks';
import { ProfessionalTimeBlocks } from '../../components/ProfessionalTimeBlocks';
import { ProfessionalWorkingHours, useWorkingHours } from '../../components/ProfessionalWorkingHours';
import { DateTimeField } from '../../components/DateTimeField';
import { Link, useSearchParams } from 'react-router-dom';
import { useProfessionalWeek } from '../../hooks/useProfessionalWeek';
import { ProfessionalAppointmentDetails } from '../../components/ProfessionalPanels';
import { PatientRecord } from '../../components/PatientRecord';
import { ProfessionalWeekCalendar } from '../../components/ProfessionalWeekCalendar';
import { appointmentStatuses } from '../../components/AppointmentSummary';
import { addDays, dayLabel, madridDay, mondayOf, validCalendarDay } from '../../utils/agenda';
import type { ProfessionalAppointment } from '../../types/api';
import '../../styles/professional-agenda.css';

type StatusFilter = ProfessionalAppointment['status'] | 'all';

export function ProfessionalAgendaPage() {
  const [params, setParams] = useSearchParams();
  const today = madridDay();
  const requestedWeek = params.get('week');
  const week = mondayOf(validCalendarDay(requestedWeek) ? requestedWeek : today);
  const lastDay = addDays(week, 6);
  const dayCount = params.get('days') === '5' ? 5 : 7;
  const days = Array.from({ length: dayCount }, (_, index) => addDays(week, index));
  const requestedDay = params.get('day');
  const mobileDay = requestedDay && days.includes(requestedDay) ? requestedDay : days.includes(today) ? today : week;
  const [status, setStatus] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  const state = useProfessionalWeek(week, lastDay);
  const timeBlocks = useProfessionalTimeBlocks(week, lastDay);
  const workingHours = useWorkingHours();
  const filtered = state.data?.filter(item => status === 'all' || item.status === status) ?? [];
  const selected = state.data?.find(item => item.id === selectedId);
  const weekendCount = dayCount === 5 ? filtered.filter(item => madridDay(item.start_time) > addDays(week, 4)).length : 0;
  const visibleCount = filtered.filter(item => days.includes(madridDay(item.start_time))).length;

  useEffect(() => { if (selectedId) detailHeading.current?.focus(); }, [selectedId]);

  function changeWeek(day: string) {
    if (busy) return;
    setSelectedId(null); setNotice('');
    const next = new URLSearchParams(params);
    next.set('week', mondayOf(day)); next.delete('day');
    setParams(next);
  }
  function closeDetail() {
    setSelectedId(null);
    if (selectedButton.current?.isConnected) selectedButton.current.focus();
  }
  function changeStatus(value: string) {
    if (value === 'all' || value === 'confirmed' || value === 'completed' || value === 'cancelled' || value === 'no_show' || value === 'noshow_professional') {
      setStatus(value); setSelectedId(null);
    }
  }

  return <main id="contenido" className="agenda-main">
    <header className="agenda-heading"><div><p className="admin-eyebrow">{translate("ORGANIZA TU SEMANA")}</p><h1>{translate("Agenda")}</h1><p>{translate("Consulta tus citas y selecciona una para ver su detalle.")}</p></div><span className="agenda-timezone">{translate("Hora de Madrid")}</span></header>
    <section className="agenda-toolbar" aria-label={translate("Controles de la agenda")}>
      <div className="agenda-week-navigation"><button type="button" className="button secondary" aria-label={translate("Semana anterior")} disabled={busy} onClick={() => changeWeek(addDays(week, -7))}>‹</button><button type="button" className="button secondary" disabled={busy} onClick={() => changeWeek(today)}>{translate("Hoy")}</button><button type="button" className="button secondary" aria-label={translate("Semana siguiente")} disabled={busy} onClick={() => changeWeek(addDays(week, 7))}>›</button></div>
      <h2 className="agenda-week-title" aria-live="polite">{dayLabel(week, { day: 'numeric', month: 'short' })} — {dayLabel(lastDay, { day: 'numeric', month: 'short', year: 'numeric' })}</h2>
      <label>{translate("Ir a la semana de")}<DateTimeField type="date" name="agenda_date" value={week} disabled={busy} onValueChange={value => { if (validCalendarDay(value)) changeWeek(value); }} /></label>
      <label>{translate("Días visibles")}<select name="agenda_days" value={dayCount} disabled={busy} onChange={event => { const next = new URLSearchParams(params); next.set('days', event.target.value === '5' ? '5' : '7'); next.delete('day'); setSelectedId(null); setParams(next); }}><option value={7}>{translate("Lunes a domingo")}</option><option value={5}>{translate("Lunes a viernes")}</option></select></label>
      <label>{translate("Estado")}<select name="agenda_status" value={status} disabled={busy} onChange={event => changeStatus(event.target.value)}><option value="all">{translate("Todos los estados")}</option>{Object.entries(appointmentStatuses()).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <button type="button" className="button secondary" disabled={busy || state.loading || timeBlocks.loading || workingHours.loading} onClick={() => { setSelectedId(null); state.retry(); timeBlocks.retry(); workingHours.retry(); }}>{translate("Actualizar")}</button>
    </section>
    {notice && <p className="success-state" role="status">{notice}</p>}
    <ProfessionalWorkingHours state={workingHours} onBusy={setBusy} onChanged={state.retry} />
    {timeBlocks.loading && <p role="status">{translate("Cargando bloqueos…")}</p>}
    {timeBlocks.error && <div className="error-state" role="alert"><p>{translate("No se pudieron cargar los horarios no disponibles.")} {timeBlocks.error}</p><button className="button secondary" onClick={timeBlocks.retry}>{translate("Reintentar bloqueos")}</button></div>}
    <ProfessionalTimeBlocks blocks={timeBlocks.data ?? []} ready={Boolean(timeBlocks.data)} onBusy={setBusy} onChanged={() => { timeBlocks.retry(); state.retry(); }} />
    <section id="agenda-appointment-detail" className="agenda-detail" hidden={!selected} aria-labelledby="agenda-detail-title">
      {selected && <><div className="agenda-detail-heading"><h2 id="agenda-detail-title" ref={detailHeading} tabIndex={-1}>{translate("Detalle de la cita")}</h2><button className="button secondary" disabled={busy} onClick={closeDetail}>{translate("Cerrar detalle")}</button></div>
        <ProfessionalAppointmentDetails key={`${selected.id}:${selected.status}`} item={selected} onBusy={setBusy} onOpenRecord={() => setRecordOpen(true)} onChanged={() => { setBusy(false); setSelectedId(null); setNotice(translate("Cita cancelada correctamente. Se ha conservado el motivo original.")); state.retry(); }} />
        {selected.type === 'video' && (selected.status === 'confirmed' || selected.status === 'completed') && <Link className="button secondary" to={`/professionalDashboard/chats?appointment=${encodeURIComponent(selected.id)}`}>{translate("Chat de la videoconsulta")}</Link>}
      </>}
    </section>
    {selected && recordOpen && <PatientRecord key={selected.patient_id} patient={{ id: selected.patient_id, name: selected.patient_name, username: selected.patient_username }} onClose={() => setRecordOpen(false)} />}
    <section aria-label={translate("Semana de citas")} aria-busy={state.loading}>
      {state.loading && <p className="agenda-feedback" role="status">{translate("Cargando la semana…")}</p>}
      {state.error && <div className="error-state" role="alert"><p>{state.error}</p><button type="button" className="button secondary" onClick={state.retry}>{translate("Reintentar")}</button></div>}
      {state.data && <>
        <p className="agenda-count" role="status">{visibleCount} {visibleCount === 1 ? 'cita' : 'citas'} {translate("en los días visibles.")}{weekendCount > 0 && <> {translate("Hay")} {weekendCount} {translate("más durante el fin de semana.")} <button className="text-button" disabled={busy} onClick={() => { const next = new URLSearchParams(params); next.set('days', '7'); setParams(next); }}>{translate("Mostrar siete días")}</button></>}</p>
        {visibleCount === 0 && <p className="agenda-empty">{status === 'all' ? translate("No hay citas en los días visibles de esta semana.") : translate("No hay citas con este estado en los días visibles.")}</p>}
        <nav className="agenda-mobile-days" aria-label={translate("Seleccionar día")}>{days.map(day => <button type="button" key={day} disabled={busy} aria-pressed={mobileDay === day} aria-label={dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => { const next = new URLSearchParams(params); next.set('day', day); setParams(next); }}><span>{dayLabel(day, { weekday: 'short' })}</span><strong>{dayLabel(day, { day: 'numeric' })}</strong></button>)}</nav>
        <ProfessionalWeekCalendar days={days} selectedDay={mobileDay} appointments={filtered} timeBlocks={timeBlocks.data ?? []} workingHours={workingHours.data ?? []} selectedId={selectedId} onSelect={(item, button) => { if (!busy) { selectedButton.current = button; setSelectedId(item.id); } }} />
      </>}
    </section>
  </main>;
}
