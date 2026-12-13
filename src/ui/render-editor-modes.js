/**
 * Mode sub-panel renderers (Substitution, Extraction, Unit Tests) and diff view.
 */

import '../styles/extra.css';
import { escapeHtml, diffLines, formatDuration } from '../core/utils.js';
import { executeSubstitution, executeExtraction, evaluateUnitTest } from '../core/matcher.js';
import { icon } from './icons.js';

export function renderDiffHtml(beforeText, afterText) {
  const rows = diffLines(beforeText, afterText);
  return rows
    .map((row) => {
      const sign = row.type === 'add' ? '+' : row.type === 'del' ? '−' : row.type === 'info' ? '·' : ' ';
      return `<div class="diff-line diff-line-${row.type}"><span class="diff-sign">${sign}</span><span>${escapeHtml(row.text)}</span></div>`;
    })
    .join('');
}

export function renderSubstitutionPanel(state, activeInput, matchResult, t) {
  const inputText = activeInput?.text || '';
  const output = matchResult.ok && !matchResult.empty
    ? executeSubstitution(inputText, matchResult.matches, state.substitution)
    : inputText;

  return `
    <section class="editor-card mode-split-card" aria-label="${escapeHtml(t('sub.result'))}">
      <div class="card-bar">
        <label class="card-label" for="sub-template-input">${icon('replace', 13)} ${escapeHtml(t('sub.label'))}</label>
        <div class="statusbar-group">
          <div class="statusbar-group" role="group" aria-label="View mode">
            <button type="button" class="btn btn-sm ${state.subView === 'output' ? 'btn-primary' : 'btn-ghost'}" data-action="set-sub-view" data-value="output">${escapeHtml(t('sub.viewOutput'))}</button>
            <button type="button" class="btn btn-sm ${state.subView === 'diff' ? 'btn-primary' : 'btn-ghost'}" data-action="set-sub-view" data-value="diff">${icon('diff', 13)} ${escapeHtml(t('sub.viewDiff'))}</button>
          </div>
          <button type="button" class="btn btn-sm" data-action="apply-sub-to-input">${escapeHtml(t('sub.applyToInput'))}</button>
          <button type="button" class="btn btn-sm" data-action="copy-sub-output">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
          <button type="button" class="btn btn-sm" data-action="download-sub-output" aria-label="${escapeHtml(t('sub.download'))}">${icon('download', 13)}</button>
        </div>
      </div>
      <div style="padding:7px 10px;border-bottom:1px solid var(--border-subtle);background:var(--bg-surface);">
        <input id="sub-template-input" type="text" class="field-input mono" value="${escapeHtml(state.substitution)}" placeholder="${escapeHtml(t('sub.placeholder'))}" autocomplete="off" spellcheck="false" />
      </div>
      ${
        state.subView === 'diff'
          ? `<div class="diff-view" id="sub-output-box">${renderDiffHtml(inputText, output)}</div>`
          : `<pre class="mode-output-pre" id="sub-output-box">${escapeHtml(output)}</pre>`
      }
    </section>
  `;
}

