/**
 * Safe regex matching, substitution (incl. PCRE case transforms), extraction,
 * static ReDoS analyzer, and unit test evaluator.
 * Prototype-safe (named capture maps use null-prototype objects).
 */

import { transpileToJsRegex } from './flavors.js';

const MAX_MATCHES = 5000;

/**
 * Advance index by full Unicode code point when /u or /v is active so surrogate
 * pairs are never split during zero-width match advancement.
 */
function advanceIndex(text, index, unicode) {
  if (!unicode || index >= text.length) return index + 1;
  const cp = text.codePointAt(index);
  return index + (cp > 0xffff ? 2 : 1);
}

/**
 * Execute matching synchronously (called either inside Web Worker or directly in unit tests).
 */
export function executeMatch(pattern, flags, flavorId, text, maxMatches = MAX_MATCHES) {
  const input = String(text ?? '');
  if (pattern === '' || pattern === null || pattern === undefined) {
    return {
      ok: true,
      empty: true,
      matches: [],
      truncated: false,
      elapsedMs: 0,
      warnings: [],
      error: null,
      jsPattern: '',
      jsFlags: '',
    };
  }

  const compiled = transpileToJsRegex(pattern, flags, flavorId);
  if (!compiled.ok) {
    return {
      ok: false,
      empty: false,
      matches: [],
      truncated: false,
      elapsedMs: 0,
      warnings: compiled.warnings,
      error: compiled.error,
      jsPattern: compiled.jsPattern,
      jsFlags: compiled.jsFlags,
    };
  }

  const { regex, jsFlags } = compiled;
  const isGlobal = jsFlags.includes('g');
  const isUnicode = jsFlags.includes('u') || jsFlags.includes('v');
  const matches = [];
  let truncated = false;

  const t0 = performance.now();
  regex.lastIndex = 0;

  try {
    if (isGlobal) {
      let m;
      while ((m = regex.exec(input)) !== null) {
        matches.push(serializeExecMatch(m, matches.length));
        if (matches.length >= maxMatches) {
          truncated = true;
          break;
        }
        if (m[0].length === 0) {
          const next = advanceIndex(input, regex.lastIndex, isUnicode);
          if (next > input.length) break;
          regex.lastIndex = next;
        }
      }
    } else {
      const m = regex.exec(input);
      if (m) matches.push(serializeExecMatch(m, 0));
    }
  } catch (err) {
    return {
      ok: false,
      empty: false,
      matches: [],
      truncated: false,
      elapsedMs: performance.now() - t0,
      warnings: compiled.warnings,
      error: err?.message || 'Execution error',
      jsPattern: compiled.jsPattern,
      jsFlags: compiled.jsFlags,
    };
  }

  const elapsedMs = performance.now() - t0;
  return {
    ok: true,
    empty: false,
    matches,
    truncated,
    elapsedMs,
    warnings: compiled.warnings,
    error: null,
    jsPattern: compiled.jsPattern,
    jsFlags: compiled.jsFlags,
  };
}

function serializeExecMatch(m, matchIndex) {
  const start = m.index;
  const end = start + m[0].length;
  const groupIndices = m.indices || null;
  const namedIndices = groupIndices?.groups || null;

  // Map group index -> group name (when available via indices.groups)
  const indexToName = new Map();
  if (m.groups) {
    for (const key of Object.keys(m.groups)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (namedIndices && namedIndices[key]) {
        const [ns, ne] = namedIndices[key];
        for (let g = 1; g < m.length; g++) {
          if (
            groupIndices?.[g] &&
            groupIndices[g][0] === ns &&
            groupIndices[g][1] === ne &&
            !indexToName.has(g)
          ) {
            indexToName.set(g, key);
            break;
          }
        }
      }
    }
  }

  const groups = [];
  for (let g = 1; g < m.length; g++) {
    const val = m[g];
    const span = groupIndices?.[g] || null;
    groups.push({
      index: g,
      name: indexToName.get(g) || null,
      value: val === undefined ? null : val,
      participated: val !== undefined,
      start: span ? span[0] : -1,
      end: span ? span[1] : -1,
    });
  }

  const namedGroups = Object.create(null);
  if (m.groups) {
    for (const key of Object.keys(m.groups)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      namedGroups[key] = m.groups[key] === undefined ? null : m.groups[key];
    }
  }

  return {
    index: matchIndex,
    value: m[0],
    start,
    end,
    isEmpty: m[0].length === 0,
    groups,
    namedGroups,
  };
}

/**
 * Apply PCRE-style case modifiers (\u, \l, \U, \L, \E) on a replacement string.
 */
