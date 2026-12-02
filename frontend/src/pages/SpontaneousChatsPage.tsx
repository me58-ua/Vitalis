import { translate } from '../i18n/language';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { getChatDoctors, listSpontaneousChats, startSpontaneousChat, spontaneousChatError, availabilityLabels } from '../api/spontaneousChat';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { SpontaneousChatRoom } from '../components/SpontaneousChatRoom';
import { AppointmentInbox } from '../components/AppointmentInbox';
import { UserAvatar } from '../components/UserAvatar';
import type { SpontaneousChatPage } from '../types/api';
import '../styles/spontaneous-chat.css';

function DoctorPicker({ onStarted }: { onStarted: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const load = useCallback((signal: AbortSignal) => getChatDoctors(query.search, query.page, signal), [query]);
  const state = useAdminQuery(load, spontaneousChatError);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null), locked = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  async function start(id: string) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); const abort = new AbortController(); controller.current = abort;
    try { const chat = await startSpontaneousChat(id, abort.signal); if (!abort.signal.aborted) onStarted(chat.id); }
    catch (error: unknown) { if (!abort.signal.aborted) { setError(spontaneousChatError(error)); state.retry(); } }
    finally { locked.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="spontaneous-doctors"><h2>{translate("Consulta rápida sin cita")}</h2><p>{translate("Elige un médico disponible para una consulta breve. Esta conversación no te incorpora a su lista de pacientes.")}</p>
    <form className="spontaneous-search" onSubmit={event => { event.preventDefault(); setQuery({ search: search.trim(), page: 1 }); }}><label>{translate("Buscar médico por nombre")}<input name="chat_doctor_search" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} disabled={busy} /></label><button className="button secondary" disabled={busy}>{translate("Buscar médico")}</button><button className="text-button" type="button" disabled={busy || state.loading} onClick={state.retry}>{translate("Actualizar disponibilidad")}</button></form>
    {state.loading && <p role="status">{translate("Consultando disponibilidad…")}</p>}{(state.error || error) && <div className="error-state" role="alert"><p>{error || state.error}</p><button disabled={busy} onClick={state.retry}>{translate("Reintentar médicos")}</button></div>}
    {state.data?.professionals.length === 0 && <p>{translate("No se han encontrado médicos.")}</p>}
    <ul>{state.data?.professionals.map(doctor => <li key={doctor.id}><div className="spontaneous-doctor-identity"><UserAvatar name={doctor.name} photoUrl={doctor.photo_url} /><div><strong>{doctor.name}</strong><p>{doctor.specialty}</p></div></div><details><summary>{translate("Ver perfil profesional")}</summary><dl><dt>{translate("Número de colegiado")}</dt><dd>{doctor.license_number}</dd><dt>{translate("Experiencia")}</dt><dd>{doctor.years_experience == null ? translate("No indicada") : `${doctor.years_experience} ${translate("años")}`}</dd><dt>{translate("Descripción")}</dt><dd>{doctor.bio || translate("No indicada")}</dd><dt>{translate("Idiomas")}</dt><dd>{doctor.languages?.join(', ') || translate("No indicados")}</dd><dt>{translate("Contacto de consulta")}</dt><dd>{doctor.practice_phone || translate("No indicado")}</dd><dt>{translate("Dirección de consulta")}</dt><dd>{doctor.practice_address || translate("No indicada")}</dd></dl></details><p>{availabilityLabels()[doctor.availability.reason]}</p><button className="button primary" disabled={busy || !doctor.availability.available} onClick={() => { void start(doctor.id); }}>{translate("Iniciar chat")}</button></li>)}</ul>
    {state.data && <nav aria-label={translate("Páginas de médicos")}><button className="text-button" disabled={busy || query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>{translate("Anterior")}</button><span>{translate("Página")} {query.page}</span><button className="text-button" disabled={busy || query.page * state.data.page_size >= state.data.total} onClick={() => setQuery({ ...query, page: query.page + 1 })}>{translate("Siguiente")}</button></nav>}
  </section>;
}

