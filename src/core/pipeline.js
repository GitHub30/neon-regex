/**
 * Unlimited-layer Text Pipeline Engine (Regex101 Pro feature — 100% free!).
 * Supports 13 built-in operations, templates, per-layer inspection, and JS/Python script export.
 */

import { executeMatch, executeSubstitution, executeExtraction } from './matcher.js';
import { uid, safeJsonParse } from './utils.js';

export const PIPELINE_OPS = [
  { id: 'regex_replace', labelKey: 'pipe.op.regex_replace', defaults: { pattern: '', flags: 'gm', replacement: '' } },
  { id: 'regex_extract', labelKey: 'pipe.op.regex_extract', defaults: { pattern: '', flags: 'gm', template: '$0\\n', unique: false } },
  { id: 'filter_lines', labelKey: 'pipe.op.filter_lines', defaults: { pattern: '', flags: 'i', mode: 'keep' } },
  { id: 'sort_lines', labelKey: 'pipe.op.sort_lines', defaults: { order: 'asc', numeric: false, insensitive: true } },
  { id: 'dedupe_lines', labelKey: 'pipe.op.dedupe_lines', defaults: { insensitive: false, showCount: false } },
  { id: 'trim_whitespace', labelKey: 'pipe.op.trim_whitespace', defaults: { mode: 'trimLines', removeEmpty: true } },
  { id: 'case_transform', labelKey: 'pipe.op.case_transform', defaults: { style: 'lower' } },
  { id: 'split_join', labelKey: 'pipe.op.split_join', defaults: { splitBy: ',', joinBy: '\\n', useRegex: false } },
  { id: 'prefix_suffix', labelKey: 'pipe.op.prefix_suffix', defaults: { prefix: '', suffix: '', lineNumbers: false, startAt: 1 } },
  { id: 'encode_decode', labelKey: 'pipe.op.encode_decode', defaults: { codec: 'url_encode' } },
  { id: 'json_transform', labelKey: 'pipe.op.json_transform', defaults: { action: 'pretty', path: '' } },
  { id: 'csv_columns', labelKey: 'pipe.op.csv_columns', defaults: { delimiter: ',', columns: '1,2', outDelimiter: '\t' } },
  { id: 'slice_lines', labelKey: 'pipe.op.slice_lines', defaults: { start: 1, end: 100, reverse: false } },
];

