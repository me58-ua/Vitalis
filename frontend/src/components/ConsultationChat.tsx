import { translate, localizedDateTime } from '../i18n/language';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { consultationError, getChatAttachment } from '../api/consultations';
import { ChatAttachment } from './ChatAttachment';
import { useConsultationChat } from '../hooks/useConsultationChat';
import { appointmentDate } from './AppointmentSummary';
import { UserAvatar } from './UserAvatar';
import attachmentIcon from '../assets/figma/video/chat-attachment.svg';
import sendIcon from '../assets/figma/video/chat-send.svg';
import moreIcon from '../assets/figma/video/chat-more.svg';
import '../styles/videoconsulta.css';
import '../styles/appointment-inbox.css';

export function ConsultationChat({ appointmentId, userId, otherName, photoUrl, variant = 'inbox' }: { appointmentId: string; userId: string; otherName: string; photoUrl?: string | null; variant?: 'inbox' | 'call' }) {
  const chat = useConsultationChat(appointmentId, userId);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<string | null>(null);
  const submitting = useRef(false);
  const canWrite = Boolean(chat.room?.can_write);
  function selectFile(next: File | null) {
    request.current = null;
    setFile(next);
    if (!next && input.current) input.current.value = '';
  }
  const bottom = useRef<HTMLDivElement>(null);
  const lastMessageId = chat.messages.at(-1)?.id;
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [lastMessageId]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setSendError('');
    const content = draft;
    try {
      chat.notifyTyping(false);
      if (file) {
        request.current ??= crypto.randomUUID();
        await chat.sendAttachment(request.current, content, file);
        selectFile(null);
      } else {
        await chat.send(content);
      }
      setDraft(current => current === content ? '' : current);
    } catch (reason: unknown) {
      setSendError(reason instanceof Error ? reason.message : translate("No se pudo enviar el mensaje."));
    } finally {
      submitting.current = false;
    }
  }
  const call = variant === 'call';
  const connectionLabel = chat.connected ? translate("Conectado") : chat.loading ? translate("Conectando…") : translate("Sin conexión");
  return <section className={`consultation-chat${call ? ' consultation-chat-call' : ''}`} aria-label={translate("Chat de la consulta")}>
    <header>{!call && <UserAvatar key={photoUrl} name={otherName} photoUrl={photoUrl} />}<h2>{call ? translate("Chat Seguro") : otherName}</h2><span className={`consultation-chat-connection${chat.connected ? ' is-connected' : ''}`} role="status" aria-label={connectionLabel} title={connectionLabel}>{call ? <span className="professional-sr-only">{connectionLabel}</span> : connectionLabel}</span>{call && <details className="consultation-chat-details"><summary aria-label={translate("Información del chat")}><img src={moreIcon} alt="" /></summary><div><strong>{translate("Con")} {otherName}</strong><p>{connectionLabel}{translate(". Solo los participantes de esta videoconsulta pueden acceder a los mensajes.")}</p><p>{translate("Se puede escribir durante la cita. Al finalizar, el historial queda en modo de solo lectura.")}</p></div></details>}</header>
    {(chat.error || sendError) && <div role="alert" className="consultation-chat-error"><p>{sendError || chat.error}</p><button type="button" disabled={chat.sending} onClick={() => { setSendError(''); chat.retry(); }}>{translate("Reintentar")}</button></div>}
    <div className="consultation-messages" role="log" aria-label={translate("Mensajes")} aria-live="polite" aria-relevant="additions">
      {chat.hasOlder && <button className="text-button" disabled={chat.olderBusy} onClick={() => { void chat.loadOlder(); }}>{chat.olderBusy ? translate("Cargando…") : translate("Mensajes anteriores")}</button>}
      {chat.loading && <p role="status">{translate("Cargando mensajes…")}</p>}
      {!chat.loading && chat.messages.length === 0 && !chat.error && <p className="consultation-chat-empty">{translate("Todavía no hay mensajes en esta consulta.")}</p>}
      {chat.messages.map(message => <article key={message.id} className={`consultation-message${message.sender_id === userId ? ' is-own' : ''}`}>{message.content && <p>{message.content}</p>}{message.file_name && <ChatAttachment message={message} download={signal => getChatAttachment(appointmentId, message.id, signal)} describeError={consultationError} />}<footer>{call ? <><time dateTime={message.created_at} title={appointmentDate(message.created_at)}>{localizedDateTime( { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }).format(new Date(message.created_at))}</time> - {message.sender_id === userId ? translate("Tú") : otherName}</> : <>{message.sender_id === userId ? translate("Tú") : otherName} · <time dateTime={message.created_at}>{appointmentDate(message.created_at)}</time></>}</footer></article>)}
      <div ref={bottom} />
    </div>
    <p className="chat-typing" role="status">{chat.typing && chat.connected ? `${otherName} ${translate("está escribiendo…")}` : ''}</p>
    {chat.room && !chat.room.can_write && <p className="consultation-chat-note">{translate("El chat está en modo de solo lectura por el estado o el horario de la cita.")}</p>}
    {file && <div className="consultation-file-selection"><span>{file.name}</span><button type="button" className="text-button" disabled={chat.sending} onClick={() => selectFile(null)}>{translate("Quitar adjunto")}</button></div>}
    <form className="consultation-chat-form" onSubmit={event => { void submit(event); }}>
      <input ref={input} hidden type="file" accept="application/pdf,image/jpeg,image/png" aria-label={translate("Archivo (PDF, JPEG o PNG)")} onChange={event => selectFile(event.target.files?.[0] ?? null)} />
      <button className="chat-attach" type="button" aria-label={translate("Adjuntar archivo")} title={translate("PDF, JPEG o PNG")} disabled={!canWrite || chat.sending} onClick={() => input.current?.click()}>{call ? <img src={attachmentIcon} alt="" /> : '?'}</button>
      <label className="professional-sr-only" htmlFor="consultation-message">{translate("Mensaje")}</label>
      <textarea id="consultation-message" name="consultation_message" placeholder={translate("Escribe un mensaje…")} rows={call ? 1 : 2} maxLength={2000} value={draft} disabled={!canWrite || (!file && !chat.connected) || chat.sending} onBlur={() => chat.notifyTyping(false)} onChange={event => { setDraft(event.target.value); request.current = null; chat.notifyTyping(Boolean(event.target.value.trim())); }} />
      <button className="button primary" aria-label={chat.sending ? translate("Enviando…") : translate("Enviar mensaje")} disabled={(!file && (!draft.trim() || !chat.connected)) || !canWrite || chat.sending} type="submit">{call ? <img src={sendIcon} alt="" /> : chat.sending ? translate("Enviando…") : translate("Enviar")}</button>
    </form>
  </section>;
}
