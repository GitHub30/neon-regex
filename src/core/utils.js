/**
 * Utility helpers: strict HTML escaping, prototype-safe JSON parsing,
 * formatting, debouncing, and simple inline/line diff computation.
 */

const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
});

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"'`]/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) =>
    ch === "'" ? '&apos;' : HTML_ESCAPE_MAP[ch]
  );
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizePlainObject(value, depth = 0) {
  if (depth > 20 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlainObject(item, depth + 1));
  }
  const clean = Object.create(null);
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    clean[k] = sanitizePlainObject(v, depth + 1);
  }
  return clean;
}

export function safeJsonParse(text, fallback = null) {
  try {
    const parsed = JSON.parse(text, (key, val) => (FORBIDDEN_KEYS.has(key) ? undefined : val));
    return parsed;
  } catch {
    return fallback;
  }
}

export function debounce(fn, waitMs = 120) {
  let timer = null;
  const wrapped = (...args) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
  wrapped.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return wrapped;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0 µs';
  if (ms < 0.001) return '<1 µs';
  if (ms < 1) return `${Math.round(ms * 1000)} µs`;
  if (ms < 100) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatNumber(n) {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return idx === 0 ? `${val} B` : `${val.toFixed(1)} ${units[idx]}`;
}

export function downloadText(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const safeName = String(filename || 'export.txt').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(safeName, blob);
}

export function downloadBlob(filename, blob) {
  const safeName = String(filename || 'export').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyToClipboard(text) {
  const str = String(text ?? '');
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = str;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  ta.style.pointerEvents = 'none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

/**
 * Simple bounded Myers/LCS line diff for Substitution & Text Pipeline views.
 */
export function diffLines(beforeText, afterText, maxLines = 400) {
  const a = String(beforeText ?? '').split(/\r?\n/);
  const b = String(afterText ?? '').split(/\r?\n/);
  if (a.length > maxLines || b.length > maxLines) {
    const out = [];
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < Math.min(len, maxLines); i++) {
      if (a[i] === b[i]) out.push({ type: 'same', text: a[i] ?? '' });
      else {
        if (i < a.length) out.push({ type: 'del', text: a[i] });
        if (i < b.length) out.push({ type: 'add', text: b[i] });
      }
    }
    if (len > maxLines) {
      out.push({ type: 'info', text: `... (${len - maxLines} more lines truncated in diff)` });
    }
    return out;
  }

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: a[i] });
      i++;
    } else {
      out.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: 'del', text: a[i++] });
  while (j < n) out.push({ type: 'add', text: b[j++] });
  return out;
}

export function getLineCol(text, offset) {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  const slice = text.slice(0, safeOffset);
  const lines = slice.split('\n');
  return {
    line: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

export function visualizeWhitespace(htmlEscapedText, showWhitespace) {
  if (!showWhitespace) return htmlEscapedText;
  return htmlEscapedText
    .replace(/ /g, '<span class="ws-dot" aria-hidden="true">·</span>')
    .replace(/\t/g, '<span class="ws-tab" aria-hidden="true">→\t</span>')
    .replace(/\r\n/g, '<span class="ws-nl" aria-hidden="true">↵</span>\n')
    .replace(/\n/g, '<span class="ws-nl" aria-hidden="true">↵</span>\n');
}
