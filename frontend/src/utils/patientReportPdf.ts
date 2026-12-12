import { jsPDF } from 'jspdf';
import type { getHealthProfile } from '../api/healthProfile';
import { riskCategory, riskNames, riskValue } from '../components/PatientRiskCards';
import { appLocale, localizedDateTime, translate } from '../i18n/language';
import type { PatientRiskSummary } from '../types/api';
import { localizedValue } from './dateTime';
import { familyConditionNames } from './familyHistory';

type HealthProfile = Awaited<ReturnType<typeof getHealthProfile>>;

export function createPatientReportPdf(name: string, health: HealthProfile, risks: PatientRiskSummary) {
  const pdf = new jsPDF({ format: 'a4', unit: 'mm', compress: true });
  const margin = 17;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - 2 * margin;
  const missing = translate("Sin registrar");
  const date = localizedDateTime({ dateStyle: 'medium' });
  const number = new Intl.NumberFormat(appLocale(), { maximumFractionDigits: 2 });
  let y = margin;

  function write(text: string, size = 10, bold = false, link?: string) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(link ? '#005c42' : bold ? '#003527' : '#212d27');
    const lineHeight = size * 0.45;
    for (const line of pdf.splitTextToSize(text.normalize('NFC'), contentWidth) as string[]) {
      if (y + lineHeight > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y, { baseline: 'top' });
      if (link) pdf.link(margin, y, pdf.getTextWidth(line), lineHeight, { url: link });
      y += lineHeight;
    }
    y += 1.5;
  }

  function heading(title: string, size = 13) {
    if (y + 22 > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
    y += 3;
    write(title, size, true);
  }

  function section(title: string, rows: string[], empty = missing) {
    heading(title);
    for (const row of rows.length ? rows : [empty]) write(row);
  }

  const measured = (value: number | null | undefined, unit: string) => value == null ? missing : `${number.format(value)} ${unit}`;
  const { profile } = health;
  const declaration = (key: string, absent: string) => health.declarations[key] === 'none' ? absent : missing;
  const names = familyConditionNames();
  const habitNames = {
    tabaco: translate("Tabaco"), ejercicio: translate("Actividad física"),
    sueno: translate("Sueño"), dieta: translate("Fruta y verdura"),
  };
  const recentHabits = [...health.habit_logs].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const latestAlcohol = health.alcohol_current ?? health.alcohol_logs[0];
  const frequencies = [translate("Nunca"), translate("Mensualmente o menos"), translate("De 2 a 4 veces al mes"), translate("De 2 a 3 veces a la semana"), translate("4 o más veces a la semana")];
  const quantities = [translate("1 o 2"), translate("3 o 4"), translate("5 o 6"), translate("De 7 a 9"), translate("10 o más")];
  const bingeFrequencies = [translate("Nunca"), translate("Menos de una vez al mes"), translate("Mensualmente"), translate("Semanalmente"), translate("A diario o casi a diario")];

  pdf.setProperties({ title: translate("Informe de salud y riesgos"), creator: 'vitaLis' });
  write('vitaLis', 11, true);
  write(translate("Informe de salud y riesgos"), 22, true);
  write(name);
  write(date.format(new Date()));
  heading(translate("Mi perfil de salud"), 17);
  section(translate("Biometría basal"), [
    `${translate("Fecha de nacimiento")}: ${profile.birth_date ? localizedValue(profile.birth_date, 'date') : missing}`,
    `${translate("Estatura")}: ${measured(profile.height_cm, 'cm')}`,
    `${translate("Peso corporal")}: ${measured(profile.weight_kg, 'kg')}`,
    `${translate("Grupo sanguíneo")}: ${profile.blood_type || missing}`,
  ]);
  section(translate("Alergias"), health.allergies.map(item => `${item.name} · ${item.severity}`),
    declaration('allergies', translate("Has indicado que no tienes alergias conocidas.")));
  section(translate("Tratamientos y medicación"), health.medications.map(item =>
    `${item.name} · ${item.dosage} · ${item.frequency} · ${item.active ? translate("Activo") : translate("Inactivo")}`),
  declaration('medication', translate("Has indicado que no tomas medicamentos actualmente.")));
  section(translate("Antecedentes y condiciones"), health.chronic_conditions.map(item =>
    [item.condition_name, item.active ? translate("Activa") : translate("Inactiva"),
      item.diagnosis_date && localizedValue(item.diagnosis_date, 'date')].filter(Boolean).join(' · ')),
  declaration('chronic_conditions', translate("Has indicado que no tienes enfermedades crónicas diagnosticadas.")));
  section(translate("Antecedentes médicos familiares"), health.family_history_entries.map(item =>
    [item.relative_detail || item.relationship, names[item.condition_category] ?? item.condition_category, item.detail,
      item.age_at_diagnosis == null ? null : `${translate("Edad al diagnóstico:")} ${item.age_at_diagnosis}`, item.notes].filter(Boolean).join(' · ')),
  declaration('family_history', translate("Has indicado que no tienes antecedentes familiares conocidos.")));
  const habits = Object.entries(habitNames).map(([kind, label]) => {
    const item = recentHabits.find(habit => habit.habit_type === kind);
    return `${label}: ${item ? `${measured(item.value, item.unit)} · ${localizedValue(item.date, 'date')}` : missing}`;
  });
  habits.push(`${translate("Consumo de alcohol")}: ${frequencies[latestAlcohol?.frequency ?? -1] ?? missing}`);
  if ((latestAlcohol?.frequency ?? 0) > 0) {
    habits.push(`${translate("Consumiciones por día:")} ${quantities[latestAlcohol?.quantity ?? -1] ?? missing}`);
    habits.push(`${translate("6 o más bebidas:")} ${bingeFrequencies[latestAlcohol?.binge ?? -1] ?? missing}`);
  }
  section(translate("Estilo de vida y hábitos"), habits);
  const followUps = health.appointment_follow_ups?.filter(item => item.shared_diagnosis || item.shared_notes) ?? [];
  if (followUps.length) {
    heading(translate("Notas y diagnósticos de citas previas"));
    for (const item of followUps) {
      write(`${item.professional_name} · ${localizedValue(item.start_time, 'date')}`, 10, true);
      if (item.shared_diagnosis) write(`${translate("Diagnóstico")}: ${item.shared_diagnosis}`);
      if (item.shared_notes) write(`${translate("Notas:")} ${item.shared_notes}`);
    }
  }

  heading(translate("Tus evaluaciones de salud"), 17);
  const calculated = risks.results.filter(item => item.status === 'ok');
  if (!calculated.length) write(risks.ai_consent_required
    ? translate("Necesitas activar el consentimiento de evaluación para consultar los riesgos.")
    : translate("Aún no hay evaluaciones de riesgo calculadas."));
  for (const item of calculated) {
    heading(riskNames()[item.model] ?? translate("Evaluación adicional"));
    write(`${riskValue(item.model, item.metric_value)} · ${riskCategory(item.category)}`, 11, true);
    if (item.explanation) write(item.explanation);
    write(`${translate("Fuente")}: ${item.source || translate("No disponible")}`, 10, false,
      item.source.startsWith('https://') ? item.source : undefined);
    if (item.disclaimer) write(item.disclaimer, 9);
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor('#405449');
    pdf.text(`${page} / ${pages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }
  return pdf;
}
