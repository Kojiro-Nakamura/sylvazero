import ja from './ja.json';
import en from './en.json';
import type { Lang } from '../core/types';

type Dict = Record<string, Record<string, string>>;

const DICTS: Record<Lang, Dict> = {
  ja: ja as Dict,
  en: en as Dict
};

let currentLang: Lang = 'ja';
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  for (const l of listeners) l();
}

export function toggleLang(): Lang {
  const next: Lang = currentLang === 'ja' ? 'en' : 'ja';
  setLang(next);
  return next;
}

export function onLangChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(key: string, params?: Record<string, string | number>): string {
  const [section, item] = key.split('.');
  const dict = DICTS[currentLang];
  let str = dict?.[section]?.[item] ?? DICTS.en?.[section]?.[item] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return str;
}
