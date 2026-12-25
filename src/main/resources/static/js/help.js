// Help section: template gallery with FORM-based import + YAML reference.
// Data: /help/templates.json (cards + param schemas), /help/templates/*.yaml.tpl
// (parameterized sources), /help/examples/* (rendered previews) — all generated
// from the same templates/ directory that feeds examples/ and the docs.
// Translations ship next to the originals (templates.uk.json, reference.uk.json,
// connect.uk.md) and only replace wording — ids, defaults, options, YAML and
// code samples always come from the English source of truth.
import { apiYaml } from './api.js';
import { runPreview } from './preview.js';
import { renderMarkdown } from './markdown.js';
import { t, lang, fetchLocalized } from './i18n.js';

const view = () => document.getElementById('view');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// {{param.key}} substitution — the param namespace only; runtime {{ steps.* }} untouched.
// Filters keep quotes in user text from breaking quoted contexts (twin of the
// Java TemplateRenderer): |cond = double-quoted condition literal inside a
// single-quoted YAML scalar; |dq = double-quoted YAML scalar.
function escapeParam(value, filter) {
    if (!filter) return value;
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return filter === 'cond' ? escaped.replace(/'/g, "''") : escaped;
}

function renderTemplate(tpl, values) {
    return tpl.replace(/\{\{param\.([A-Za-z0-9_]+)(?:\|(cond|dq))?}}/g,
        (_, key, filter) => escapeParam(values[key] ?? '', filter));
}

const VALIDATORS = {
    url: v => /^https?:\/\/.+/.test(v) || t('help.v.url'),
    duration: v => /^\d+(s|m|h|d)$/.test(v) || t('help.v.duration'),
    cron: v => v.trim().split(/\s+/).length === 5 || t('help.v.cron'),
    number: v => /^-?\d+(\.\d+)?$/.test(v) || t('help.v.number'),
    string: v => v.trim().length > 0 || t('help.v.empty'),
    text: v => v.trim().length > 0 || t('help.v.empty'),
};

function validateParam(param, value) {
    if (!value || !value.trim()) {
        return param.required ? t('help.v.required') : null;
    }
    if (param.type === 'select') {
        return param.options.includes(value.trim()) ? null : t('help.v.oneOf', { list: param.options.join(' ') });
    }
    const check = VALIDATORS[param.type];
    if (!check) return null;
    const result = check(value.trim());
    return result === true ? null : result;
}

// Wording-only overlay: title/problem/trigger per card, label/help per param.
function localizeTemplate(template, overlay) {
    if (!overlay) return template;
    return {
        ...template,
        title: overlay.title ?? template.title,
        problem: overlay.problem ?? template.problem,
        trigger: overlay.trigger ?? template.trigger,
        params: template.params.map(p => ({
            ...p,
            label: overlay.params?.[p.key]?.label ?? p.label,
            help: overlay.params?.[p.key]?.help ?? p.help,
        })),
    };
}

async function loadTemplates() {
    const templates = await fetch('/help/templates.json').then(r => r.json());
    if (lang() === 'en') return templates;
    const overlay = await fetch(`/help/templates.${lang()}.json`)
        .then(r => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    return templates.map(template => localizeTemplate(template, overlay[template.id]));
}

export async function helpView() {
    const sub = (location.hash.match(/^#\/help\/?(.*)$/) || [])[1] || '';
    if (sub.endsWith('/use')) {
        await renderShell('examples');
        return useForm(sub.slice(0, -'/use'.length));
    }
    if (sub === 'reference' || sub === 'connect') {
        return renderShell(sub);
    }
    if (sub) {
        await renderShell('examples');
        return caseDetail(sub);
    }
    return renderShell('examples');
}

async function renderShell(tab) {
    view().innerHTML = `
        <h1>${t('help.title')}</h1>
        <div class="toolbar">
            <button id="tab-examples" class="${tab === 'examples' ? 'tab-active' : ''}">${t('help.tabExamples')}</button>
            <button id="tab-reference" class="${tab === 'reference' ? 'tab-active' : ''}">${t('help.tabReference')}</button>
            <button id="tab-connect" class="${tab === 'connect' ? 'tab-active' : ''}">${esc(t('help.tabConnect'))}</button>
        </div>
        <div id="help-body"></div>`;
    document.getElementById('tab-examples').onclick = () => { location.hash = '#/help'; };
    document.getElementById('tab-reference').onclick = () => { location.hash = '#/help/reference'; };
    document.getElementById('tab-connect').onclick = () => { location.hash = '#/help/connect'; };
    if (tab === 'examples') {
        await renderExamples();
    } else if (tab === 'reference') {
        await renderReference();
    } else {
        await renderConnect();
    }
}

async function renderExamples() {
    const templates = await loadTemplates();
    document.getElementById('help-body').innerHTML = `
        <p class="muted">${t('help.examplesIntroHtml')}</p>
        <div class="cards">${templates.map(card => `
            <div class="case-card" data-case="${card.id}">
                <h3>${esc(card.title)}</h3>
                <p class="muted">${esc(card.problem)}</p>
                <div>
                    <span class="status RUNNING">${esc(card.trigger)}</span>
                    ${card.actions.map(a => `<span class="status SKIPPED">${esc(a)}</span>`).join(' ')}
                </div>
            </div>`).join('')}
        </div>`;
    document.querySelectorAll('[data-case]').forEach(card =>
        card.onclick = () => { location.hash = '#/help/' + card.dataset.case; });
}

async function caseDetail(id) {
    const templates = await loadTemplates();
    const card = templates.find(x => x.id === id);
    const yaml = await fetch(`/help/examples/${card.file}`).then(r => r.text());
    const needs = card.params.filter(p => p.required && p.type !== 'env')
        .map(p => p.label.toLowerCase()).join(', ') || t('help.needsNothing');
    document.getElementById('help-body').innerHTML = `
        <div class="card">
            <h2>${esc(card.title)}</h2>
            <p>${esc(card.problem)}</p>
            <p class="muted">${esc(t('help.needs', { list: needs }))}</p>
            <p class="muted">${t('help.arrives')}</p>
            <pre class="yaml">${esc(card.sample)}</pre>
            <details><summary class="muted">${t('help.yamlPreview')}</summary>
                <pre class="yaml">${esc(yaml)}</pre></details>
            <div class="toolbar">
                <button id="use-btn">${t('help.useTemplate')}</button>
                <button id="back-btn">${t('help.allExamples')}</button>
            </div>
        </div>`;
    document.getElementById('use-btn').onclick = () => { location.hash = `#/help/${id}/use`; };
    document.getElementById('back-btn').onclick = () => { location.hash = '#/help'; };
}

/** The form: one typed field per param; submit renders YAML and creates the workflow. */
async function useForm(id) {
    const templates = await loadTemplates();
    const card = templates.find(x => x.id === id);
    const tpl = await fetch(`/help/templates/${id}.yaml.tpl`).then(r => r.text());
    const editable = card.params.filter(p => p.type !== 'env');
    const envNotes = card.params.filter(p => p.type === 'env');

    const inputType = p => p.type === 'url' ? 'url' : p.type === 'number' ? 'number' : 'text';
    const field = p => `
        <label class="form-field" data-key="${p.key}">
            <span>${esc(p.label)}${p.required ? ' <em class="req">*</em>' : ''}</span>
            ${p.type === 'text'
                ? `<textarea id="param-${p.key}" rows="2" placeholder="${esc(p.example ?? '')}">${esc(p.default ?? '')}</textarea>`
                : p.type === 'select'
                ? `<select id="param-${p.key}">${p.options.map(o =>
                        `<option${o === p.default ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
                : `<input id="param-${p.key}" type="${inputType(p)}" step="any"
                       placeholder="${esc(p.example ?? '')}" value="${esc(p.default ?? '')}">`}
            <small class="muted">${esc(p.help ?? '')}</small>
            <small class="field-error" hidden></small>
        </label>`;

    document.getElementById('help-body').innerHTML = `
        <div class="card form-card">
            <h2>${esc(card.title)}</h2>
            <label class="form-field" data-key="name">
                <span>${t('help.wfName')} <em class="req">*</em></span>
                <input id="param-name" type="text" value="${esc(card.default_name)}">
                <small class="muted">${t('help.wfNameHint')}</small>
                <small class="field-error" hidden></small>
            </label>
            ${editable.map(field).join('')}
            ${envNotes.map(p => `
                <div class="env-note">🔒 ${esc(p.label)}: ${esc(p.help)}</div>`).join('')}
            <div id="form-error" class="editor-error" hidden></div>
            <div class="toolbar">
                <button id="create-btn">${t('help.createWorkflow')}</button>
                <button id="preview-btn">${t('common.previewBtn')}</button>
                <a class="btn" href="#" id="advanced-link">${t('help.advanced')}</a>
                <a class="btn" href="#/help/${id}">${t('common.cancel')}</a>
            </div>
        </div>
        <div id="preview-result"></div>`;

    const collect = () => {
        const values = { name: document.getElementById('param-name').value.trim() };
        editable.forEach(p => { values[p.key] = document.getElementById(`param-${p.key}`).value.trim(); });
        return values;
    };

    const validate = values => {
        let firstError = null;
        const nameParam = { key: 'name', type: 'string', required: true };
        for (const p of [nameParam, ...editable]) {
            const error = validateParam(p, values[p.key]);
            const box = document.querySelector(`[data-key="${p.key}"] .field-error`);
            box.textContent = error ?? '';
            box.hidden = !error;
            if (error && !firstError) firstError = p.key;
        }
        return !firstError;
    };

    document.getElementById('create-btn').onclick = async () => {
        const values = collect();
        if (!validate(values)) return;
        const errorBox = document.getElementById('form-error');
        errorBox.hidden = true;
        try {
            const saved = await apiYaml('/api/workflows', 'POST', renderTemplate(tpl, values));
            location.hash = `#/wf/${saved.id}`;
        } catch (e) {
            errorBox.textContent = `✗ ${e.message}`;   // 409 name conflict, 400 validation — API is the authority
            errorBox.hidden = false;
        }
    };
    // dry run with the form's current values — results inline, nothing saved or sent
    document.getElementById('preview-btn').onclick = () => {
        const values = collect();
        if (!validate(values)) return;
        runPreview(renderTemplate(tpl, values), document.getElementById('preview-result'));
    };
    // escape hatch: same values, but through the full editor (today's M5 flow)
    document.getElementById('advanced-link').onclick = e => {
        e.preventDefault();
        sessionStorage.setItem('potok-import-template', renderTemplate(tpl, collect()));
        location.hash = '#/new';
    };
}

async function renderConnect() {
    const source = await fetchLocalized('/help/connect.md').then(r => r.text());
    const base = location.origin || '';
    document.getElementById('help-body').innerHTML = `
        <div class="card markdown-doc">${renderMarkdown(source.replaceAll('{base}', base))}</div>`;
}

async function renderReference() {
    const ref = await fetchLocalized('/help/reference.json').then(r => r.json());
    const rows = (items, cols) => items.map(i =>
        `<tr>${cols.map(c => `<td>${c === 'syntax' || c === 'params' || c === 'output'
            ? `<code>${esc(i[c])}</code>` : esc(i[c])}</td>`).join('')}</tr>`).join('');
    document.getElementById('help-body').innerHTML = `
        <p class="muted">${t('help.refIntro')}</p>
        <div class="card"><h2>${t('help.refTriggers')}</h2>
            <table><thead><tr><th>${t('help.refType')}</th><th>${t('help.refSyntax')}</th><th>${t('help.refNotes')}</th></tr></thead>
            <tbody>${rows(ref.triggers, ['name', 'syntax', 'notes'])}</tbody></table></div>
        <div class="card"><h2>${t('help.refStepFields')}</h2>
            <table><thead><tr><th>${t('help.refField')}</th><th>${t('help.refNotes')}</th></tr></thead>
            <tbody>${rows(ref.stepFields, ['field', 'notes'])}</tbody></table></div>
        <div class="card"><h2>${t('help.refConditions')}</h2>
            <pre class="yaml">${esc(ref.conditions.grammar)}</pre>
            <p>${t('help.refOperators')} <code>${esc(ref.conditions.operators)}</code></p>
            <p>${t('help.refFunctions')} ${esc(ref.conditions.functions)}</p>
            <p class="muted">${esc(ref.conditions.validated)}</p></div>
        <div class="card"><h2>${t('help.refTemplating')}</h2>
            <table><thead><tr><th>${t('help.refSyntax')}</th><th>${t('help.refNotes')}</th></tr></thead>
            <tbody>${rows(ref.templating, ['syntax', 'notes'])}</tbody></table></div>
        <div class="card"><h2>${t('help.refActions')}</h2>
            <table><thead><tr><th>${t('help.refAction')}</th><th>${t('help.refParams')}</th><th>${t('help.refOutput')}</th></tr></thead>
            <tbody>${rows(ref.actions, ['name', 'params', 'output'])}</tbody></table></div>`;
}
