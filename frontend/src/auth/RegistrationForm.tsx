import { translate } from '../i18n/language';
import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { register } from '../api/auth';
import { minimumAgeMessage, registrationErrorMessage } from '../api/errors';
import { apiConfigured } from '../api/client';
import type { Registration } from '../types/api';
import { DateTimeField } from '../components/DateTimeField';

const madridDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
});

function isUnder14(birthDate: string): boolean {
  const [year, month, day] = madridDate.format(new Date()).split('-');
  return birthDate > `${Number(year) - 14}-${month}-${day}`;
}

export function RegistrationForm({ initialRole = 'patient', onStepChange }: {
  initialRole?: 'patient' | 'professional'; onStepChange: (step: 1 | 2) => void;
}) {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState<'patient' | 'professional'>(initialRole === 'professional' ? 'professional' : 'patient');
  const [step, setStep] = useState<1 | 2>(1);
  const professional = role === 'professional';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { onStepChange(step); heading.current?.focus(); }, [step, onStepChange]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    if (step === 1) {
      const data = new FormData(event.currentTarget);
      if (isUnder14(String(data.get('birth_date') ?? ''))) { setError(minimumAgeMessage()); return; }
      if (data.get('password') !== data.get('confirm_password')) { setError(translate("Las contraseñas no coinciden.")); return; }
      setError(''); setStep(2); return;
    }
    locked.current = true;
    setSubmitting(true); setError('');
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '');
    try {
      const payload: Registration = {
        role: professional ? 'professional' : 'patient',
        name: text('name'), dni: text('dni'), username: text('username'),
        email: text('email'), password: text('password'), tel: text('tel'),
        birth_date: text('birth_date'), gender: text('gender') || null,
        timezone: professional ? 'Europe/Madrid' : text('timezone'), terms_accepted: form.has('terms_accepted'),
        ...(professional ? {
          specialty: text('specialty'), bio: text('bio'), practice_address: text('practice_address'),
          practice_phone: text('practice_phone'), license_number: text('license_number'),
          default_consultation_duration_minutes: Number(text('duration')),
          telehealth_enabled: form.has('telehealth_enabled'),
          is_accepting_new_patients: form.has('is_accepting_new_patients'),
        } : {
          address: text('address') || null,
          weight_kg: text('weight_kg') === '' ? null : Number(text('weight_kg')),
          height_cm: text('height_cm') === '' ? null : Number(text('height_cm')),
        }),
      };
      await register(payload);
      navigate('/login', { replace: true, state: { registeredRole: role } });
    } catch (error: unknown) { setError(registrationErrorMessage(error)); }
    finally { locked.current = false; setSubmitting(false); }
  }

  return <section className="registration-form" aria-labelledby="register-title">
    <h1 id="register-title" ref={heading} tabIndex={-1}>{step === 1 ? translate("Crea tu cuenta") : translate("Completa tu perfil")}</h1>
        <p className="registration-step" role="status">{translate("Paso")} {step} {translate("de 2 ·")} {step === 1 ? translate("Cuenta y datos personales") : professional ? translate("Datos profesionales") : translate("Completa tu perfil de paciente")}</p>
        {(step === 1 || professional) && <p className="muted">{translate("Empieza a conocer mejor tu salud o acompaña a tus pacientes. Los campos con * son obligatorios.")}</p>}
        {!apiConfigured && <p className="error-state" role="alert">{translate("La conexión con el servidor no está configurada. Consulta la guía de instalación.")}</p>}
        <form onSubmit={(event) => { void submit(event); }} aria-busy={submitting}>
          <fieldset disabled={submitting || !apiConfigured} className="form-grid">
            <div className="form-grid full" hidden={step === 2}>
            <h3 className="full">{translate("1. Datos personales")}</h3>
                <label className="full">{translate("Nombre completo *")}<input name="name" autoComplete="name" required maxLength={150} /></label>
                <label>{translate("DNI / NIE *")}<input name="dni" required minLength={5} maxLength={20} /></label>
                <label>{translate("Nombre de usuario *")}<input name="username" autoComplete="username" required minLength={3} maxLength={50} /></label>
                <label>{translate("Fecha de nacimiento *")}<DateTimeField name="birth_date" type="date" autoComplete="bday" required /></label>
                <label>{translate("Género (opcional)")}
                  <select name="gender" defaultValue="">
                    <option value="">{translate("Selecciona una opción")}</option>
                    <option value="female">{translate("Mujer")}</option>
                    <option value="male">{translate("Hombre")}</option>
                    <option value="prefer_not_to_say">{translate("Prefiero no decir")}</option>
                  </select>
                </label>
                <h3 className="full">{translate("2. Contacto y acceso")}</h3>
                <label>{translate("Correo electrónico *")}<input name="email" type="email" autoComplete="email" required maxLength={320} /></label>
                <label>{translate("Teléfono *")}<input name="tel" type="tel" autoComplete="tel" required maxLength={32} /></label>
            <label>{translate("Contraseña *")}<input name="password" type="password" autoComplete="new-password"
              required minLength={8} maxLength={128} aria-describedby="password-help" /></label>
              <label>{translate("Confirmar contraseña *")}<input name="confirm_password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
              <p id="password-help" className="field-help full">{translate("Utiliza entre 8 y 128 caracteres.")}</p>
              <fieldset className="registration-roles full"><legend>{translate("Tipo de cuenta *")}</legend>
                <label><input type="radio" name="role" value="patient" checked={role === 'patient'} onChange={() => setRole('patient')} />{translate("Paciente")}<span>{translate("Para gestionar mi salud, hábitos y consultas.")}</span></label>
                <label><input type="radio" name="role" value="professional" checked={role === 'professional'} onChange={() => setRole('professional')} />{translate("Profesional")}<span>{translate("Para acompañar a mis pacientes.")}</span></label>
              </fieldset>
            </div>
            <fieldset className="form-grid full patient-registration" hidden={step !== 2 || professional} disabled={step !== 2 || professional}>
              <div className="full"><h3>{translate("Completa tu perfil")}</h3><p className="muted">{translate("Añade algunos detalles a tu perfil de paciente. Peso, altura y dirección son opcionales.")}</p></div>
              <p className="registration-step full">{translate("Rol seleccionado: Paciente")}</p>
              <label>{translate("Peso (kg)")}<input name="weight_kg" type="number" inputMode="decimal" min={25} max={400} step="any" /></label>
              <label>{translate("Altura (cm)")}<input name="height_cm" type="number" inputMode="decimal" min={100} max={250} step="any" /></label>
              <label className="full">{translate("Zona horaria")}<select name="timezone" defaultValue="Europe/Madrid" required><option value="Europe/Madrid">{translate("Europe/Madrid — España peninsular")}</option><option value="Atlantic/Canary">{translate("Atlantic/Canary — Islas Canarias")}</option><option value="UTC">UTC</option></select><span className="field-help">{translate("Se utiliza para mostrar las fechas y horas de tus citas.")}</span></label>
              <label className="full">{translate("Dirección de residencia (opcional)")}<input name="address" autoComplete="street-address" maxLength={255} placeholder={translate("Calle, número, ciudad, código postal")} /></label>
              <div className="registration-privacy full"><strong>{translate("Tu salud, mejor comprendida. Tus datos, protegidos.")}</strong><p>{translate("Conoce mejor tu salud e identifica posibles riesgos a partir de tu información y tus hábitos, con la tranquilidad de que tus datos se tratan de forma segura y confidencial.")}</p></div>
            </fieldset>
            <fieldset className="form-grid full" hidden={step !== 2 || !professional} disabled={step !== 2 || !professional}>
              <label>{translate("Especialidad *")}<input name="specialty" required maxLength={150} /></label>
              <label>{translate("Número de colegiación *")}<input name="license_number" required maxLength={50} /></label>
              <label className="full">{translate("Presentación profesional *")}<textarea name="bio" required maxLength={500} rows={3} /></label>
              <label className="full">{translate("Dirección de consulta *")}<input name="practice_address" required maxLength={255} /></label>
              <label>{translate("Teléfono de consulta *")}<input name="practice_phone" type="tel" required maxLength={50} /></label>
              <label>{translate("Duración de consulta (minutos) *")}<input name="duration" type="number" required min={1} step={1} defaultValue={30} /></label>
              <label className="checkbox full"><input name="telehealth_enabled" type="checkbox" />{translate("Ofrezco teleconsultas")}</label>
              <label className="checkbox full"><input name="is_accepting_new_patients" type="checkbox" />{translate("Acepto nuevos pacientes")}</label>
            </fieldset>
            { step === 2 && <label className="checkbox full"><input name="terms_accepted" type="checkbox" required />{translate("Acepto las condiciones de uso *")}</label>}
            { step === 2 && <button className="text-button full" type="button" onClick={() => { setStep(1); setError(''); }}>{translate("Volver a mis datos")}</button>}
            <button className="button primary full" type="submit">{submitting ? translate("Enviando…") : step === 1 ? translate("Siguiente") : translate("Crear cuenta")}</button>
          </fieldset>
          {error && <p className="error-state" role="alert">{error}</p>}
        </form>
        <div className="dialog-footer">{translate("¿Ya tienes cuenta?")} <Link to="/login">{translate("Inicia sesión")}</Link></div>
  </section>;
}
