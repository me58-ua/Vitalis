import { translate } from '../../i18n/language';
import { useLanguage } from '../../i18n/language';
import { onboardingAnswer, onboardingOption, onboardingQuestion, onboardingSummary } from '../../i18n/onboarding';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { PatientDashboardLayout } from '../../layouts/PatientDashboardLayout';
import { answerOnboarding, confirmOnboarding, getOnboarding, giveOnboardingConsent, skipOnboardingQuestion, onboardingError, type OnboardingReview, type OnboardingState } from '../../api/onboarding';
import logo from '../../assets/vitalis-logo.png';
import '../../styles/patient-onboarding.css';

const modules = () => ([
  { title: translate("Alergias"), description: translate("Sustancias y gravedad"), ids: ['allergies'] },
  { title: translate("Condiciones crónicas"), description: translate("Diagnósticos previos"), ids: ['chronic_conditions'] },
  { title: translate("Medicación actual"), description: translate("Medicamentos, dosis y frecuencia"), ids: ['medication'] },
  { title: translate("Datos físicos"), description: translate("Altura y peso"), ids: ['height', 'weight'] },
  { title: translate("Hábitos de vida"), description: translate("Alcohol, tabaco, ejercicio, sueño y dieta"), ids: ['auditc_frequency', 'auditc_quantity', 'auditc_binge', 'tobacco', 'exercise', 'sleep', 'diet'] },
  { title: translate("Antecedentes familiares"), description: translate("Parentesco y enfermedades"), ids: ['family_history'] },
]);

function Assistant({ children }: { children: React.ReactNode }) {
  return <div className="onboarding-message assistant"><img className="onboarding-avatar" src={logo} alt="" /><div><span className="onboarding-speaker">{translate("Asistente de salud vitaLis")}</span><div className="onboarding-bubble">{children}</div></div></div>;
}
function AnswerReview({ review }: { review: OnboardingReview }) {
  const language = useLanguage();
  return <><Assistant><p>{onboardingQuestion(review.question_id, review.question, language)}</p></Assistant><div className="onboarding-message patient"><div><span className="onboarding-speaker">{translate("Tú")}</span><div className="onboarding-bubble"><p>{onboardingOption(review.answer, language)}</p></div></div></div><Assistant><strong>{translate("Datos confirmados ✓")}</strong><ul>{review.summary.map((line, i) => <li key={i}>{onboardingSummary(line, review.question_id, language)}</li>)}</ul></Assistant></>;
}

export function PatientOnboardingPage() {
  const { user } = useAuth();
  return user ? <OnboardingChat key={user.id} /> : null;
}

