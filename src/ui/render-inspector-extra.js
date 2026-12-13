/**
 * Deferred Right Inspector Pane Renderers:
 *  - Railroad Diagram, Match Information, Quick Reference, Gemini AI Assistant, API/MCP.
 */

import '../styles/extra.css';
import { escapeHtml } from '../core/utils.js';
import { buildExplanationTree } from '../core/explainer.js';
import { QUICK_REFERENCE } from '../core/library.js';
import { executeMatch } from '../core/matcher.js';
import { icon } from './icons.js';

const WORKER_BASE_URL = 'https://neon-regex-api.6j.workers.dev';
const FREE_MODEL_ID = 'gemini-3.5-flash-lite';

/**
 * Safe minimal Markdown renderer for AI prose (escapes ALL HTML FIRST to prevent XSS).
 */
export function renderSafeMarkdown(rawText) {
  const cleaned = String(rawText || '').replace(/\u0000/g, '');
  const escaped = escapeHtml(cleaned);
  // Extract fenced code blocks safely using null-byte sentinels that cannot appear in cleaned input
  const codeBlocks = [];
  const withPlaceholders = escaped.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, (_, body) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${body}</code></pre>`);
    return `\u0000CB${idx}\u0000`;
  });

  const formatted = withPlaceholders
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^### (.+)$/gm, '<div style="font-weight:700;margin-top:6px;">$1</div>')
    .replace(/^## (.+)$/gm, '<div style="font-weight:700;font-size:13px;margin-top:8px;">$1</div>')
    .replace(/^\s*[-*] (.+)$/gm, '• $1')
    .replace(/\n{2,}/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');

  return formatted.replace(/\u0000CB(\d+)\u0000/g, (_, i) => codeBlocks[Number(i)] || '');
}

export function renderDiagramPanel(state, ast, t, buildSvgFn = null) {
  if (!state.pattern) {
    return `<div class="empty-state">${escapeHtml(t('diag.empty'))}</div>`;
  }
  if (!buildSvgFn) {
    return `<div class="empty-state">Loading diagram...</div>`;
  }
  const { svg } = buildSvgFn(ast, { theme: state.theme, includeBg: false });
  const pct = Math.round(state.diagramZoom * 100);
  return `
    <div class="diagram-toolbar">
      <div class="statusbar-group">
        <button type="button" class="icon-btn" data-action="diag-zoom-out" aria-label="Zoom out" style="width:28px;height:28px;">${icon('zoomOut', 14)}</button>
        <span class="mono" style="font-size:11.5px;min-width:40px;text-align:center;">${pct}%</span>
        <button type="button" class="icon-btn" data-action="diag-zoom-in" aria-label="Zoom in" style="width:28px;height:28px;">${icon('zoomIn', 14)}</button>
        <button type="button" class="btn btn-sm btn-ghost" data-action="diag-zoom-reset">1:1</button>
      </div>
      <div class="statusbar-group">
        <button type="button" class="btn btn-sm" data-action="diag-export-svg">${icon('download', 13)} ${escapeHtml(t('diag.exportSvg'))}</button>
        <button type="button" class="btn btn-sm" data-action="diag-export-png">${icon('image', 13)} ${escapeHtml(t('diag.exportPng'))}</button>
        <button type="button" class="icon-btn" data-action="open-modal" data-modal="diagram-full" aria-label="${escapeHtml(t('diag.fullscreen'))}" style="width:28px;height:28px;">${icon('fullscreen', 14)}</button>
      </div>
    </div>
    <p style="margin:0 0 8px;font-size:11.5px;color:var(--text-muted);">${escapeHtml(t('diag.hint'))}</p>
    <div class="diagram-stage" id="diagram-stage">
      <div class="diagram-inner" style="transform:scale(${state.diagramZoom});">${svg}</div>
    </div>
  `;
}

export function renderMatchesPanel(state, matchResult, t) {
  const list = matchResult?.matches || [];
  if (!list.length) {
    return `<div class="empty-state">${escapeHtml(t('match.empty'))}</div>`;
  }
  const shown = list.slice(0, 200);
  const cards = shown
    .map((m, idx) => {
      const gRows = (m.groups || [])
        .map((g) => {
          const cIdx = ((g.index - 1) % 6) + 1;
          const label = g.name ? `${g.name} (#${g.index})` : t('match.group', { n: g.index });
          const span = g.participated && g.start >= 0 ? `${g.start}-${g.end}` : '—';
          const val = !g.participated
            ? `<span style="color:var(--text-muted);font-style:italic;">${escapeHtml(t('match.notParticipated'))}</span>`
            : g.value === ''
              ? `<span style="color:var(--text-muted);font-style:italic;">${escapeHtml(t('match.emptyVal'))}</span>`
              : escapeHtml(g.value);
          return `<div class="match-row">
            <span class="match-row-label" style="color:var(--g${cIdx});" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
            <span class="match-row-span">${span}</span>
            <span class="match-row-val">${val}</span>
          </div>`;
        })
        .join('');

      const fullVal = m.value === ''
        ? `<span style="color:var(--text-muted);font-style:italic;">${escapeHtml(t('match.emptyVal'))}</span>`
        : escapeHtml(m.value);

      return `<div class="match-card">
        <button type="button" class="match-card-head" style="width:100%;" data-action="focus-match" data-idx="${idx}">
          <span>${escapeHtml(t('match.item', { n: idx + 1 }))}</span>
          <span class="mono">${m.start}–${m.end}</span>
        </button>
        <div class="match-row">
          <span class="match-row-label">${escapeHtml(t('match.full'))}</span>
          <span class="match-row-span">${m.start}-${m.end}</span>
          <span class="match-row-val">${fullVal}</span>
        </div>
        ${gRows}
      </div>`;
    })
    .join('');

  const more =
    list.length > shown.length
      ? `<div class="empty-state" style="padding:10px;">+${list.length - shown.length} more matches (use Export Matches to download all)</div>`
      : '';
  return cards + more;
}

