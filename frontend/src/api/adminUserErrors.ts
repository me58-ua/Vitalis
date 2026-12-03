import { translate } from '../i18n/language';
import axios from 'axios';
import { apiConfigured } from './client';

export interface UserFormErrors { summary: string; fields: Record<string, string> }
export const userFieldLabels: () => Record<string, string> = () => ({
  name: 'Nombre completo', dni: translate("DNI / NIE"), username: translate("Nombre de usuario"), email: translate("Correo electrónico"),
  tel: translate("Teléfono"), password: translate("Contraseña"), birth_date: translate("Fecha de nacimiento"), gender: translate("Género"), role: 'Tipo de cuenta',
  address: translate("Dirección"), blood_type: translate("Grupo sanguíneo"), timezone: 'Zona horaria', sex_at_birth: translate("Sexo al nacer"),
  height_cm: translate("Altura"), weight_kg: translate("Peso"), specialty: translate("Especialidad"), license_number: translate("Número de colegiación"),
  bio: translate("Presentación profesional"), practice_address: translate("Dirección de consulta"), practice_phone: translate("Teléfono de consulta"),
  default_consultation_duration_minutes: translate("Duración de consulta"), professional_profile: translate("Perfil profesional"), patient_profile: translate("Perfil de paciente"),
  search: translate("Búsqueda"), page: translate("Página"), page_size: translate("Usuarios por página"), is_active: translate("Estado de la cuenta"),
});
const codes: () => Record<string, string> = () => ({
  PROFILE_CHANGE_STALE: translate("Esta solicitud ya fue revisada o reemplazada. Cierra la ventana y actualiza la lista antes de revisarla."),
  PROFILE_CHANGE_IDENTIFIER_CONFLICT: translate("El número de colegiación ya está en uso. La solicitud sigue pendiente; recházala indicando el motivo o pide su corrección."),
  PROFILE_CHANGE_REASON_REQUIRED: translate("Indica el motivo del rechazo."),
  DUPLICATE_EMAIL: translate("Este correo electrónico ya está registrado. Utiliza otro."),
  DUPLICATE_USERNAME: translate("Este nombre de usuario ya está registrado. Elige otro."),
  DUPLICATE_DNI: translate("Este DNI / NIE ya está registrado. Revisa si la cuenta ya existe."),
  DUPLICATE_LICENSE_NUMBER: translate("Este número de colegiación ya está registrado. Revisa el perfil profesional."),
  USER_IDENTIFIER_CONFLICT: translate("El DNI / NIE, correo, nombre de usuario o número de colegiación ya está registrado. Revisa esos campos."),
  PROFESSIONAL_PROFILE_REQUIRED: translate("Completa el perfil profesional: la especialidad y el número de colegiación son obligatorios."),
  PROFILE_ROLE_MISMATCH: translate("El perfil no corresponde al tipo de cuenta seleccionado. Revisa el tipo de cuenta."),
  PROFESSIONAL_APPROVAL_REQUIRED: translate("El profesional necesita aprobación antes de activar su cuenta. Abre su perfil y utiliza «Aprobar profesional»."),
  REQUIRED_FIELD_NULL: translate("Los datos obligatorios no pueden quedar vacíos. Revisa el formulario."),
  INVALID_TIMEZONE: translate("Selecciona una zona horaria válida, por ejemplo Europe/Madrid."),
  ROLE_REQUIRED: translate("Selecciona un tipo de cuenta válido: paciente, profesional o administrador."),
});
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }

export function adminUserError(error: unknown, action: 'load' | 'save' | 'delete' | 'approve' = 'load'): UserFormErrors {
  const fields: Record<string, string> = {};
  const result = (summary: string) => ({ summary, fields });
  if (!apiConfigured) return result(translate("No se ha configurado la conexión con el servidor. Configura VITE_API_BASE_URL y reinicia la aplicación."));
  if (!axios.isAxiosError<unknown>(error)) return result(translate("No se pudo completar la operación. Vuelve a intentarlo."));
  if (!error.response) return result(error.code === 'ECONNABORTED'
    ? translate("El servidor ha tardado demasiado en responder. Comprueba el resultado antes de volver a guardar.")
    : translate("No se ha podido conectar con el servidor. Comprueba tu conexión. Si estabas guardando, actualiza la lista antes de repetir la operación."));
  const status = error.response.status;
  const body = error.response.data;
  const detail: unknown = record(body) ? body.detail : undefined;
  if (status === 401) return result(translate("Tu sesión ha caducado o la cuenta está inactiva. Inicia sesión de nuevo para continuar."));
  if (status === 403) return result(translate("No tienes permiso para gestionar usuarios. Esta operación requiere una cuenta de administrador."));
  if (status === 404) return result(translate("La cuenta o el perfil ya no existe. Cierra esta ventana y actualiza la lista."));
  if (status === 409) {
    if (action === 'delete') return result(translate("No se puede eliminar esta cuenta porque tiene registros relacionados. Puedes desactivarla para impedir el acceso."));
    const message = typeof detail === 'string' ? codes()[detail] : undefined;
    if (typeof detail === 'string' && message) {
      const key = detail.replace('DUPLICATE_', '').toLowerCase();
      if (detail.startsWith('DUPLICATE_')) fields[key] = message;
      return result(message);
    }
    return result(codes().USER_IDENTIFIER_CONFLICT ?? translate("Hay datos de identificación duplicados. Revisa el formulario."));
  }
  if (status === 422 || status === 400) {
    if (typeof detail === 'string') return result(codes()[detail] || translate("Los datos no son válidos. Revisa los campos e inténtalo de nuevo."));
    if (Array.isArray(detail)) for (const item of detail) {
      if (!record(item)) continue;
      const location = Array.isArray(item.loc) ? item.loc : [];
      const key = location.at(-1);
      const message = typeof item.msg === 'string' ? item.msg : '';
      const code = Object.keys(codes()).find(code => message.includes(code));
      const label = typeof key === 'string' ? userFieldLabels()[key] : undefined;
      let translated = (code ? codes()[code] : undefined) ?? `${label || translate("Campo")}${translate(": el valor no es válido.")}`;
      const ctx = record(item.ctx) ? item.ctx : {};
      if (!code) switch (item.type) {
        case 'missing': translated = `${label || translate("Campo")}${translate(": este dato es obligatorio.")}`; break;
        case 'string_too_short': translated = `${label}${translate(": introduce al menos")} ${ctx.min_length} caracteres.`; break;
        case 'string_too_long': translated = `${label}${translate(": introduce como máximo")} ${ctx.max_length} caracteres.`; break;
        case 'greater_than_equal': translated = `${label}${translate(": el valor mínimo es")} ${ctx.ge}.`; break;
        case 'less_than_equal': translated = `${label}${translate(": el valor máximo es")} ${ctx.le}.`; break;
        case 'greater_than': translated = `${label}${translate(": introduce un valor mayor que")} ${ctx.gt}.`; break;
        case 'date_from_datetime_parsing': case 'date_parsing': translated = translate("Fecha de nacimiento: introduce una fecha válida."); break;
        case 'int_parsing': case 'int_from_float': translated = `${label}${translate(": introduce un número entero válido.")}`; break;
        case 'finite_number': case 'float_parsing': translated = `${label}${translate(": introduce un número válido.")}`; break;
        case 'enum': translated = translate("Selecciona un tipo de cuenta válido."); break;
        case 'value_error':
          if (key === 'username') translated = translate("Nombre de usuario: utiliza letras, números, guiones o guiones bajos.");
          else if (key === 'email') translated = translate("Correo electrónico: introduce una dirección válida.");
          else translated = `${label || translate("Campo")}${translate(": introduce un valor válido que no esté vacío.")}`;
      }
      if (typeof key === 'string' && key !== 'body') fields[key] = translated;
      else fields._form = translated;
    }
    return result(translate("No se ha guardado. Revisa los campos indicados e inténtalo de nuevo."));
  }
  if (status === 429) return result(translate("Has realizado demasiadas solicitudes. Espera un momento antes de volver a intentarlo."));
  if (status >= 500) return result(translate("El servidor no ha podido completar la operación. Inténtalo de nuevo más tarde. Si estabas guardando, actualiza la lista antes de repetirla."));
  return result(translate("No se pudo completar la operación. Actualiza la lista e inténtalo de nuevo."));
}
