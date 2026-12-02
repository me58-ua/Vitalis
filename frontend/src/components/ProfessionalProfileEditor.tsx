import { translate } from '../i18n/language';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getProfessionalProfile, updateProfessionalProfile } from '../api/professional';
import { professionalError } from '../api/professionalErrors';
import { useAdminQuery } from '../hooks/useAdminQuery';

import type { ProfessionalProfile, ProfessionalProfileUpdate } from '../types/api';

export const profileFields = () => ({
  years_experience: translate("Años de experiencia"), languages: translate("Idiomas"),
  specialty: translate("Especialidad"), license_number: translate("Número de colegiación"), bio: translate("Presentación"), practice_address: translate("Dirección de consulta"),
  practice_phone: translate("Teléfono de consulta"), default_consultation_duration_minutes: translate("Duración de consulta (minutos)"),
  is_accepting_new_patients: translate("Acepta nuevos pacientes"), telehealth_enabled: translate("Ofrece teleconsultas"),
} as const);
export function profileValue(value: unknown) { return typeof value === 'boolean' ? value ? translate("Sí") : 'No' : value == null || value === '' ? translate("No indicado") : Array.isArray(value) ? value.join(', ') || translate("No indicado") : String(value); }

function ProfileForm({ profile, onBusy, onSaved }: { profile: ProfessionalProfile; onBusy: (busy: boolean) => void; onSaved: () => void }) {
  const values = { ...profile, ...(profile.change_status === 'pending' || profile.change_status === 'rejected' ? profile.pending_changes : {}) };
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (locked.current) return;
    const form = new FormData(event.currentTarget);
    const payload: ProfessionalProfileUpdate = {
      years_experience: form.get('years_experience') === '' ? null : Number(form.get('years_experience')),
      languages: String(form.get('languages') ?? '').split(',').map(value => value.trim()).filter(Boolean),
      specialty: String(form.get('specialty')).trim(), license_number: String(form.get('license_number')).trim(),
      bio: String(form.get('bio') ?? '').trim() || null, practice_address: String(form.get('practice_address') ?? '').trim() || null,
      practice_phone: String(form.get('practice_phone') ?? '').trim() || null,
      default_consultation_duration_minutes: Number(form.get('default_consultation_duration_minutes')),
      is_accepting_new_patients: form.has('is_accepting_new_patients'), telehealth_enabled: form.has('telehealth_enabled'),
    };
    locked.current = true; setBusy(true); onBusy(true); setError('');
    const abort = new AbortController(); controller.current = abort;
    try { await updateProfessionalProfile(payload, abort.signal); if (!abort.signal.aborted) onSaved(); }
    catch (error: unknown) { if (!abort.signal.aborted) setError(professionalError(error)); }
    finally { locked.current = false; if (!abort.signal.aborted) { setBusy(false); onBusy(false); } }
  }
  return <form className="form-grid" aria-busy={busy} onSubmit={event => { void submit(event); }}>
    <p className="field-help full">{translate("Los cambios requieren aprobación administrativa. Tu perfil vigente y tu acceso se mantienen hasta la decisión. Una nueva solicitud reemplaza la pendiente.")}</p>
    <fieldset className="form-grid full" disabled={busy}>
      <label>{translate("Especialidad *")}<input name="specialty" required maxLength={150} defaultValue={values.specialty ?? profile.specialty} /></label>
      <label>{translate("Número de colegiación *")}<input name="license_number" required maxLength={50} defaultValue={values.license_number ?? profile.license_number} /></label>
      <label>{translate("Años de experiencia")}<input name="years_experience" type="number" min={0} max={80} step={1} defaultValue={values.years_experience ?? ''} /></label>
      <label>{translate("Idiomas")}<input name="languages" maxLength={1219} defaultValue={(values.languages ?? []).join(', ')} aria-describedby="languages-help" /><small id="languages-help">{translate("Separados por comas, por ejemplo: Español, Inglés, Árabe. Máximo 20.")}</small></label>
      <label className="full">{translate("Presentación")}<textarea name="bio" maxLength={500} defaultValue={values.bio ?? ''} /></label>
      <label className="full">{translate("Dirección de consulta")}<input name="practice_address" maxLength={255} defaultValue={values.practice_address ?? ''} /></label>
      <label>{translate("Teléfono de consulta")}<input name="practice_phone" maxLength={50} defaultValue={values.practice_phone ?? ''} /></label>
      <label>{translate("Duración de consulta (minutos) *")}<input type="number" name="default_consultation_duration_minutes" required min={1} step={1} defaultValue={values.default_consultation_duration_minutes ?? profile.default_consultation_duration_minutes} /></label>
      <label className="checkbox full"><input type="checkbox" name="is_accepting_new_patients" defaultChecked={values.is_accepting_new_patients ?? profile.is_accepting_new_patients} />{translate("Acepta nuevos pacientes")}</label>
      <label className="checkbox full"><input type="checkbox" name="telehealth_enabled" defaultChecked={values.telehealth_enabled ?? profile.telehealth_enabled} />{translate("Ofrece teleconsultas")}</label>
      <button className="button primary full" type="submit">{busy ? translate("Enviando…") : translate("Enviar cambios a revisión")}</button>
    </fieldset>{error && <p className="error-state full" role="alert">{error}</p>}
  </form>;
}

