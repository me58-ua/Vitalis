import { translate, appLocale } from '../../i18n/language';
import { useCallback, useState, type FormEvent } from 'react';
import { getAudits } from '../../api/admin';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import { auditAccountId, useAuditAccountNames } from '../../hooks/useAuditAccountNames';
import type { AuditQuery } from '../../types/api';
import { DateTimeField } from '../../components/DateTimeField';
import { dateFormat, timeFormat } from '../../utils/dateTime';

const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const roles = () => ({ admin: translate("Administrador"), patient: translate("Paciente"), professional: translate("Profesional") });
const actions = () => ({ lectura: translate("Lectura"), creacion: translate("Creación"), modificacion: translate("Modificación"), eliminacion: translate("Eliminación") });
const entities: () => Record<string, string> = () => ({
  user: translate("Cuenta de usuario"), user_role: translate("Rol o acceso de la cuenta"), patient_profile: translate("Perfil de paciente"),
  professional_profile: translate("Perfil profesional"), appointment: translate("Cita"), clinical_note: translate("Nota clínica"),
  prescription: translate("Receta"), health_document: translate("Documento de salud"), risk_assessment: translate("Evaluación de riesgos"),
  habit_log: translate("Registro de hábitos"), alcohol_log: translate("Registro de consumo de alcohol"), family_history_entry: translate("Antecedente familiar"),
  appointment_professional_no_show: translate("Videoconsulta · Profesional no presentado"),
});
function date(value: string, format: Pick<Intl.DateTimeFormat, 'format'>) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? translate("No disponible") : format.format(parsed);
}
function parseRole(value: string): AuditQuery['actor_role'] {
  return value === 'admin' || value === 'patient' || value === 'professional' ? value : undefined;
}
function parseAction(value: string): AuditQuery['accion'] {
  return value === 'lectura' || value === 'creacion' || value === 'modificacion' || value === 'eliminacion' ? value : undefined;
}

