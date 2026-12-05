import { useEffect, useRef, useState } from 'react';
import { translate } from '../i18n/language';
import '../styles/chat-attachment.css';

interface ChatAttachmentProps {
  message: { file_name?: string | null; content_type?: string | null; file_size?: number | null };
  download: (signal: AbortSignal) => Promise<Blob>;
  describeError: (error: unknown) => string;
}

export function ChatAttachment({ message, download, describeError }: ChatAttachmentProps) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState('');
  const controller = useRef<AbortController | null>(null), url = useRef('');
  const locked = useRef(false);
  useEffect(() => () => { controller.current?.abort(); if (url.current) URL.revokeObjectURL(url.current); }, []);
  async function load(show: boolean) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); const abort = new AbortController(); controller.current = abort;
    try {
      const blob = await download(abort.signal);
      if (abort.signal.aborted) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      if (show) setPreview(url.current);
      else { setPreview(''); const anchor = document.createElement('a'); anchor.href = url.current; anchor.download = message.file_name || 'adjunto'; anchor.click(); }
    } catch (error: unknown) { if (!abort.signal.aborted) setError(describeError(error)); }
    finally { locked.current = false; if (!abort.signal.aborted) setBusy(false); }
  }
  return <div className="chat-attachment-file"><p>{translate("Adjunto:")} {message.file_name} ({Math.ceil((message.file_size ?? 0) / 1024)} KiB)</p><button className="text-button" disabled={busy} onClick={() => { void load(false); }}>{translate("Descargar adjunto")}</button>{message.content_type?.startsWith('image/') && <button className="text-button" disabled={busy} onClick={() => { if (preview) setPreview(''); else void load(true); }}>{preview ? translate("Ocultar imagen") : translate("Ver imagen")}</button>}{preview && <img src={preview} alt={message.file_name || translate("Imagen adjunta")} />}{error && <p className="error-state" role="alert">{error}</p>}</div>;
}
