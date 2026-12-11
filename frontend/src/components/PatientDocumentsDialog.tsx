import { useEffect, useRef, useState, type FormEvent } from 'react';
import axios from 'axios';
import { downloadDocument, getDocumentSharingOptions, listMyDocuments, shareDocument } from '../api/documents';
import { errorMessage } from '../api/errors';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { translate } from '../i18n/language';
import { Modal } from './Modal';
import { patientDate, PatientQueryFeedback } from './PatientDashboardDialogs';

function appointmentRequired() {
  return translate("Debes tener una cita con un profesional para que se te asigne y puedas compartir documentos con él.");
}

export function PatientDocumentsDialog({ userId, timezone, onClose }: {
  userId: string; timezone: string; onClose: () => void;
}) {
  const documents = useAdminQuery(listMyDocuments);
  const options = useAdminQuery(getDocumentSharingOptions);
  const [selectedDocument, setSelectedDocument] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run(action: (signal: AbortSignal) => Promise<void>, shared = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action(controller.signal);
      if (shared && !controller.signal.aborted) {
        setSelectedDocument('');
        setNotice(translate("Documento compartido."));
        options.retry();
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        const detail = axios.isAxiosError<{ detail?: string }>(failure) ? failure.response?.data?.detail : undefined;
        if (detail === 'DOCUMENT_SHARE_APPOINTMENT_REQUIRED') options.retry();
        setError(detail === 'DOCUMENT_SHARE_APPOINTMENT_REQUIRED' ? appointmentRequired() : errorMessage(failure));
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function submitShare(event: FormEvent<HTMLFormElement>, documentId: string) {
    event.preventDefault();
    const professionalId = new FormData(event.currentTarget).get('professional_id');
    if (typeof professionalId === 'string' && professionalId) {
      void run(signal => shareDocument(documentId, professionalId, signal), true);
    }
  }

  return <Modal title={translate("Mis documentos")} onClose={onClose} busy={busy}>
    <div className="patient-dialog-content">
      <PatientQueryFeedback {...documents} />
      <PatientQueryFeedback {...options} />
      {notice && <p role="status">{notice}</p>}
      {error && <p className="error-state" role="alert">{error}</p>}
      {options.data && !options.data.professionals.length && <p>{appointmentRequired()}</p>}
      {documents.data?.length === 0 && <p>{translate("Todavía no has subido documentos.")}</p>}
      {!!documents.data?.length && <ul className="patient-document-list">
        {documents.data.map(item => {
          const typeLabel = { informe: translate("Informe"), analitica: translate("Analítica"), otro: translate("Otro documento") }[item.tipo];
          const sharedIds = options.data?.shares[item.id] ?? [];
          const shared = options.data?.professionals.filter(professional => sharedIds.includes(professional.id)) ?? [];
          const available = options.data?.professionals.filter(professional => !sharedIds.includes(professional.id)) ?? [];
          const expanded = item.id === selectedDocument;
          return <li key={item.id}>
            <strong>{item.filename || item.descripcion || typeLabel}</strong>
            <time dateTime={item.fecha_subida}>{patientDate(item.fecha_subida, timezone)}</time>
            {shared.length > 0 && <p>{translate("Compartido con")} {shared.map(professional => professional.name).join(', ')}</p>}
            <div className="patient-document-actions">
              <button type="button" className="button secondary" disabled={busy} onClick={() => {
                void run(signal => downloadDocument({ ...item, patient_user_id: userId }, 'patient', userId, signal));
              }}>{translate("Descargar")}</button>
              <button type="button" className="button secondary" aria-expanded={expanded} disabled={busy || !available.length}
                onClick={() => setSelectedDocument(expanded ? '' : item.id)}>{translate("Compartir con")}</button>
            </div>
            {expanded && available.length > 0 && <form className="patient-document-share" onSubmit={event => submitShare(event, item.id)}>
              <label>{translate("Profesional")}<select name="professional_id" defaultValue="" required disabled={busy}>
                <option value="" disabled>{translate("Selecciona un profesional")}</option>
                {available.map(professional => <option value={professional.id} key={professional.id}>{professional.name}</option>)}
              </select></label>
              <button className="button primary" disabled={busy}>{translate("Compartir documento")}</button>
            </form>}
          </li>;
        })}
      </ul>}
    </div>
  </Modal>;
}
