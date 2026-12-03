import { translate } from '../i18n/language';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import { searchDocuments, downloadDocument, type DocumentSearch as SearchPage, type DocumentItem, type DocumentType } from '../api/documents';
import { errorMessage } from '../api/errors';
import { dateFormat as formatter } from '../utils/dateTime';
import type { User } from '../types/api';
import searchIcon from '../assets/figma/imgMargin.svg';

export function DocumentSearch({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="search-trigger" aria-label={translate("Buscar documentos médicos")} onClick={() => setOpen(true)}><img src={searchIcon} alt="" /><span>{translate("Buscar documentos médicos")}</span></button>
    {open && <SearchDialog user={user} onClose={() => setOpen(false)} />}
  </>;
}

const types: () => Record<DocumentType, string> = () => ({ informe: translate("Informe"), analitica: translate("Analítica"), otro: translate("Otro") });
function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? translate("Fecha no disponible") : formatter.format(parsed);
}

function SearchDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState<DocumentType | ''>('');
  const [criteria, setCriteria] = useState<{ q: string; tipo: DocumentType | '' }>({ q: '', tipo: '' });
  const [page, setPage] = useState<SearchPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const downloadAbort = useRef<AbortController | null>(null);
  const downloadLock = useRef(false);
  useEffect(() => () => { searchAbort.current?.abort(); downloadAbort.current?.abort(); }, []);

  async function search(query: string, type: DocumentType | '', pageNumber: number) {
    searchAbort.current?.abort();
    const abort = new AbortController(); searchAbort.current = abort;
    setLoading(true); setError(''); setPage(null); setCriteria({ q: query, tipo: type });
    try {
      const result = await searchDocuments(query, type, pageNumber, abort.signal);
      if (!abort.signal.aborted) setPage(result);
    } catch (error: unknown) { if (!abort.signal.aborted) setError(errorMessage(error)); }
    finally { if (!abort.signal.aborted) setLoading(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loading) void search(q.trim(), tipo, 1);
  }
  async function download(document: DocumentItem) {
    if (downloadLock.current || (user.role !== 'patient' && user.role !== 'professional')) return;
    downloadLock.current = true; setDownloading(document.id); setDownloadError('');
    const abort = new AbortController(); downloadAbort.current = abort;
    try {
      await downloadDocument(document, user.role, user.id, abort.signal);
    } catch (error: unknown) { if (!abort.signal.aborted) setDownloadError(errorMessage(error)); }
    finally { if (!abort.signal.aborted) { downloadLock.current = false; setDownloading(null); } }
  }
  return <Modal title={translate("Buscar documentos médicos")} onClose={onClose}>
    <p className="muted">{translate("Busca por descripción o tipo de documento.")} {user.role === 'patient' ? translate("Solo verás tus documentos.") : translate("Solo verás documentos de pacientes que comparten sus datos contigo y tienen una cita contigo.")} {translate("No se busca dentro de los archivos.")}</p>
    <form className="document-search-form" onSubmit={submit}>
      <label>{translate("Descripción o tipo")}<input name="q" type="search" autoComplete="off" required minLength={1} maxLength={100} value={q} onChange={(event) => setQ(event.target.value)} /></label>
      <label>{translate("Tipo de documento")}<select value={tipo} onChange={(event) => {
        const value = event.target.value;
        if (value === '' || value === 'informe' || value === 'analitica' || value === 'otro') setTipo(value);
      }}><option value="">{translate("Todos")}</option>{Object.entries(types()).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <button className="button primary" type="submit" disabled={loading || !q.trim()}>{loading ? translate("Buscando…") : translate("Buscar")}</button>
    </form>
    {loading && <p role="status">{translate("Buscando documentos…")}</p>}
    {error && <div role="alert" className="error-state"><p>{error}</p><button className="text-button" onClick={() => { void search(criteria.q, criteria.tipo, 1); }}>{translate("Reintentar")}</button></div>}
    {downloadError && <p className="error-state" role="alert">{downloadError} {translate("Puedes volver a intentar la descarga.")}</p>}
    {page && <section aria-label={translate("Resultados de búsqueda")} aria-live="polite">
      <p className="muted">{page.total === 0 ? translate("No se han encontrado documentos.") : `${page.total} ${translate("documentos encontrados.")}`}</p>
      <ul className="document-results">{page.documents.map((item) => <li key={item.id}>
        <strong>{item.descripcion?.trim() || translate("Sin descripción")}</strong><span>{types()[item.tipo]} · {date(item.fecha_subida)}</span>
        <button className="text-button" disabled={downloading !== null} onClick={() => { void download(item); }}>{downloading === item.id ? translate("Descargando…") : translate("Descargar")}</button>
      </li>)}</ul>
      {page.total > page.page_size && <nav className="pagination" aria-label={translate("Páginas de resultados")}>
        <button disabled={loading || page.page === 1} onClick={() => { void search(criteria.q, criteria.tipo, page.page - 1); }}>{translate("Anterior")}</button>
        <span>{translate("Página")} {page.page} {translate("de")} {Math.ceil(page.total / page.page_size)}</span>
        <button disabled={loading || page.page * page.page_size >= page.total} onClick={() => { void search(criteria.q, criteria.tipo, page.page + 1); }}>{translate("Siguiente")}</button>
      </nav>}
    </section>}
  </Modal>;
}