export function AdminAuditPage() {
  const [query, setQuery] = useState<AuditQuery>({ page: 1, page_size: 20 });
  const [validation, setValidation] = useState('');
  const load = useCallback((signal: AbortSignal) => getAudits(query, signal), [query]);
  const state = useAdminQuery(load);
  const names = useAuditAccountNames(state.data?.items);
  function accountName(id: string) {
    if (names.loading) return translate("Cargando nombre…");
    const account = names.data?.[id];
    return account?.name ?? (account?.unavailable ? translate("Cuenta no disponible") : translate("Nombre no disponible"));
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? '').trim();
    const from = text('from_date') ? new Date(text('from_date')) : null;
    const to = text('to_date') ? new Date(text('to_date')) : null;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
      setValidation(translate("Revisa el intervalo: la fecha inicial debe ser anterior o igual a la final.")); return;
    }
    setValidation('');
    setQuery({ page: 1, page_size: 20, actor_role: parseRole(text('actor_role')), accion: parseAction(text('accion')),
      actor_id: text('actor_id') || undefined,
      entidad: text('entidad') || undefined, entidad_id: text('entidad_id') || undefined,
      from_date: from?.toISOString(), to_date: to?.toISOString() });
  }
  const data = state.data;
  return <main id="contenido" className="admin-main">
    <div className="admin-page-heading"><div><p className="admin-eyebrow">{translate("CONSULTA DE REGISTROS")}</p><h1>{translate("Auditoría y logs")}</h1></div><button className="button secondary" disabled={state.loading} onClick={state.retry}>{translate("Actualizar")}</button></div>
    <p className="admin-intro">{translate("Consulta las acciones registradas. Las auditorías son de solo lectura.")}</p>
    <section className="admin-card" aria-labelledby="audit-filters-title"><h2 id="audit-filters-title">{translate("Filtrar auditorías")}</h2>
      <form className="admin-audit-filters" onSubmit={apply} onReset={() => { setValidation(''); setQuery({ page: 1, page_size: 20 }); }}>
        <label>{translate("Rol de quien realizó la acción")}<select name="actor_role"><option value="">{translate("Todos")}</option>{Object.entries(roles()).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>{translate("Acción")}<select name="accion"><option value="">{translate("Todas")}</option>{Object.entries(actions()).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>{translate("Tipo de recurso afectado")}<input name="entidad" maxLength={80} placeholder={translate("Ej.: user, user_role, appointment")} /></label>
        <label>{translate("ID de quien realizó la acción")}<input name="actor_id" pattern={uuidPattern} title={translate("Introduce un UUID válido")} /></label>
        <label>{translate("ID de la cuenta o recurso afectado")}<input name="entidad_id" pattern={uuidPattern} title={translate("Introduce un UUID válido")} /></label>
        <label>{translate("Desde")}<DateTimeField name="from_date" type="datetime-local" step={1} /></label>
        <label>{translate("Hasta")}<DateTimeField name="to_date" type="datetime-local" step={1} /></label>
        <p className="field-help full">{translate("Las fechas del filtro usan la zona horaria de tu navegador (")}{Intl.DateTimeFormat().resolvedOptions().timeZone}{translate("). Los registros se muestran en Europe/Madrid. Entidad e identificadores se comparan por coincidencia exacta.")}</p>
        <div className="admin-filter-actions full"><button className="button primary" type="submit" disabled={state.loading}>{translate("Aplicar filtros")}</button><button className="button secondary" type="reset" disabled={state.loading}>{translate("Limpiar filtros")}</button></div>
      </form>
      {validation && <p className="error-state" role="alert">{validation}</p>}
    </section>
    <section className="admin-card admin-audit-results" aria-labelledby="audit-results-title" aria-busy={state.loading}>
      <h2 id="audit-results-title">{translate("Registros de auditoría")}</h2>
      {state.loading && <p role="status">{translate("Cargando auditorías…")}</p>}
      {state.error && <div className="error-state" role="alert"><p>{state.error}</p><button className="text-button" onClick={state.retry}>{translate("Reintentar")}</button></div>}
      {data && <>
        <p role="status">{data.total.toLocaleString(appLocale())} {translate("registros encontrados.")}</p>
        {names.failed && <div className="error-state audit-names-error" role="alert">{translate("No se pudieron cargar algunos nombres. Los identificadores del registro se conservan.")} <button className="text-button" onClick={names.retry}>{translate("Reintentar nombres")}</button></div>}
        {data.items.length === 0 ? <p>{translate("No se han encontrado auditorías con estos filtros.")}</p> : <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={translate("Tabla de auditorías; desplaza horizontalmente para ver todas las columnas")}><table className="admin-audit-table"><caption>{translate("Acciones registradas · fecha y hora en Europe/Madrid. Los nombres corresponden a las cuentas actuales.")}</caption><thead><tr><th scope="col">{translate("Fecha")}</th><th scope="col">{translate("Hora")}</th><th scope="col">{translate("Realizado por")}</th><th scope="col">{translate("Acción")}</th><th scope="col">{translate("Cuenta o recurso afectado")}</th><th scope="col">{translate("ID de auditoría")}</th></tr></thead><tbody>
          {data.items.map((item) => {
            const target = auditAccountId(item);
            return <tr key={item.id}><td><time dateTime={item.fecha_hora}>{date(item.fecha_hora, dateFormat)}</time></td><td><time dateTime={item.fecha_hora}>{date(item.fecha_hora, timeFormat)}</time></td>
              <td>{item.actor_id ? <><strong>{accountName(item.actor_id)}</strong>{item.actor_role && <span className="audit-account-role">{roles()[item.actor_role]}</span>}<code>{item.actor_id}</code></> : <strong>{translate("Sistema")}</strong>}</td>
              <td>{actions()[item.accion]}</td><td>{target && <strong className="audit-target-name">{accountName(target)}</strong>}{entities()[item.entidad] ?? item.entidad}<code>{item.entidad_id ?? translate("Sin identificador de recurso")}</code>{!target && item.patient_id && <span className="audit-associated-account">{translate("Cuenta asociada:")} {accountName(item.patient_id)}</span>}</td><td><code>{item.id}</code></td></tr>;
          })}
        </tbody></table></div>}
        <nav className="pagination" aria-label={translate("Paginación de auditorías")}><button disabled={data.page <= 1} onClick={() => setQuery({ ...query, page: data.page - 1 })}>{translate("Anterior")}</button><span>{translate("Página")} {data.page} {translate("de")} {Math.max(1, Math.ceil(data.total / data.page_size))}</span><button disabled={data.page * data.page_size >= data.total} onClick={() => setQuery({ ...query, page: data.page + 1 })}>{translate("Siguiente")}</button></nav>
      </>}
    </section>
  </main>;
}
