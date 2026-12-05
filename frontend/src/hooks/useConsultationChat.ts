import { translate } from '../i18n/language';
import { useEffect, useRef, useState } from 'react';
import { chatSocketUrl, consultationError, getChatMessages, getChatRoom, uploadChatAttachment } from '../api/consultations';
import { session } from '../api/session';
import type { ChatMessage, ChatRoom } from '../types/api';

function socketMessage(value: unknown, appointmentId: string): ChatMessage | null {
  if (typeof value !== 'object' || value === null || !('type' in value) || value.type !== 'message'
    || !('id' in value) || typeof value.id !== 'string' || !('sender_id' in value) || typeof value.sender_id !== 'string'
    || !('content' in value) || typeof value.content !== 'string' || !('created_at' in value) || typeof value.created_at !== 'string'
    || !Number.isFinite(Date.parse(value.created_at))) return null;
  return {
    id: value.id, sender_id: value.sender_id, content: value.content,
    created_at: value.created_at, appointment_id: appointmentId,
    file_name: 'file_name' in value && typeof value.file_name === 'string' ? value.file_name : null,
    content_type: 'content_type' in value && typeof value.content_type === 'string' ? value.content_type : null,
    file_size: 'file_size' in value && typeof value.file_size === 'number' ? value.file_size : null,
  };
}
function merge(previous: ChatMessage[], incoming: ChatMessage[]) {
  const items = new Map(previous.map(item => [item.id, item]));
  incoming.forEach(item => items.set(item.id, item));
  return [...items.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
}
interface PendingMessage { content: string; resolve: () => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> }

export function useConsultationChat(appointmentId: string, userId: string) {
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState(false);
  const typingUntil = useRef(0);
  const lastTyping = useRef(0);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [revision, setRevision] = useState(0);
  const socket = useRef<WebSocket | null>(null);
  const pending = useRef<PendingMessage | null>(null);
  const oldest = useRef<string | undefined>(undefined);
  const latest = useRef<string | undefined>(undefined);
  const canWrite = useRef(false);
  const olderLock = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    latest.current = undefined; oldest.current = undefined;
    const abort = new AbortController(); controller.current = abort;
    let currentSocket: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let messagesSync: Promise<void> | undefined;
    const messageTimer = setInterval(() => {
      void synchronizeMessages().catch(() => { /* Retry on the next poll. */ });
    }, 2000);
    const heartbeat = setInterval(() => {
      if (currentSocket?.readyState === WebSocket.OPEN) currentSocket.send(JSON.stringify({ type: 'ping' }));
      void synchronize().catch(() => { /* Reconnect and send surface access errors. */ });
    }, 20000);
    const typingTimer = setInterval(() => { if (Date.now() > typingUntil.current) setTyping(false); }, 500);
    function rejectPending(message: string) {
      const item = pending.current;
      if (item) { clearTimeout(item.timeout); pending.current = null; item.reject(new Error(message)); }
      if (!abort.signal.aborted) setSending(false);
    }
    async function synchronize() {
      const metadata = await getChatRoom(appointmentId, abort.signal);
      if (abort.signal.aborted) return;
      canWrite.current = metadata.can_write; setRoom(metadata);
      await synchronizeMessages();
    }
    function synchronizeMessages() {
      messagesSync ??= fetchMissedMessages().finally(() => { messagesSync = undefined; });
      return messagesSync;
    }
    async function fetchMissedMessages() {
      if (!latest.current) {
        const rows = await getChatMessages(appointmentId, abort.signal);
        if (abort.signal.aborted) return;
        setMessages(previous => merge(previous, rows));
        oldest.current = rows[0]?.id; latest.current = rows.at(-1)?.id;
        setHasOlder(rows.length === 50);
      } else {
        // Only REST pages advance this cursor. A socket event can arrive ahead of missed messages.
        for (;;) {
          const before: string | undefined = latest.current;
          const rows = await getChatMessages(appointmentId, abort.signal, { after_id: before });
          if (abort.signal.aborted) return;
          setMessages(previous => merge(previous, rows));
          if (rows.length) latest.current = rows.at(-1)?.id;
          if (rows.length < 50 || latest.current === before) break;
        }
      }
    }
    async function connect() {
      try {
        await synchronize();
        if (abort.signal.aborted) return;
        setLoading(false);
        const token = session.read()?.access_token;
        if (!token) throw new Error(translate("Inicia sesión para acceder al chat."));
        currentSocket = new WebSocket(chatSocketUrl(appointmentId, token)); socket.current = currentSocket;
        currentSocket.onopen = () => {
          if (abort.signal.aborted) return;
          setConnected(true); setError('');
          // A message can arrive between the initial REST request and socket open.
          void synchronize().catch((reason: unknown) => { if (!abort.signal.aborted) setError(consultationError(reason)); });
        };
        currentSocket.onmessage = event => {
          if (abort.signal.aborted) return;
          let value: unknown;
          try { value = JSON.parse(String(event.data)); } catch { return; }
          if (typeof value === 'object' && value !== null && 'type' in value && value.type === 'typing'
            && 'sender_id' in value && value.sender_id !== userId && 'is_typing' in value) {
            typingUntil.current = Date.now() + 3500; setTyping(value.is_typing === true); return;
          }
          const message = socketMessage(value, appointmentId);
          if (message) {
            if (message.sender_id !== userId) setTyping(false);
            setMessages(previous => merge(previous, [message]));
            const sent = pending.current;
            if (message.sender_id === userId && !message.file_name && sent?.content === message.content) {
              clearTimeout(sent.timeout); pending.current = null; setSending(false); sent.resolve();
            }
          } else if (typeof value === 'object' && value !== null && 'type' in value && value.type === 'error') {
            rejectPending(translate("El servidor no aceptó el mensaje. Revisa el estado del chat antes de reenviar."));
            setError(translate("No se pudo enviar el mensaje. El chat puede estar fuera de plazo o haber cambiado de estado."));
            void synchronize().catch(() => { /* Keep the existing visible error. */ });
          }
        };
        currentSocket.onclose = event => {
          if (abort.signal.aborted) return;
          setConnected(false); rejectPending(translate("Se perdió la conexión antes de confirmar el envío. Actualiza el chat antes de reenviar."));
          if (event.code === 4403 || event.code === 4404) { setError(translate("Ya no tienes acceso a este chat.")); return; }
          if (attempts < 3) {
            attempts += 1; setError(translate("Conexión interrumpida. Reconectando…"));
            reconnect = setTimeout(() => { void connect(); }, 1000 * 2 ** (attempts - 1));
          } else setError(translate("No se pudo recuperar la conexión. Pulsa Reintentar."));
        };
        currentSocket.onerror = () => { if (!abort.signal.aborted) setError(translate("No se pudo conectar el chat. Comprueba la conexión con el servidor.")); };
      } catch (reason: unknown) {
        if (!abort.signal.aborted) { setLoading(false); setError(consultationError(reason)); }
      }
    }
    void connect();
    return () => {
      abort.abort(); clearInterval(messageTimer); clearInterval(heartbeat); clearInterval(typingTimer); clearTimeout(reconnect);
      if (currentSocket) { currentSocket.onclose = null; currentSocket.onmessage = null; currentSocket.onopen = null; currentSocket.onerror = null; currentSocket.close(); }
      socket.current = null; canWrite.current = false;
      rejectPending(translate("Has salido del chat."));
    };
  }, [appointmentId, userId, revision]);

  function send(content: string): Promise<void> {
    const text = content.trim();
    if (!text || text.length > 2000) return Promise.reject(new Error(translate("Escribe un mensaje de 1 a 2000 caracteres.")));
    if (pending.current || !canWrite.current || socket.current?.readyState !== WebSocket.OPEN) return Promise.reject(new Error(translate("El chat no está disponible para enviar en este momento.")));
    setSending(true);
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.current = null; setSending(false);
        reject(new Error(translate("No se pudo confirmar el envío. Actualiza el chat antes de reenviar para evitar duplicados.")));
      }, 15000);
      pending.current = { content: text, resolve, reject, timeout };
      try { socket.current?.send(JSON.stringify({ type: 'message', content: text })); }
      catch { clearTimeout(timeout); pending.current = null; setSending(false); reject(new Error(translate("No se pudo enviar el mensaje."))); }
    });
  }
  async function sendAttachment(id: string, content: string, file: File) {
    const abort = controller.current;
    if (!abort || abort.signal.aborted || uploadLock.current || pending.current || !canWrite.current) {
      throw new Error(translate("El chat no está disponible para enviar en este momento."));
    }
    uploadLock.current = true;
    setUploading(true);
    try {
      const message = await uploadChatAttachment(appointmentId, id, content.trim(), file, abort.signal);
      if (!abort.signal.aborted) setMessages(previous => merge(previous, [message]));
    } catch (reason: unknown) {
      throw new Error(consultationError(reason));
    } finally {
      uploadLock.current = false;
      setUploading(false);
    }
  }
  async function loadOlder() {
    const abort = controller.current;
    if (olderLock.current || !oldest.current || !abort || abort.signal.aborted) return;
    olderLock.current = true; setOlderBusy(true);
    try {
      const rows = await getChatMessages(appointmentId, abort.signal, { before_id: oldest.current });
      if (!abort.signal.aborted) { setMessages(previous => merge(previous, rows)); oldest.current = rows[0]?.id ?? oldest.current; setHasOlder(rows.length === 50); }
    } catch (reason: unknown) { if (!abort.signal.aborted) setError(consultationError(reason)); }
    finally { olderLock.current = false; if (!abort.signal.aborted) setOlderBusy(false); }
  }
  function notifyTyping(active: boolean) {
    if (!canWrite.current || socket.current?.readyState !== WebSocket.OPEN) return;
    if (active && Date.now() - lastTyping.current < 1000) return;
    lastTyping.current = Date.now(); socket.current.send(JSON.stringify({ type: 'typing', is_typing: active }));
  }
  return { room, messages, loading, connected, typing, notifyTyping, error, sending: sending || uploading, olderBusy, hasOlder, send, sendAttachment, loadOlder,
    retry: () => { setError(''); setLoading(true); setConnected(false); setSending(false); setRevision(value => value + 1); } };
}
