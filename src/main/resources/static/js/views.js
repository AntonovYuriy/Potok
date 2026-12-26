// View renderers. Each returns nothing; they write into #view.
import { api, apiYaml } from './api.js';
import { runPreview } from './preview.js';
import { t, has, locale } from './i18n.js';

const view = () => document.getElementById('view');

/** Non-blocking error banner (e.g. enable-name conflicts) instead of raw alerts. */
export function flash(message) {
    document.querySelector('.flash')?.remove();
    const banner = document.createElement('div');
    banner.className = 'flash';
    banner.textContent = `⚠️ ${message}`;
    view().prepend(banner);
    setTimeout(() => banner.remove(), 6000);
}

async function op(action, refresh) {
    try {
        await action();
    } catch (e) {
        flash(e.message);
    }
    refresh();
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtTime = ts => ts ? new Date(ts).toLocaleString(locale()) : '—';
const duration = (a, b) => (a && b) ? `${((new Date(b) - new Date(a)) / 1000).toFixed(2)}s` : '';
// The CSS class stays the raw status value; only the visible label is translated.
const statusLabel = (prefix, s) => has(`${prefix}.${s}`) ? t(`${prefix}.${s}`) : s;
const statusBadge = s => `<span class="status ${esc(s)}">${esc(statusLabel('status', s))}</span>`;
const enabledBadge = enabled =>
    `<span class="status ${enabled ? 'enabled' : 'disabled'}">${enabled ? t('common.enabled') : t('common.disabled')}</span>`;

function triggerKind(definition) {
    const trigger = definition?.trigger || {};
    if (trigger.cron) return `cron <code>${esc(trigger.cron)}</code>`;
    if (trigger.webhook) return `webhook <code>/hooks/${esc(trigger.webhook.path)}</code>`;
    if (trigger.poll) return `poll <code>${esc(trigger.poll.interval)}</code>`;
    if (trigger.rss) return `rss <code>${esc(trigger.rss.interval)}</code>`;
    return '—';
}

export async function workflowList() {
    const workflows = await api('/api/workflows');
    const recentRuns = await Promise.all(workflows.map(w =>
        api(`/api/executions?workflowId=${w.id}&size=8`)));

    // the last runs, oldest first, as a row of station dots — a glance tells
    // whether a workflow has been failing lately or not running at all
    const runDots = runs => runs.length < 2 ? '' : `<span class="runs">${[...runs].reverse().map(r =>
        `<a href="#/exec/${r.id}" class="run-dot ${esc(r.status)}" title="${esc(statusLabel('status', r.status))} · ${fmtTime(r.createdAt)}"></a>`).join('')}</span>`;

    const rows = workflows.map((w, i) => {
        const last = recentRuns[i][0] ?? null;
        const subBadge = w.subscribable
            ? ` <span class="status enabled" title="${t('wf.subscribableTitle')}">${t('wf.subscribable')}</span>`
            : '';
        return `<tr>
            <td><a href="#/wf/${w.id}">${esc(w.name)}</a>${subBadge}</td>
            <td>${triggerKind(w.definition)}</td>
            <td>${enabledBadge(w.enabled)}</td>
            <td>${last ? `<a href="#/exec/${last.id}">${statusBadge(last.status)}</a> <span class="muted">${fmtTime(last.createdAt)}</span>${runDots(recentRuns[i])}` : `<span class="muted">${t('common.never')}</span>`}</td>
            <td>
                <button data-run="${w.id}" ${w.enabled ? '' : 'disabled'}>${t('wf.run')}</button>
                ${w.enabled
                    ? `<button class="danger" data-disable="${w.id}">${t('wf.disable')}</button>`
                    : `<button data-enable="${w.id}">${t('wf.enable')}</button>
                       <button class="danger" data-delete="${w.id}" data-name="${esc(w.name)}">${t('common.delete')}</button>`}
            </td>
        </tr>`;
    }).join('');

    view().innerHTML = `<h1>${t('wf.title')}</h1>
        <div class="toolbar"><a class="btn" href="#/new">${t('wf.new')}</a></div>
        ${workflows.length === 0 ? `<div class="empty">${t('wf.empty')}</div>` : `
        <table>
            <thead><tr><th>${t('wf.colName')}</th><th>${t('wf.colTrigger')}</th><th>${t('wf.colState')}</th><th>${t('wf.colLastRun')}</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`}`;

    view().querySelectorAll('[data-run]').forEach(b => b.onclick = () =>
        op(() => api(`/api/workflows/${b.dataset.run}/run`, { method: 'POST' }), workflowList));
    view().querySelectorAll('[data-disable]').forEach(b => b.onclick = () =>
        op(() => api(`/api/workflows/${b.dataset.disable}`, { method: 'DELETE' }), workflowList));
    view().querySelectorAll('[data-enable]').forEach(b => b.onclick = () =>
        op(() => api(`/api/workflows/${b.dataset.enable}/enable`, { method: 'POST' }), workflowList));
    view().querySelectorAll('[data-delete]').forEach(b => b.onclick = () => {
        if (!confirm(t('wf.confirmDelete', { name: b.dataset.name }))) {
            return;
        }
        op(() => api(`/api/workflows/${b.dataset.delete}?permanent=true`, { method: 'DELETE' }), workflowList);
    });
}

export async function workflowDetail(id, page = 0) {
    const [workflow, executions, versions] = await Promise.all([
        api(`/api/workflows/${id}`),
        api(`/api/executions?workflowId=${id}&page=${page}&size=20`),
        api(`/api/workflows/${id}/versions?size=20`),
    ]);
    const subscribers = workflow.subscribable
        ? await api(`/api/workflows/${id}/subscribers`).catch(() => ({ items: [], total: 0 }))
        : { items: [], total: 0 };

    const rows = executions.map(e => `<tr>
        <td><a href="#/exec/${e.id}" class="mono">${e.id.slice(0, 8)}</a></td>
        <td>${statusBadge(e.status)}</td>
        <td>${esc(e.triggerInfo?.type ?? '')}</td>
        <td class="muted">${fmtTime(e.createdAt)}</td>
        <td class="muted">${duration(e.startedAt, e.finishedAt)}</td>
    </tr>`).join('');

    view().innerHTML = `
        <h1>${esc(workflow.name)}
            ${enabledBadge(workflow.enabled)}
        </h1>
        <div class="toolbar">
            <button id="run-btn" ${workflow.enabled ? '' : 'disabled'}>${t('wf.runNow')}</button>
            <a class="btn" href="#/wf/${id}/edit">${t('wf.edit')}</a>
            <span class="muted">${triggerKind(workflow.definition)} · v${workflow.currentVersion}</span>
        </div>
        <div class="card">
            <h2 class="muted">${t('wf.subsTitle')}</h2>
            <label style="display:flex; gap:0.5rem; align-items:center; cursor:pointer">
                <input type="checkbox" id="subscribable-toggle" ${workflow.subscribable ? 'checked' : ''}>
                <span><strong>${t('wf.subsOffer')}</strong>
                    <span class="muted">${t('wf.subsHintHtml')}</span>
                </span>
            </label>
            ${workflow.subscribable
                ? (subscribers.total === 0
                    ? `<div class="empty">${t('wf.subsEmpty')}</div>`
                    : `<ul class="muted" style="margin:0.5rem 0 0 1rem">
                        ${subscribers.items.map(s => `<li>${esc(s.displayName)} <span class="mono">${esc(s.chatIdMasked)}</span></li>`).join('')}
                       </ul>`)
                : ''}
        </div>
        <div class="card"><h2 class="muted">${t('wf.definition')} <span class="muted">v${workflow.currentVersion}</span></h2><pre class="yaml">${esc(workflow.yamlSource)}</pre></div>
        <div class="card">
            <h2 class="muted">${t('wf.versions')} <span class="muted">${t('common.total', { n: versions.total })}</span></h2>
            ${versions.items.map(v => `
                <details class="version">
                    <summary>
                        <span class="mono">v${v.versionNo}</span>
                        ${v.versionNo === workflow.currentVersion ? `<span class="status enabled">${t('wf.current')}</span>` : ''}
                        <span class="muted">${fmtTime(v.createdAt)}${v.comment ? ' · ' + esc(v.comment) : ''}</span>
                        ${v.versionNo !== workflow.currentVersion
                            ? `<button data-rollback="${v.versionNo}">${t('wf.rollback')}</button>` : ''}
                    </summary>
                    <pre class="yaml">${esc(v.yamlSource)}</pre>
                </details>`).join('')}
        </div>
        <h2>${t('wf.executions')} <span class="muted">${t('wf.page', { n: page + 1 })}</span></h2>
        ${executions.length === 0 && page === 0 ? `<div class="empty">${t('wf.noExecutions')}</div>` : `
        <table>
            <thead><tr><th>${t('wf.colId')}</th><th>${t('wf.colStatus')}</th><th>${t('wf.colTrigger')}</th><th>${t('wf.colCreated')}</th><th>${t('wf.colTook')}</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`}
        <div class="pager">
            <button id="prev" ${page === 0 ? 'disabled' : ''}>${t('wf.newer')}</button>
            <button id="next" ${executions.length < 20 ? 'disabled' : ''}>${t('wf.older')}</button>
        </div>`;

    document.getElementById('subscribable-toggle').onchange = async e => {
        try {
            await api(`/api/workflows/${id}/subscribable`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subscribable: e.target.checked }),
            });
            workflowDetail(id, page);
        } catch (err) {
            flash(err.message);
            e.target.checked = !e.target.checked;
        }
    };
    document.getElementById('run-btn').onclick = async () => {
        try {
            const r = await api(`/api/workflows/${id}/run`, { method: 'POST' });
            location.hash = `#/exec/${r.executionId}`;
        } catch (e) {
            flash(e.message);
        }
    };
    document.getElementById('prev').onclick = () => workflowDetail(id, page - 1);
    document.getElementById('next').onclick = () => workflowDetail(id, page + 1);
    view().querySelectorAll('[data-rollback]').forEach(b => b.onclick = () =>
        op(() => api(`/api/workflows/${id}/versions/${b.dataset.rollback}/rollback`, { method: 'POST' }),
                () => workflowDetail(id, 0)));
}

