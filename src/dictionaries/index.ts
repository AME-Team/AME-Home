import ja from './ja.json'
import en from './en.json'

const dictionaries = {
  ja,
  en,
}

export type Locale = keyof typeof dictionaries
export type Dictionary = typeof ja

export function isLocale(value: string): value is Locale {
  return Object.hasOwn(dictionaries, value)
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale]
}
