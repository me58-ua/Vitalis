import { translate, appLocale } from '../i18n/language';
import type { MonthlyMetric } from '../types/api';

export function GrowthBadge({ metric, appointments = false }: { metric: MonthlyMetric | undefined; appointments?: boolean }) {
  if (!metric) return null;
  const percent = metric.change_percent;
  const direction = percent === null ? 'new' : percent > 0 ? 'up' : percent < 0 ? 'down' : 'flat';
  const label = percent === null ? translate("Sin base") : `${percent > 0 ? '+' : ''}${percent.toLocaleString(appLocale(), { maximumFractionDigits: 1 })} %`;
  const description = `${appointments ? translate("Citas programadas") : translate("Altas de usuarios")}: ${metric.current_month} ${translate("este mes frente a")} ${metric.previous_month} ${translate("el mes anterior completo.")}${percent === null ? translate("No se calcula porcentaje porque el mes anterior no tuvo registros.") : ''}`;
  return <span className={`admin-growth admin-growth-${direction}`} title={description} aria-label={`${label}. ${description}`}><span aria-hidden="true">{direction === 'up' || direction === 'new' ? '↗' : direction === 'down' ? '↘' : '→'}</span>{label}</span>;
}