export async function executionDetail(id) {
    const execution = await api(`/api/executions/${id}`);
    // a WAITING step is either a durable sleep or an approval pending a decision
    const waitingNote = s => s.status !== 'WAITING' ? '' :
        s.output?.sleeping_until
            ? `<div class="muted">${t('exec.sleeping', { time: fmtTime(s.output.sleeping_until) })}</div>`
            : `<div class="muted">${t('exec.waitingApproval', { time: fmtTime(s.output?.expires_at) })}</div>
               <div class="toolbar">
                   <button data-decide="${esc(s.name)}" data-approved="true">${t('exec.approve')}</button>
                   <button class="danger" data-decide="${esc(s.name)}" data-approved="false">${t('exec.deny')}</button>
               </div>`;
    const steps = (execution.steps ?? []).map(s => `
        <div class="step ${esc(s.status)}">
            <div>
                <div class="mono">${esc(s.name)}</div>
                ${statusBadge(s.status)}
            </div>
            <div>
                <span class="muted">${t('exec.attempt', { n: s.attempt })} · ${duration(s.startedAt, s.finishedAt) || '—'}</span>
                ${waitingNote(s)}
                ${s.error ? `<div class="error">${esc(s.error)}</div>` : ''}
                ${s.output ? `<details><summary>${t('exec.output')}</summary><pre>${esc(JSON.stringify(s.output, null, 2).slice(0, 4000))}</pre></details>` : ''}
                ${s.input ? `<details><summary>${t('exec.input')}</summary><pre>${esc(JSON.stringify(s.input, null, 2).slice(0, 4000))}</pre></details>` : ''}
            </div>
            <div class="muted">${fmtTime(s.startedAt)}</div>
        </div>`).join('');

    view().innerHTML = `
        <h1><a href="#/wf/${execution.workflowId}" class="muted">${t('exec.workflow')}</a> / <span class="mono">${execution.id.slice(0, 8)}</span> ${statusBadge(execution.status)}</h1>
        <div class="card">
            <span class="muted">${t('exec.trigger')}</span> <code>${esc(execution.triggerInfo?.type)}</code>
            · <span class="muted">${t('exec.started')}</span> ${fmtTime(execution.startedAt)}
            · <span class="muted">${t('exec.finished')}</span> ${fmtTime(execution.finishedAt)}
            <details><summary class="muted">${t('exec.payload')}</summary><pre>${esc(JSON.stringify(execution.triggerInfo, null, 2).slice(0, 4000))}</pre></details>
        </div>
        <div class="steps">${steps}</div>`;

    view().querySelectorAll('[data-decide]').forEach(b => b.onclick = () =>
        op(() => api(`/api/executions/${id}/steps/${encodeURIComponent(b.dataset.decide)}/decide`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ approved: b.dataset.approved === 'true' }),
        }), () => executionDetail(id)));
}

