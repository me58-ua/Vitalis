import { translate } from '../i18n/language';
import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { professionalFollowUpPath } from '../api/appointmentFollowUp';
import { getPatientHistory, getPatientPrescriptions, getPatientSnapshot, getSharedPatientRisks } from '../api/professional';
import { professionalError } from '../api/professionalErrors';
import { useAuth } from '../auth/AuthContext';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { Modal } from './Modal';
import { CompleteInPersonAppointment } from './CompleteInPersonAppointment';
import { appointmentDate, appointmentStatuses, appointmentTypes } from './AppointmentSummary';
import { PatientPages } from './PatientPages';
import { PrescriptionAttachment, PrescriptionDownloadButton } from './PrescriptionAttachment';
import type { PatientHealthSnapshot, ProfessionalHistoryPage, ProfessionalPatientPage } from '../types/api';
import { riskNames, riskValue } from './PatientRiskCards';
import { familyConditionNames } from '../utils/familyHistory';
import { downloadDocument } from '../api/documents';
import '../styles/my-patients.css';

function recordError(error: unknown) {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    if (error.response?.data.detail === 'NO_SHARED_APPOINTMENT') return translate("El resumen de salud requiere una cita compartida con este paciente.");
    if (error.response?.status === 403) return translate("No se puede adjuntar la receta. Comprueba los permisos y el plazo de emisión; fuera de plazo se requiere autorización administrativa.");
    if (error.response?.status === 409) return translate("Los datos han cambiado o no se pudo guardar la receta. Actualiza el expediente e inténtalo de nuevo.");
    if (error.response?.status === 422) return translate("Comprueba que la cita esté finalizada y que el archivo sea PDF, JPEG o PNG, dentro del tamaño permitido por el servidor.");
  }
  return professionalError(error);
}
function Feedback({ loading, error, retry }: { loading: boolean; error: string; retry: () => void }) {
  return <>{loading && <p role="status">{translate("Cargando…")}</p>}{error && <div className="error-state" role="alert"><p>{error}</p><button type="button" onClick={retry}>{translate("Reintentar")}</button></div>}</>;
}

function SharedRisks({ profileId }: { profileId: string }) {
  const load = useCallback((signal: AbortSignal) => getSharedPatientRisks(profileId, signal), [profileId]);
  const state = useAdminQuery(load, professionalError);
  return <div><h4>{translate("Evaluaciones de riesgo")}</h4><Feedback {...state} />
    {state.data && (state.data.results.length ? <ul>{state.data.results.map(item => <li key={item.model}>
      <strong>{riskNames()[item.model] ?? item.model}</strong> · {riskValue(item.model, item.metric_value)}<p>{item.explanation}</p>
    </li>)}</ul> : <p>{translate("No hay evaluaciones disponibles.")}</p>)}
  </div>;
}

const habitNames: () => Record<string, string> = () => ({ tabaco: translate("Tabaco"), ejercicio: translate("Actividad física"), sueno: translate("Sueño"), dieta: translate("Fruta y verdura") });

