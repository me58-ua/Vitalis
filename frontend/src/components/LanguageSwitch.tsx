import { setLanguage, useLanguage, type Language } from '../i18n/language';

export function LanguageSwitch() {
  const language = useLanguage();
  return <select
    className="app-language-switch"
    aria-label={language === 'es' ? 'Idioma de la aplicación' : 'App language'}
    value={language}
    onChange={event => setLanguage(event.target.value as Language)}
  >
    <option value="es" lang="es">Español</option>
    <option value="en" lang="en">English</option>
  </select>;
}