export async function dlqList() {
    const data = await api('/api/dlq?size=50');
    const rows = data.items.map(i => `<tr>
        <td class="mono">${i.id}</td>
        <td><a href="#/exec/${i.executionId}" class="mono">${i.executionId.slice(0, 8)}</a></td>
        <td class="mono">${esc(i.stepName)}</td>
        <td>${i.attempts}</td>
        <td class="error mono" style="max-width:340px">${esc((i.lastError ?? '').slice(0, 160))}</td>
        <td class="muted">${fmtTime(i.createdAt)}</td>
        <td>
            <button data-requeue="${i.id}">${t('dlq.requeue')}</button>
            <button class="danger" data-delete="${i.id}">${t('common.delete')}</button>
        </td>
    </tr>`).join('');

    view().innerHTML = `<h1>${t('dlq.title')} <span class="muted">${t('common.total', { n: data.total })}</span></h1>
        ${data.items.length === 0 ? `<div class="empty">${t('dlq.empty')}</div>` : `
        <table>
            <thead><tr><th>${t('dlq.colId')}</th><th>${t('dlq.colExecution')}</th><th>${t('dlq.colStep')}</th><th>${t('dlq.colAttempts')}</th><th>${t('dlq.colLastError')}</th><th>${t('dlq.colWhen')}</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`}`;

    view().querySelectorAll('[data-requeue]').forEach(b => b.onclick = () =>
        op(() => api(`/api/dlq/${b.dataset.requeue}/requeue`, { method: 'POST' }), dlqList));
    view().querySelectorAll('[data-delete]').forEach(b => b.onclick = () =>
        op(() => api(`/api/dlq/${b.dataset.delete}`, { method: 'DELETE' }), dlqList));
}