export function renderExtractionPanel(state, activeInput, matchResult, t) {
  const inputText = activeInput?.text || '';
  const ext = matchResult.ok && !matchResult.empty
    ? executeExtraction(inputText, matchResult.matches, {
        template: state.extractTemplate,
        unique: state.extractUnique,
        sort: state.extractSort,
        showCount: state.extractCount,
      })
    : { output: '', count: 0, uniqueCount: 0 };

  return `
    <section class="editor-card mode-split-card" aria-label="${escapeHtml(t('ext.label'))}">
      <div class="card-bar">
        <label class="card-label" for="ext-template-input">${icon('filter', 13)} ${escapeHtml(t('ext.label'))}</label>
        <div class="statusbar-group">
          <span class="pill pill-info" id="ext-summary-pill">${escapeHtml(t('ext.summary', { count: ext.count, unique: ext.uniqueCount }))}</span>
          <button type="button" class="btn btn-sm" data-action="copy-ext-output">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
          <button type="button" class="btn btn-sm" data-action="download-ext-output" aria-label="${escapeHtml(t('common.download'))}">${icon('download', 13)}</button>
        </div>
      </div>
      <div style="padding:7px 10px;border-bottom:1px solid var(--border-subtle);display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <input id="ext-template-input" type="text" class="field-input mono" style="flex:1;min-width:160px;" value="${escapeHtml(state.extractTemplate)}" placeholder="${escapeHtml(t('ext.placeholder'))}" autocomplete="off" spellcheck="false" />
        <label class="check-label"><input type="checkbox" id="ext-unique-chk" ${state.extractUnique ? 'checked' : ''} /> ${escapeHtml(t('ext.unique'))}</label>
        <label class="check-label"><input type="checkbox" id="ext-count-chk" ${state.extractCount ? 'checked' : ''} /> ${escapeHtml(t('ext.count'))}</label>
        <select id="ext-sort-sel" class="field-select" style="width:auto;min-height:30px;font-size:12px;" aria-label="Sort order">
          <option value="none" ${state.extractSort === 'none' ? 'selected' : ''}>${escapeHtml(t('ext.sortNone'))}</option>
          <option value="asc" ${state.extractSort === 'asc' ? 'selected' : ''}>${escapeHtml(t('ext.sortAsc'))}</option>
          <option value="desc" ${state.extractSort === 'desc' ? 'selected' : ''}>${escapeHtml(t('ext.sortDesc'))}</option>
          <option value="freq" ${state.extractSort === 'freq' ? 'selected' : ''}>${escapeHtml(t('ext.sortFreq'))}</option>
        </select>
      </div>
      <pre class="mode-output-pre" id="ext-output-box">${escapeHtml(ext.output)}</pre>
    </section>
  `;
}