export function renderQuickRefPanel(state, t) {
  const q = (state.qrSearch || '').trim().toLowerCase();
  const cat = state.qrCategory || 'all';
  const cats = ['all', 'common', 'anchors', 'classes', 'quantifiers', 'groups', 'escapes', 'substitution'];

  const filtered = QUICK_REFERENCE.filter((g) => cat === 'all' || g.category === cat)
    .flatMap((g) =>
      g.items
        .map((it) => ({ ...it, category: g.category, desc: t(it.descKey) }))
        .filter((it) => !q || it.token.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q))
    );

  return `
    <input id="qr-search-input" type="search" class="field-input" value="${escapeHtml(state.qrSearch)}" placeholder="${escapeHtml(t('qr.search'))}" aria-label="${escapeHtml(t('qr.search'))}" />
    <div class="qr-cats" role="group" aria-label="Categories">
      ${cats
        .map(
          (c) =>
            `<button type="button" class="qr-chip ${cat === c ? 'is-active' : ''}" data-action="qr-cat" data-cat="${c}">${escapeHtml(t(`qr.cat.${c}`))}</button>`
        )
        .join('')}
    </div>
    <p style="margin:0 0 6px;font-size:11px;color:var(--text-muted);">${escapeHtml(t('qr.insertHint'))}</p>
    <div>
      ${filtered
        .map(
          (it) => `<button type="button" class="qr-item" data-action="qr-insert" data-insert="${escapeHtml(it.insert)}" data-offset="${it.cursorOffset || 0}">
            <code>${escapeHtml(it.token)}</code>
            <span style="text-align:right;">${escapeHtml(it.desc)}</span>
          </button>`
        )
        .join('')}
    </div>
  `;
}

