import { translate } from '../i18n/language';
export function PatientPages({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  return <nav className="patients-pagination" aria-label={translate("Paginación")}><button disabled={page <= 1} onClick={() => onPage(page - 1)}>{translate("Anterior")}</button><span>{translate("Página")} {page} {translate("de")} {Math.max(1, Math.ceil(total / size))}</span><button disabled={page * size >= total} onClick={() => onPage(page + 1)}>{translate("Siguiente")}</button></nav>;
}