export const PIPELINE_PRESETS = [
  {
    id: 'extract-emails',
    titleKey: 'pipe.preset.emails',
    sampleInput:
      'Contact alice@example.com or Bob <BOB@COMPANY.ORG>.\nDuplicate: alice@example.com\nSupport: help+vip@neon.dev, invalid@@host\nSales: sales@example.co.jp',
    layers: [
      { op: 'regex_extract', enabled: true, config: { pattern: '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}', flags: 'g', template: '$0\\n', unique: false } },
      { op: 'case_transform', enabled: true, config: { style: 'lower' } },
      { op: 'trim_whitespace', enabled: true, config: { mode: 'trimLines', removeEmpty: true } },
      { op: 'dedupe_lines', enabled: true, config: { insensitive: true, showCount: true } },
      { op: 'sort_lines', enabled: true, config: { order: 'desc', numeric: true, insensitive: true } },
    ],
  },
  {
    id: 'clean-logs',
    titleKey: 'pipe.preset.logs',
    sampleInput:
      '2026-12-07T09:10:01Z INFO  Request started path=/api/users\n2026-12-07T09:10:02Z DEBUG SQL SELECT * FROM users\n2026-12-07T09:10:03Z ERROR Timeout connecting to db-02 (retry=3)\n2026-12-07T09:10:05Z WARN  Slow query 1420ms\n2026-12-07T09:10:06Z ERROR Timeout connecting to db-02 (retry=4)\n2026-12-07T09:10:08Z INFO  Health check OK',
    layers: [
      { op: 'filter_lines', enabled: true, config: { pattern: '\\b(ERROR|WARN)\\b', flags: '', mode: 'keep' } },
      { op: 'regex_replace', enabled: true, config: { pattern: '^(\\d{4}-\\d{2}-\\d{2})T(\\d{2}:\\d{2}:\\d{2})Z\\s+(\\w+)\\s+', flags: 'gm', replacement: '[$2] $3: ' } },
      { op: 'prefix_suffix', enabled: true, config: { prefix: '- ', suffix: '', lineNumbers: false, startAt: 1 } },
    ],
  },
  {
    id: 'csv-to-md',
    titleKey: 'pipe.preset.csvMd',
    sampleInput:
      'name,role,city\nAoi,Engineer,Tokyo\nMinh,Designer,Hanoi\nJisoo,PM,Seoul\nWei,Data,Shanghai',
    layers: [
      { op: 'trim_whitespace', enabled: true, config: { mode: 'trimLines', removeEmpty: true } },
      { op: 'regex_replace', enabled: true, config: { pattern: ',', flags: 'gm', replacement: ' | ' } },
      { op: 'prefix_suffix', enabled: true, config: { prefix: '| ', suffix: ' |', lineNumbers: false, startAt: 1 } },
    ],
  },
  {
    id: 'strip-html',
    titleKey: 'pipe.preset.html',
    sampleInput:
      '<article>\n  <h1>NEON &amp; REGEX</h1>\n  <p>Fast   <b>client-side</b>   pipeline &lt;v1.0&gt;.</p>\n\n  <p>Zero&nbsp;paywalls!</p>\n</article>',
    layers: [
      { op: 'regex_replace', enabled: true, config: { pattern: '<[^>]+>', flags: 'g', replacement: '' } },
      { op: 'encode_decode', enabled: true, config: { codec: 'html_decode' } },
      { op: 'trim_whitespace', enabled: true, config: { mode: 'collapseSpaces', removeEmpty: true } },
    ],
  },
];

export function createPipelineLayer(opId, customConfig = {}) {
  const def = PIPELINE_OPS.find((o) => o.id === opId) || PIPELINE_OPS[0];
  return {
    id: uid('layer'),
    op: def.id,
    enabled: true,
    config: { ...def.defaults, ...customConfig },
  };
}

function unescapeSep(str) {
  return String(str ?? '')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\r/g, '\r');
}

function toCamel(str) {
  return str
    .toLowerCase()
    .replace(/[-_\s]+([a-z0-9])/gi, (_, c) => c.toUpperCase());
}