export function renderAiPanel(state, activeInput, t) {
  const hasUserKey = Boolean(state.userApiKey && state.userApiKey.trim());
  const activeModel = hasUserKey ? (state.customModel || state.byokModel || FREE_MODEL_ID) : FREE_MODEL_ID;
  const tierLabel = hasUserKey ? t('ai.tierByok', { model: activeModel }) : t('ai.tierFree');

  const welcomeHtml = `
    <div class="ai-msg ai-msg-model">
      <div style="font-weight:700;margin-bottom:4px;display:flex;align-items:center;gap:6px;color:var(--accent);">${icon('sparkle', 14)} ${escapeHtml(t('ai.title'))}</div>
      <div style="color:var(--text-secondary);">${escapeHtml(t('ai.welcome'))}</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:6px;line-height:1.5;">
        ${escapeHtml(t('ai.byokNote'))}
        <div style="margin-top:4px;">
          ${escapeHtml(t('settings.getKeyHint'))}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="font-weight:700;text-decoration:underline;">https://aistudio.google.com/apikey ↗</a>
        </div>
      </div>
      <div class="ai-chips">
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="gen">${escapeHtml(t('ai.chipGen'))}</button>
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="explain">${escapeHtml(t('ai.chipExplain'))}</button>
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="optimize">${escapeHtml(t('ai.chipOptimize'))}</button>
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="tests">${escapeHtml(t('ai.chipTests'))}</button>
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="fix">${escapeHtml(t('ai.chipFixFail'))}</button>
        <button type="button" class="ai-chip" data-action="ai-chip" data-chip="pipeline">${escapeHtml(t('ai.chipPipeline'))}</button>
      </div>
    </div>
  `;

  const msgHtml = state.aiMessages
    .map((m, idx) => {
      if (m.role === 'user') {
        return `<div class="ai-msg ai-msg-user">${escapeHtml(m.text)}</div>`;
      }
      if (m.role === 'error') {
        const isKeyRelated =
          m.code === 'FREE_KEY_UNAVAILABLE' ||
          m.code === 'FREE_KEY_QUOTA' ||
          m.code === 'BYOK_KEY_INVALID' ||
          /API key not valid|API_KEY_INVALID|API key expired|quota/i.test(m.text || '');
        const friendlyMsg =
          m.code === 'FREE_KEY_QUOTA'
            ? t('ai.errFreeKeyQuota')
            : m.code === 'BYOK_KEY_INVALID'
              ? t('ai.errInvalidByokKey')
              : isKeyRelated
                ? t('ai.errFreeKeyUnavailable')
                : m.text;
        const recoveryHtml = isKeyRelated
          ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary" style="text-decoration:none;">${escapeHtml(t('ai.getKeyBtn'))} ↗</a>
              <button type="button" class="btn btn-sm" data-action="open-modal" data-modal="settings">${icon('key', 13)} ${escapeHtml(t('ai.keyBtn'))}</button>
            </div>`
          : '';
        return `<div class="ai-msg ai-msg-error"><div style="display:flex;align-items:flex-start;gap:6px;">${icon('alert', 15)}<span>${escapeHtml(friendlyMsg)}</span></div>${recoveryHtml}</div>`;
      }

      let actionCard = '';
      if (m.action) {
        const a = m.action;
        let previewBadge = '';
        if (typeof a.pattern === 'string') {
          const check = executeMatch(
            a.pattern,
            a.flags ?? state.flags,
            a.flavor || state.flavor,
            activeInput?.text || '',
            500
          );
          previewBadge = check.ok
            ? `<span class="pill pill-success">${escapeHtml(t('ai.previewMatches', { n: check.matches.length }))}</span>`
            : `<span class="pill pill-warn">${escapeHtml(t('ai.previewError', { err: check.error }))}</span>`;
        }
        actionCard = `<div class="ai-action-card">
          ${typeof a.pattern === 'string' ? `<div class="ai-action-pattern">/${escapeHtml(a.pattern)}/${escapeHtml(a.flags ?? state.flags)}</div>${previewBadge}` : ''}
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;">
            ${typeof a.pattern === 'string' ? `<button type="button" class="btn btn-sm btn-primary" data-action="ai-apply-pattern" data-msg="${idx}">${escapeHtml(t('ai.applyPattern'))}</button>` : ''}
            ${Array.isArray(a.testStrings) && a.testStrings.length ? `<button type="button" class="btn btn-sm" data-action="ai-apply-inputs" data-msg="${idx}">${escapeHtml(t('ai.addInputs', { n: a.testStrings.length }))}</button>` : ''}
            ${Array.isArray(a.unitTests) && a.unitTests.length ? `<button type="button" class="btn btn-sm" data-action="ai-apply-tests" data-msg="${idx}">${escapeHtml(t('ai.addTests', { n: a.unitTests.length }))}</button>` : ''}
            ${Array.isArray(a.pipeline) && a.pipeline.length ? `<button type="button" class="btn btn-sm btn-primary" data-action="ai-apply-pipeline" data-msg="${idx}">${escapeHtml(t('ai.applyPipeline', { n: a.pipeline.length }))}</button>` : ''}
          </div>
        </div>`;
      }

      const meta = m.model
        ? `<div style="margin-top:6px;font-size:10.5px;color:var(--text-muted);font-family:var(--font-mono);">${escapeHtml(m.tier === 'byok' ? 'BYOK' : 'FREE')} · ${escapeHtml(m.model)}${m.usage ? ` · ${m.usage.promptTokens + m.usage.outputTokens} tok` : ''}</div>`
        : '';

      return `<div class="ai-msg ai-msg-model"><div class="ai-prose">${renderSafeMarkdown(m.prose || m.text)}</div>${actionCard}${meta}</div>`;
    })
    .join('');

  const loadingHtml = state.aiLoading
    ? `<div class="ai-msg ai-msg-model" style="color:var(--accent);font-weight:600;">${icon('sparkle', 14)} ${escapeHtml(t('ai.thinking'))}</div>`
    : '';

  return `
    <div class="ai-shell">
      <div class="ai-tier-bar">
        <span class="pill ${hasUserKey ? 'pill-info' : 'pill-accent'}" style="max-width:210px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(tierLabel)}</span>
        <div class="statusbar-group">
          <button type="button" class="btn btn-sm btn-ghost" data-action="open-modal" data-modal="settings">${icon('key', 13)} ${escapeHtml(t('ai.keyBtn'))}</button>
          ${state.aiMessages.length ? `<button type="button" class="btn btn-sm btn-ghost" data-action="ai-clear">${escapeHtml(t('ai.clearChat'))}</button>` : ''}
        </div>
      </div>
      <div class="ai-messages" id="ai-messages">
        ${state.aiMessages.length ? msgHtml : welcomeHtml}
        ${loadingHtml}
      </div>
      <div class="ai-composer">
        <div class="ai-attach-row" role="group" aria-label="Context attachments">
          <button type="button" class="attach-pill ${state.aiAttach.pattern ? 'is-on' : ''}" data-action="ai-toggle-attach" data-key="pattern">${icon('paperclip', 11)} ${escapeHtml(t('ai.attachPattern'))}</button>
          <button type="button" class="attach-pill ${state.aiAttach.inputs ? 'is-on' : ''}" data-action="ai-toggle-attach" data-key="inputs">${icon('paperclip', 11)} ${escapeHtml(t('ai.attachInputs'))} (${state.inputs.length})</button>
          <button type="button" class="attach-pill ${state.aiAttach.tests ? 'is-on' : ''}" data-action="ai-toggle-attach" data-key="tests">${icon('paperclip', 11)} ${escapeHtml(t('ai.attachTests'))} (${state.unitTests.length})</button>
          <button type="button" class="attach-pill ${state.aiAttach.pipeline ? 'is-on' : ''}" data-action="ai-toggle-attach" data-key="pipeline">${icon('paperclip', 11)} ${escapeHtml(t('ai.attachPipeline'))} (${state.pipelineLayers.length})</button>
        </div>
        <div class="ai-input-row">
          <textarea id="ai-draft-input" class="field-textarea" rows="2" placeholder="${escapeHtml(t('ai.placeholder'))}" aria-label="${escapeHtml(t('ai.title'))}">${escapeHtml(state.aiDraft)}</textarea>
          ${
            state.aiLoading
              ? `<button type="button" class="btn btn-danger" style="height:40px;" data-action="ai-stop">${escapeHtml(t('ai.stop'))}</button>`
              : `<button type="button" class="btn btn-primary" style="height:40px;" data-action="ai-send" aria-label="${escapeHtml(t('ai.send'))}">${icon('send', 14)}</button>`
          }
        </div>
      </div>
    </div>
  `;
}

export function renderApiMcpPanel(state, ast, t) {
  const tree = buildExplanationTree(ast, state.flags, t);
  const payload = JSON.stringify(tree, null, 2);
  const curlCmd = `curl -X POST ${WORKER_BASE_URL}/api/explain \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({ pattern: state.pattern, flags: state.flags, flavor: state.flavor }).replace(/'/g, "'\\''")}'`;
  const mcpConfig = JSON.stringify(
    {
      name: 'neon-regex-workspace',
      version: '1.0.0',
      flavor: state.flavor,
      pattern: state.pattern,
      flags: state.flags,
      explainEndpoint: `${WORKER_BASE_URL}/api/explain`,
      inputs: state.inputs.map((i) => ({ name: i.name, length: i.text.length })),
      unitTestsCount: state.unitTests.length,
      pipelineLayersCount: state.pipelineLayers.length,
    },
    null,
    2
  );

  return `
    <p style="margin:0 0 10px;font-size:12px;color:var(--text-secondary);line-height:1.5;">${escapeHtml(t('api.desc'))}</p>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-primary" data-action="copy-api-json">${icon('copy', 13)} ${escapeHtml(t('api.copyJson'))}</button>
      <button type="button" class="btn btn-sm" data-action="copy-api-curl">${icon('terminal', 13)} ${escapeHtml(t('api.copyCurl'))}</button>
      <button type="button" class="btn btn-sm" data-action="copy-api-mcp">${icon('api', 13)} ${escapeHtml(t('api.copyMcp'))}</button>
    </div>
    <div class="stat-label" style="margin-bottom:4px;">REST API (cURL)</div>
    <pre class="code-block" style="max-height:110px;font-size:11px;margin-bottom:10px;" id="api-curl-pre">${escapeHtml(curlCmd)}</pre>
    <div class="stat-label" style="margin-bottom:4px;">MCP Workspace Context</div>
    <pre class="code-block" style="max-height:130px;font-size:11px;margin-bottom:10px;" id="api-mcp-pre">${escapeHtml(mcpConfig)}</pre>
    <div class="stat-label" style="margin-bottom:4px;">Live AST Explanation JSON</div>
    <pre class="code-block" style="max-height:260px;font-size:11px;" id="api-json-pre">${escapeHtml(payload)}</pre>
  `;
}
