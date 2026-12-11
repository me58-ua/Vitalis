import { translate, localizedDateTime, appLocale } from '../i18n/language';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import { AccountErasure } from './AccountErasure';
import { ProfilePhotoForm } from './ProfilePhotoForm';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { session } from '../api/session';
import { errorMessage } from '../api/errors';
import { localizedValue } from '../utils/dateTime';
import axios from 'axios';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { getPatientHabits, getPatientRiskHistory, uploadPatientDocument, patientUploadError } from '../api/patient';
import { riskNames, riskValue, trendNames } from './PatientRiskCards';
import type { PatientProfile, User } from '../types/api';
import type { DocumentType } from '../api/documents';

export function patientDate(value: string, timezone = 'Europe/Madrid') {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return translate("Fecha no disponible");
  try { return localizedDateTime( { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(date); }
  catch { return localizedDateTime( { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(date); }
}
export function PatientQueryFeedback({ loading, error, retry }: { loading: boolean; error: string; retry: () => void }) {
  return <>{loading && <p role="status">{translate("Cargando…")}</p>}{error && <div className="error-state" role="alert"><p>{error}</p><button className="button secondary" onClick={retry}>{translate("Reintentar")}</button></div>}</>;
}
export function PatientHistoryDialog({ profile, initialModel, onClose }: { profile: PatientProfile; initialModel: string; onClose: () => void }) {
  const [model, setModel] = useState(initialModel);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors.at(-1) ?? null;
  const load = useCallback((signal: AbortSignal) => getPatientRiskHistory(profile.id, model, cursor, signal), [profile.id, model, cursor]);
  const state = useAdminQuery(load);
  return <Modal title={translate("Historial de evaluaciones")} onClose={onClose}><div className="patient-dialog-content">
    <label>{translate("Evaluación")}<select value={model} onChange={event => { setModel(event.target.value); setCursors([null]); }}><option value="">{translate("Todas las evaluaciones")}</option>{Object.entries(riskNames()).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
    <PatientQueryFeedback {...state} />
    {state.data && (state.data.ai_consent_required ? <p>{translate("Necesitas activar el consentimiento de evaluación para consultar el historial.")}</p> : <>
      {model && <p>{translate("Tendencia:")} {trendNames()[state.data.trend] ?? translate("No disponible")}</p>}
      <p className="field-help">{translate("Estos son registros guardados. El resumen actual puede contener cálculos más recientes.")}</p>
      {!state.data.snapshots.length ? <p>{translate("No hay evaluaciones guardadas para esta selección.")}</p> : <ul className="patient-record-list">{state.data.snapshots.map(item => <li key={item.id}><strong>{riskNames()[item.model] ?? translate("Evaluación adicional")}</strong><span>{riskValue(item.model, item.metric_value)}</span><time dateTime={item.computed_at}>{patientDate(item.computed_at, profile.timezone)}</time></li>)}</ul>}
      <nav className="pagination" aria-label={translate("Páginas del historial")}><button disabled={cursors.length === 1} onClick={() => setCursors(previous => previous.slice(0, -1))}>{translate("Anterior")}</button><span>{translate("Página")} {cursors.length}</span><button disabled={!state.data.next_cursor} onClick={() => { const next = state.data?.next_cursor; if (next) setCursors(previous => [...previous, next]); }}>{translate("Siguiente")}</button></nav>
    </>)}
  </div></Modal>;
}
export function PatientHabitsDialog({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(1);
  const load = useCallback((signal: AbortSignal) => getPatientHabits(page, signal), [page]);
  const state = useAdminQuery(load);
  const names: Record<string, string> = { sueno: translate("Sueño"), ejercicio: translate("Ejercicio"), dieta: translate("Alimentación"), tabaco: translate("Tabaco") };
  return <Modal title={translate("Tus hábitos registrados")} onClose={onClose}><div className="patient-dialog-content"><PatientQueryFeedback {...state} />
    {state.data && <>{!state.data.habits.length ? <p>{translate("No hay hábitos registrados.")}</p> : <ul className="patient-record-list">{state.data.habits.map(item => <li key={item.id}><strong>{names[item.habit_type] ?? translate("Hábito")}</strong><span>{item.value == null ? translate("Sin valor numérico") : new Intl.NumberFormat(appLocale()).format(item.value)} {item.unit}</span><time dateTime={item.date}>{item.date.split('-').reverse().join('/')}</time></li>)}</ul>}
      <nav className="pagination" aria-label={translate("Páginas de hábitos")}><button disabled={page === 1} onClick={() => setPage(value => value - 1)}>{translate("Anterior")}</button><span>{translate("Página")} {page}</span><button disabled={page * state.data.page_size >= state.data.total} onClick={() => setPage(value => value + 1)}>{translate("Siguiente")}</button></nav></>}
  </div></Modal>;
}
export function PatientProfileDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const navigate = useNavigate();
  const [erasing, setErasing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || erasing) return;
    const values = new FormData(event.currentTarget);
    if (values.get('new_password') !== values.get('confirm_password')) {
      setError(translate("Las contraseñas no coinciden."));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError('');
    try {
      await api.post('/patients/me/change-password', {
        current_password: values.get('current_password'),
        new_password: values.get('new_password'),
      }, { signal: controller.signal });
      if (!controller.signal.aborted) {
        session.replace(null);
        navigate('/login', { replace: true });
      }
    } catch (failure: unknown) {
      if (!controller.signal.aborted) {
        const detail = axios.isAxiosError<{ detail?: unknown }>(failure) ? failure.response?.data?.detail : undefined;
        setError(detail === 'INVALID_CURRENT_PASSWORD'
          ? translate("La contraseña actual no es correcta.")
          : errorMessage(failure));
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setSaving(false);
      }
    }
  }

  return <Modal title={translate("Tu perfil")} onClose={onClose} busy={erasing || saving}>
    <dl className="patient-profile-details">
      <dt>{translate("Nombre")}</dt><dd>{user.name}</dd>
      <dt>{translate("Nombre de usuario")}</dt><dd>{user.username}</dd>
      <dt>{translate("Fecha de nacimiento")}</dt><dd>{localizedValue(user.birth_date, 'date') || translate("Sin registrar")}</dd>
      <dt>{translate("Correo electrónico")}</dt><dd>{user.email}</dd>
      <dt>{translate("Teléfono de la cuenta")}</dt><dd>{user.tel || translate("Sin registrar")}</dd>
    </dl>
    <ProfilePhotoForm />
    <section aria-labelledby="patient-password-title">
      <h3 id="patient-password-title">{translate("Cambiar contraseña")}</h3>
      <p>{translate("Al cambiarla se invalidan todas tus sesiones y tendrás que volver a iniciar sesión.")}</p>
      <form onSubmit={event => { void changePassword(event); }}>
        <fieldset className="patient-dialog-content patient-password-fields" disabled={saving || erasing}>
          <label>{translate("Contraseña actual")}<input type="password" name="current_password" autoComplete="current-password" required /></label>
          <label>{translate("Nueva contraseña")}<input type="password" name="new_password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
          <label>{translate("Confirmar nueva contraseña")}<input type="password" name="confirm_password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
          {error && <p className="error-state" role="alert">{error}</p>}
          <button className="button primary">{translate("Cambiar contraseña")}</button>
        </fieldset>
      </form>
    </section>
    {!saving && <AccountErasure onBusyChange={setErasing} />}
  </Modal>;
}
export function PatientUploadDialog({ onClose, onViewDocuments }: { onClose: () => void; onViewDocuments: () => void }) {
  const [tipo, setTipo] = useState<DocumentType>('informe');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const flight = useRef<AbortController | null>(null);
  useEffect(() => () => flight.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (flight.current || !file) return;
    const controller = new AbortController(); flight.current = controller; setBusy(true); setError('');
    try { await uploadPatientDocument(file, tipo, description, controller.signal); if (!controller.signal.aborted) setSuccess(true); }
    catch (failure: unknown) { if (!controller.signal.aborted) setError(patientUploadError(failure)); }
    finally { if (!controller.signal.aborted) { flight.current = null; setBusy(false); } }
  }
  return <Modal title={translate("Subir documento de salud")} onClose={onClose} busy={busy}>{success ? <div className="patient-dialog-content"><p role="status">{translate("Documento subido correctamente.")}</p><button className="button primary" onClick={onViewDocuments}>{translate("Ver mis documentos")}</button></div> : <form className="patient-dialog-content" onSubmit={event => { void submit(event); }}>
    <label>{translate("Tipo de documento")}<select value={tipo} disabled={busy} onChange={event => { const value = event.target.value; if (value === 'informe' || value === 'analitica' || value === 'otro') setTipo(value); }}><option value="informe">{translate("Informe")}</option><option value="analitica">{translate("Analítica")}</option><option value="otro">{translate("Otro")}</option></select></label>
    <label>{translate("Archivo (PDF, JPEG o PNG)")}<input type="file" accept="application/pdf,image/jpeg,image/png" required disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
    <label>{translate("Descripción (opcional)")}<textarea value={description} disabled={busy} onChange={event => setDescription(event.target.value)} /></label>
    {error && <p className="error-state" role="alert">{error}</p>}<button className="button primary" type="submit" disabled={busy || !file}>{busy ? translate("Subiendo…") : translate("Subir documento")}</button>
  </form>}</Modal>;
}
