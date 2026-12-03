import type { Language } from './language';

const englishQuestions: Record<string, string> = {
  ai_processing_consent: 'Do you agree to let Vitalis use AI to organise your health information?',
  allergies: 'Do you have any allergies? Tell us what you are allergic to and how severe the reaction is, or say “none”.',
  chronic_conditions: 'Have you been diagnosed with any chronic conditions? Tell us which ones, or say “none”.',
  medication: 'Do you currently take any medicines, vitamins, or supplements? Tell us what you take and, if you know, how much and how often. If you take none, you can say “none”.',
  height: 'What is your height in centimetres?',
  weight: 'What is your weight in kilograms?',
  auditc_frequency: 'How often do you drink alcohol?',
  auditc_quantity: 'How many alcoholic drinks do you have on a typical day when you drink?',
  auditc_binge: 'How often do you have six or more alcoholic drinks on one occasion?',
  tobacco: 'How many cigarettes do you smoke a day?',
  exercise: 'How many minutes do you exercise each week?',
  sleep: 'How many hours do you usually sleep each night?',
  diet: 'How many portions of fruit and vegetables do you eat each day?',
  family_history: 'What medical conditions run in your family? Tell us which relative had the condition, what it was, and the age at diagnosis if you know it. You can include diabetes, cancer, high blood pressure, high cholesterol, or stroke, even if they are not confirmed hereditary conditions. You can also say “none” or “I don’t know”.',
};

const englishOptions: Record<string, string> = {
  Nunca: 'Never',
  'Una o menos veces al mes / Mensualmente o menos': 'Monthly or less',
  'De 2 a 4 veces al mes': '2 to 4 times a month',
  'De 2 a 3 veces a la semana': '2 to 3 times a week',
  '4 o más veces a la semana': '4 or more times a week',
  '1 o 2': '1 or 2',
  '3 o 4': '3 or 4',
  '5 o 6': '5 or 6',
  'De 7 a 9': '7 to 9',
  '10 o más': '10 or more',
  'Menos de 1 vez al mes': 'Less than once a month',
  Mensualmente: 'Monthly',
  Semanalmente: 'Weekly',
  'A diario o casi a diario': 'Daily or almost daily',
};

const englishShortAnswers: Record<string, string> = {
  ninguno: 'None',
  ninguna: 'None',
  'no sé': 'I don’t know',
};

export function onboardingQuestion(id: string, original: string, language: Language) {
  return language === 'en' ? englishQuestions[id] ?? original : original;
}

export function onboardingOption(option: string, language: Language) {
  return language === 'en' ? englishOptions[option] ?? englishShortAnswers[option.toLowerCase()] ?? option : option;
}

const denialQuestions = new Set(['allergies', 'chronic_conditions', 'medication', 'family_history']);

export function onboardingAnswer(answer: string, id: string, options: string[] | null | undefined, language: Language) {
  if (language === 'es') return answer;
  const option = options?.find(item => englishOptions[item] === answer);
  if (option) return option;
  if (denialQuestions.has(id) && /^(none|no|i (do not|don['’]t) take any)[.!]?$/i.test(answer)) return 'ninguno';
  if (/^(i (do not|don['’]t) know|unsure|not sure)[.!]?$/i.test(answer)) return 'no sé';
  return answer;
}

const summaryLabels: Array<[RegExp, string]> = [
  [/^Sin alergias conocidas\.$/, 'No known allergies.'],
  [/^Sin enfermedades crónicas diagnosticadas\.$/, 'No diagnosed chronic conditions.'],
  [/^No tomas medicamentos actualmente\.$/, 'You do not currently take any medication.'],
  [/^Sin antecedentes familiares conocidos\.$/, 'No known family medical history.'],
  [/^No (has indicado un dato nuevo|lo sé)\..*$/, 'No new information was recorded. Existing information is kept.'],
  [/^Este resumen sustituirá.*$/, 'This summary replaces the previous information in this section. Include everything you want to keep.'],
  [/^Altura: /, 'Height: '], [/^Peso: /, 'Weight: '], [/^Tabaco: /, 'Smoking: '],
  [/^Sueño: /, 'Sleep: '], [/^Ejercicio: /, 'Exercise: '], [/^Fruta y verdura: /, 'Fruit and vegetables: '],
  [/^Alergia: /, 'Allergy: '], [/\. Gravedad: /, '. Severity: '],
  [/^Medicamento: /, 'Medication: '], [/\. Dosis: /, '. Dose: '], [/\. Frecuencia: /, '. Frequency: '],
  [/^Enfermedad: /, 'Condition: '], [/\. Fecha de diagnóstico: /, '. Diagnosis date: '],
  [/\. Estado: /, '. Status: '],
  [/^Familiar: /, 'Relative: '], [/\. Enfermedad: /, '. Condition: '],
  [/\. Edad al diagnóstico: /, '. Age at diagnosis: '], [/\. Notas: /, '. Notes: '],
  [/cigarrillos\/dia/, 'cigarettes/day'], [/horas\/noche/, 'hours/night'],
  [/raciones_fruta_verdura\/dia/, 'portions/day'],
  [/^Exercise: entre (.+) y (.+) minutos por semana\. Confirma si podemos registrar (.+) minutos por semana como estimación\.$/, 'Exercise: $1 to $2 minutes per week. Confirm whether we can record $3 minutes per week as an estimate.'],
  [/^Fruit and vegetables: aproximadamente (.+) raciones al día\. Confirma si esta cantidad refleja tu consumo habitual\.$/, 'Fruit and vegetables: about $1 portions a day. Confirm whether this reflects your usual intake.'],
];

export function onboardingSummary(line: string, id: string, language: Language) {
  if (language === 'es') return line;
  if (id.startsWith('auditc_')) {
    const option = Object.keys(englishOptions).find(item => line.endsWith(` ${item}.`));
    if (option && englishQuestions[id]) return `${englishQuestions[id]} ${englishOptions[option]}.`;
  }
  return summaryLabels.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line)
    .replace(/(Status: )(inactiv[oa]|activ[oa])\./, (_, label: string, status: string) => `${label}${status.startsWith('in') ? 'Inactive' : 'Active'}.`)
    .replace(/(Severity: )(leve|moderada|grave|mortal)\./, (_, label: string, severity: string) => `${label}${({ leve: 'Mild', moderada: 'Moderate', grave: 'Severe', mortal: 'Life-threatening' } as Record<string, string>)[severity]}.`)
    .replace(/(Dose: |Frequency: |Diagnosis date: )no indicada\./gi, '$1Not specified.')
    .replace(/(Age at diagnosis: )desconocida\./gi, '$1Unknown.')
    .replace(/(Age at diagnosis: )(\d+) años?\./, '$1$2 years.')
    .replace(/(Dose: \d+\s*mg) por comprimido\./i, '$1 per tablet.')
    .replace(/(Frequency: )(algunas veces|de vez en cuando|ocasionalmente)\./i, '$1Occasionally.');
}