const EDITOR_TEMPLATE = `name: my-workflow
trigger:
  webhook: { path: "my-workflow" }
  # or: cron: "0 9 * * *"
  # or: poll: { interval: 5m, http: { url: "https://..." }, fire_when: "changed" }
steps:
  - name: fetch
    action: http
    with:
      method: GET
      url: "https://example.com/api"

  - name: notify
    needs: [fetch]
    if: "{{ steps.fetch.status == 200 }}"
    action: telegram
    with:
      chat_id: "\${TELEGRAM_CHAT_ID}"
      text: "Result: {{ steps.fetch.body }}"
`;

/** Editor: textarea + line numbers + tab handling; 400s render inline. */
export async function editorView(id) {
    const existing = id ? await api(`/api/workflows/${id}`) : null;
    view().innerHTML = `
        <h1>${existing ? `${t('editor.edit')} <span class="mono">${esc(existing.name)}</span>` : t('editor.new')}</h1>
        <div class="editor-wrap">
            <pre class="gutter" id="gutter" aria-hidden="true"></pre>
            <textarea id="yaml-editor" spellcheck="false" autocomplete="off"></textarea>
        </div>
        <div id="editor-error" class="editor-error" hidden></div>
        <div class="toolbar">
            <button id="save-btn">${existing ? t('editor.save') : t('editor.create')}</button>
            <button id="preview-btn">${t('common.previewBtn')}</button>
            <a class="btn" href="${existing ? `#/wf/${id}` : '#/'}">${t('common.cancel')}</a>
        </div>
        <div id="preview-result"></div>`;

    const textarea = document.getElementById('yaml-editor');
    const gutter = document.getElementById('gutter');
    const imported = existing ? null : sessionStorage.getItem('potok-import-template');
    if (imported) sessionStorage.removeItem('potok-import-template');
    textarea.value = existing ? existing.yamlSource : (imported ?? EDITOR_TEMPLATE);

    // surface what the user must fill in after importing a template
    const placeholders = [...new Set([
        ...textarea.value.matchAll(/\$\{([A-Z_][A-Z0-9_]*)\}/g),
    ].map(m => m[0]))];
    if (imported && placeholders.length) {
        const note = document.createElement('div');
        note.className = 'flash';
        note.textContent = t('editor.fillIn', { list: placeholders.join(', ') });
        view().insertBefore(note, view().children[1]);
    }

    const syncGutter = () => {
        const lines = textarea.value.split('\n').length;
        gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    };
    textarea.addEventListener('input', syncGutter);
    textarea.addEventListener('scroll', () => { gutter.scrollTop = textarea.scrollTop; });
    textarea.addEventListener('keydown', e => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const { selectionStart: s, selectionEnd: end } = textarea;
            textarea.setRangeText('  ', s, end, 'end');
            syncGutter();
        }
    });
    syncGutter();

    document.getElementById('preview-btn').onclick = () =>
        runPreview(textarea.value, document.getElementById('preview-result'));

    document.getElementById('save-btn').onclick = async () => {
        const errorBox = document.getElementById('editor-error');
        errorBox.hidden = true;
        try {
            const saved = existing
                ? await apiYaml(`/api/workflows/${id}`, 'PUT', textarea.value)
                : await apiYaml('/api/workflows', 'POST', textarea.value);
            location.hash = `#/wf/${saved.id}`;
        } catch (e) {
            errorBox.textContent = `✗ ${e.message}`;
            errorBox.hidden = false;
        }
    };
}

