/**
 * Pro Tool Modal Dialog Renderers (100% Free, Zero Paywalls):
 * - Regex Debugger (up to 10,000 steps + heatmaps + capture registers)
 * - Benchmark Regex (p50/p95/p99 + A/B comparison + 1x-8x scaling SVG chart)
 * - Regex Converter (all 10 flavors + compatibility matrix)
 * - Format Regex (pretty-print free-spacing + auto comments + minify + verification)
 * - Code Generator (12 languages)
 * - Export Matches (6 formats)
 * - Unit Test Code Exporter (7 frameworks) & Results Exporter (4 formats)
 * - Save & Share Workspace (compressed URL hash + localStorage + JSON backup)
 * - Settings & Gemini API Key (Free Gemini 3.5 Flash Lite vs BYOK + 4 Color Palettes + PWA)
 * - Fullscreen Railroad Diagram & Mobile Tools Sheet
 */

import '../styles/extra.css';
import { FLAVORS, getFlavor } from '../core/flavors.js';
import { formatRegexPattern, minifyRegexPattern } from '../core/formatter.js';
import { buildComparisonMatrix } from '../core/converter.js';
import { CODEGEN_LANGUAGES, generateCode, UNIT_TEST_FRAMEWORKS, exportUnitTestsAsCode } from '../core/codegen.js';
import { exportMatches, exportUnitTestResults } from '../core/exporter.js';
import { executeMatch, evaluateUnitTest } from '../core/matcher.js';
import { buildRailroadSvg } from '../core/diagram.js';
import { BYOK_MODELS, FREE_MODEL_ID } from '../core/ai.js';
import { escapeHtml, formatDuration, formatNumber } from '../core/utils.js';
import { icon } from './icons.js';

function wrapModal(title, iconName, bodyHtml, footHtml = '', sizeCls = '') {
  return `
    <div class="modal-backdrop" id="modal-backdrop" role="presentation">
      <div class="modal-dialog ${sizeCls}" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
        <div class="modal-head">
          <h2 class="modal-title" id="modal-heading">${icon(iconName, 17)} ${escapeHtml(title)}</h2>
          <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close dialog">${icon('x', 18)}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    </div>
  `;
}

function renderHeatmap(str, heatArr, highlightStart = -1, highlightEnd = -1) {
  if (!str) return '<span style="color:var(--text-muted);">(empty)</span>';
  const maxHeat = Math.max(1, ...heatArr);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ratio = (heatArr[i] || 0) / maxHeat;
    const bg = ratio > 0.12 ? `rgba(245, 158, 11, ${(ratio * 0.52).toFixed(2)})` : 'transparent';
    const isCur = i >= highlightStart && i < Math.max(highlightStart + 1, highlightEnd);
    const ch = str[i] === '\n' ? '↵\n' : str[i] === ' ' ? '·' : escapeHtml(str[i]);
    out += `<span class="${isCur ? 'dbg-cur' : ''}" style="background:${bg};" title="index ${i}: ${heatArr[i] || 0} visits">${ch}</span>`;
  }
  return out;
}

