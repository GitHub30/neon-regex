/**
 * Full-screen Text Pipeline Workspace Renderer (Unlimited layers — Regex101 Pro feature, 100% free!).
 */

import '../styles/extra.css';
import { PIPELINE_OPS, PIPELINE_PRESETS, runTextPipeline } from '../core/pipeline.js';
import { escapeHtml, formatDuration } from '../core/utils.js';
import { renderDiffHtml } from './render-editor-modes.js';
import { icon } from './icons.js';

function renderLayerFields(layer) {
  const c = layer.config || {};
  const id = escapeHtml(layer.id);
  const inp = (key, label, val, placeholder = '', mono = true) =>
    `<label class="stat-label">${escapeHtml(label)}<input type="text" class="field-input ${mono ? 'mono' : ''}" style="min-height:28px;font-size:12px;margin-top:2px;" data-pipe-id="${id}" data-pipe-key="${key}" value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(placeholder)}" spellcheck="false"/></label>`;
  const chk = (key, label, checked) =>
    `<label class="check-label" style="font-size:11.5px;margin-top:4px;"><input type="checkbox" data-pipe-id="${id}" data-pipe-key="${key}" ${checked ? 'checked' : ''}/> ${escapeHtml(label)}</label>`;
  const sel = (key, label, val, options) =>
    `<label class="stat-label">${escapeHtml(label)}<select class="field-select" style="min-height:28px;font-size:12px;margin-top:2px;" data-pipe-id="${id}" data-pipe-key="${key}">${options.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label>`;

  switch (layer.op) {
    case 'regex_replace':
      return `<div class="pipe-layer-fields">
        ${inp('pattern', 'Pattern', c.pattern, '\\s+')}
        ${inp('flags', 'Flags', c.flags, 'gm')}
        ${inp('replacement', 'Replace', c.replacement, '$1')}
      </div>`;
    case 'regex_extract':
      return `<div class="pipe-layer-fields">
        ${inp('pattern', 'Pattern', c.pattern, '\\w+')}
        ${inp('flags', 'Flags', c.flags, 'gm')}
        ${inp('template', 'Format', c.template, '$0\\n')}
      </div>${chk('unique', 'Unique only', c.unique)}`;
    case 'filter_lines':
      return `<div class="pipe-layer-fields">
        ${inp('pattern', 'Pattern', c.pattern, 'ERROR')}
        ${inp('flags', 'Flags', c.flags, 'i')}
        ${sel('mode', 'Action', c.mode, [['keep', 'Keep matching'], ['remove', 'Remove matching']])}
      </div>`;
    case 'sort_lines':
      return `<div class="pipe-layer-fields">
        ${sel('order', 'Order', c.order, [['asc', 'A → Z'], ['desc', 'Z → A'], ['length', 'By length']])}
      </div><div class="statusbar-group">${chk('numeric', 'Numeric', c.numeric)}${chk('insensitive', 'Ignore case', c.insensitive)}</div>`;
    case 'dedupe_lines':
      return `<div class="statusbar-group">${chk('insensitive', 'Ignore case', c.insensitive)}${chk('showCount', 'Show counts', c.showCount)}</div>`;
    case 'trim_whitespace':
      return `<div class="pipe-layer-fields">
        ${sel('mode', 'Mode', c.mode, [['trimLines', 'Trim both'], ['trimStart', 'Trim start'], ['trimEnd', 'Trim end'], ['collapseSpaces', 'Collapse spaces']])}
      </div>${chk('removeEmpty', 'Remove empty lines', c.removeEmpty)}`;
    case 'case_transform':
      return `<div class="pipe-layer-fields">
        ${sel('style', 'Style', c.style, [['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['title', 'Title Case'], ['camel', 'camelCase'], ['snake', 'snake_case'], ['kebab', 'kebab-case']])}
      </div>`;
    case 'split_join':
      return `<div class="pipe-layer-fields">
        ${inp('splitBy', 'Split by', c.splitBy, ',')}
        ${inp('joinBy', 'Join with', c.joinBy, '\\n')}
      </div>${chk('useRegex', 'Use regex split', c.useRegex)}`;
    case 'prefix_suffix':
      return `<div class="pipe-layer-fields">
        ${inp('prefix', 'Prefix', c.prefix, '- ')}
        ${inp('suffix', 'Suffix', c.suffix, ';')}
        ${inp('startAt', 'Start #', c.startAt, '1')}
      </div>${chk('lineNumbers', 'Add line numbers', c.lineNumbers)}`;
    case 'encode_decode':
      return `<div class="pipe-layer-fields">
        ${sel('codec', 'Codec', c.codec, [
          ['url_encode', 'URL Encode'],
          ['url_decode', 'URL Decode'],
          ['base64_encode', 'Base64 Encode'],
          ['base64_decode', 'Base64 Decode'],
          ['html_encode', 'HTML Entities Encode'],
          ['html_decode', 'HTML Entities Decode'],
          ['json_escape', 'JSON String Escape'],
          ['json_unescape', 'JSON String Unescape'],
          ['unicode_escape', 'Unicode \\uXXXX Escape'],
        ])}
      </div>`;
    case 'json_transform':
      return `<div class="pipe-layer-fields">
        ${sel('action', 'Action', c.action, [['pretty', 'Pretty Print'], ['minify', 'Minify'], ['extract', 'Extract Path']])}
        ${c.action === 'extract' ? inp('path', 'Path', c.path, '$.users.name') : ''}
      </div>`;
    case 'csv_columns':
      return `<div class="pipe-layer-fields">
        ${inp('delimiter', 'In delim', c.delimiter, ',')}
        ${inp('columns', 'Cols (1-based)', c.columns, '1,3')}
        ${inp('outDelimiter', 'Out delim', c.outDelimiter, '\\t')}
      </div>`;
    case 'slice_lines':
      return `<div class="pipe-layer-fields">
        ${inp('start', 'From line', c.start, '1')}
        ${inp('end', 'To line', c.end, '100')}
      </div>${chk('reverse', 'Reverse order', c.reverse)}`;
    default:
      return '';
  }
}