export async function tokensView() {
    const tokens = await api('/api/tokens');
    const rows = tokens.map(tok => `<tr>
        <td>${esc(tok.name)}</td>
        <td class="muted">${fmtTime(tok.createdAt)}</td>
        <td class="muted">${tok.lastUsedAt ? fmtTime(tok.lastUsedAt) : t('common.never')}</td>
        <td>${tok.revokedAt
            ? `<span class="status disabled">${t('tokens.revoked')}</span>`
            : `<span class="status enabled">${t('tokens.active')}</span>`}</td>
        <td>${tok.revokedAt ? '' : `<button class="danger" data-revoke="${tok.id}">${t('common.revoke')}</button>`}</td>
    </tr>`).join('');

    view().innerHTML = `<h1>${t('tokens.title')}</h1>
        <div class="toolbar">
            <input id="token-name" placeholder="${t('tokens.namePlaceholder')}">
            <button id="token-create">${t('tokens.create')}</button>
        </div>
        ${tokens.length === 0 ? `<div class="empty">${t('tokens.empty')}</div>` : `
        <table>
            <thead><tr><th>${t('tokens.colName')}</th><th>${t('tokens.colCreated')}</th><th>${t('tokens.colLastUsed')}</th><th>${t('tokens.colState')}</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`}
        <dialog id="token-dialog">
            <h2>${t('tokens.createdTitle')}</h2>
            <p class="muted">${t('tokens.copyOnce')}</p>
            <pre class="yaml" id="token-value"></pre>
            <button id="token-close">${t('tokens.done')}</button>
        </dialog>`;

    document.getElementById('token-create').onclick = async () => {
        const name = document.getElementById('token-name').value.trim();
        if (!name) { flash(t('tokens.nameRequired')); return; }
        try {
            const created = await api('/api/tokens', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name }),
            });
            document.getElementById('token-value').textContent = created.token;
            const dialog = document.getElementById('token-dialog');
            document.getElementById('token-close').onclick = () => { dialog.close(); tokensView(); };
            dialog.showModal();
        } catch (e) {
            flash(e.message);
        }
    };
    view().querySelectorAll('[data-revoke]').forEach(b => b.onclick = () =>
        op(() => api(`/api/tokens/${b.dataset.revoke}`, { method: 'DELETE' }), tokensView));
}

export async function refreshDlqBadge() {
    try {
        const data = await api('/api/dlq?size=1');
        const badge = document.getElementById('dlq-badge');
        badge.hidden = data.total === 0;
        badge.textContent = data.total;
    } catch { /* auth prompt in flight — badge refreshes next tick */ }
}

export async function refreshRecipientsBadge() {
    try {
        const data = await api('/api/recipients?size=1&status=PENDING');
        const badge = document.getElementById('recipients-badge');
        badge.hidden = data.pending === 0;
        badge.textContent = data.pending;
    } catch { /* see DLQ badge */ }
}

/**
 * Recipients page. Routes WHO RECEIVES telegram messages — NOT access. Auth
 * to Potok stays X-API-Key / api_token regardless of who is approved here.
 */