function renderDebuggerModal(state, t) {
  const dbg = state.debuggerResult;
  if (!dbg) {
    return wrapModal(t('dbg.title'), 'bug', `<div class="empty-state">Running debugger trace...</div>`, '', 'modal-xl');
  }
  const allEvents = dbg.events || [];
  const filter = state.debuggerFilter || 'all';
  const filtered = allEvents.filter((ev) => {
    if (filter === 'backtrack') return ev.kind === 'backtrack';
    if (filter === 'match') return ev.kind === 'match' || ev.kind === 'capture' || ev.kind === 'success';
    if (filter === 'fail') return ev.kind === 'fail';
    return true;
  });

  const curIdx = Math.max(0, Math.min(state.debuggerStep, Math.max(0, allEvents.length - 1)));
  const curEv = allEvents[curIdx] || null;
  const dbgText = state.debuggerInputText ?? '';

  const capEntries = curEv ? Object.entries(curEv.captures || {}) : [];
  const capHtml = capEntries.length
    ? capEntries
        .map(
          ([k, v]) =>
            `<span class="pill pill-info mono">#${escapeHtml(k)}${v.name ? ` (${escapeHtml(v.name)})` : ''} = ${escapeHtml(JSON.stringify(v.value))} [${v.start}..${v.end}]</span>`
        )
        .join(' ')
    : `<span style="color:var(--text-muted);font-size:12px;">${escapeHtml(t('dbg.noCaptures'))}</span>`;

  // Window trace list around selected step for crisp 60fps rendering even at 10,000 steps
  const windowMax = 250;
  let winStart = 0;
  if (filtered.length > windowMax && curEv) {
    const posInFiltered = filtered.findIndex((e) => e.step >= curEv.step);
    winStart = Math.max(0, (posInFiltered === -1 ? 0 : posInFiltered) - 80);
  }
  const visibleRows = filtered.slice(winStart, winStart + windowMax);

  const body = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <span class="pill pill-success">${escapeHtml(t('dbg.unlimited'))}</span>
      <div class="statusbar-group">
        <label class="stat-label" style="display:inline-flex;align-items:center;gap:6px;">
          ${escapeHtml(t('dbg.maxSteps'))}
          <select id="dbg-max-steps" class="field-select" style="width:auto;min-height:28px;font-size:12px;">
            ${[1000, 3000, 5000, 10000].map((n) => `<option value="${n}" ${state.debuggerMaxSteps === n ? 'selected' : ''}>${n.toLocaleString()}</option>`).join('')}
          </select>
        </label>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-box"><div class="stat-label">${escapeHtml(t('dbg.steps'))}</div><div class="stat-val">${formatNumber(dbg.totalSteps)}${dbg.limitHit ? '+' : ''}</div></div>
      <div class="stat-box"><div class="stat-label">${escapeHtml(t('dbg.backtracks'))}</div><div class="stat-val" style="color:${dbg.backtracks > 200 ? 'var(--warn)' : 'var(--text-primary)'};">${formatNumber(dbg.backtracks)}</div></div>
      <div class="stat-box"><div class="stat-label">${escapeHtml(t('dbg.matches'))}</div><div class="stat-val" style="color:var(--success);">${formatNumber(dbg.matches.length)}</div></div>
      <div class="stat-box"><div class="stat-label">Trace Time</div><div class="stat-val">${escapeHtml(formatDuration(dbg.elapsedMs))}</div></div>
    </div>

    <div class="dbg-controls">
      <button type="button" class="btn btn-sm" data-action="dbg-prev" aria-label="Previous step">${icon('stepBack', 14)}</button>
      <button type="button" class="btn btn-sm btn-primary" data-action="dbg-play">${icon(state.debuggerPlaying ? 'pause' : 'play', 14)} ${state.debuggerPlaying ? 'Pause' : 'Play'}</button>
      <button type="button" class="btn btn-sm" data-action="dbg-next" aria-label="Next step">${icon('stepFwd', 14)}</button>
      <input type="range" id="dbg-slider" class="dbg-slider" min="0" max="${Math.max(0, allEvents.length - 1)}" value="${curIdx}" aria-label="Step scrubber" />
      <span class="mono" style="font-size:12px;">${allEvents.length ? `${curIdx + 1} / ${allEvents.length}` : '0 / 0'}</span>
      <button type="button" class="btn btn-sm" data-action="dbg-jump-bt">${escapeHtml(t('dbg.jumpBacktrack'))}</button>
      <button type="button" class="btn btn-sm" data-action="dbg-jump-match">${escapeHtml(t('dbg.jumpMatch'))}</button>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;">
      <div>
        <div class="stat-label" style="margin-bottom:4px;">${escapeHtml(t('editor.regexLabel'))} — ${escapeHtml(t('dbg.heatmap'))}</div>
        <div class="heatmap-box">${renderHeatmap(state.pattern, dbg.patternHeatmap, curEv?.patStart ?? -1, curEv?.patEnd ?? -1)}</div>
      </div>
      <div>
        <div class="stat-label" style="margin-bottom:4px;">${escapeHtml(t('editor.testLabel'))} — ${escapeHtml(t('dbg.heatmap'))}</div>
        <div class="heatmap-box" style="max-height:140px;overflow:auto;">${renderHeatmap(dbgText.slice(0, 1500), dbg.inputHeatmap, curEv?.pos ?? -1, Math.max((curEv?.pos ?? -1) + 1, curEv?.endPos ?? -1))}</div>
      </div>
    </div>

    <div>
      <div class="stat-label" style="margin-bottom:4px;">${escapeHtml(t('dbg.captures'))}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">${capHtml}</div>
    </div>

    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
        <div class="qr-cats" style="margin:0;">
          ${[
            ['all', t('dbg.filterAll')],
            ['backtrack', t('dbg.filterBacktrack')],
            ['match', t('dbg.filterMatch')],
            ['fail', t('dbg.filterFail')],
          ]
            .map(([k, l]) => `<button type="button" class="qr-chip ${filter === k ? 'is-active' : ''}" data-action="dbg-filter" data-value="${k}">${escapeHtml(l)}</button>`)
            .join('')}
        </div>
        <span style="font-size:11px;color:var(--text-muted);">${filtered.length} events (showing ${visibleRows.length})</span>
      </div>
      <div class="dbg-trace-list">
        ${visibleRows
          .map(
            (ev) => `<button type="button" class="dbg-row ${curEv && ev.step === curEv.step ? 'is-active' : ''}" style="width:100%;text-align:left;" data-action="dbg-goto" data-step="${ev.step - 1}">
              <span>#${ev.step}</span>
              <span class="dbg-kind-${ev.kind}">${escapeHtml(ev.kind)}</span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ev.token || `@${ev.pos}`)}</span>
              <span>${escapeHtml(ev.detail)}</span>
            </button>`
          )
          .join('')}
      </div>
    </div>
  `;

  return wrapModal(t('dbg.title'), 'bug', body, `<button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>`, 'modal-xl');
}

function renderScalingSvg(scaling) {
  if (!scaling || scaling.length < 2) return '';
  const w = 520;
  const h = 150;
  const padL = 56;
  const padR = 20;
  const padT = 18;
  const padB = 28;
  const maxVal = Math.max(0.001, ...scaling.map((s) => s.medianMs));
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const pts = scaling.map((s, i) => {
    const x = padL + (i / (scaling.length - 1)) * innerW;
    const y = padT + innerH - (s.medianMs / maxVal) * innerH;
    return { x, y, ...s };
  });
  const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return `<svg class="bench-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Scaling latency chart">
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="currentColor" stroke-opacity="0.25"/>
    <line x1="${padL}" y1="${padT + innerH}" x2="${padL + innerW}" y2="${padT + innerH}" stroke="currentColor" stroke-opacity="0.25"/>
    <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${poly}"/>
    ${pts
      .map(
        (p) =>
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="var(--accent)"/>` +
          `<text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="11">${p.factor}× (${p.length}ch)</text>` +
          `<text x="${p.x.toFixed(1)}" y="${Math.max(12, p.y - 8).toFixed(1)}" text-anchor="middle" fill="var(--text-primary)" font-size="10">${escapeHtml(formatDuration(p.medianMs))}</text>`
      )
      .join('')}
  </svg>`;
}

function renderBenchmarkModal(state, t) {
  const b = state.benchResult;
  let resultsHtml = '';
  if (state.benchRunning) {
    resultsHtml = `<div class="empty-state" style="color:var(--accent);font-weight:700;">${escapeHtml(t('bench.running'))}</div>`;
  } else if (state.benchError) {
    resultsHtml = `<div class="alert-banner alert-danger">${escapeHtml(state.benchError)}</div>`;
  } else if (b?.perInput?.length) {
    const cards = b.perInput
      .map((row) => {
        const p = row.primary;
        if (!p.ok) {
          return `<div class="alert-banner alert-danger">${escapeHtml(row.name)}: ${escapeHtml(p.error)}</div>`;
        }
        let cmpHtml = '';
        if (row.compare && row.compare.ok) {
          const ratio = p.medianMs / Math.max(1e-6, row.compare.medianMs);
          const badge =
            ratio >= 1
              ? `<span class="pill pill-success">${escapeHtml(t('bench.faster', { x: ratio.toFixed(2) }))}</span>`
              : `<span class="pill pill-info">${escapeHtml(t('bench.slower', { x: (1 / ratio).toFixed(2) }))}</span>`;
          const maxM = Math.max(p.medianMs, row.compare.medianMs, 1e-6);
          const wA = Math.max(6, Math.round((p.medianMs / maxM) * 100));
          const wB = Math.max(6, Math.round((row.compare.medianMs / maxM) * 100));
          cmpHtml = `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;justify-content:space-between;align-items:center;"><strong>A / B Comparison</strong> ${badge}</div>
            <div style="display:flex;align-items:center;gap:8px;font-size:11.5px;"><span style="width:72px;">Pattern A</span><div style="flex:1;background:var(--bg-elevated);border-radius:4px;height:14px;"><div style="width:${wA}%;height:100%;background:var(--info);border-radius:4px;"></div></div><span class="mono" style="width:74px;text-align:right;">${escapeHtml(formatDuration(p.medianMs))}</span></div>
            <div style="display:flex;align-items:center;gap:8px;font-size:11.5px;"><span style="width:72px;">Pattern B</span><div style="flex:1;background:var(--bg-elevated);border-radius:4px;height:14px;"><div style="width:${wB}%;height:100%;background:var(--accent);border-radius:4px;"></div></div><span class="mono" style="width:74px;text-align:right;">${escapeHtml(formatDuration(row.compare.medianMs))}</span></div>
          </div>`;
        }

        return `<div class="ut-card">
          <div class="ut-top">
            <strong>${escapeHtml(row.name)}</strong>
            <span class="mono" style="font-size:11.5px;color:var(--text-muted);">${row.length} chars · ${p.runs} runs · ${p.matchCount} matches</span>
          </div>
          <div class="stat-grid">
            <div class="stat-box"><div class="stat-label">${escapeHtml(t('bench.median'))}</div><div class="stat-val">${escapeHtml(formatDuration(p.medianMs))}</div></div>
            <div class="stat-box"><div class="stat-label">${escapeHtml(t('bench.p95'))}</div><div class="stat-val">${escapeHtml(formatDuration(p.p95Ms))}</div></div>
            <div class="stat-box"><div class="stat-label">${escapeHtml(t('bench.p99'))}</div><div class="stat-val">${escapeHtml(formatDuration(p.p99Ms))}</div></div>
            <div class="stat-box"><div class="stat-label">${escapeHtml(t('bench.ops'))}</div><div class="stat-val" style="color:var(--accent);">${formatNumber(p.opsPerSec)}</div></div>
            <div class="stat-box"><div class="stat-label">${escapeHtml(t('bench.throughput'))}</div><div class="stat-val">${p.throughputMBs.toFixed(1)} MB/s</div></div>
          </div>
          ${cmpHtml}
        </div>`;
      })
      .join('');

    let scaleHtml = '';
    if (b.scaling?.length >= 2) {
      const first = Math.max(1e-5, b.scaling[0].medianMs);
      const last = b.scaling[b.scaling.length - 1].medianMs;
      const growth = last / first;
      const superLinear = growth > 20;
      scaleHtml = `<div class="ut-card">
        <div class="ut-top">
          <strong>${escapeHtml(t('bench.scaling'))}</strong>
          <span class="pill ${superLinear ? 'pill-danger' : 'pill-success'}">${escapeHtml(superLinear ? t('bench.scalingWarn') : t('bench.scalingOk'))} (${growth.toFixed(1)}×)</span>
        </div>
        ${renderScalingSvg(b.scaling)}
      </div>`;
    }
    resultsHtml = cards + scaleHtml;
  }

  const body = `
    <div class="ut-grid">
      <div>
        <label class="stat-label">${escapeHtml(t('bench.iterations'))}
          <select id="bench-iterations" class="field-select" style="margin-top:4px;">
            ${[200, 1000, 5000, 15000].map((n) => `<option value="${n}" ${state.benchIterations === n ? 'selected' : ''}>${n.toLocaleString()}</option>`).join('')}
          </select>
        </label>
      </div>
      <div style="grid-column:span 2;">
        <label class="stat-label">${escapeHtml(t('bench.compareLabel'))}
          <input id="bench-compare-input" type="text" class="field-input mono" style="margin-top:4px;" value="${escapeHtml(state.benchCompare)}" placeholder="${escapeHtml(t('bench.comparePlaceholder'))}" spellcheck="false" />
        </label>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <label class="check-label"><input type="checkbox" id="bench-scaling-chk" ${state.benchIncludeScaling ? 'checked' : ''} /> ${escapeHtml(t('bench.scaling'))}</label>
      <button type="button" class="btn btn-primary" data-action="bench-run" ${state.benchRunning ? 'disabled' : ''}>${icon('play', 14)} ${escapeHtml(t('bench.run'))}</button>
    </div>
    ${resultsHtml}
  `;
  return wrapModal(t('bench.title'), 'gauge', body, `<button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>`);
}

function renderConverterModal(state, t) {
  const matrix = buildComparisonMatrix(state.pattern, state.flags, state.flavor);
  const srcFlavor = getFlavor(state.flavor);

  const rows = matrix
    .map((item) => {
      const pillCls =
        item.status === 'exact'
          ? 'pill-success'
          : item.status === 'adapted'
            ? 'pill-warn'
            : 'pill-danger';
      const notesHtml = item.notes.length
        ? `<ul style="margin:4px 0 0;padding-left:16px;font-size:11.5px;color:var(--text-secondary);">${item.notes.map((n) => `<li>${escapeHtml(n.msg)}</li>`).join('')}</ul>`
        : '';
      return `<tr>
        <td style="white-space:nowrap;font-weight:700;">${escapeHtml(item.flavor.shortName)} ${item.flavor.id === state.flavor ? '<span class="pill pill-accent">current</span>' : ''}</td>
        <td><span class="pill ${pillCls}">${escapeHtml(t(`conv.status.${item.status}`))}</span></td>
        <td>
          <code style="font-size:11.5px;word-break:break-all;color:var(--accent);">${escapeHtml(item.pattern)}</code>
          <span class="mono" style="font-size:11px;color:var(--text-muted);margin-left:6px;">/${escapeHtml(item.flags)}</span>
          ${notesHtml}
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-sm" data-action="conv-copy" data-flavor="${item.flavor.id}">${icon('copy', 12)}</button>
          ${item.flavor.id !== state.flavor ? `<button type="button" class="btn btn-sm btn-primary" data-action="conv-apply" data-flavor="${item.flavor.id}">${escapeHtml(t('common.apply'))}</button>` : ''}
        </td>
      </tr>`;
    })
    .join('');

  const body = `
    <div style="font-size:12.5px;color:var(--text-secondary);">
      ${escapeHtml(t('conv.source'))}: <strong>${escapeHtml(srcFlavor.name)}</strong> — <code style="color:var(--accent);">/${escapeHtml(state.pattern)}/${escapeHtml(state.flags)}</code>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>${escapeHtml(t('conv.target'))}</th>
            <th>Status</th>
            <th>Converted Pattern &amp; Notes</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
  return wrapModal(t('conv.title'), 'convert', body, `<button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>`, 'modal-xl');
}

function renderFormatterModal(state, activeInput, t) {
  const mode = state.fmtMode || 'pretty';
  const pretty = formatRegexPattern(state.pattern, state.flags, state.flavor, {
    addComments: state.fmtComments,
    indentSize: state.fmtIndent,
  });
  const mini = minifyRegexPattern(state.pattern, state.flags, state.flavor);
  const outPattern = mode === 'pretty' ? pretty.formatted : mini.minified;
  const outFlags = mode === 'pretty' ? pretty.suggestedFlags : mini.suggestedFlags;
  const outFlavor = mode === 'pretty' && !pretty.supportsFreeSpacing ? 'pcre2' : state.flavor;

  const beforeRes = executeMatch(state.pattern, state.flags, state.flavor, activeInput?.text || '', 500);
  const afterRes = executeMatch(outPattern, outFlags, outFlavor, activeInput?.text || '', 500);
  const same = beforeRes.ok && afterRes.ok && beforeRes.matches.length === afterRes.matches.length;

  const body = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
      <div class="statusbar-group">
        <button type="button" class="btn btn-sm ${mode === 'pretty' ? 'btn-primary' : ''}" data-action="fmt-mode" data-value="pretty">${escapeHtml(t('fmt.pretty'))}</button>
        <button type="button" class="btn btn-sm ${mode === 'minify' ? 'btn-primary' : ''}" data-action="fmt-mode" data-value="minify">${escapeHtml(t('fmt.minify'))}</button>
      </div>
      ${
        mode === 'pretty'
          ? `<div class="statusbar-group">
              <label class="check-label"><input type="checkbox" id="fmt-comments-chk" ${state.fmtComments ? 'checked' : ''} /> ${escapeHtml(t('fmt.addComments'))}</label>
              <label class="stat-label" style="display:inline-flex;align-items:center;gap:5px;">
                ${escapeHtml(t('fmt.indent'))}
                <select id="fmt-indent-sel" class="field-select" style="width:auto;min-height:28px;font-size:12px;">
                  <option value="2" ${state.fmtIndent === 2 ? 'selected' : ''}>2</option>
                  <option value="4" ${state.fmtIndent === 4 ? 'selected' : ''}>4</option>
                </select>
              </label>
            </div>`
          : ''
      }
    </div>
    ${
      mode === 'pretty' && !pretty.supportsFreeSpacing
        ? `<div class="alert-banner alert-warn">${escapeHtml(t('fmt.noFreeSpace', { flavor: getFlavor(state.flavor).shortName }))}</div>`
        : ''
    }
    <div class="alert-banner ${same ? 'alert-info' : 'alert-warn'}">
      ${escapeHtml(same ? t('fmt.verifySame', { n: afterRes.matches.length }) : t('fmt.verifyDiff', { before: beforeRes.matches.length, after: afterRes.matches.length }))}
    </div>
    <pre class="code-block" id="fmt-preview-pre">${escapeHtml(outPattern)}</pre>
  `;

  const applyLabel =
    mode === 'pretty' && !pretty.supportsFreeSpacing
      ? `PCRE2 /x + ${t('fmt.apply')}`
      : mode === 'pretty' && pretty.needsXFlag
        ? t('fmt.enableX')
        : t('fmt.apply');

  const foot = `
    <button type="button" class="btn" data-action="fmt-copy">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
    <button type="button" class="btn btn-primary" data-action="fmt-apply">${escapeHtml(applyLabel)}</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('fmt.title'), 'wand', body, foot);
}

function renderCodegenModal(state, activeInput, t) {
  const code = generateCode(state.codegenLang, {
    pattern: state.pattern,
    flags: state.flags,
    text: activeInput?.text || '',
    mode: state.mode === 'substitution' ? 'substitution' : 'match',
    substitution: state.substitution,
  });
  const body = `
    <div class="qr-cats" style="margin:0;">
      ${CODEGEN_LANGUAGES.map(
        (l) => `<button type="button" class="qr-chip ${state.codegenLang === l.id ? 'is-active' : ''}" data-action="cg-lang" data-lang="${l.id}">${escapeHtml(l.label)}</button>`
      ).join('')}
    </div>
    <pre class="code-block" id="codegen-pre">${escapeHtml(code)}</pre>
  `;
  const foot = `
    <button type="button" class="btn btn-primary" data-action="copy-el" data-target="codegen-pre">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('side.codegen'), 'code', body, foot);
}

function renderExportMatchesModal(state, matchResult, t) {
  const formats = [
    ['json-detailed', 'JSON (Detailed)'],
    ['json-simple', 'JSON (Array)'],
    ['csv', 'CSV'],
    ['tsv', 'TSV'],
    ['markdown', 'Markdown Table'],
    ['ndjson', 'NDJSON'],
    ['text', 'Plain Text'],
  ];
  const out = exportMatches(matchResult.matches, state.exportFormat, {
    includePositions: state.exportPositions,
  });
  const body = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <div class="qr-cats" style="margin:0;">
        ${formats.map(([id, lbl]) => `<button type="button" class="qr-chip ${state.exportFormat === id ? 'is-active' : ''}" data-action="exp-fmt" data-fmt="${id}">${escapeHtml(lbl)}</button>`).join('')}
      </div>
      <label class="check-label"><input type="checkbox" id="exp-pos-chk" ${state.exportPositions ? 'checked' : ''} /> ${escapeHtml(t('common.includePos'))}</label>
    </div>
    <pre class="code-block" id="export-matches-pre">${escapeHtml(out.content)}</pre>
  `;
  const foot = `
    <button type="button" class="btn" data-action="copy-el" data-target="export-matches-pre">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
    <button type="button" class="btn btn-primary" data-action="exp-download">${icon('download', 13)} ${escapeHtml(t('common.download'))} (.${out.ext})</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('side.exportMatches'), 'download', body, foot);
}

