import { Fragment, createElement, type ReactNode } from 'react';
import { create } from 'zustand';

/** English is written in the code itself. The others are in src/lang, and are only loaded when they are used. */
export const LANGUAGES = [
  { id: 'en', name: 'English' }, { id: 'fr', name: 'Français' }, { id: 'ar', name: 'العربية' },
  { id: 'es', name: 'Español' }, { id: 'de', name: 'Deutsch' }, { id: 'pt', name: 'Português' },
] as const;
export type Lang = (typeof LANGUAGES)[number]['id'];

const FILES = import.meta.glob<{ default: Record<string, string> }>('../lang/*.ts');
let words: Record<string, string> = {};
export const useLang = create<{ lang: Lang }>(() => ({ lang: 'en' }));

/** The language of the device, if the game has it. */
export const deviceLang = (): Lang =>
  navigator.languages.map((l) => l.slice(0, 2)).map((l) => LANGUAGES.find((x) => x.id === l)?.id).find(Boolean) ?? 'en';

export async function setLang(lang: Lang) {
  const loaded = lang === 'en' ? {} : (await FILES[`../lang/${lang}.ts`]!()).default;
  words = loaded;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  useLang.setState({ lang });
}

/** Translates a text. {0}, {1} and so on are replaced by the values that follow. */
export const t = (text: string, ...values: unknown[]): string =>
  (words[text] ?? text).replace(/\{(\d)\}/g, (_, i) => { const v = values[Number(i)]; return v === undefined || v === null || v === false ? '' : String(v); });

/** Like t(), for sentences with an icon or a coloured word inside. */
export function rich(text: string, ...parts: ReactNode[]): ReactNode {
  return (words[text] ?? text).split(/(\{\d\})/).map((piece, i) => createElement(Fragment, { key: i }, /^\{\d\}$/.test(piece) ? parts[Number(piece[1])] : piece));
}

/** The House is named by the server in English. Everyone else's name is their own. */
export const nameOf = (name: string) => { const level = /^The House \((\w+)\)$/.exec(name)?.[1]; return level ? t('The House ({0})', t(level)) : name; };

/** For numbers and dates. Arabic keeps the digits that are printed on the cards. */
export const locale = () => { const { lang } = useLang.getState(); return lang === 'ar' ? 'ar-u-nu-latn' : lang; };
