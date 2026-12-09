import axios from 'axios';
import { useRef, useState } from 'react';
import { api } from '../api/client';
import { errorMessage } from '../api/errors';
import { session } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { translate } from '../i18n/language';

export function AccountErasure({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) {
  const { user, busy: authBusy, completeAccountErasure } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);

  async function erase() {
    if (sending.current || authBusy || (user?.role !== 'patient' && user?.role !== 'professional')) return;
    sending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    const generation = session.generation();
    try {
      if (user.role === 'patient') await api.post('/privacy/erasure-request');
      else await api.delete('/professionals/me/account');
      if (generation === session.generation()) completeAccountErasure();
    } catch (failure: unknown) {
      setError(axios.isAxiosError<{ detail?: string }>(failure) && failure.response?.status === 409
        && failure.response.data?.detail === 'PRIVACY_REQUEST_ALREADY_PENDING'
        ? translate("Ya hay una solicitud de supresión pendiente para esta cuenta.")
        : errorMessage(failure));
    } finally {
      sending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return <section className="account-erasure" aria-labelledby="account-erasure-title" aria-busy={busy}>
    <h3 id="account-erasure-title">{translate("Eliminar cuenta")}</h3>
    <button ref={trigger} type="button" className="button danger" disabled={confirming || authBusy}
      onClick={() => setConfirming(true)}>{translate("Eliminar mi cuenta")}</button>
    {confirming && <>
      <p>{translate("Si confirmas, perderás el acceso a tu cuenta y se cerrarán todas tus sesiones. Algunos datos se conservarán temporalmente con acceso restringido antes de su destrucción, según la política de retención.")}</p>
      {error && <p className="error-state" role="alert">{error}</p>}
      <div className="account-erasure-actions">
        <button type="button" className="button secondary" autoFocus disabled={busy} onClick={() => {
          setConfirming(false);
          setError('');
          requestAnimationFrame(() => trigger.current?.focus());
        }}>{translate("Conservar mi cuenta")}</button>
        <button type="button" className="button danger" disabled={busy || authBusy} onClick={() => { void erase(); }}>
          {busy ? translate("Procesando…") : translate("Confirmar eliminación de mi cuenta")}
        </button>
      </div>
    </>}
  </section>;
}
