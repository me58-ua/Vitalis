import { translate } from '../i18n/language';
export const familyConditionNames: () => Record<string, string> = () => ({
  diabetes: 'Diabetes', cancer: 'Cáncer', cardiovascular: translate("Enfermedad cardiovascular"),
  hypertension: translate("Hipertensión"), high_cholesterol: translate("Colesterol alto"), stroke: 'Ictus',
  osteoporosis: 'Osteoporosis', huntington: 'Huntington', cystic_fibrosis: translate("Fibrosis quística"),
  sickle_cell_disease: translate("Enfermedad de células falciformes"),
  familial_hypercholesterolemia: translate("Hipercolesterolemia familiar"), otro: translate("Otra enfermedad"),
});