function OnboardingChat() {
  const language = useLanguage();
  const navigate = useNavigate();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const flight = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    getOnboarding(abort.signal).then(data => { if (!abort.signal.aborted) setState(data); }).catch(failure => { if (!abort.signal.aborted) setError(onboardingError(failure)); });
    return () => { abort.abort(); flight.current?.abort(); };
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [state, busy]);
  useEffect(() => { if (state?.stage === 'question' && !busy) input.current?.focus({ preventScroll: true }); }, [state?.stage, state?.question?.id, busy]);

  async function act(operation: (signal: AbortSignal) => Promise<OnboardingState>, clear = false) {
    if (flight.current) return;
    const abort = new AbortController(); flight.current = abort; setBusy(true); setError('');
    try {
      const next = await operation(abort.signal);
      if (!abort.signal.aborted) { setState(next); if (clear) setMessage(''); }
    } catch (failure: unknown) { if (!abort.signal.aborted) setError(onboardingError(failure)); }
    finally { if (!abort.signal.aborted) { flight.current = null; setBusy(false); } }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (state?.stage === 'question' && state.question && message.trim()) {
      const { id, options } = state.question;
      const answer = onboardingAnswer(message.trim(), id, options, language);
      void act(signal => answerOnboarding(id, answer, signal), true);
    }
  }
  const completed = state?.stage === 'completed';
  const consented = state && !['consent', 'declined'].includes(state.stage);
  const confirmedIds = new Set(state?.confirmed_answers?.map(item => item.question_id));
  const skippedIds = new Set([...(state?.skipped_questions ?? []), ...(state?.auto_skipped_questions ?? [])]);
  const progress = state ? Math.round(state.completed_questions / state.total_questions * 100) : 0;
  if (completed) return <Navigate to="/patientPanel/onboarding/listo" replace />;
  return <PatientDashboardLayout onProfile={() => navigate('/patientPanel')}><main id="contenido" className="onboarding-main">
    <header className="onboarding-heading"><div><span className="onboarding-eyebrow">{translate("TU PERFIL DE SALUD, PASO A PASO")}</span><h1>{translate("Completa tu perfil de salud")}</h1><p>{translate("Cuéntanos sobre tu salud y confirma cada respuesta antes de guardarla.")}</p></div><Link className="button secondary" to="/patientPanel">{translate("Guardar y pausar")}</Link></header>
    <ol className="onboarding-steps" aria-label={translate("Progreso del registro")}><li aria-current={!consented ? 'step' : undefined} className={consented ? 'done' : 'current'}><span>{consented ? '✓' : '1'}</span><div><small>{translate("Paso 1")}</small><strong>{translate("Tu consentimiento")}</strong></div></li><li aria-current={consented && !completed ? 'step' : undefined} className={completed ? 'done' : consented ? 'current' : ''}><span>{completed ? '✓' : '2'}</span><div><small>{translate("Paso 2")}</small><strong>{translate("Responde y confirma")}</strong></div></li><li aria-current={completed ? 'step' : undefined} className={completed ? 'done' : ''}><span>{completed ? '✓' : '3'}</span><div><small>{translate("Paso 3")}</small><strong>{translate("Perfil completado")}</strong></div></li></ol>
    <div className="onboarding-columns"><section className="onboarding-chat" aria-label={translate("Conversación de registro de salud")}><p className="onboarding-notice">{translate("Este asistente ayuda a completar tu perfil y no sustituye la valoración de un profesional sanitario.")}</p>
      <div className="onboarding-stream" role="log" aria-label={translate("Preguntas, respuestas y confirmaciones")} aria-live="polite" aria-relevant="additions text">
        {!state && !error && <p role="status">{translate("Cargando tu conversación…")}</p>}
        {state?.stage === 'consent' && <Assistant><h2>{translate("Antes de empezar")}</h2><p>{translate("Para organizar tus respuestas y evaluar riesgos de salud, necesitamos tu consentimiento para procesar tus datos de salud mediante inteligencia artificial de Gemini (Google).")}</p><p>{translate("Es voluntario. Puedes retirar el consentimiento desde tu perfil. Compartir datos con profesionales es un permiso separado.")}</p><p><strong>{translate("¿Aceptas este procesamiento de tus datos?")}</strong></p><div className="onboarding-actions"><button className="button primary" disabled={busy} onClick={() => { void act(signal => giveOnboardingConsent(true, signal)); }}>{translate("Sí, acepto")}</button><button className="button secondary" disabled={busy} onClick={() => { void act(signal => giveOnboardingConsent(false, signal)); }}>{translate("No, no acepto")}</button></div></Assistant>}
        {state?.stage === 'declined' && <Assistant><h2>{translate("Tu decisión está guardada")}</h2><p>{language === 'en' ? 'You can return at any time and give consent to complete the health questions and receive a risk assessment.' : state.message}</p><div className="onboarding-actions"><Link className="button primary" to="/patientPanel">{translate("Volver a mi panel")}</Link><button className="button secondary" disabled={busy} onClick={() => { void act(signal => giveOnboardingConsent(true, signal)); }}>{translate("Dar mi consentimiento")}</button></div></Assistant>}
        {consented && <><Assistant><p>{translate("¡Hola! Vamos a completar tu perfil pregunta a pregunta.")}</p><p><strong>{translate("Intenta responder a cada pregunta en un solo mensaje, no en varios.")}</strong> {translate("Después te mostraré un resumen para que lo confirmes con OK o lo corrijas. Solo entonces pasaremos a la siguiente pregunta.")}</p><p>{translate("Si no conoces un dato, puedes responder «no sé».")}</p></Assistant>
          <Assistant><p>{state.is_update ? translate("Actualiza solo los apartados que hayan cambiado.") : translate("Puedes omitir cualquier pregunta.")} {translate("El botón «Omitir, sin cambios» conserva exactamente los datos anteriores; si estaban vacíos, siguen vacíos.")}</p><p>{translate("Para actualizar alergias, condiciones, medicación o antecedentes familiares, incluye todos los datos que quieras conservar en ese apartado. Revisarás el resumen antes de sustituirlos.")}</p></Assistant>
          {(state.skipped_questions?.length ?? 0) > 0 && <p className="onboarding-working">{translate("Preguntas omitidas:")} {state.skipped_questions?.length}{translate(". Sus datos no se han modificado.")}</p>}
          {state.confirmed_answers?.map(review => <AnswerReview key={review.question_id} review={review} />)}
          {state.question && <Assistant><p>{onboardingQuestion(state.question.id, state.question.text, language)}</p>{state.stage === 'question' && (state.question.options?.length ?? 0) > 0 && <div className="onboarding-options">{state.question.options?.map(option => <button key={option} disabled={busy} onClick={() => setMessage(onboardingOption(option, language))} aria-pressed={message === onboardingOption(option, language)}>{onboardingOption(option, language)}</button>)}</div>}</Assistant>}
          {state.pending && <><div className="onboarding-message patient"><div><span className="onboarding-speaker">{translate("Tú")}</span><div className="onboarding-bubble"><p>{onboardingOption(state.pending.answer, language)}</p></div></div></div><Assistant><div className="onboarding-confirmation"><span className="onboarding-eyebrow">{translate("REVISA TU RESPUESTA")}</span><h2>{translate("¿Son correctos estos datos?")}</h2><ul>{state.pending.summary.map((line, index) => <li key={index}>{onboardingSummary(line, state.pending!.question_id, language)}</li>)}</ul><p>{translate("Estos datos aún no se han añadido a tu historial de salud.")}</p><div className="onboarding-actions"><button className="button primary" disabled={busy} onClick={() => { void act(signal => confirmOnboarding(state.pending!.draft_id, true, signal)); }}>{translate("OK, confirmar")}</button><button className="button secondary" disabled={busy} onClick={() => { const answer = onboardingOption(state.pending!.answer, language); void act(signal => confirmOnboarding(state.pending!.draft_id, false, signal)).then(() => setMessage(answer)); }}>{translate("Corregir respuesta")}</button></div></div></Assistant></>}
          {completed && <Assistant><h2>{translate("¡Tu perfil de salud está completado!")}</h2><p>{translate("Has revisado y confirmado todas las respuestas. Los datos que no conocías quedan pendientes. Puedes consultar tus evaluaciones en tu panel.")}</p><Link className="button primary" to="/patientPanel">{translate("Ir a mi panel")}</Link></Assistant>}
        </>}
        {busy && <p className="onboarding-working" role="status">{state?.stage === 'question' ? translate("Interpretando tu respuesta…") : translate("Guardando tu decisión…")}</p>}
        <div ref={end} />
      </div>
      {error && <div className="onboarding-error" role="alert"><p>{error}</p><button className="text-button" disabled={busy} onClick={() => { void act(getOnboarding); }}>{translate("Actualizar conversación")}</button></div>}
      {state?.stage === 'question' && <><div className="onboarding-skip"><button className="button secondary" type="button" disabled={busy} onClick={() => { if (state.question) void act(signal => skipOnboardingQuestion(state.question!.id, signal), true); }}>{translate("Omitir, sin cambios")}</button><small>{translate("Conserva el valor guardado. Si no hay datos, seguirá vacío.")}</small></div><form className="onboarding-composer" onSubmit={submit}><label htmlFor="onboarding-answer">{translate("Tu respuesta en un solo mensaje")}</label><div><textarea id="onboarding-answer" name="onboarding-answer" ref={input} rows={2} maxLength={4000} value={message} disabled={busy} onChange={event => setMessage(event.target.value)} placeholder={translate("Escribe tu respuesta aquí…")} required /><button className="button primary" type="submit" disabled={busy || !message.trim()}>{translate("Enviar")} <span aria-hidden="true">➤</span></button></div><small>{message.length}{translate("/4000 · Revisarás el resumen antes de confirmar.")}</small></form></>}
      <footer className="onboarding-chat-footer">{translate("Puedes pausar y volver a esta conversación. Las respuestas confirmadas y el resumen pendiente se conservan.")}</footer>
    </section><aside className="onboarding-side"><section className="onboarding-modules"><h2>{translate("Módulos del perfil")}</h2><p>{translate("Cada sección avanza cuando confirmas tus datos.")}</p><label htmlFor="onboarding-progress">{state?.completed_questions ?? 0} {translate("de")} {state?.total_questions ?? 13} {translate("preguntas revisadas")}</label><progress id="onboarding-progress" value={progress} max={100}>{progress}%</progress><ul>{modules().map(module => {
      const active = Boolean(consented && state?.question && module.ids.includes(state.question.id));
      const done = Boolean(consented && module.ids.every(id => confirmedIds.has(id) || skippedIds.has(id)));
      return <li key={module.title} className={active ? 'active' : done ? 'done' : ''}><span className="onboarding-module-icon" aria-hidden="true">{done ? '✓' : active ? '●' : '○'}</span><div><h3>{module.title}</h3><p>{module.description}</p><small>{done ? translate("Revisado") : active ? state?.stage === 'confirmation' ? translate("Pendiente de tu OK") : translate("En conversación") : translate("Pendiente")}</small></div></li>;
    })}</ul><p className="onboarding-save-note">{translate("Solo se guardan datos en tu historial después de tu OK.")}</p></section><section className="onboarding-privacy"><h2>{translate("Tú decides")}</h2><p>{translate("Revisa cada resumen y corrige cualquier dato antes de confirmarlo. Puedes continuar en otro momento.")}</p></section></aside></div>
  </main></PatientDashboardLayout>;
}
