import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme, useWindowDimensions } from 'react-native';

import { Lang, Translations, translations } from '@/lib/i18n';

type LangCtx = { lang: Lang; t: Translations; dir: 'rtl' | 'ltr'; toggleLang: () => void };
const Ctx = createContext<LangCtx>({ lang: 'ar', t: translations.ar, dir: 'rtl', toggleLang: () => {} });
export const useLang = () => useContext(Ctx);

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>('ar');
  useEffect(() => {
    AsyncStorage.getItem('lang').then((v) => (v === 'en' || v === 'ar') && setLang(v));
  }, []);
  const toggleLang = useCallback(() => {
    setLang((l) => {
      const next = l === 'ar' ? 'en' : 'ar';
      AsyncStorage.setItem('lang', next);
      return next;
    });
  }, []);
  const value = useMemo<LangCtx>(() => ({ lang, t: translations[lang], dir: lang === 'ar' ? 'rtl' : 'ltr', toggleLang }), [lang, toggleLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const light = {
  // the system palette of a well-made phone app: grouped grey page, white cards, one blue
  bg: '#f2f2f7', card: '#ffffff', text: '#000000', muted: '#8e8e93', border: '#d1d1d6', primary: '#007aff', onPrimary: '#ffffff',
  danger: '#ff3b30', success: '#34c759', warn: '#ff9500', soft: '#e9e9ee', track: '#e5e5ea',
};
const dark: typeof light = {
  // true black, raised greys, and the bright system colours that read on it
  bg: '#000000', card: '#1c1c1e', text: '#ffffff', muted: '#8e8e93', border: '#38383a', primary: '#0a84ff', onPrimary: '#ffffff',
  danger: '#ff453a', success: '#30d158', warn: '#ff9f0a', soft: '#2c2c2e', track: '#2c2c2e',
};
// the web workspace on a wide window: Notion's paper-white page, hairline borders and warm greys
const deskLight: typeof light = {
  bg: '#ffffff', card: '#ffffff', text: '#37352f', muted: '#787774', border: '#e9e9e7', primary: '#2383e2', onPrimary: '#ffffff',
  danger: '#e03e3e', success: '#0f7b6c', warn: '#d9730d', soft: '#f1f1ef', track: '#ebebea',
};
const deskDark: typeof light = {
  bg: '#191919', card: '#202020', text: '#d4d4d4', muted: '#9b9b9b', border: '#2f2f2f', primary: '#2383e2', onPrimary: '#ffffff',
  danger: '#e5534b', success: '#4dab9a', warn: '#ffa344', soft: '#2a2a2a', track: '#2f2f2f',
};
export type Colors = typeof light;
export const PALETTE = ['#4f46e5', '#16a34a', '#d97706', '#dc2626', '#0891b2', '#a855f7', '#ec4899', '#6b7280', '#84cc16', '#f97316', '#14b8a6', '#eab308', '#3b82f6'];

type ThemeCtx = { c: Colors; isDark: boolean; desk: boolean; toggleTheme: () => void };
const TCtx = createContext<ThemeCtx>({ c: light, isDark: false, desk: false, toggleTheme: () => {} });
// true on the web in a window wide enough for the desktop workspace (sidebar, Notion look)
export const useDesk = () => useContext(TCtx).desk;
export const useTheme = () => useContext(TCtx).c;
export const useThemeCtl = () => useContext(TCtx);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [override, setOverride] = useState<'light' | 'dark' | null>(null);
  useEffect(() => {
    AsyncStorage.getItem('theme').then((v) => (v === 'light' || v === 'dark') && setOverride(v));
  }, []);
  const isDark = (override ?? system) === 'dark';
  const { width } = useWindowDimensions();
  const desk = Platform.OS === 'web' && width >= 900;
  const value = useMemo<ThemeCtx>(
    () => ({
      c: desk ? (isDark ? deskDark : deskLight) : isDark ? dark : light,
      isDark,
      desk,
      toggleTheme: () => {
        const next = isDark ? 'light' : 'dark';
        setOverride(next);
        AsyncStorage.setItem('theme', next);
      },
    }),
    [isDark, desk],
  );
  return <TCtx.Provider value={value}>{children}</TCtx.Provider>;
}