function applyCaseModifiers(tokens) {
  let out = '';
  let persistent = null; // 'upper' | 'lower' | null
  let nextOnly = null; // 'upper' | 'lower' | null

  for (const tok of tokens) {
    if (tok.cmd) {
      if (tok.cmd === 'U') persistent = 'upper';
      else if (tok.cmd === 'L') persistent = 'lower';
      else if (tok.cmd === 'E') {
        persistent = null;
        nextOnly = null;
      } else if (tok.cmd === 'u') nextOnly = 'upper';
      else if (tok.cmd === 'l') nextOnly = 'lower';
      continue;
    }
    const str = tok.text;
    if (!str) continue;
    if (nextOnly) {
      const first = String.fromCodePoint(str.codePointAt(0));
      const rest = str.slice(first.length);
      out += nextOnly === 'upper' ? first.toUpperCase() : first.toLowerCase();
      nextOnly = null;
      out += persistent === 'upper' ? rest.toUpperCase() : persistent === 'lower' ? rest.toLowerCase() : rest;
    } else if (persistent === 'upper') {
      out += str.toUpperCase();
    } else if (persistent === 'lower') {
      out += str.toLowerCase();
    } else {
      out += str;
    }
  }
  return out;
}

/**
 * Expand a single match using a replacement template.
 * Supports: $&, $0, $1-$99, $<name>, $`, $', $$, \1-\99, \n, \r, \t, \\, \u, \l, \U, \L, \E
 */
export function expandTemplate(template, match, fullText) {
  const tpl = String(template ?? '');
  const tokens = [];
  let i = 0;

  while (i < tpl.length) {
    const ch = tpl[i];
    if (ch === '$' && i + 1 < tpl.length) {
      const next = tpl[i + 1];
      if (next === '$') {
        tokens.push({ text: '$' });
        i += 2;
        continue;
      }
      if (next === '&' || next === '0') {
        tokens.push({ text: match.value });
        i += 2;
        continue;
      }
      if (next === '`') {
        tokens.push({ text: fullText.slice(0, match.start) });
        i += 2;
        continue;
      }
      if (next === "'") {
        tokens.push({ text: fullText.slice(match.end) });
        i += 2;
        continue;
      }
      if (next === '<') {
        const close = tpl.indexOf('>', i + 2);
        if (close !== -1) {
          const name = tpl.slice(i + 2, close);
          const val = Object.prototype.hasOwnProperty.call(match.namedGroups || {}, name)
            ? match.namedGroups[name]
            : null;
          tokens.push({ text: val ?? '' });
          i = close + 1;
          continue;
        }
      }
      if (next >= '1' && next <= '9') {
        const twoDigit = tpl[i + 2] >= '0' && tpl[i + 2] <= '9' ? Number(tpl.slice(i + 1, i + 3)) : null;
        if (twoDigit && twoDigit <= match.groups.length) {
          tokens.push({ text: match.groups[twoDigit - 1]?.value ?? '' });
          i += 3;
          continue;
        }
        const oneDigit = Number(next);
        if (oneDigit <= match.groups.length) {
          tokens.push({ text: match.groups[oneDigit - 1]?.value ?? '' });
          i += 2;
          continue;
        }
        tokens.push({ text: '' });
        i += 2;
        continue;
      }
    }

    if (ch === '\\' && i + 1 < tpl.length) {
      const next = tpl[i + 1];
      if (next === 'n') { tokens.push({ text: '\n' }); i += 2; continue; }
      if (next === 'r') { tokens.push({ text: '\r' }); i += 2; continue; }
      if (next === 't') { tokens.push({ text: '\t' }); i += 2; continue; }
      if (next === '\\') { tokens.push({ text: '\\' }); i += 2; continue; }
      if ('uUlLE'.includes(next)) { tokens.push({ cmd: next }); i += 2; continue; }
      if (next === '0') { tokens.push({ text: match.value }); i += 2; continue; }
      if (next >= '1' && next <= '9') {
        const m = tpl.slice(i).match(/^\\([1-9]\d?)/);
        const idx = Number(m[1]);
        tokens.push({ text: match.groups[idx - 1]?.value ?? '' });
        i += m[0].length;
        continue;
      }
      if (next === 'g' && tpl[i + 2] === '<') {
        const close = tpl.indexOf('>', i + 3);
        if (close !== -1) {
          const ref = tpl.slice(i + 3, close);
          if (/^\d+$/.test(ref)) {
            const idx = Number(ref);
            tokens.push({ text: idx === 0 ? match.value : match.groups[idx - 1]?.value ?? '' });
          } else if (Object.prototype.hasOwnProperty.call(match.namedGroups || {}, ref)) {
            tokens.push({ text: match.namedGroups[ref] ?? '' });
          }
          i = close + 1;
          continue;
        }
      }
    }

    tokens.push({ text: ch });
    i++;
  }

  return applyCaseModifiers(tokens);
}