function renderUtCodeModal(state, t) {
  const fw = UNIT_TEST_FRAMEWORKS.find((f) => f.id === state.utCodeFramework) || UNIT_TEST_FRAMEWORKS[0];
  const code = exportUnitTestsAsCode(fw.id, {
    pattern: state.pattern,
    flags: state.flags,
    tests: state.unitTests,
    substitution: state.substitution,
  });
  const body = `
    <div class="qr-cats" style="margin:0;">
      ${UNIT_TEST_FRAMEWORKS.map((f) => `<button type="button" class="qr-chip ${f.id === fw.id ? 'is-active' : ''}" data-action="ut-fw" data-fw="${f.id}">${escapeHtml(f.label)}</button>`).join('')}
    </div>
    <pre class="code-block" id="ut-code-pre">${escapeHtml(code)}</pre>
  `;
  const foot = `
    <button type="button" class="btn" data-action="copy-el" data-target="ut-code-pre">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
    <button type="button" class="btn btn-primary" data-action="ut-code-dl" data-ext="${fw.ext}">${icon('download', 13)} ${escapeHtml(t('common.download'))} (.${fw.ext})</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('ut.exportCode'), 'code', body, foot);
}

function renderUtResultsModal(state, t) {
  const results = state.unitTests.map((tc) =>
    evaluateUnitTest(tc, state.pattern, state.flags, state.flavor, state.substitution)
  );
  const out = exportUnitTestResults(
    state.unitTests,
    results,
    { pattern: state.pattern, flags: state.flags, flavor: state.flavor },
    state.utResultFormat
  );
  const formats = [
    ['json', 'JSON'],
    ['csv', 'CSV'],
    ['junit', 'JUnit XML'],
    ['markdown', 'Markdown'],
  ];
  const body = `
    <div class="qr-cats" style="margin:0;">
      ${formats.map(([id, lbl]) => `<button type="button" class="qr-chip ${state.utResultFormat === id ? 'is-active' : ''}" data-action="ut-res-fmt" data-fmt="${id}">${escapeHtml(lbl)}</button>`).join('')}
    </div>
    <pre class="code-block" id="ut-res-pre">${escapeHtml(out.content)}</pre>
  `;
  const foot = `
    <button type="button" class="btn" data-action="copy-el" data-target="ut-res-pre">${icon('copy', 13)} ${escapeHtml(t('common.copy'))}</button>
    <button type="button" class="btn btn-primary" data-action="ut-res-dl" data-ext="${out.ext}">${icon('download', 13)} ${escapeHtml(t('common.download'))} (.${out.ext})</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('ut.exportResults'), 'download', body, foot);
}