export async function recipientsView(filter = 'ALL') {
    const path = filter === 'ALL' ? '/api/recipients?size=200'
        : `/api/recipients?size=200&status=${filter}`;
    const [data, settings] = await Promise.all([
        api(path),
        api('/api/settings'),
    ]);

    const statusChip = s => `<span class="status ${esc(s)}">${esc(statusLabel('rstatus', s))}</span>`;
    const rowActions = r => {
        const buttons = [];
        if (r.status !== 'APPROVED') {
            buttons.push(`<button data-approve="${r.id}">${r.status === 'REVOKED' ? t('recipients.reapprove') : t('recipients.approve')}</button>`);
        }
        if (r.status !== 'REVOKED') {
            buttons.push(`<button class="danger" data-revoke="${r.id}">${t('common.revoke')}</button>`);
        }
        buttons.push(`<button class="danger" data-delete="${r.id}">${t('common.delete')}</button>`);
        return buttons.join(' ');
    };

    const rows = data.items.map(r => `<tr>
        <td>${esc(r.displayName)}</td>
        <td class="mono muted">${esc(r.chatIdMasked)}</td>
        <td>${statusChip(r.status)}</td>
        <td class="muted">${fmtTime(r.lastSeenAt)}</td>
        <td class="muted">${fmtTime(r.createdAt)}</td>
        <td>${rowActions(r)}</td>
    </tr>`).join('');

    const filterButton = (label, value) =>
        `<button data-filter="${value}" ${value === filter ? 'disabled' : ''}>${label}</button>`;

    view().innerHTML = `<h1>${t('recipients.title')}</h1>
        <div class="card">
            <p class="muted" style="margin:0 0 0.5rem 0">
                ${t('recipients.introHtml')}
            </p>
            <label style="display:flex; gap:0.5rem; align-items:center; cursor:pointer">
                <input type="checkbox" id="auto-approve" ${settings.telegram_auto_approve ? 'checked' : ''}>
                <span>${t('recipients.autoApprove')}
                    <span class="muted">${t('recipients.autoApproveHint')}</span>
                </span>
            </label>
        </div>
        <div class="toolbar">
            ${filterButton(t('recipients.all', { n: data.pending + data.approved + data.revoked }), 'ALL')}
            ${filterButton(t('recipients.pending', { n: data.pending }), 'PENDING')}
            ${filterButton(t('recipients.approved', { n: data.approved }), 'APPROVED')}
            ${filterButton(t('recipients.revoked', { n: data.revoked }), 'REVOKED')}
        </div>
        ${data.items.length === 0 ? `<div class="empty">
            ${filter === 'ALL'
                ? t('recipients.emptyAll')
                : t(`recipients.empty.${filter}`)}
        </div>` : `
        <table>
            <thead><tr>
                <th>${t('recipients.colName')}</th><th>${t('recipients.colChat')}</th><th>${t('recipients.colStatus')}</th>
                <th>${t('recipients.colLastSeen')}</th><th>${t('recipients.colCreated')}</th><th></th>
            </tr></thead>
            <tbody>${rows}</tbody>
        </table>`}`;

    document.getElementById('auto-approve').onchange = async e => {
        try {
            await api('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ telegram_auto_approve: e.target.checked }),
            });
        } catch (err) {
            flash(err.message);
            e.target.checked = !e.target.checked;
        }
    };
    view().querySelectorAll('[data-filter]').forEach(b => b.onclick = () => recipientsView(b.dataset.filter));
    view().querySelectorAll('[data-approve]').forEach(b => b.onclick = () =>
        op(() => api(`/api/recipients/${b.dataset.approve}/approve`, { method: 'POST' }),
            () => recipientsView(filter)));
    view().querySelectorAll('[data-revoke]').forEach(b => b.onclick = () =>
        op(() => api(`/api/recipients/${b.dataset.revoke}/revoke`, { method: 'POST' }),
            () => recipientsView(filter)));
    view().querySelectorAll('[data-delete]').forEach(b => b.onclick = () =>
        op(() => api(`/api/recipients/${b.dataset.delete}`, { method: 'DELETE' }),
            () => recipientsView(filter)));
}

/**
 * Settings → Email (SMTP). The password is write-only: when one is stored the
 * UI shows "configured" and a Change toggle; the field is sent only when the
 * operator types a new one. GET never returns the secret.
 */