function SharedDocuments({ documents, patientId, professionalId }: {
  documents: NonNullable<PatientHealthSnapshot['health_documents']>;
  patientId: string;
  professionalId: string;
}) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => request.current?.abort(), []);
  async function download(item: (typeof documents)[number]) {
    if (request.current) return;
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setError('');
    try {
      await downloadDocument({ ...item, patient_user_id: patientId }, 'professional', professionalId, abort.signal);
    } catch (failure: unknown) {
      if (!abort.signal.aborted) setError(professionalError(failure));
    } finally {
      request.current = null;
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  return <><h4>{translate("Documentos de salud")}</h4>
    {error && <p role="alert">{error}</p>}
    {documents.length ? <ul>{documents.map(item => <li key={item.id}>
      {item.filename || item.descripcion || item.tipo} · <button type="button" className="text-button" disabled={busy} onClick={() => { void download(item); }}>{translate("Descargar")}</button>
    </li>)}</ul> : <p>{translate("Sin documentos.")}</p>}
  </>;
}

function SharedHealthData({ data }: { data: PatientHealthSnapshot }) {
  if (!data.consent_shared || !data.sharing_scope || data.sharing_scope === 'none') return <p>{translate("El paciente no comparte sus datos de salud.")}</p>;
  const full = data.sharing_scope === 'full';
  return <>
    <p>{full ? translate("Perfil completo") : translate("Datos básicos")}</p>
    <dl className="record-health">
      <dt>{translate("Edad")}</dt><dd>{data.age == null ? translate("Sin registrar") : `${data.age} ${translate("años")}`}</dd>
      <dt>{translate("Género")}</dt><dd>{data.gender ?? translate("Sin registrar")}</dd>
      <dt>{translate("Altura")}</dt><dd>{data.height_cm == null ? translate("Sin registrar") : `${data.height_cm} cm`}</dd>
      <dt>{translate("Peso")}</dt><dd>{data.weight_kg == null ? translate("Sin registrar") : `${data.weight_kg} kg`}</dd>
      {full && <>
        <dt>{translate("Sexo al nacer")}</dt><dd>{data.sex_at_birth ?? translate("Sin registrar")}</dd>
        <dt>{translate("Grupo sanguíneo")}</dt><dd>{data.blood_type ?? translate("Sin registrar")}</dd>
        <dt>{translate("Alergias")}</dt><dd>{data.allergies?.map(item => `${item.name} (${item.severity})`).join(', ') || translate("Sin registros")}</dd>
        <dt>{translate("Condiciones crónicas")}</dt><dd>{data.chronic_conditions?.map(item => item.condition_name).join(', ') || translate("Sin registros")}</dd>
        <dt>{translate("Medicación")}</dt><dd>{data.medications?.map(item => `${item.name}: ${item.dosage}, ${item.frequency}`).join('; ') || translate("Sin registros")}</dd>
        <dt>{translate("Antecedentes familiares")}</dt><dd>{data.family_history_entries?.map(item => [
          item.relative_detail || item.relationship, familyConditionNames()[item.condition_category] ?? item.condition_category, item.detail,
          item.age_at_diagnosis == null ? null : `${translate("diagnóstico a los")} ${item.age_at_diagnosis} ${translate("años")}`, item.notes,
        ].filter(Boolean).join(' · ')).join('; ') || translate("Sin registros")}</dd>
      </>}
    </dl>
    <h4>{translate("Hábitos registrados")}</h4>
    {data.habit_logs?.length ? <ul>{data.habit_logs.map(item => <li key={item.id}>
      {habitNames()[item.habit_type] ?? item.habit_type} · {item.value == null ? translate("Sin valor") : `${item.value} ${item.unit ?? ''}`} · {item.date.split('-').reverse().join('/')}
    </li>)}</ul> : <p>{translate("Sin registros.")}</p>}
    <h4>{translate("Consumo de alcohol")}</h4>
    {data.alcohol_logs?.length ? <ul>{data.alcohol_logs.map(item => <li key={item.id}>
      {item.date.split('-').reverse().join('/')} · {[translate("Nunca"), translate("Mensualmente o menos"), translate("De 2 a 4 veces al mes"), translate("De 2 a 3 veces a la semana"), translate("4 o más veces a la semana")][item.frequency ?? -1] ?? translate("Frecuencia sin registrar")}
    </li>)}</ul> : <p>{translate("Sin registros.")}</p>}
    {full && data.profile_id && <SharedRisks profileId={data.profile_id} />}
  </>;
}

type PatientSummary = ProfessionalPatientPage['patients'][number];
type RecordPatient = Pick<PatientSummary, 'id' | 'name' | 'username'> & Partial<Pick<PatientSummary, 'email' | 'tel'>>;

export function PatientRecord({ patient, onClose }: { patient: RecordPatient; onClose: () => void }) {
  const { user } = useAuth();
  const professionalId = user?.id ?? '';
  const [page, setPage] = useState(1);
  const [recipePage, setRecipePage] = useState(1);
  const [appointment, setAppointment] = useState<ProfessionalHistoryPage['appointments'][number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [prescriptionFocus, setPrescriptionFocus] = useState(0);
  const selectionButton = useRef<HTMLButtonElement | null>(null);
  const historyLoad = useCallback((signal: AbortSignal) => getPatientHistory(professionalId, patient.id, page, signal), [professionalId, patient.id, page]);
  const recipeLoad = useCallback((signal: AbortSignal) => getPatientPrescriptions(professionalId, patient.id, recipePage, signal), [professionalId, patient.id, recipePage]);
  const healthLoad = useCallback((signal: AbortSignal) => getPatientSnapshot(patient.id, signal), [patient.id]);
  const history = useAdminQuery(historyLoad, professionalError);
  const recipes = useAdminQuery(recipeLoad, professionalError);
  const health = useAdminQuery(healthLoad, recordError);
  return <Modal title={`${translate("Expediente de")} ${patient.name}`} onClose={onClose} busy={busy}>
    <div className="patient-record"><p>@{patient.username}{patient.email && <> · {patient.email} · {patient.tel || translate("Teléfono no indicado")}</>}</p>
      <section><h3>{translate("Citas e historial")}</h3><p>{translate("Una vez iniciada una cita presencial, puedes finalizarla y abrir su seguimiento. Desde el seguimiento puedes guardar el diagnóstico, las notas y la receta.")}</p>
        <Feedback {...history} />
        {history.data && <>{history.data.appointments.length === 0 && <p>{translate("No hay citas iniciadas ni finalizadas con este paciente.")}</p>}
          <ul className="record-list">{[...history.data.appointments].sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time)).map(item => <li key={item.id}>
            <strong>{appointmentDate(item.start_time)}</strong><span>{appointmentTypes()[item.type]} · {appointmentStatuses()[item.status]}</span>
            <span>{translate("Motivo:")} {item.appointment_reason || translate("No indicado")}</span>
            {item.diagnosis && <p>{translate("Diagnóstico:")} {item.diagnosis}</p>}{item.clinical_notes && <p>{translate("Notas:")} {item.clinical_notes}</p>}{item.patient_summary && <p>{translate("Resumen:")} {item.patient_summary}</p>}
            {item.type === 'in_person' && item.status === 'confirmed' && <CompleteInPersonAppointment appointmentId={item.id} professionalId={professionalId} busy={busy} onBusy={setBusy} />}
            {item.status === 'completed' && <Link className="button secondary" to={professionalFollowUpPath(item.id)}>{translate("Seguimiento de la cita")}</Link>}
            {item.status === 'completed' && <button className="button secondary" disabled={busy} aria-pressed={appointment?.id === item.id} onClick={event => { selectionButton.current = event.currentTarget; setAppointment(item); setPrescriptionFocus(value => value + 1); }}>{translate("Vincular receta a esta cita")}</button>}
          </li>)}</ul>
          <PatientPages page={history.data.page} size={history.data.page_size} total={history.data.total} onPage={setPage} />
        </>}
      </section>
      {appointment && <PrescriptionAttachment focusRequest={prescriptionFocus} key={appointment.id} professionalId={professionalId} appointment={appointment} onBusy={setBusy} onSaved={() => { recipes.retry(); health.retry(); }} onCancel={() => { setAppointment(null); selectionButton.current?.focus(); }} />}
      <section><h3>{translate("Recetas")}</h3><p>{translate("Solo puedes adjuntar una receta después de finalizar la cita con el paciente.")}</p><Feedback {...recipes} />{recipes.data && <>{recipes.data.prescriptions.length === 0 && <p>{translate("No hay recetas para este paciente.")}</p>}<ul className="record-list">{recipes.data.prescriptions.map(item => <li key={item.id}><strong>{translate("Receta adjuntada el")} {appointmentDate(item.created_at)}</strong><p>{item.notas || translate("Sin notas adicionales")}</p><PrescriptionDownloadButton professionalId={professionalId} appointmentId={item.appointment_id} /></li>)}</ul><PatientPages page={recipes.data.page} size={recipes.data.page_size} total={recipes.data.total} onPage={setRecipePage} /></>}</section>
      <section><h3>{translate("Resumen de salud compartido")}</h3><Feedback {...health} />{health.data && <>
        <SharedHealthData data={health.data} />
        {(health.data.sharing_scope === 'full' || !!health.data.health_documents?.length) &&
          <SharedDocuments documents={health.data.health_documents ?? []} patientId={patient.id} professionalId={professionalId} />}
      </>}</section>
    </div>
  </Modal>;
}