function renderShareModal(state, t) {
  const body = `
    <div class="ut-card">
      <div class="stat-label">${escapeHtml(t('share.permalink'))}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <input id="share-url-input" type="text" readonly class="field-input mono" style="flex:1;min-width:200px;font-size:11.5px;" value="${escapeHtml(state.shareUrl || 'Generating...')}" aria-label="${escapeHtml(t('share.permalink'))}" />
        <button type="button" class="btn btn-primary" data-action="share-copy-url">${icon('copy', 13)} ${escapeHtml(t('share.copyUrl'))}</button>
      </div>
    </div>

    <div class="ut-card">
      <div class="stat-label">${escapeHtml(t('share.saveLocal'))}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <input id="share-name-input" type="text" class="field-input" style="flex:1;min-width:180px;" placeholder="${escapeHtml(t('share.namePlaceholder'))}" />
        <button type="button" class="btn btn-primary" data-action="share-save-local">${icon('save', 13)} ${escapeHtml(t('share.saveBtn'))}</button>
      </div>
    </div>

    <div class="ut-card">
      <div class="stat-label">${escapeHtml(t('share.jsonBundle'))}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn" data-action="share-export-json">${icon('download', 13)} ${escapeHtml(t('share.exportJson'))}</button>
        <label class="btn" style="cursor:pointer;">
          ${icon('upload', 13)} ${escapeHtml(t('share.importJson'))}
          <input type="file" id="share-import-file" accept=".json,application/json" style="display:none;" />
        </label>
      </div>
    </div>
  `;
  return wrapModal(t('share.title'), 'share', body, `<button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>`, 'modal-sm');
}

