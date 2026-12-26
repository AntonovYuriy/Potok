// Shell behaviour shared by every view: the theme switch and table labels.
import { t } from './i18n.js';

const THEME_KEY = 'potok-theme';
const THEMES = ['auto', 'light', 'dark'];

function storedTheme() {
    try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; }
}

function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    const button = document.getElementById('theme-toggle');
    if (button) {
        button.dataset.i18n = `theme.${theme}`;
        button.textContent = t(`theme.${theme}`);
    }
}

/** Auto (follows the system) → light → dark → auto; remembered per browser. */
export function initTheme() {
    applyTheme(storedTheme());
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
        const next = THEMES[(THEMES.indexOf(storedTheme()) + 1) % THEMES.length];
        try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: this tab only */ }
        applyTheme(next);
    });
}

/**
 * On a phone a table turns into a stack of cards (see app.css); each cell then
 * needs the name of its column, which lives in the header. Copy it over.
 */
export function labelTables(root) {
    root.querySelectorAll('table').forEach(table => {
        const names = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
        table.querySelectorAll('tbody tr').forEach(row =>
            [...row.children].forEach((cell, i) => {
                if (names[i] && cell.dataset.label !== names[i]) cell.dataset.label = names[i];
            }));
    });
}

export function watchTables(view) {
    new MutationObserver(() => labelTables(view)).observe(view, { childList: true, subtree: true });
}