export function ProfessionalProfileEditor() {
  const state = useAdminQuery(getProfessionalProfile, professionalError);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const profile = state.data;
  return <section aria-label={translate("Datos profesionales")} aria-busy={busy}>
    {state.loading && <p role="status">{translate("Cargando perfil…")}</p>}
    {state.error && <div className="error-state" role="alert"><p>{state.error}</p><button onClick={state.retry}>{translate("Reintentar")}</button></div>}
    {notice && <p className="success-state" role="status">{notice}</p>}
    {profile && <>
      <h3>{translate("Perfil vigente")}</h3><dl className="professional-profile">{Object.entries(profileFields()).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{profileValue(profile[key as keyof typeof profileFields])}</dd></div>)}<div><dt>{translate("Aprobación")}</dt><dd>{profile.approval_status === 'approved' ? translate("Aprobado") : profile.approval_status === 'rejected' ? translate("Rechazado") : translate("Pendiente")}</dd></div></dl>
      {profile.change_status === 'pending' && <p role="status">{translate("Cambios pendientes de revisión. El perfil vigente sigue publicado.")}</p>}
      {profile.change_status === 'approved' && <p role="status">{translate("La última solicitud fue aprobada.")}</p>}
      {profile.change_status === 'rejected' && <p className="error-state">{translate("Solicitud rechazada:")} {profile.change_rejection_reason}{translate(". Puedes corregirla y volver a enviarla.")}</p>}
      {profile.pending_changes && <><h3>{profile.change_status === 'rejected' ? translate("Últimos cambios rechazados") : translate("Cambios solicitados")}</h3><dl>{Object.entries(profile.pending_changes).map(([key, value]) => <div key={key}><dt>{profileFields()[key as keyof typeof profileFields]}</dt><dd>{profileValue(value)}</dd></div>)}</dl></>}
      {profile.approval_status === 'approved' && (!editing ? <button className="button primary" onClick={() => { setEditing(true); setNotice(''); }}>{translate("Editar perfil")}</button> : <><ProfileForm key={profile.change_request_id ?? profile.id} profile={profile} onBusy={setBusy} onSaved={() => { setEditing(false); setBusy(false); setNotice(translate("Solicitud enviada al administrador. Los cambios todavía no se han aplicado.")); state.retry(); }} /><button className="button secondary" disabled={busy} onClick={() => setEditing(false)}>{translate("Cancelar edición")}</button></>)}
    </>}
  </section>;
}
