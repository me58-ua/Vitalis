import { useSyncExternalStore } from 'react';
import { english } from './english';

export type Language = 'es' | 'en';
const preferenceKey = 'vitalis-language';
const listeners = new Set<() => void>();
let language: Language = 'es';
try {
  if (localStorage.getItem(preferenceKey) === 'en') language = 'en';
} catch {
  // The app also works with browser storage disabled.
}

function updateDocumentLanguage() {
  document.documentElement.lang = language;
  document.title = translate('vitaLis · Tu salud, mejor comprendida');
  document.querySelector('meta[name="description"]')?.setAttribute(
    'content', translate('vitaLis: conoce mejor tu salud, tus hábitos y las opciones de atención disponibles.'),
  );
}

if (typeof document !== 'undefined') updateDocumentLanguage();

export function setLanguage(value: Language) {
  if (value === language) return;
  language = value;
  try { localStorage.setItem(preferenceKey, value); } catch { /* use the current preference for this visit */ }
  updateDocumentLanguage();
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, () => language);
}

export function translate(text: string): string {
  return language === 'en' && Object.hasOwn(english, text) ? english[text] ?? text : text;
}

export function appLocale() {
  return language === 'en' ? 'en-GB' : 'es-ES';
}

export function localizedDateTime(options: Intl.DateTimeFormatOptions) {
  const formatters = {
    es: new Intl.DateTimeFormat('es-ES', options),
    en: new Intl.DateTimeFormat('en-GB', options),
  };
  return {
    format: (value: Date | number) => formatters[language].format(value),
    formatToParts: (value: Date | number) => formatters[language].formatToParts(value),
  };
}
