/**
 * Test string highlight overlay builder and line numbers (critical above-the-fold editor path).
 */

import { escapeHtml, visualizeWhitespace } from '../core/utils.js';

/**
 * Render the synchronized HTML backdrop behind the transparent test-string <textarea>.
 */
export function renderTestHighlightHtml(text, matches, options = {}) {
  const src = String(text ?? '');
  if (!src) return '';
  const { showWhitespace = true, activeMatchIdx = -1, findQuery = '' } = options;

  const esc = (s) => visualizeWhitespace(escapeHtml(s), showWhitespace);

  const highlightSearch = (segment) => {
    if (!findQuery) return esc(segment);
    const lowSeg = segment.toLowerCase();
    const lowQ = findQuery.toLowerCase();
    let out = '';
    let pos = 0;
    let idx;
    while ((idx = lowSeg.indexOf(lowQ, pos)) !== -1) {
      if (idx > pos) out += esc(segment.slice(pos, idx));
      out += `<mark class="find-hl">${esc(segment.slice(idx, idx + findQuery.length))}</mark>`;
      pos = idx + findQuery.length;
    }
    if (pos < segment.length) out += esc(segment.slice(pos));
    return out;
  };

  if (!matches || matches.length === 0) {
    const out = highlightSearch(src);
    return src.endsWith('\n') ? out + ' ' : out;
  }

  let html = '';
  let cursor = 0;

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (m.start < cursor) continue;
    if (m.start > cursor) {
      html += highlightSearch(src.slice(cursor, m.start));
    }

    if (m.isEmpty) {
      html += `<span class="m-hl-zero" aria-hidden="true"></span>`;
      cursor = m.end;
      continue;
    }

    const activeCls = i === activeMatchIdx ? ' m-hl-active' : '';
    const matchCls = `m-hl m-hl-${i % 2}${activeCls}`;

    // Find non-overlapping top-level participating capture groups inside this match
    const spans = (m.groups || [])
      .filter((g) => g.participated && g.start >= m.start && g.end <= m.end && g.end > g.start)
      .sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));

    if (!spans.length) {
      html += `<mark class="${matchCls}">${highlightSearch(src.slice(m.start, m.end))}</mark>`;
    } else {
      // Paint innermost capture spans cleanly without nesting broken tags
      let inner = '';
      let p = m.start;
      for (const g of spans) {
        if (g.start < p) continue; // skip nested overlap to keep DOM lean & fast
        if (g.start > p) inner += highlightSearch(src.slice(p, g.start));
        const colorIdx = ((g.index - 1) % 6) + 1;
        inner += `<span class="g-hl-${colorIdx}">${highlightSearch(src.slice(g.start, g.end))}</span>`;
        p = g.end;
      }
      if (p < m.end) inner += highlightSearch(src.slice(p, m.end));
      html += `<mark class="${matchCls}">${inner}</mark>`;
    }

    cursor = m.end;
  }

  if (cursor < src.length) {
    html += highlightSearch(src.slice(cursor));
  }
  if (src.endsWith('\n')) html += ' ';
  return html;
}

export function renderLineNumbers(text) {
  const count = String(text ?? '').split('\n').length;
  let out = '';
  for (let i = 1; i <= count; i++) out += `${i}\n`;
  return out;
}

