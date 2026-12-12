import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/errors';
import { getHealthProfile } from '../api/healthProfile';
import { getPatientRisks } from '../api/patient';
import { useAuth } from '../auth/AuthContext';
import { translate } from '../i18n/language';

export function PatientReportExport() {
  const { user } = useAuth();
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => request.current?.abort(), []);

  async function download() {
    if (!user || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const [health, { createPatientReportPdf }] = await Promise.all([
        getHealthProfile(controller.signal),
        import('../utils/patientReportPdf'),
      ]);
      if (controller.signal.aborted) return;
      const risks = await getPatientRisks(health.profile.id, controller.signal);
      if (!controller.signal.aborted) createPatientReportPdf(user.name, health, risks).save('vitalis-informe-salud.pdf');
    } catch (failure: unknown) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <div className="patient-report-export">
    <button className="button secondary" type="button" disabled={busy} onClick={() => { void download(); }}>
      {busy ? translate("Preparando PDF…") : translate("Descargar informe en PDF")}
    </button>
    {error && <p className="error-state" role="alert">{error}</p>}
  </div>;
}