export function renderPipelineView(state, t) {
  const result = runTextPipeline(state.pipelineInput, state.pipelineLayers);
  const selIdx = state.pipelineSelectedIdx;
  const inspectedStep =
    selIdx >= 0 && selIdx < result.steps.length ? result.steps[selIdx] : null;
  const shownBefore = inspectedStep ? inspectedStep.input : state.pipelineInput;
  const shownAfter = inspectedStep ? inspectedStep.output : result.finalOutput;
  const outTitle = inspectedStep
    ? t('pipe.layerOutput', { n: selIdx + 1 })
    : t('pipe.finalOutput');

  const expectedMatch =
    state.pipelineExpected &&
    state.pipelineExpected.length > 0 &&
    result.finalOutput === state.pipelineExpected;

  const layersHtml = state.pipelineLayers
    .map((layer, idx) => {
      const step = result.steps[idx];
      const cls = ['pipe-layer-card'];
      if (idx === selIdx) cls.push('is-selected');
      if (!layer.enabled) cls.push('is-disabled');
      if (step && step.error) cls.push('has-error');

      return `<div class="${cls.join(' ')}" data-pipe-card="${idx}">
        <div class="pipe-layer-head">
          <div class="statusbar-group" style="min-width:0;">
            <input type="checkbox" ${layer.enabled ? 'checked' : ''} data-action="pipe-toggle" data-idx="${idx}" aria-label="Enable layer ${idx + 1}" />
            <button type="button" style="font-size:12px;font-weight:700;color:var(--text-primary);text-align:left;" data-action="pipe-select" data-idx="${idx}">
              #${idx + 1} ${escapeHtml(t(`pipe.op.${layer.op}`))}
            </button>
          </div>
          <div class="statusbar-group">
            ${step ? `<span class="mono" style="font-size:10.5px;color:var(--text-muted);">${escapeHtml(step.info)} · ${escapeHtml(formatDuration(step.elapsedMs))}</span>` : ''}
            <button type="button" class="icon-btn" style="width:24px;height:24px;" data-action="pipe-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up', 13)}</button>
            <button type="button" class="icon-btn" style="width:24px;height:24px;" data-action="pipe-down" data-idx="${idx}" ${idx === state.pipelineLayers.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down', 13)}</button>
            <button type="button" class="icon-btn" style="width:24px;height:24px;" data-action="pipe-del" data-idx="${idx}" aria-label="${escapeHtml(t('common.delete'))}">${icon('trash', 13)}</button>
          </div>
        </div>
        ${renderLayerFields(layer)}
        ${step?.error ? `<div style="font-size:11.5px;color:var(--danger);font-family:var(--font-mono);">${escapeHtml(step.error)}</div>` : ''}
      </div>`;
    })
    .join('');

  return {
    result,
    html: `
      <div class="pipeline-view">
        <div class="pipeline-toolbar">
          <div>
            <div style="font-size:14px;font-weight:800;display:flex;align-items:center;gap:8px;">
              ${icon('pipeline', 16)} ${escapeHtml(t('pipe.title'))}
              <span class="pill pill-accent">${escapeHtml(t('pipe.layersCount', { n: state.pipelineLayers.length }))}</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">${escapeHtml(formatDuration(result.totalMs))}</span>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${escapeHtml(t('pipe.subtitle'))}</div>
          </div>
          <div class="statusbar-group" style="flex-wrap:wrap;">
            <select id="pipe-preset-select" class="field-select" style="width:auto;min-height:30px;font-size:12px;" aria-label="${escapeHtml(t('pipe.presets'))}">
              <option value="">${escapeHtml(t('pipe.presets'))}…</option>
              ${PIPELINE_PRESETS.map((p) => `<option value="${p.id}">${escapeHtml(t(p.titleKey))}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm" data-action="pipe-ask-ai" style="color:var(--accent);">${icon('sparkle', 13)} ${escapeHtml(t('pipe.askAi'))}</button>
            <button type="button" class="btn btn-sm" data-action="pipe-export-js">${icon('code', 13)} ${escapeHtml(t('pipe.exportJs'))}</button>
            <button type="button" class="btn btn-sm" data-action="pipe-export-json">${icon('download', 13)} ${escapeHtml(t('pipe.exportJson'))}</button>
          </div>
        </div>

        <div class="pipeline-grid">
          <section class="pipeline-col" aria-label="${escapeHtml(t('pipe.input'))}">
            <div class="card-bar">
              <label class="card-label" for="pipe-input-ta">${escapeHtml(t('pipe.input'))}</label>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">${state.pipelineInput.length} ch</span>
            </div>
            <textarea id="pipe-input-ta" class="field-textarea mono" style="flex:1;border:0;border-radius:0;resize:none;padding:10px 12px;font-size:12.5px;" spellcheck="false">${escapeHtml(state.pipelineInput)}</textarea>
            <div style="padding:8px 10px;border-top:1px solid var(--border-subtle);background:var(--bg-sidebar);">
              <label class="stat-label" style="display:flex;justify-content:space-between;">
                <span>${escapeHtml(t('pipe.expectedOutput'))}</span>
                ${state.pipelineExpected ? `<span class="pill ${expectedMatch ? 'pill-success' : 'pill-warn'}">${expectedMatch ? 'MATCH' : 'DIFF'}</span>` : ''}
              </label>
              <textarea id="pipe-expected-ta" class="field-textarea mono" style="min-height:48px;max-height:90px;margin-top:4px;font-size:11.5px;" placeholder="${escapeHtml(t('pipe.expectedPlaceholder'))}" spellcheck="false">${escapeHtml(state.pipelineExpected)}</textarea>
            </div>
          </section>

          <section class="pipeline-col" aria-label="${escapeHtml(t('pipe.addLayer'))}">
            <div class="card-bar">
              <span class="card-label">${escapeHtml(t('pipe.layersCount', { n: state.pipelineLayers.length }))}</span>
              <div class="statusbar-group">
                <select id="pipe-add-op-sel" class="field-select" style="width:auto;min-height:26px;font-size:11.5px;padding:2px 6px;" aria-label="Operation">
                  ${PIPELINE_OPS.map((o) => `<option value="${o.id}">${escapeHtml(t(o.labelKey))}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-sm btn-primary" data-action="pipe-add">${icon('plus', 13)} ${escapeHtml(t('pipe.addLayer'))}</button>
              </div>
            </div>
            <div class="pipeline-layers-scroll" id="pipe-layers-list">
              ${layersHtml || `<div class="empty-state">Add a layer above or pick a template.</div>`}
            </div>
          </section>

          <section class="pipeline-col" aria-label="${escapeHtml(outTitle)}">
            <div class="card-bar">
              <div class="statusbar-group">
                <span class="card-label">${escapeHtml(outTitle)}</span>
                ${inspectedStep ? `<button type="button" class="btn btn-sm btn-ghost" data-action="pipe-select" data-idx="-1">${escapeHtml(t('pipe.finalOutput'))}</button>` : ''}
              </div>
              <div class="statusbar-group">
                <button type="button" class="btn btn-sm ${state.pipelineView === 'text' ? 'btn-primary' : 'btn-ghost'}" data-action="pipe-view" data-value="text">${escapeHtml(t('pipe.viewText'))}</button>
                <button type="button" class="btn btn-sm ${state.pipelineView === 'diff' ? 'btn-primary' : 'btn-ghost'}" data-action="pipe-view" data-value="diff">${escapeHtml(t('pipe.viewDiff'))}</button>
                <button type="button" class="btn btn-sm" data-action="pipe-copy-out" aria-label="${escapeHtml(t('common.copy'))}">${icon('copy', 13)}</button>
                <button type="button" class="btn btn-sm" data-action="pipe-dl-out" aria-label="${escapeHtml(t('common.download'))}">${icon('download', 13)}</button>
              </div>
            </div>
            ${
              state.pipelineView === 'diff'
                ? `<div class="diff-view" id="pipe-output-box">${renderDiffHtml(shownBefore, shownAfter)}</div>`
                : `<pre class="mode-output-pre" id="pipe-output-box" style="font-size:12.5px;">${escapeHtml(shownAfter)}</pre>`
            }
          </section>
        </div>
      </div>
    `,
  };
}