export function SpontaneousChatsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('chat');
  const videoMode = params.get('section') === 'video' || params.has('appointment');
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [result, setResult] = useState<SpontaneousChatPage | null>(null), [error, setError] = useState('');
  const [newChat, setNewChat] = useState(false);
  const [inboxSearch, setInboxSearch] = useState('');
  useEffect(() => {
    const abort = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try { const data = await listSpontaneousChats(page, abort.signal); if (!abort.signal.aborted) { setResult(data); setError(''); } }
      catch (error: unknown) { if (!abort.signal.aborted) setError(spontaneousChatError(error)); }
      finally { if (!abort.signal.aborted) timer = setTimeout(() => { void poll(); }, 5000); }
    }
    void poll(); return () => { abort.abort(); clearTimeout(timer); };
  }, [page, revision]);
  if (!user) return null;
  const refresh = () => setRevision(value => value + 1);
  return <main id="contenido" className="spontaneous-main"><header className="spontaneous-heading"><h1>{user.role === 'patient' ? translate("Chat médico") : 'Chat'}</h1><p>{translate("Consultas por chat y conversaciones guardadas de tus videoconsultas.")}</p></header>
    <nav className="messages-tabs" aria-label={translate("Tipo de conversación")}><button className="button secondary" aria-pressed={!videoMode} onClick={() => setParams({})}>{translate("Sin cita")}</button><button className="button secondary" aria-pressed={videoMode} onClick={() => setParams({ section: 'video' })}>{translate("Videoconsultas · historial")}</button></nav>
    {videoMode ? <AppointmentInbox /> : <>
    <header className="spontaneous-heading"><h2>{translate("Consultas rápidas sin cita")}</h2>{user.role === 'patient' && <button className="button primary" aria-expanded={newChat} onClick={() => setNewChat(value => !value)}>{translate("Nueva consulta por chat")}</button>}</header>
    {newChat && user.role === 'patient' && <DoctorPicker onStarted={id => { setParams({ chat: id }); setNewChat(false); refresh(); }} />}
    {selectedId && <button className="text-button spontaneous-back" onClick={() => setParams({})}>{translate("Volver a conversaciones")}</button>}
    <div className="spontaneous-layout"><aside className="spontaneous-inbox" aria-label={translate("Tus conversaciones")}><h2>{translate("Conversaciones")}</h2><button className="text-button" onClick={refresh}>{translate("Actualizar chats")}</button>{!result && !error && <p role="status">{translate("Cargando chats…")}</p>}{error && <div className="error-state" role="alert"><p>{error}</p><button onClick={refresh}>{translate("Reintentar chats")}</button></div>}{result?.chats.length === 0 && <p>{translate("No tienes conversaciones todavía.")}</p>}
      <label className="appointment-search">{translate("Buscar conversaciones")}<input type="search" value={inboxSearch} onChange={event => setInboxSearch(event.target.value)} placeholder={translate("Buscar por nombre…")} /></label>
      <ul>{result?.chats.filter(chat => (user.role === 'patient' ? chat.professional_name : chat.patient_name).toLocaleLowerCase().includes(inboxSearch.toLocaleLowerCase())).map(chat => <li key={chat.id}><button className="spontaneous-thread" aria-pressed={selectedId === chat.id} onClick={() => setParams({ chat: chat.id })}><UserAvatar key={user.role === 'patient' ? chat.professional_photo_url : chat.patient_photo_url} name={user.role === 'patient' ? chat.professional_name : chat.patient_name} photoUrl={user.role === 'patient' ? chat.professional_photo_url : chat.patient_photo_url} /><strong>{user.role === 'patient' ? chat.professional_name : chat.patient_name}</strong><span>{chat.status === 'closed' ? translate("Cerrada") : availabilityLabels()[chat.availability.reason]}</span></button></li>)}</ul>
      {result && <nav aria-label={translate("Páginas de chats")}><button className="text-button" disabled={page <= 1} onClick={() => { setResult(null); setPage(value => value - 1); }}>{translate("Anterior")}</button><span>{translate("Página")} {page}</span><button className="text-button" disabled={page * result.page_size >= result.total} onClick={() => { setResult(null); setPage(value => value + 1); }}>{translate("Siguiente")}</button></nav>}
    </aside>{selectedId ? <SpontaneousChatRoom key={selectedId} id={selectedId} user={user} onChanged={refresh} /> : <section className="spontaneous-empty"><h2>{translate("Selecciona una conversación")}</h2><p>{user.role === 'patient' ? translate("También puedes iniciar una consulta con un médico disponible.") : translate("Las consultas de pacientes aparecerán aquí. Configura tus horas de chat desde Agenda.")}</p></section>}</div>
    </>}
  </main>;
}