function toSnake(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

function toKebab(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();
}

function decodeHtmlEntities(str) {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
  return str.replace(/&([a-z]+|#\d+|#x[0-9a-f]+);/gi, (full, entity) => {
    const low = entity.toLowerCase();
    if (map[low]) return map[low];
    if (low.startsWith('#x')) {
      const cp = parseInt(low.slice(2), 16);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    if (low.startsWith('#')) {
      const cp = parseInt(low.slice(1), 10);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    return full;
  });
}

function encodeHtmlEntities(str) {
  return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getJsonPath(obj, pathStr) {
  if (!pathStr || !pathStr.trim()) return obj;
  const parts = pathStr
    .replace(/^\$\.?/, '')
    .split(/\.|\[(\d+)\]/)
    .filter((p) => p !== '' && p !== undefined);
  let cur = obj;
  for (const part of parts) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return undefined;
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur) && part === '*') {
      return cur;
    }
    if (Array.isArray(cur) && !/^\d+$/.test(part)) {
      cur = cur.map((item) => (item && Object.prototype.hasOwnProperty.call(item, part) ? item[part] : undefined));
    } else if (Object.prototype.hasOwnProperty.call(cur, part)) {
      cur = cur[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function applyLayer(input, layer) {
  const cfg = layer.config || {};
  const text = String(input ?? '');

  switch (layer.op) {
    case 'regex_replace': {
      if (!cfg.pattern) return { ok: true, output: text, info: '0 changes (empty pattern)' };
      const res = executeMatch(cfg.pattern, cfg.flags || 'gm', 'javascript', text);
      if (!res.ok) return { ok: false, output: text, error: res.error };
      const output = executeSubstitution(text, res.matches, cfg.replacement ?? '');
      return { ok: true, output, info: `${res.matches.length} replacement(s)` };
    }

    case 'regex_extract': {
      if (!cfg.pattern) return { ok: true, output: '', info: '0 matches' };
      const res = executeMatch(cfg.pattern, cfg.flags || 'gm', 'javascript', text);
      if (!res.ok) return { ok: false, output: text, error: res.error };
      const ext = executeExtraction(text, res.matches, {
        template: cfg.template || '$0\\n',
        unique: Boolean(cfg.unique),
      });
      return { ok: true, output: ext.output, info: `${ext.count} match(es), ${ext.uniqueCount} unique` };
    }

    case 'filter_lines': {
      if (!cfg.pattern) return { ok: true, output: text, info: 'unchanged' };
      let re;
      try {
        re = new RegExp(cfg.pattern, (cfg.flags || '').replace(/[gy]/g, ''));
      } catch (err) {
        return { ok: false, output: text, error: err.message };
      }
      const lines = text.split(/\r?\n/);
      const keep = cfg.mode !== 'remove';
      const filtered = lines.filter((line) => (keep ? re.test(line) : !re.test(line)));
      return { ok: true, output: filtered.join('\n'), info: `${filtered.length}/${lines.length} lines` };
    }

    case 'sort_lines': {
      const lines = text.split(/\r?\n/);
      const desc = cfg.order === 'desc';
      const byLen = cfg.order === 'length';
      const sorted = lines.slice().sort((a, b) => {
        if (byLen) return a.length - b.length;
        if (cfg.numeric) {
          const na = parseFloat(a);
          const nb = parseFloat(b);
          if (Number.isFinite(na) && Number.isFinite(nb)) return desc ? nb - na : na - nb;
        }
        const cmp = a.localeCompare(b, undefined, {
          sensitivity: cfg.insensitive ? 'base' : 'variant',
          numeric: Boolean(cfg.numeric),
        });
        return desc ? -cmp : cmp;
      });
      return { ok: true, output: sorted.join('\n'), info: `${sorted.length} lines sorted` };
    }

    case 'dedupe_lines': {
      const lines = text.split(/\r?\n/);
      const counts = new Map();
      const firstForm = new Map();
      for (const line of lines) {
        const key = cfg.insensitive ? line.toLowerCase() : line;
        if (!firstForm.has(key)) firstForm.set(key, line);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const out = [...counts.keys()].map((k) =>
        cfg.showCount ? `${counts.get(k)}\t${firstForm.get(k)}` : firstForm.get(k)
      );
      return { ok: true, output: out.join('\n'), info: `${out.length} unique (removed ${lines.length - out.length})` };
    }

    case 'trim_whitespace': {
      let lines = text.split(/\r?\n/);
      if (cfg.mode === 'trimLines') lines = lines.map((l) => l.trim());
      else if (cfg.mode === 'trimStart') lines = lines.map((l) => l.trimStart());
      else if (cfg.mode === 'trimEnd') lines = lines.map((l) => l.trimEnd());
      else if (cfg.mode === 'collapseSpaces') lines = lines.map((l) => l.replace(/[ \t]+/g, ' ').trim());
      if (cfg.removeEmpty) lines = lines.filter((l) => l.trim().length > 0);
      return { ok: true, output: lines.join('\n'), info: `${lines.length} lines` };
    }

    case 'case_transform': {
      let output = text;
      if (cfg.style === 'upper') output = text.toUpperCase();
      else if (cfg.style === 'lower') output = text.toLowerCase();
      else if (cfg.style === 'title') output = text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
      else if (cfg.style === 'camel') output = text.split(/\r?\n/).map(toCamel).join('\n');
      else if (cfg.style === 'snake') output = text.split(/\r?\n/).map(toSnake).join('\n');
      else if (cfg.style === 'kebab') output = text.split(/\r?\n/).map(toKebab).join('\n');
      return { ok: true, output, info: cfg.style };
    }

    case 'split_join': {
      const joiner = unescapeSep(cfg.joinBy ?? '\n');
      let parts;
      if (cfg.useRegex) {
        try {
          parts = text.split(new RegExp(cfg.splitBy || ','));
        } catch (err) {
          return { ok: false, output: text, error: err.message };
        }
      } else {
        parts = text.split(unescapeSep(cfg.splitBy ?? ','));
      }
      return { ok: true, output: parts.join(joiner), info: `${parts.length} parts` };
    }

    case 'prefix_suffix': {
      const lines = text.split(/\r?\n/);
      const startAt = Number(cfg.startAt) || 1;
      const prefix = unescapeSep(cfg.prefix || '');
      const suffix = unescapeSep(cfg.suffix || '');
      const out = lines.map((line, i) => {
        const num = cfg.lineNumbers ? `${startAt + i}. ` : '';
        return `${num}${prefix}${line}${suffix}`;
      });
      return { ok: true, output: out.join('\n'), info: `${out.length} lines` };
    }

    case 'encode_decode': {
      try {
        let output = text;
        switch (cfg.codec) {
          case 'url_encode': output = encodeURIComponent(text); break;
          case 'url_decode': output = decodeURIComponent(text); break;
          case 'base64_encode': {
            const bytes = new TextEncoder().encode(text);
            let bin = '';
            for (const b of bytes) bin += String.fromCharCode(b);
            output = btoa(bin);
            break;
          }
          case 'base64_decode': {
            const bin = atob(text.trim());
            const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
            output = new TextDecoder('utf-8').decode(bytes);
            break;
          }
          case 'html_encode': output = encodeHtmlEntities(text); break;
          case 'html_decode': output = decodeHtmlEntities(text); break;
          case 'json_escape': output = JSON.stringify(text); break;
          case 'json_unescape': output = String(JSON.parse(text)); break;
          case 'unicode_escape':
            output = Array.from(text)
              .map((c) => {
                const cp = c.codePointAt(0);
                return cp > 127 ? (cp <= 0xffff ? `\\u${cp.toString(16).padStart(4, '0')}` : `\\u{${cp.toString(16)}}`) : c;
              })
              .join('');
            break;
          default: break;
        }
        return { ok: true, output, info: cfg.codec };
      } catch (err) {
        return { ok: false, output: text, error: err?.message || 'Codec error' };
      }
    }

    case 'json_transform': {
      const SENTINEL = Symbol('bad-json');
      const parsed = safeJsonParse(text, SENTINEL);
      if (parsed === SENTINEL) {
        return { ok: false, output: text, error: 'Invalid JSON' };
      }
      const target = cfg.action === 'extract' ? getJsonPath(parsed, cfg.path) : parsed;
      const output =
        cfg.action === 'minify'
          ? JSON.stringify(target)
          : typeof target === 'string'
            ? target
            : JSON.stringify(target, null, 2) ?? 'undefined';
      return { ok: true, output, info: cfg.action };
    }

    case 'csv_columns': {
      const delim = unescapeSep(cfg.delimiter || ',');
      const outDelim = unescapeSep(cfg.outDelimiter ?? '\t');
      const colIdxs = String(cfg.columns || '1')
        .split(/[,\s]+/)
        .map((n) => parseInt(n, 10) - 1)
        .filter((n) => Number.isFinite(n) && n >= 0);
      const lines = text.split(/\r?\n/);
      const out = lines.map((line) => {
        const cells = line.split(delim);
        return colIdxs.map((idx) => (cells[idx] ?? '').trim()).join(outDelim);
      });
      return { ok: true, output: out.join('\n'), info: `${colIdxs.length} col(s)` };
    }

    case 'slice_lines': {
      let lines = text.split(/\r?\n/);
      const start = Math.max(0, (parseInt(cfg.start, 10) || 1) - 1);
      const end = cfg.end ? Math.max(start, parseInt(cfg.end, 10)) : lines.length;
      lines = lines.slice(start, end);
      if (cfg.reverse) lines.reverse();
      return { ok: true, output: lines.join('\n'), info: `${lines.length} lines` };
    }

    default:
      return { ok: true, output: text, info: '' };
  }
}

/**
 * Execute all layers sequentially, keeping intermediate output snapshots for inspection.
 */
export function runTextPipeline(initialInput, layers) {
  let current = String(initialInput ?? '');
  const steps = [];
  let totalMs = 0;

  for (let i = 0; i < (layers || []).length; i++) {
    const layer = layers[i];
    if (!layer.enabled) {
      steps.push({
        id: layer.id,
        index: i,
        enabled: false,
        ok: true,
        input: current,
        output: current,
        elapsedMs: 0,
        info: 'disabled',
        error: null,
      });
      continue;
    }
    const t0 = performance.now();
    const res = applyLayer(current, layer);
    const elapsedMs = performance.now() - t0;
    totalMs += elapsedMs;
    steps.push({
      id: layer.id,
      index: i,
      enabled: true,
      ok: res.ok,
      input: current,
      output: res.output,
      elapsedMs,
      info: res.info || '',
      error: res.error || null,
    });
    if (res.ok) {
      current = res.output;
    } else {
      // Stop transforming subsequent layers after an error while preserving previous state
      for (let j = i + 1; j < layers.length; j++) {
        steps.push({
          id: layers[j].id,
          index: j,
          enabled: layers[j].enabled,
          ok: false,
          input: current,
          output: current,
          elapsedMs: 0,
          info: 'skipped',
          error: null,
        });
      }
      break;
    }
  }

  return {
    finalOutput: current,
    steps,
    totalMs,
    hasError: steps.some((s) => s.enabled && !s.ok && s.error),
  };
}

/**
 * Generate a standalone runnable JavaScript script reproducing the active pipeline.
 */
export function exportPipelineAsJs(layers) {
  const active = (layers || []).filter((l) => l.enabled);
  const body = active
    .map((l, idx) => {
      const c = l.config || {};
      const header = `  // Layer ${idx + 1}: ${l.op}`;
      switch (l.op) {
        case 'regex_replace':
          return `${header}\n  text = text.replace(new RegExp(${JSON.stringify(c.pattern || '')}, ${JSON.stringify(c.flags || 'gm')}), ${JSON.stringify(c.replacement || '')});`;
        case 'regex_extract': {
          const gFlags = (c.flags || 'gm').includes('g') ? c.flags || 'gm' : `${c.flags || ''}g`;
          return `${header}\n  text = Array.from(text.matchAll(new RegExp(${JSON.stringify(c.pattern || '')}, ${JSON.stringify(gFlags)})), m => m[0]).join('\\n');`;
        }
        case 'filter_lines':
          return `${header}\n  text = text.split(/\\r?\\n/).filter(l => ${c.mode === 'remove' ? '!' : ''}new RegExp(${JSON.stringify(c.pattern || '')}, ${JSON.stringify((c.flags || '').replace(/[gy]/g, ''))}).test(l)).join('\\n');`;
        case 'sort_lines':
          return `${header}\n  text = text.split(/\\r?\\n/).sort((a, b) => ${c.order === 'desc' ? 'b.localeCompare(a)' : 'a.localeCompare(b)'}).join('\\n');`;
        case 'dedupe_lines':
          return `${header}\n  text = [...new Set(text.split(/\\r?\\n/))].join('\\n');`;
        case 'trim_whitespace':
          return `${header}\n  text = text.split(/\\r?\\n/).map(l => l.trim())${c.removeEmpty ? '.filter(Boolean)' : ''}.join('\\n');`;
        case 'case_transform':
          return `${header}\n  text = text.${c.style === 'upper' ? 'toUpperCase()' : 'toLowerCase()'};`;
        case 'prefix_suffix':
          return `${header}\n  text = text.split(/\\r?\\n/).map((l, i) => ${c.lineNumbers ? '`${i + 1}. ` + ' : ''}${JSON.stringify(c.prefix || '')} + l + ${JSON.stringify(c.suffix || '')}).join('\\n');`;
        default:
          return `${header}\n  // Custom config: ${JSON.stringify(c)}`;
      }
    })
    .join('\n\n');

  return `export function runPipeline(input) {\n  let text = String(input ?? '');\n\n${body}\n\n  return text;\n}\n`;
}
