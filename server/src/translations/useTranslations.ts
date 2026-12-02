import { LanguageCode } from '@interfaces/survey';
import en from './en.json';
import fi from './fi.json';

function isTranslationKey<T extends object>(
  translations: T,
  key: unknown,
): key is keyof T {
  return typeof key === 'string' && key in translations;
}

/** Get translation by an unchecked key, or null when the key has no translation */
export function getTranslation<T extends object>(
  translations: T,
  key: unknown,
) {
  return isTranslationKey(translations, key) ? translations[key] : null;
}

export default function useTranslations(lang: LanguageCode) {
  if (lang === 'en') return en;
  return fi;
}
