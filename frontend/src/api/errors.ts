import { translate } from '../i18n/language';
import axios from 'axios';

const registrationConflicts = () => (new Map([
  ['DUPLICATE_EMAIL', translate("Este correo electrónico ya está registrado.")],
  ['DUPLICATE_USERNAME', translate("Este nombre de usuario ya está registrado.")],
  ['DUPLICATE_DNI', translate("Este DNI / NIE ya está registrado.")],
  ['DUPLICATE_LICENSE_NUMBER', translate("Este número de colegiación ya está registrado.")],
]));

export const minimumAgeMessage = () => translate("No puedes crear una cuenta porque tienes menos de 16 años.");

export function registrationErrorMessage(error: unknown): string {
  if (axios.isAxiosError<{ detail?: unknown }>(error) && error.response?.status === 422) {
    const detail = error.response.data?.detail;
    if (Array.isArray(detail) && detail.some(issue => issue?.type === 'minimum_account_age')) return minimumAgeMessage();
  }
  if (axios.isAxiosError<{ detail?: unknown }>(error) && error.response?.status === 409) {
    const detail = error.response.data?.detail;
    const message = typeof detail === 'string' ? registrationConflicts().get(detail) : undefined;
    return message ?? translate("Hay un conflicto con los datos de registro. Revisa tus datos e inténtalo de nuevo.");
  }
  return errorMessage(error);
}

export function errorMessage(error: unknown): string {
  if (!axios.isAxiosError<unknown>(error)) return translate("No se pudo completar la solicitud. Inténtalo de nuevo.");
  if (!error.response) return translate("No se ha podido conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.");
  switch (error.response.status) {
    case 401: return translate("La sesión ha caducado o las credenciales no son válidas. Inicia sesión de nuevo.");
    case 403: return translate("Tu cuenta no tiene permiso para realizar esta acción.");
    case 404: return translate("No se ha encontrado el recurso solicitado.");
    case 409: return translate("El correo electrónico o el nombre de usuario ya está registrado.");
    case 422: return validationMessage(error.response.data);
    case 429: return translate("Se han realizado demasiadas solicitudes. Espera un momento antes de volver a intentarlo.");
    default: return translate("El servidor no ha podido completar la solicitud. Inténtalo de nuevo.");
  }
}

const fields: () => Record<string, string> = () => ({
  from_date: translate("fecha inicial"), to_date: translate("fecha final"), actor_id: translate("identificador del actor"), patient_id: translate("identificador del paciente"), professional_id: 'profesional', start_time: 'inicio', end_time: 'fin', entidad: 'entidad', entidad_id: translate("identificador de entidad"), accion: translate("acción"), actor_role: translate("rol del actor"),
  name: 'nombre', dni: 'DNI/NIE', username: translate("nombre de usuario"), email: translate("correo electrónico"),
  password: translate("contraseña"), tel: translate("teléfono"), birth_date: translate("fecha de nacimiento"), role: 'tipo de cuenta',
  specialty: 'especialidad', bio: translate("presentación"), practice_address: translate("dirección de consulta"),
  practice_phone: translate("teléfono de consulta"), license_number: translate("número de colegiación"),
  default_consultation_duration_minutes: translate("duración de consulta"), terms_accepted: translate("aceptación de condiciones"),
});

function validationMessage(data: unknown): string {
  const base = translate("Revisa los campos del formulario.");
  if (typeof data !== 'object' || data === null || !('detail' in data) || !Array.isArray(data.detail)) return base;
  const labels = data.detail.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null || !('loc' in item) || !Array.isArray(item.loc)) return [];
    const field: unknown = item.loc.at(-1);
    return typeof field === 'string' && fields()[field] ? [fields()[field]] : [];
  });
  return labels.length ? `${translate("Revisa estos campos:")} ${[...new Set(labels)].join(', ')}.` : base;
}
