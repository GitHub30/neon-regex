/**
 * Internationalization (i18n) controller supporting 5 languages:
 * Japanese (ja), English (en), Chinese (zh), Korean (ko), Vietnamese (vi).
 * Lazy-loads every language dictionary on demand so the initial JS bundle only fetches the active language!
 */

export const LANGUAGES = [
  { code: 'ja', name: '日本語', nativeName: '日本語', region: 'JP', locale: 'ja_JP' },
  { code: 'en', name: 'English', nativeName: 'English', region: 'US', locale: 'en_US' },
  { code: 'zh', name: '中文', nativeName: '简体中文', region: 'CN', locale: 'zh_CN' },
  { code: 'ko', name: '한국어', nativeName: '한국어', region: 'KR', locale: 'ko_KR' },
  { code: 'vi', name: 'Tiếng Việt', nativeName: 'Tiếng Việt', region: 'VN', locale: 'vi_VN' },
];

export const VALID_LANGS = new Set(LANGUAGES.map((l) => l.code));

const cache = {};
let currentLang = 'ja';

export function detectInitialLang() {
  try {
    const params = new URLSearchParams(window.location.search);
    const qLang = params.get('lang')?.toLowerCase();
    if (qLang && VALID_LANGS.has(qLang)) return qLang;

    const saved = localStorage.getItem('neon_regex_lang');
    if (saved && VALID_LANGS.has(saved)) return saved;

    const nav = (navigator.language || 'ja').toLowerCase().slice(0, 2);
    if (VALID_LANGS.has(nav)) return nav;
  } catch {
    // Ignore storage errors
  }
  return 'ja';
}

export async function loadLanguage(code) {
  const lang = VALID_LANGS.has(code) ? code : 'ja';
  if (!cache[lang]) {
    if (lang === 'ja') cache.ja = (await import('./ja.js')).default;
    else if (lang === 'en') cache.en = (await import('./en.js')).default;
    else if (lang === 'zh') cache.zh = (await import('./zh.js')).default;
    else if (lang === 'ko') cache.ko = (await import('./ko.js')).default;
    else if (lang === 'vi') cache.vi = (await import('./vi.js')).default;
  }
  currentLang = lang;
  try {
    localStorage.setItem('neon_regex_lang', lang);
  } catch {
    // Ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    const dict = cache[lang] || {};
    if (dict['meta.title']) document.title = dict['meta.title'];
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl && dict['meta.description']) descEl.setAttribute('content', dict['meta.description']);
  }
  return lang;
}

export function getLang() {
  return currentLang;
}

export function t(key, vars = null) {
  const dict = cache[currentLang] || cache.en || cache.ja || {};
  let str = dict[key] ?? cache.en?.[key] ?? cache.ja?.[key] ?? key;
  if (vars && typeof str === 'string') {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v ?? ''));
    }
  }
  return str;
}

export function getLangMeta(code) {
  return LANGUAGES.find((l) => l.code === code) || LANGUAGES[0];
}