export async function settingsView() {
    const cfg = await api('/api/settings/smtp');

    const envBanner = cfg.source === 'env'
        ? `<div class="card" style="border-color:var(--accent)">
               ${t('settings.envBannerHtml')}
           </div>`
        : '';

    const passwordField = cfg.password_set
        ? `<div id="pw-set" class="row" style="align-items:center; gap:0.5rem">
               <span class="mono muted">${t('settings.configured')}</span>
               <button type="button" id="pw-change">${t('settings.change')}</button>
           </div>
           <input id="smtp-password" type="password" hidden
                  placeholder="${t('settings.passwordPlaceholder')}">`
        : `<input id="smtp-password" type="password"
                  placeholder="${t('settings.passwordPlaceholder')}">`;

    view().innerHTML = `<h1>${t('settings.title')}</h1>
        <h2 style="margin-bottom:0.5rem">${t('settings.smtpTitle')}</h2>
        <p class="muted" style="margin:0 0 1rem 0">
            ${t('settings.introHtml')}
        </p>
        ${envBanner}
        <div class="card">
            <form id="smtp-form" class="form-grid">
                <label>${t('settings.host')} <input id="smtp-host" value="${esc(cfg.host)}" placeholder="smtp.gmail.com"></label>
                <label>${t('settings.port')} <input id="smtp-port" type="number" value="${esc(cfg.port)}"></label>
                <label>${t('settings.username')} <input id="smtp-username" value="${esc(cfg.username)}" placeholder="you@gmail.com"></label>
                <label>${t('settings.from')} <input id="smtp-from" value="${esc(cfg.from)}" placeholder="${t('settings.fromPlaceholder')}"></label>
                <label class="row" style="gap:0.5rem; align-items:center">
                    <input id="smtp-starttls" type="checkbox" ${cfg.starttls ? 'checked' : ''}> STARTTLS</label>
                <label class="row" style="gap:0.5rem; align-items:center">
                    <input id="smtp-auth" type="checkbox" ${cfg.auth ? 'checked' : ''}> ${t('settings.auth')}</label>
                <label>${t('settings.password')} ${passwordField}</label>
                <div class="row" style="gap:0.5rem; margin-top:0.5rem">
                    <button type="submit">${t('settings.save')}</button>
                    <button type="button" id="smtp-test">${t('settings.test')}</button>
                    <button type="button" class="danger" id="smtp-clear">${t('settings.clear')}</button>
                </div>
                <div id="smtp-status" class="muted"></div>
            </form>
        </div>`;

    const status = document.getElementById('smtp-status');
    const setStatus = (msg, ok) => {
        status.textContent = msg;
        status.style.color = ok ? 'var(--ok)' : 'var(--fail)';
    };

    const changeBtn = document.getElementById('pw-change');
    if (changeBtn) {
        changeBtn.onclick = () => {
            document.getElementById('pw-set').hidden = true;
            const input = document.getElementById('smtp-password');
            input.hidden = false;
            input.focus();
        };
    }

    document.getElementById('smtp-form').onsubmit = async e => {
        e.preventDefault();
        const pw = document.getElementById('smtp-password').value;
        const body = {
            host: document.getElementById('smtp-host').value.trim(),
            port: Number(document.getElementById('smtp-port').value) || 587,
            username: document.getElementById('smtp-username').value.trim(),
            from: document.getElementById('smtp-from').value.trim(),
            starttls: document.getElementById('smtp-starttls').checked,
            auth: document.getElementById('smtp-auth').checked,
        };
        if (pw) body.password = pw; // only send when the operator typed one
        try {
            await api('/api/settings/smtp', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            settingsView();
        } catch (err) {
            setStatus(err.message, false);
        }
    };

    document.getElementById('smtp-test').onclick = async () => {
        setStatus(t('settings.testing'), true);
        try {
            const result = await api('/api/settings/smtp/test', { method: 'POST' });
            setStatus(result.ok ? t('settings.testOk') : `⚠️ ${result.error}`, result.ok);
        } catch (err) {
            setStatus(err.message, false);
        }
    };

    document.getElementById('smtp-clear').onclick = () =>
        op(() => api('/api/settings/smtp', { method: 'DELETE' }), () => settingsView());
}
