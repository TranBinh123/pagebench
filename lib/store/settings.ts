import { create } from 'zustand';
import type { ImagePageSize } from '@/lib/pdf/image';

export type Lang = 'vi' | 'en';
export type Theme = 'light' | 'dark';

interface SettingsState {
  lang: Lang;
  theme: Theme;
  previewOpen: boolean;
  imagePageSize: ImagePageSize;
  hydrate: () => void;
  setLang: (lang: Lang) => void;
  toggleTheme: () => void;
  togglePreview: () => void;
  setImagePageSize: (size: ImagePageSize) => void;
}

const applyTheme = (theme: Theme) => document.documentElement.classList.toggle('dark', theme === 'dark');

const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
};

export const useSettings = create<SettingsState>((set, get) => ({
  lang: 'vi',
  theme: 'light',
  previewOpen: true,
  imagePageSize: 'a4',
  hydrate: () => {
    try {
      const lang = localStorage.getItem('pagebench-lang') === 'en' ? 'en' : 'vi';
      const stored = localStorage.getItem('pagebench-theme');
      const dark = stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.lang = lang;
      set({
        lang,
        theme: dark ? 'dark' : 'light',
        previewOpen: localStorage.getItem('pagebench-preview') !== 'closed',
        imagePageSize: localStorage.getItem('pagebench-image-size') === 'fit' ? 'fit' : 'a4',
      });
    } catch {
      /* storage unavailable */
    }
  },
  setLang: (lang) => {
    save('pagebench-lang', lang);
    document.documentElement.lang = lang;
    set({ lang });
  },
  toggleTheme: () => {
    const theme: Theme = get().theme === 'dark' ? 'light' : 'dark';
    save('pagebench-theme', theme);
    applyTheme(theme);
    set({ theme });
  },
  togglePreview: () => {
    const previewOpen = !get().previewOpen;
    save('pagebench-preview', previewOpen ? 'open' : 'closed');
    set({ previewOpen });
  },
  setImagePageSize: (imagePageSize) => {
    save('pagebench-image-size', imagePageSize);
    set({ imagePageSize });
  },
}));
