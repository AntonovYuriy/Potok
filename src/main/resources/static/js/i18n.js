// Dashboard localization: English (default) and Ukrainian.
//
// Dictionaries are plain JSON under /i18n/*.json so a test can prove both
// languages carry the same keys. Only the dashboard's own wording is
// translated: user data (workflow names, YAML, step outputs), messages coming
// from the server and the text of notifications stay exactly as they are.
// Keys ending in "Html" hold markup and are inserted as HTML; every other
// value is plain text.

const SUPPORTED = ['en', 'uk'];
const STORAGE_KEY = 'potok-lang';
export const LANG_EVENT = 'potok:langchange';

let current = 'en';
let fallback = {};   // English — used for any key the current language lacks
let dict = {};

function storedLang() {
    try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

function storeLang(value) {
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* private mode: not remembered */ }
}

async function load(code) {
    try {
        const response = await fetch(`/i18n/${code}.json`);
        return response.ok ? await response.json() : {};
    } catch {
        return {};
    }
}

/** Current UI language code: "en" or "uk". */
export function lang() {
    return current;
}

/** Locale for dates; undefined keeps the browser default (today's behavior). */
export function locale() {
    return current === 'uk' ? 'uk-UA' : undefined;
}

export function has(key) {
    return key in dict || key in fallback;
}

/** Translate a key; {name} placeholders are filled from vars. Unknown key → the key itself. */
export function t(key, vars) {
    const text = dict[key] ?? fallback[key] ?? key;
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
}

/** Translate the static markup in index.html (data-i18n* attributes). */
export function applyStatic(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    root.querySelectorAll('[data-lang]').forEach(button =>
        button.classList.toggle('lang-active', button.dataset.lang === current));
}

async function activate(code) {
    current = SUPPORTED.includes(code) ? code : 'en';
    dict = current === 'en' ? fallback : await load(current);
    document.documentElement.lang = current;
    applyStatic();
}

export async function initI18n() {
    fallback = await load('en');
    await activate(storedLang());
    document.querySelectorAll('[data-lang]').forEach(button => {
        button.onclick = () => setLang(button.dataset.lang);
    });
}

/** Switch language, remember it, and tell the app to repaint. */
export async function setLang(code) {
    if (code === current || !SUPPORTED.includes(code)) return;
    storeLang(code);
    await activate(code);
    window.dispatchEvent(new CustomEvent(LANG_EVENT));
}

/**
 * Fetch a help asset in the current language: /help/x.json → /help/x.uk.json.
 * Falls back to the English original when no translation is shipped.
 */
export async function fetchLocalized(path) {
    if (current !== 'en') {
        const localized = path.replace(/(\.[a-z]+)$/, `.${current}$1`);
        try {
            const response = await fetch(localized);
            if (response.ok) return response;
        } catch { /* fall through to the original */ }
    }
    return fetch(path);
}