function renderSettingsModal(state, t) {
  const hasKey = Boolean(state.userApiKey && state.userApiKey.trim());
  const palettes = [
    { id: 'neon', swatch: '#2dd4bf', label: t('settings.palette.neon') },
    { id: 'classic', swatch: '#3b82f6', label: t('settings.palette.classic') },
    { id: 'contrast', swatch: '#000000', label: t('settings.palette.contrast') },
    { id: 'amber', swatch: '#d97706', label: t('settings.palette.amber') },
  ];

  const body = `
    <div class="ut-card">
      <div style="font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:6px;">${icon('key', 15)} ${escapeHtml(t('settings.aiSection'))}</div>
      <div class="pill ${hasKey ? 'pill-info' : 'pill-accent'}" style="align-self:flex-start;">
        ${escapeHtml(hasKey ? t('settings.modeByok') : t('settings.modeFree'))}
      </div>
      <p style="margin:0;font-size:12px;color:var(--text-secondary);line-height:1.5;">${escapeHtml(t('ai.byokNote'))}</p>
      <label class="stat-label">${escapeHtml(t('settings.apiKeyLabel'))}
        <input id="set-api-key" type="password" autocomplete="off" spellcheck="false" class="field-input mono" style="margin-top:4px;" value="${escapeHtml(state.userApiKey)}" placeholder="${escapeHtml(t('settings.apiKeyPlaceholder'))}" />
      </label>
      <div style="font-size:12px;color:var(--text-secondary);line-height:1.5;display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
        <span>${escapeHtml(t('settings.getKeyHint'))}</span>
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="font-weight:700;text-decoration:underline;">https://aistudio.google.com/apikey ↗</a>
      </div>
      <div class="ut-grid">
        <label class="stat-label">${escapeHtml(t('settings.storageLabel'))}
          <select id="set-key-scope" class="field-select" style="margin-top:4px;">
            <option value="session" ${state.apiKeyScope === 'session' ? 'selected' : ''}>${escapeHtml(t('settings.storageSession'))}</option>
            <option value="local" ${state.apiKeyScope === 'local' ? 'selected' : ''}>${escapeHtml(t('settings.storageLocal'))}</option>
          </select>
        </label>
        <label class="stat-label">${escapeHtml(t('settings.modelLabel'))}
          <select id="set-byok-model" class="field-select" style="margin-top:4px;">
            ${BYOK_MODELS.map((m) => `<option value="${m.id}" ${state.byokModel === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
          </select>
        </label>
      </div>
      <label class="stat-label">${escapeHtml(t('settings.customModel'))}
        <input id="set-custom-model" type="text" class="field-input mono" style="margin-top:4px;" value="${escapeHtml(state.customModel)}" placeholder="e.g. ${FREE_MODEL_ID}" spellcheck="false" />
      </label>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        ${hasKey ? `<button type="button" class="btn btn-sm btn-danger" data-action="settings-clear-key">${escapeHtml(t('settings.clearKey'))}</button>` : ''}
      </div>
    </div>

    <div class="ut-card">
      <div style="font-weight:700;font-size:13.5px;">${escapeHtml(t('settings.themeSection'))}</div>
      <div class="palette-grid">
        ${palettes
          .map(
            (p) => `<button type="button" class="palette-card ${state.palette === p.id ? 'is-active' : ''}" data-action="set-palette" data-palette="${p.id}">
              <span class="palette-swatch" style="background:${p.swatch};"></span>
              <span>${escapeHtml(p.label)}</span>
            </button>`
          )
          .join('')}
      </div>
    </div>

    <div class="ut-card">
      <div style="font-weight:700;font-size:13.5px;">${escapeHtml(t('settings.editorSection'))}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <label class="stat-label" style="display:inline-flex;align-items:center;gap:8px;">
          ${escapeHtml(t('settings.fontSize'))}: <strong class="mono">${state.fontSize}px</strong>
          <input id="set-font-size" type="range" min="11" max="20" step="0.5" value="${state.fontSize}" />
        </label>
        <label class="check-label"><input id="set-word-wrap" type="checkbox" ${state.wordWrap ? 'checked' : ''} /> ${escapeHtml(t('settings.wordWrap'))}</label>
      </div>
    </div>

    <div class="ut-card">
      <div style="font-weight:700;font-size:13.5px;">${escapeHtml(t('settings.pwaSection'))}</div>
      <p style="margin:0;font-size:12px;color:var(--text-secondary);">${escapeHtml(t('settings.pwaDesc'))}</p>
      <p style="margin:0;font-size:11.5px;color:var(--text-muted);">${escapeHtml(t('settings.iosHint'))}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm" data-action="toggle-fullscreen">${icon('fullscreen', 13)} ${escapeHtml(t('header.fullscreen'))}</button>
        ${state.canInstallPwa ? `<button type="button" class="btn btn-sm btn-primary" data-action="install-pwa">${icon('install', 13)} ${escapeHtml(t('header.install'))}</button>` : ''}
      </div>
    </div>
  `;

  const foot = `
    <button type="button" class="btn btn-primary" data-action="settings-save">${escapeHtml(t('settings.save'))}</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('settings.title'), 'settings', body, foot, 'modal-sm');
}