export function renderUnitTestsView(state, t) {
  const results = state.unitTests.map((tc) =>
    evaluateUnitTest(tc, state.pattern, state.flags, state.flavor, state.substitution)
  );
  const passed = results.filter((r) => r.passed).length;
  const total = results.length;
  const allPass = total > 0 && passed === total;

  const cards = state.unitTests.length
    ? state.unitTests
        .map((tc, i) => {
          const r = results[i];
          const needsExpected =
            !(tc.target === 'regex' && (tc.assertion === 'matches' || tc.assertion === 'notMatches')) &&
            tc.assertion !== 'exists' &&
            tc.assertion !== 'notExists';
          const assertOptions =
            tc.target === 'regex'
              ? [
                  ['matches', t('ut.assertMatches')],
                  ['notMatches', t('ut.assertNotMatches')],
                  ['countEquals', t('ut.assertCountEquals')],
                ]
              : [
                  ['equals', t('ut.assertEquals')],
                  ['notEquals', t('ut.assertNotEquals')],
                  ['contains', t('ut.assertContains')],
                  ['startsWith', t('ut.assertStartsWith')],
                  ['endsWith', t('ut.assertEndsWith')],
                  ['exists', t('ut.assertExists')],
                  ['notExists', t('ut.assertNotExists')],
                ];
          return `
            <article class="ut-card ${r.passed ? 'is-pass' : 'is-fail'}" data-ut-id="${escapeHtml(tc.id)}">
              <div class="ut-top">
                <div class="statusbar-group" style="flex:1;min-width:180px;">
                  <span class="pill ${r.passed ? 'pill-success' : 'pill-danger'}">${r.passed ? escapeHtml(t('ut.pass')) : escapeHtml(t('ut.fail'))}</span>
                  <input type="text" class="field-input" style="min-height:28px;font-size:12.5px;font-weight:600;" data-ut-field="title" value="${escapeHtml(tc.title)}" placeholder="${escapeHtml(t('ut.caseTitle'))}" aria-label="${escapeHtml(t('ut.caseTitle'))}" />
                  <span class="mono" style="font-size:11px;color:var(--text-muted);">${escapeHtml(formatDuration(r.elapsedMs))}</span>
                </div>
                <div class="statusbar-group">
                  <button type="button" class="btn btn-sm btn-ghost" data-action="ut-debug" data-id="${escapeHtml(tc.id)}">${icon('bug', 13)} ${escapeHtml(t('ut.debugTest'))}</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="ut-bench" data-id="${escapeHtml(tc.id)}">${icon('gauge', 13)} ${escapeHtml(t('ut.benchTest'))}</button>
                  ${!r.passed ? `<button type="button" class="btn btn-sm" style="color:var(--accent);" data-action="ut-fix-ai" data-id="${escapeHtml(tc.id)}">${icon('sparkle', 13)} ${escapeHtml(t('ut.fixAi'))}</button>` : ''}
                  <button type="button" class="btn btn-sm btn-ghost" data-action="ut-dup" data-id="${escapeHtml(tc.id)}" aria-label="${escapeHtml(t('ut.duplicate'))}">${icon('copy', 13)}</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="ut-del" data-id="${escapeHtml(tc.id)}" aria-label="${escapeHtml(t('common.delete'))}">${icon('trash', 13)}</button>
                </div>
              </div>
              <div class="ut-grid">
                <div>
                  <label class="stat-label">${escapeHtml(t('ut.target'))}
                    <select class="field-select" style="min-height:30px;margin-top:2px;font-size:12px;" data-ut-field="target">
                      <option value="regex" ${tc.target === 'regex' ? 'selected' : ''}>${escapeHtml(t('ut.targetRegex'))}</option>
                      <option value="fullMatch" ${tc.target === 'fullMatch' ? 'selected' : ''}>${escapeHtml(t('ut.targetFull'))}</option>
                      <option value="group" ${tc.target === 'group' ? 'selected' : ''}>${escapeHtml(t('ut.targetGroup'))}</option>
                      <option value="substitution" ${tc.target === 'substitution' ? 'selected' : ''}>${escapeHtml(t('ut.targetSub'))}</option>
                    </select>
                  </label>
                </div>
                ${
                  tc.target === 'group'
                    ? `<div><label class="stat-label">${escapeHtml(t('ut.groupRef'))}<input type="text" class="field-input mono" style="min-height:30px;margin-top:2px;font-size:12px;" data-ut-field="groupRef" value="${escapeHtml(tc.groupRef || '1')}" /></label></div>`
                    : ''
                }
                <div>
                  <label class="stat-label">${escapeHtml(t('ut.assertion'))}
                    <select class="field-select" style="min-height:30px;margin-top:2px;font-size:12px;" data-ut-field="assertion">
                      ${assertOptions.map(([val, lbl]) => `<option value="${val}" ${tc.assertion === val ? 'selected' : ''}>${escapeHtml(lbl)}</option>`).join('')}
                    </select>
                  </label>
                </div>
                ${
                  needsExpected
                    ? `<div><label class="stat-label">${escapeHtml(t('ut.expected'))}<input type="text" class="field-input mono" style="min-height:30px;margin-top:2px;font-size:12px;" data-ut-field="expected" value="${escapeHtml(tc.expected ?? '')}" /></label></div>`
                    : ''
                }
              </div>
              <div>
                <label class="stat-label">${escapeHtml(t('ut.input'))}
                  <textarea class="field-textarea mono" style="min-height:48px;margin-top:2px;font-size:12.5px;" data-ut-field="input" spellcheck="false">${escapeHtml(tc.input)}</textarea>
                </label>
              </div>
              ${
                !r.passed
                  ? `<div style="font-size:12px;color:var(--danger);font-family:var(--font-mono);">${escapeHtml(r.error ? r.error : `${t('ut.actual')}: ${r.actual === null ? 'null (no match)' : JSON.stringify(r.actual)}`)}</div>`
                  : ''
              }
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state">${escapeHtml(t('ut.empty'))}</div>`;

  return {
    results,
    html: `
      <section class="editor-card ut-container" aria-label="${escapeHtml(t('ut.title'))}">
        <div class="card-bar">
          <div class="statusbar-group">
            <span class="card-label">${icon('flask', 13)} ${escapeHtml(t('ut.title'))}</span>
            <span class="pill ${total === 0 ? 'pill-neutral' : allPass ? 'pill-success' : 'pill-danger'}">${escapeHtml(t('ut.summary', { passed, total }))}</span>
          </div>
          <div class="statusbar-group">
            <button type="button" class="btn btn-sm btn-primary" data-action="ut-add">${icon('plus', 13)} ${escapeHtml(t('ut.add'))}</button>
            <button type="button" class="btn btn-sm" data-action="open-modal" data-modal="ut-code">${icon('code', 13)} ${escapeHtml(t('ut.exportCode'))}</button>
            <button type="button" class="btn btn-sm" data-action="open-modal" data-modal="ut-results">${icon('download', 13)} ${escapeHtml(t('ut.exportResults'))}</button>
          </div>
        </div>
        <div class="ut-list" id="ut-list">${cards}</div>
      </section>
    `,
  };
}