/**
 * Perform substitution using already-computed match results.
 */
export function executeSubstitution(text, matches, template) {
  const input = String(text ?? '');
  if (!matches || matches.length === 0) return input;
  let out = '';
  let lastEnd = 0;
  for (const m of matches) {
    if (m.start < lastEnd) continue;
    out += input.slice(lastEnd, m.start);
    out += expandTemplate(template, m, input);
    lastEnd = m.end;
  }
  out += input.slice(lastEnd);
  return out;
}

/**
 * Extract formatted list of matches with optional dedupe, sort, and frequency counts.
 */
export function executeExtraction(text, matches, options = {}) {
  const {
    template = '$0\\n',
    unique = false,
    sort = 'none', // 'none' | 'asc' | 'desc' | 'freq'
    showCount = false,
  } = options;
  const input = String(text ?? '');
  if (!matches || matches.length === 0) return { output: '', count: 0, uniqueCount: 0 };

  const items = matches.map((m) => expandTemplate(template, m, input));
  const freqMap = new Map();
  for (const item of items) {
    freqMap.set(item, (freqMap.get(item) || 0) + 1);
  }

  let list = unique ? [...freqMap.keys()] : items.slice();
  if (sort === 'asc') list.sort((a, b) => a.localeCompare(b));
  else if (sort === 'desc') list.sort((a, b) => b.localeCompare(a));
  else if (sort === 'freq') {
    list = [...freqMap.keys()].sort((a, b) => freqMap.get(b) - freqMap.get(a));
  }

  const output = showCount
    ? list.map((item) => {
        const clean = item.replace(/\n$/, '');
        return `${freqMap.get(item)}\t${clean}`;
      }).join('\n')
    : list.join('');

  return {
    output,
    count: items.length,
    uniqueCount: freqMap.size,
  };
}

/**
 * Static ReDoS (Catastrophic Backtracking) vulnerability analyzer operating on the AST.
 */
export function analyzeReDoS(ast) {
  const findings = [];
  if (!ast?.root) return { risk: 'safe', findings };

  function containsUnboundedQuantifier(node) {
    if (!node) return false;
    if (node.type === 'Quantifier') {
      if (node.max === Infinity || node.max - node.min > 5) return true;
      return containsUnboundedQuantifier(node.body);
    }
    if (node.type === 'Group') return containsUnboundedQuantifier(node.body);
    if (node.type === 'Sequence') return node.items.some(containsUnboundedQuantifier);
    if (node.type === 'Alternation') return node.branches.some(containsUnboundedQuantifier);
    return false;
  }

  function hasOverlappingAlternation(altNode) {
    if (!altNode || altNode.type !== 'Alternation' || altNode.branches.length < 2) return false;
    const starters = altNode.branches.map((b) => {
      const first = b.items?.[0];
      if (!first) return '*empty*';
      if (first.type === 'Dot') return '*any*';
      if (first.type === 'Literal') return first.value[0] || '';
      if (first.type === 'CharEscapeClass') return `\\${first.code}`;
      if (first.type === 'Quantifier' && first.body?.type === 'Literal') return first.body.value[0] || '';
      if (first.type === 'Quantifier' && first.body?.type === 'Dot') return '*any*';
      return first.raw.slice(0, 2);
    });
    if (starters.includes('*any*')) return true;
    return new Set(starters).size < starters.length;
  }

  function walk(node, inUnbounded) {
    if (!node) return;
    if (node.type === 'Quantifier') {
      const unbounded = node.max === Infinity || node.max > 20;
      if (unbounded && !node.possessive) {
        if (inUnbounded) {
          findings.push({
            severity: 'high',
            code: 'nested-quantifier',
            raw: node.raw,
            start: node.start,
            end: node.end,
          });
        } else if (
          node.body?.type === 'Group' &&
          node.body.kind !== 'atomic' &&
          node.body.body?.type === 'Alternation' &&
          hasOverlappingAlternation(node.body.body)
        ) {
          findings.push({
            severity: 'high',
            code: 'overlapping-alternation',
            raw: node.raw,
            start: node.start,
            end: node.end,
          });
        } else if (
          node.body?.type === 'Group' &&
          node.body.kind !== 'atomic' &&
          containsUnboundedQuantifier(node.body)
        ) {
          findings.push({
            severity: 'high',
            code: 'nested-quantifier',
            raw: node.raw,
            start: node.start,
            end: node.end,
          });
        }
      }
      walk(node.body, inUnbounded || (unbounded && !node.possessive));
      return;
    }
    if (node.type === 'Sequence') {
      // Detect adjacent unbounded greedy wildcards like .*.* or \s+\s+
      for (let i = 0; i < node.items.length - 1; i++) {
        const a = node.items[i];
        const b = node.items[i + 1];
        if (
          a.type === 'Quantifier' &&
          b.type === 'Quantifier' &&
          a.max === Infinity &&
          b.max === Infinity &&
          a.body?.raw === b.body?.raw
        ) {
          findings.push({
            severity: 'medium',
            code: 'adjacent-quantifiers',
            raw: a.raw + b.raw,
            start: a.start,
            end: b.end,
          });
        }
      }
      node.items.forEach((item) => walk(item, inUnbounded));
    } else if (node.type === 'Alternation') {
      node.branches.forEach((b) => walk(b, inUnbounded));
    } else if (node.type === 'Group') {
      walk(node.body, inUnbounded && node.kind !== 'atomic');
    }
  }

  walk(ast.root, false);
  const risk = findings.some((f) => f.severity === 'high')
    ? 'high'
    : findings.length > 0
      ? 'medium'
      : 'safe';
  return { risk, findings };
}