function renderDiagramFullModal(state, ast, t) {
  const { svg } = buildRailroadSvg(ast, { theme: state.theme, includeBg: true });
  const body = `<div class="diagram-stage" style="max-height:70dvh;min-height:300px;justify-content:flex-start;">${svg}</div>`;
  const foot = `
    <button type="button" class="btn" data-action="diag-export-svg">${icon('download', 13)} ${escapeHtml(t('diag.exportSvg'))}</button>
    <button type="button" class="btn btn-primary" data-action="diag-export-png">${icon('image', 13)} ${escapeHtml(t('diag.exportPng'))}</button>
    <button type="button" class="btn" data-action="close-modal">${escapeHtml(t('common.close'))}</button>
  `;
  return wrapModal(t('diag.title'), 'diagram', body, foot, 'modal-xl');
}

function renderMobileToolsModal(t) {
  const tools = [
    ['debugger', 'bug', t('side.debugger')],
    ['benchmark', 'gauge', t('side.benchmark')],
    ['converter', 'convert', t('side.converter')],
    ['formatter', 'wand', t('side.formatter')],
    ['codegen', 'code', t('side.codegen')],
    ['export', 'download', t('side.exportMatches')],
    ['share', 'share', t('side.saveShare')],
    ['settings', 'settings', t('nav.settings')],
  ];
  const body = `
    <div class="mobile-tools-grid">
      ${tools
        .map(
          ([modal, ic, lbl]) =>
            `<button type="button" class="mobile-tool-tile" data-action="open-modal" data-modal="${modal}">
              <span style="color:var(--accent);">${icon(ic, 20)}</span>
              <span>${escapeHtml(lbl)}</span>
            </button>`
        )
        .join('')}
    </div>
    <button type="button" class="btn" style="width:100%;" data-action="switch-view-close" data-view="library">${icon('library', 15)} ${escapeHtml(t('nav.library'))}</button>
    <a href="#guide" class="btn btn-ghost" style="width:100%;" data-action="close-modal">${icon('help', 15)} ${escapeHtml(t('side.guideLink'))}</a>
  `;
  return wrapModal(t('side.tools'), 'wand', body, '', 'modal-sm');
}

export function renderActiveModal(state, ast, activeInput, matchResult, t) {
  switch (state.modal) {
    case 'debugger': return renderDebuggerModal(state, t);
    case 'benchmark': return renderBenchmarkModal(state, t);
    case 'converter': return renderConverterModal(state, t);
    case 'formatter': return renderFormatterModal(state, activeInput, t);
    case 'codegen': return renderCodegenModal(state, activeInput, t);
    case 'export': return renderExportMatchesModal(state, matchResult, t);
    case 'ut-code': return renderUtCodeModal(state, t);
    case 'ut-results': return renderUtResultsModal(state, t);
    case 'share': return renderShareModal(state, t);
    case 'settings': return renderSettingsModal(state, t);
    case 'diagram-full': return renderDiagramFullModal(state, ast, t);
    case 'mobile-tools': return renderMobileToolsModal(t);
    default: return '';
  }
}
