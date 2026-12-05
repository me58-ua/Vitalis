import { translate } from '../i18n/language';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { availabilityLabels, closeSpontaneousChat, getSpontaneousFile, sendSpontaneousMessage, spontaneousChatError } from '../api/spontaneousChat';
import { useSpontaneousRoom } from '../hooks/useSpontaneousRoom';
import { useSpontaneousRealtime } from '../hooks/useSpontaneousRealtime';
import { ChatAttachment } from './ChatAttachment';
import { UserAvatar } from './UserAvatar';
import { appointmentDate } from './AppointmentSummary';
import type { User } from '../types/api';

export function SpontaneousChatRoom({ id, user, onChanged }: { id: string; user: User; onChanged: () => void }) {
  const chat = useSpontaneousRoom(id);
  const realtime = useSpontaneousRealtime(id, user.id, chat.retry);
  const [draft, setDraft] = useState(''), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [closing, setClosing] = useState(false);
  const locked = useRef(false), requestId = useRef<string | null>(null), controller = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastMessageId = chat.messages.at(-1)?.id;
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [lastMessageId]);
  useEffect(() => () => controller.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (locked.current || !chat.room?.can_write) return;
    if (file && (file.size === 0 || file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))) { setError(translate("Adjunta PDF, JPEG o PNG no vacío de hasta 10 MiB.")); return; }
    realtime.notifyTyping(false);
    locked.current = true; setBusy(true); setError(''); requestId.current ??= crypto.randomUUID();
    const abort = new AbortController(); controller.current = abort;
    try { const message = await sendSpontaneousMessage(id, requestId.current, draft, file, abort.signal); if (!abort.signal.aborted) { chat.add(message); setDraft(''); setFile(null); if (fileInput.current) fileInput.current.value = ''; requestId.current = null; onChanged(); } }
    catch (error: unknown) { if (!abort.signal.aborted) { setError(spontaneousChatError(error)); chat.retry(); } }
    finally { locked.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  async function close() {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); const abort = new AbortController(); controller.current = abort;
    try { const room = await closeSpontaneousChat(id, abort.signal); if (!abort.signal.aborted) { chat.setRoom(room); setClosing(false); onChanged(); } }
    catch (error: unknown) { if (!abort.signal.aborted) setError(spontaneousChatError(error)); }
    finally { locked.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="spontaneous-room" aria-label={translate("Conversación sin cita")}><header>{chat.room && <UserAvatar name={user.role === 'patient' ? chat.room.professional_name : chat.room.patient_name} photoUrl={user.role === 'patient' ? chat.room.professional_photo_url : chat.room.patient_photo_url} />}<h2>{chat.room ? user.role === 'patient' ? chat.room.professional_name : chat.room.patient_name : translate("Conversación")}</h2><span role="status">{realtime.connected ? translate("Conectado") : translate("Reconectando · actualización periódica")}</span>{chat.room && <p role="status">{chat.room.status === 'closed' ? translate("Conversación cerrada") : availabilityLabels()[chat.room.availability.reason]}</p>}</header>
    {chat.loading && <p role="status">{translate("Cargando conversación…")}</p>}{(chat.error || error) && <div className="error-state" role="alert"><p>{error || chat.error}</p><button className="text-button" disabled={busy} onClick={() => { setError(''); chat.retry(); }}>{translate("Actualizar conversación")}</button></div>}
    {chat.room && !chat.room.can_write && <p className="chat-readonly">{translate("Solo lectura.")} {chat.room.status === 'closed' ? translate("La conversación ha terminado.") : translate("Se podrá escribir cuando el médico vuelva a estar disponible en su horario de chat.")}</p>}
    <div className="spontaneous-messages" role="log" aria-label={translate("Mensajes de la conversación")} aria-live="polite" aria-relevant="additions">
      {chat.hasOlder && <button className="text-button" disabled={chat.olderBusy} onClick={() => { void chat.loadOlder(); }}>{translate("Mensajes anteriores")}</button>}
      {!chat.loading && chat.messages.length === 0 && !chat.error && <p>{translate("Todavía no hay mensajes. Escribe o adjunta un archivo para consultar al médico.")}</p>}
      {chat.messages.map(message => <article key={message.id} className={`spontaneous-message${message.sender_id === user.id ? ' is-own' : ''}`}><p>{message.content}</p>{message.file_name && <ChatAttachment message={message} download={signal => getSpontaneousFile(message.chat_id, message.id, signal)} describeError={spontaneousChatError} />}<footer>{message.sender_id === user.id ? translate("Tú") : user.role === 'patient' ? chat.room?.professional_name : chat.room?.patient_name} · {appointmentDate(message.created_at)}</footer></article>)}
      <div ref={bottom} />
    </div>
    <p className="chat-typing" role="status">{realtime.typing && chat.room?.can_write ? translate("Escribiendo…") : ''}</p>
    <form className="spontaneous-compose" onSubmit={event => { void submit(event); }}><fieldset disabled={busy || !chat.room?.can_write || Boolean(chat.error)}><label>{translate("Mensaje")}<textarea name="spontaneous_message" rows={3} maxLength={2000} value={draft} onBlur={() => realtime.notifyTyping(false)} onChange={event => { setDraft(event.target.value); realtime.notifyTyping(Boolean(event.target.value.trim())); requestId.current = null; }} /></label><label>{translate("Archivo o imagen (opcional)")}<input ref={fileInput} name="spontaneous_file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => { setFile(event.target.files?.[0] ?? null); requestId.current = null; }} /></label><p className="field-help">{translate("PDF, JPEG o PNG, hasta 10 MiB. Solo los dos participantes pueden descargarlo.")}</p><button type="submit" className="button primary" disabled={!draft.trim() && !file}>{busy ? translate("Enviando…") : translate("Enviar mensaje")}</button></fieldset></form>
    {chat.room?.status === 'open' && <div className="spontaneous-close">{closing ? <><p>{translate("¿Cerrar esta conversación? El historial seguirá disponible y no se podrán enviar más mensajes.")}</p><button className="button secondary" disabled={busy} onClick={() => { void close(); }}>{translate("Confirmar cierre")}</button><button className="text-button" disabled={busy} onClick={() => setClosing(false)}>{translate("Volver")}</button></> : <button className="button secondary" disabled={busy} onClick={() => setClosing(true)}>{translate("Cerrar conversación")}</button>}</div>}
  </section>;
}