/**
 * Evaluate a single Unit Test assertion against pattern + flags + flavor.
 */
export function evaluateUnitTest(testCase, pattern, flags, flavorId, substitutionTemplate = '') {
  const res = executeMatch(pattern, flags, flavorId, testCase.input || '', 500);
  if (!res.ok) {
    return { passed: false, actual: null, error: res.error, elapsedMs: res.elapsedMs };
  }

  const target = testCase.target || 'regex'; // 'regex' | 'fullMatch' | 'group' | 'substitution'
  const assertion = testCase.assertion || 'matches';
  const expected = String(testCase.expected ?? '');
  const first = res.matches[0] || null;

  if (target === 'regex') {
    const matched = res.matches.length > 0;
    if (assertion === 'matches') {
      return { passed: matched, actual: matched ? `${res.matches.length} match(es)` : 'no match', elapsedMs: res.elapsedMs };
    }
    if (assertion === 'notMatches') {
      return { passed: !matched, actual: matched ? `matched "${first.value}"` : 'no match', elapsedMs: res.elapsedMs };
    }
    if (assertion === 'countEquals') {
      const expNum = Number(expected);
      return { passed: res.matches.length === expNum, actual: String(res.matches.length), elapsedMs: res.elapsedMs };
    }
  }

  if (target === 'substitution') {
    const tpl = testCase.substitution ?? substitutionTemplate;
    const actual = executeSubstitution(testCase.input || '', res.matches, tpl);
    return {
      passed: compareValue(actual, assertion, expected),
      actual,
      elapsedMs: res.elapsedMs,
    };
  }

  if (!first) {
    return {
      passed: assertion === 'notExists',
      actual: null,
      elapsedMs: res.elapsedMs,
    };
  }

  let actualVal = first.value;
  if (target === 'group') {
    const ref = String(testCase.groupRef || '1').trim();
    if (/^\d+$/.test(ref)) {
      const idx = Number(ref);
      actualVal = idx === 0 ? first.value : first.groups[idx - 1]?.value ?? null;
    } else if (Object.prototype.hasOwnProperty.call(first.namedGroups || {}, ref)) {
      actualVal = first.namedGroups[ref];
    } else {
      actualVal = null;
    }
  }

  if (assertion === 'exists') {
    return { passed: actualVal !== null, actual: actualVal, elapsedMs: res.elapsedMs };
  }
  if (assertion === 'notExists') {
    return { passed: actualVal === null, actual: actualVal, elapsedMs: res.elapsedMs };
  }
  if (actualVal === null) {
    return { passed: false, actual: null, elapsedMs: res.elapsedMs };
  }

  return {
    passed: compareValue(actualVal, assertion, expected),
    actual: actualVal,
    elapsedMs: res.elapsedMs,
  };
}

function compareValue(actual, assertion, expected) {
  switch (assertion) {
    case 'equals': return actual === expected;
    case 'notEquals': return actual !== expected;
    case 'contains': return actual.includes(expected);
    case 'startsWith': return actual.startsWith(expected);
    case 'endsWith': return actual.endsWith(expected);
    default: return actual === expected;
  }
}
