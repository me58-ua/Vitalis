import { translate } from '../../i18n/language';
import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getBookingProfessionals, type DirectoryQuery } from '../../api/patientBooking';
import { UserAvatar } from '../../components/UserAvatar';
import { useAdminQuery } from '../../hooks/useAdminQuery';
import '../../styles/patient-booking.css';

export const doctorSelectionPath = '/patientPanel/equipoMedico';

export function DoctorSelectionPage() {
  const [query, setQuery] = useState<DirectoryQuery>({ page: 1, page_size: 12 });
  const modality = query.appointment_type ?? '';
  const load = useCallback((signal: AbortSignal) => getBookingProfessionals(query, signal), [query]);
  const state = useAdminQuery(load);
  const result = state.data;

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setQuery(previous => ({
      ...previous,
      page: 1,
      name: String(fields.get('name') ?? '').trim() || undefined,
      specialty: String(fields.get('specialty') ?? '').trim() || undefined,
    }));
  }

  return <main id="contenido" className="patient-booking">
    <header className="booking-heading">
      <div><h1>{translate("Equipo médico y especialistas")}</h1><p>{translate("Encuentra a un profesional por nombre o especialidad.")}</p></div>
      <Link className="button secondary" to="/patientPanel/misCitas">{translate("Mis próximas citas")}</Link>
    </header>
    <form className="booking-panel booking-search" onSubmit={search} aria-label={translate("Buscar profesionales")}>
      <label>{translate("Profesional")}<input name="name" type="search" maxLength={100} placeholder={translate("Nombre del profesional")} /></label>
      <label>{translate("Especialidad")}<input name="specialty" type="search" maxLength={150} placeholder={translate("Nombre de la especialidad")} /></label>
      <label>{translate("Modalidad")}<select name="modality" value={modality} onChange={event => {
        const value = event.currentTarget.value;
        setQuery(previous => ({
          ...previous,
          page: 1,
          appointment_type: value === 'in_person' || value === 'video' ? value : undefined,
        }));
      }}>
        <option value="">{translate("Todas las modalidades")}</option>
        <option value="in_person">{translate("Presencial")}</option>
        <option value="video">{translate("Videoconsulta")}</option>
      </select></label>
      <button className="button primary" type="submit">{translate("Buscar")}</button>
    </form>
    {state.loading && <p role="status">{translate("Buscando profesionales…")}</p>}
    {state.error && <div className="error-state" role="alert"><p>{state.error}</p><button className="button secondary" onClick={state.retry}>{translate("Reintentar")}</button></div>}
    {result && (result.total === 0 ? <p>{translate("No hay profesionales que coincidan con la búsqueda.")}</p> : <>
      <p role="status">{result.total} {result.total === 1 ? 'profesional' : 'profesionales'}</p>
      <ul className="booking-doctors">
        {result.professionals.map(professional => <li className="booking-panel" key={professional.id}>
          <div className="booking-doctor-title">
            <UserAvatar name={professional.name} photoUrl={professional.photo_url} />
            <div><h2>{professional.name}</h2><p>{professional.specialty} {translate("· Col.")} {professional.license_number}</p></div>
          </div>
          {professional.bio && <p>{professional.bio}</p>}
          <ul className="booking-tags">
            {professional.appointment_modalities.includes('in_person') && <li>{translate("Presencial")}</li>}
            {professional.appointment_modalities.includes('video') && <li>{translate("Videoconsulta")}</li>}
            {professional.languages?.map(language => <li key={language}>{language}</li>)}
          </ul>
          {professional.is_accepting_new_patients
            ? professional.appointment_modalities.length > 0
              ? <Link className="button primary" to={`${doctorSelectionPath}/${encodeURIComponent(professional.id)}/reservar${modality ? `?modalidad=${modality}` : ''}`} aria-label={`${translate("Reservar cita con")} ${professional.name}`}>{translate("Reservar cita")}</Link>
              : <p>{translate("No ofrece citas programadas.")}</p>
            : <p>{translate("No acepta nuevos pacientes.")}</p>}
        </li>)}
      </ul>
      {result.total > result.page_size && <nav className="booking-pagination" aria-label={translate("Páginas de profesionales")}>
        <button className="button secondary" disabled={result.page <= 1} onClick={() => setQuery({ ...query, page: result.page - 1 })}>{translate("Anterior")}</button>
        <span>{translate("Página")} {result.page} {translate("de")} {Math.ceil(result.total / result.page_size)}</span>
        <button className="button secondary" disabled={result.page * result.page_size >= result.total} onClick={() => setQuery({ ...query, page: result.page + 1 })}>{translate("Siguiente")}</button>
      </nav>}
    </>)}
  </main>;
}
