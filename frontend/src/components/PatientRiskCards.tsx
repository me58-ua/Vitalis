import { translate, appLocale } from '../i18n/language';
import type { PatientRiskItem } from '../types/api';

export const riskNames: () => Record<string, string> = () => ({
  bmi: translate("Índice de masa corporal"), audit_c: translate("Consumo de alcohol"), tobacco: translate("Tabaco"), sedentary: translate("Sedentarismo"), sleep: translate("Sueño"),
  family_diabetes: translate("Antecedentes de diabetes"), family_cancer: translate("Antecedentes de cáncer"), family_cardiovascular: translate("Antecedentes cardiovasculares"),
  family_huntington: translate("Antecedentes de Huntington"), family_other: translate("Otros antecedentes familiares"),
  family_hypertension: translate("Antecedentes de hipertensión"), family_high_cholesterol: translate("Antecedentes de colesterol alto"),
  family_stroke: translate("Antecedentes de ictus"), family_osteoporosis: translate("Antecedentes de osteoporosis"),
  family_cystic_fibrosis: translate("Antecedentes de fibrosis quística"), family_sickle_cell_disease: translate("Antecedentes de enfermedad de células falciformes"),
  family_familial_hypercholesterolemia: translate("Antecedentes de hipercolesterolemia familiar"),
});
const categories: () => Record<string, string> = () => ({
  underweight: translate("Bajo peso"), healthy: translate("Intervalo saludable"), overweight: translate("Sobrepeso"), obesity: translate("Obesidad"),
  positive_screen: translate("Cribado positivo"), lower_screen: translate("Por debajo del umbral de cribado"), none: translate("Sin consumo registrado"),
  low: translate("Consumo bajo"), moderate: translate("Consumo moderado"), high: translate("Consumo alto"), active: translate("Actividad suficiente"),
  low_activity: translate("Actividad baja"), very_low_activity: translate("Actividad muy baja"), inactive: translate("Sin actividad registrada"), family_history: translate("Antecedentes registrados"),
  short_sleep: translate("Sueño insuficiente"), meets_sleep_minimum: translate("Alcanza el umbral de 7 horas"),
});
export const trendNames: () => Record<string, string> = () => ({ improving: translate("Mejora"), worsening: translate("Empeoramiento"), stable: translate("Estable"), insufficient_history: translate("Historial insuficiente") });
export function riskCategory(category?: string | null) {
  return category ? categories()[category] ?? translate("Clasificación no disponible") : translate("Sin clasificación");
}
const missingNames: () => Record<string, string> = () => ({
  height_cm: 'altura', weight_kg: 'peso', birth_date: translate("fecha de nacimiento"), adult_age: translate("edad adulta"), valid_measurements: translate("medidas válidas"),
  frequency: translate("frecuencia de consumo"), quantity: translate("cantidad consumida"), binge: translate("consumo intensivo"), sex_at_birth: translate("sexo al nacer"), valid_scores: translate("respuestas válidas de AUDIT-C"),
  tobacco_logs: translate("registros recientes de tabaco"), three_exercise_logs: translate("al menos tres registros recientes de ejercicio"),
  usual_sleep_hours: translate("horas habituales de sueño"),
});
const riskUnits: () => Record<string, string> = () => ({ bmi: 'kg/m²', audit_c: translate("puntos AUDIT-C"), tobacco: translate("cigarrillos/día"), sedentary: 'min/semana', sleep: 'h/noche' });
export function riskValue(model: string, value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return translate("Valor no disponible");
  const unit = riskUnits()[model] ?? (value === 1 ? 'antecedente' : 'antecedentes');
  return `${new Intl.NumberFormat(appLocale(), { maximumFractionDigits: 2 }).format(value)} ${unit}`;
}
export function PatientRiskCards({ results, onHistory }: { results: PatientRiskItem[]; onHistory: (model: string) => void }) {
  const primary = ['bmi', 'audit_c', 'tobacco', 'sedentary'];
  const models = [...primary, ...results.map(item => item.model).filter(model => !primary.includes(model))];
  return <div className="patient-risk-grid">{[...new Set(models)].map(model => {
    const item = results.find(result => result.model === model);
    return <article className={`patient-risk-card ${item?.status === 'ok' ? `risk-${item.alert_level}` : ''}`} key={model}>
      <h3>{riskNames()[model] ?? translate("Evaluación adicional")}</h3>
      {!item ? <p>{translate("Evaluación no disponible.")}</p> : item.status === 'insufficient_data' ? <><p>{translate("Datos insuficientes")}</p>{model === 'bmi' && <p>{translate("No se puede calcular el BMI porque faltan datos.")}</p>}<p className="field-help">{translate("Falta información:")} {(item.missing ?? []).map(field => missingNames()[field] ?? translate("dato requerido por el servidor")).join(', ') || translate("completa tus datos de salud")}.</p></>
        : item.status === 'error' ? <p role="alert">{translate("No se ha podido completar esta evaluación.")}</p>
          : <><p className="patient-risk-value">{riskValue(model, item.metric_value)}</p><p>{riskCategory(item.category)}</p>
            <p className="patient-risk-explanation">{item.explanation}</p>
            {item.source.startsWith('https://') && <p><a href={item.source} target="_blank" rel="noreferrer">{translate("Consultar fuente de salud")}</a></p>}
            {model !== 'sleep' && <span className="patient-trend">{trendNames()[item.trend] ?? translate("Tendencia no disponible")}</span>}</>}
      <button className="text-button" onClick={() => onHistory(model)}>{translate("Ver historial")}</button>
      <p className="patient-disclaimer">{translate("Evaluación orientativa; no sustituye una consulta médica.")}</p>
    </article>;
  })}</div>;
}
