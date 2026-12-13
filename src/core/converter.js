/**
 * Multi-flavor Regex Converter & Engine Comparison Matrix (Pro feature — all 10 flavors free!).
 */

import { FLAVORS, POSIX_TO_JS, getFlavor, normalizeFlagsForFlavor, stripFreeSpacing } from './flavors.js';

export function convertRegex(pattern, flags, fromFlavorId, toFlavorId) {
  const from = getFlavor(fromFlavorId);
  const to = getFlavor(toFlavorId);
  const notes = [];
  let status = 'exact'; // 'exact' | 'adapted' | 'unsupported'
  let out = String(pattern ?? '');
  let outFlags = String(flags || '');

  const mark = (level, msg) => {
    notes.push({ level, msg });
    if (level === 'error') status = 'unsupported';
    else if (level === 'warn' && status === 'exact') status = 'adapted';
  };

  if (!out) {
    return {
      flavor: to,
      pattern: '',
      flags: normalizeFlagsForFlavor(outFlags, toFlavorId),
      status: 'exact',
      notes: [],
    };
  }

  // 1. Source BRE -> standard ERE first
  if (fromFlavorId === 'posix_bre' && toFlavorId !== 'posix_bre') {
    let tmp = '';
    let inCls = false;
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      if (!inCls && ch === '[') { inCls = true; tmp += ch; continue; }
      if (inCls && ch === ']') { inCls = false; tmp += ch; continue; }
      if (inCls) { tmp += ch; continue; }
      if (ch === '\\' && i + 1 < out.length && '(){}+?|'.includes(out[i + 1])) {
        tmp += out[++i];
      } else if ('(){}+?|'.includes(ch)) {
        tmp += '\\' + ch;
      } else {
        tmp += ch;
      }
    }
    out = tmp;
    mark('info', 'Converted POSIX BRE escaped grouping/quantifiers to modern syntax.');
  }

  // 2. Strip free-spacing if target does not support /x
  if (outFlags.includes('x') && from.supportsFreeSpacing && !to.supportsFreeSpacing) {
    out = stripFreeSpacing(out);
    outFlags = outFlags.replace('x', '');
    mark('warn', `${to.shortName} does not support /x free-spacing; stripped whitespace and # comments.`);
  }

  // 3. Inline comments (?#...)
  if (/\(\?#[^)]*\)/.test(out) && ['javascript', 'golang', 'rust', 'posix_ere', 'posix_bre'].includes(toFlavorId)) {
    out = out.replace(/\(\?#[^)]*\)/g, '');
    mark('warn', `Removed (?#...) inline comments unsupported by ${to.shortName}.`);
  }

  // 4. \Q...\E literal quoting
  if (out.includes('\\Q') && ['javascript', 'python', 'dotnet', 'posix_ere', 'posix_bre'].includes(toFlavorId)) {
    out = out.replace(/\\Q([\s\S]*?)(?:\\E|$)/g, (_, inner) =>
      inner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
    mark('warn', `Expanded \\Q...\\E literal quoting for ${to.shortName}.`);
  }

  // 5. Named capturing groups & named backrefs
  const hasNamed = /\(\?(?:P)?<[A-Za-z_]\w*>|\(\?'[A-Za-z_]\w*'/.test(out);
  if (hasNamed) {
    if (to.supportsNamedGroups === 'python') {
      out = out
        .replace(/\(\?<([A-Za-z_]\w*)>/g, '(?P<$1>')
        .replace(/\(\?'([A-Za-z_]\w*)'/g, '(?P<$1>');
      if (from.supportsNamedGroups !== 'python') {
        mark('info', `Converted named groups to (?P<name>...) syntax for ${to.shortName}.`);
      }
    } else if (to.supportsNamedGroups === 'angle') {
      out = out
        .replace(/\(\?P<([A-Za-z_]\w*)>/g, '(?<$1>')
        .replace(/\(\?'([A-Za-z_]\w*)'/g, '(?<$1>');
      if (from.supportsNamedGroups === 'python') {
        mark('info', `Converted (?P<name>...) to (?<name>...) for ${to.shortName}.`);
      }
    } else {
      out = out
        .replace(/\(\?(?:P)?<[A-Za-z_]\w*>/g, '(')
        .replace(/\(\?'[A-Za-z_]\w*'/g, '(');
      mark('warn', `${to.shortName} lacks named groups; converted to standard numbered groups.`);
    }
  }

  // Named backreferences
  if (/\(\?P=([A-Za-z_]\w*)\)|\\k<([A-Za-z_]\w*)>/.test(out)) {
    if (!to.supportsBackref) {
      mark('error', `${to.shortName} does not support backreferences (linear-time engine).`);
    } else if (toFlavorId === 'python') {
      out = out.replace(/\\k<([A-Za-z_]\w*)>/g, '(?P=$1)');
      mark('info', 'Converted \\k<name> to Python (?P=name).');
    } else if (to.supportsNamedGroups === 'angle') {
      out = out.replace(/\(\?P=([A-Za-z_]\w*)\)/g, '\\k<$1>');
      mark('info', 'Converted (?P=name) to \\k<name>.');
    } else {
      mark('error', `${to.shortName} does not support named backreferences.`);
    }
  }

  // Numeric backreferences
  if (/(^|[^\\])\\[1-9]/.test(out) && !to.supportsBackref) {
    mark('error', `${to.shortName} does not support backreferences (\\1..\\9).`);
  }

  // 6. Lookarounds
  if (/\(\?[=!]/.test(out) && (to.linearTime || toFlavorId.startsWith('posix'))) {
    mark('error', `${to.shortName} does not support lookahead assertions ((?=), (?!)).`);
  }
  if (/\(\?<[=!]/.test(out) && !to.supportsLookbehind) {
    mark('error', `${to.shortName} does not support lookbehind assertions ((?<=), (?<!)).`);
  }

  // 7. Possessive quantifiers & atomic groups
  if (/(?:[*+?]|{\d+(?:,\d*)?})\+/.test(out) && !to.supportsPossessive) {
    out = out.replace(/((?:[*+?]|{\d+(?:,\d*)?}))\+/g, '$1');
    mark('warn', `${to.shortName} lacks possessive quantifiers; downgraded to greedy.`);
  }
  if (out.includes('(?>') && !to.supportsAtomic) {
    out = out.replace(/\(\?>/g, '(?:');
    mark('warn', `${to.shortName} lacks atomic groups (?>...); converted to (?:...).`);
  }

  // 8. POSIX character classes
  if (/\[:\^?[a-z]+:\]/.test(out) && !to.supportsPosix) {
    out = out.replace(/\[:(\^?)([a-z]+):\]/g, (full, neg, name) =>
      !neg && POSIX_TO_JS[name] ? POSIX_TO_JS[name] : full
    );
    mark('warn', `Expanded POSIX character classes for ${to.shortName}.`);
  }

  // 9. \d \w \s for POSIX ERE/BRE
  if (toFlavorId.startsWith('posix')) {
    if (/\(\?:/.test(out)) {
      out = out.replace(/\(\?:/g, '(');
      mark('warn', 'POSIX does not support non-capturing (?:...); converted to (...).');
    }
    if (/\\[dws]/.test(out)) {
      let tmp = '';
      let inCls = false;
      for (let i = 0; i < out.length; i++) {
        const ch = out[i];
        if (!inCls && ch === '[') {
          inCls = true;
          tmp += ch;
          if (out[i + 1] === '^') { tmp += '^'; i++; }
          if (out[i + 1] === ']') { tmp += ']'; i++; }
          continue;
        }
        if (inCls && ch === ']') {
          inCls = false;
          tmp += ch;
          continue;
        }
        if (ch === '\\' && i + 1 < out.length) {
          const nxt = out[i + 1];
          if (nxt === 'd') { tmp += inCls ? '[:digit:]' : '[[:digit:]]'; i++; continue; }
          if (nxt === 'w') { tmp += inCls ? '[:alnum:]_' : '[[:alnum:]_]'; i++; continue; }
          if (nxt === 's') { tmp += inCls ? '[:space:]' : '[[:space:]]'; i++; continue; }
          tmp += ch + nxt;
          i++;
          continue;
        }
        tmp += ch;
      }
      out = tmp;
      mark('info', 'Converted \\d/\\w/\\s shorthands to POSIX bracket classes.');
    }
    if (/(?:[*+?]|{\d+(?:,\d*)?})\?/.test(out)) {
      out = out.replace(/((?:[*+?]|{\d+(?:,\d*)?}))\?/g, '$1');
      mark('warn', 'POSIX lacks lazy quantifiers (*?, +?, ??); converted to greedy.');
    }
  }

  // 10. Unicode property escapes \p{...}
  if (/\\[pP]\{[^}]+\}/.test(out) && !to.supportsUnicodeProps) {
    mark('error', `${to.shortName} standard library does not support \\p{...} Unicode properties.`);
  } else if (/\\[pP]\{[^}]+\}/.test(out) && toFlavorId === 'javascript' && !outFlags.includes('u') && !outFlags.includes('v')) {
    outFlags += 'u';
    mark('info', 'Added /u flag required by JavaScript for \\p{...} escapes.');
  }

  // 11. \A / \Z / \z -> ^ / $ for JavaScript / POSIX
  if (/\\[AZz]/.test(out) && (toFlavorId === 'javascript' || toFlavorId.startsWith('posix'))) {
    out = out.replace(/(^|[^\\])\\A/g, '$1^').replace(/(^|[^\\])\\[Zz]/g, '$1$');
    mark('warn', `Mapped \\A/\\Z/\\z to ^/$ for ${to.shortName}.`);
  }

  // 12. Target POSIX BRE escaping
  if (toFlavorId === 'posix_bre' && fromFlavorId !== 'posix_bre') {
    let tmp = '';
    let inCls = false;
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      if (!inCls && ch === '[') { inCls = true; tmp += ch; continue; }
      if (inCls && ch === ']') { inCls = false; tmp += ch; continue; }
      if (inCls) { tmp += ch; continue; }
      if (ch === '\\' && i + 1 < out.length) {
        tmp += ch + out[++i];
      } else if ('(){}+?|'.includes(ch)) {
        tmp += '\\' + ch;
      } else {
        tmp += ch;
      }
    }
    out = tmp;
    mark('info', 'Escaped grouping/quantifier operators for POSIX BRE.');
  }

  // 13. Normalize flags & report dropped flags
  const normalizedFlags = normalizeFlagsForFlavor(outFlags, toFlavorId);
  const dropped = [...new Set(outFlags.split(''))].filter((f) => f && !normalizedFlags.includes(f));
  if (dropped.length) {
    mark('warn', `Dropped unsupported flag(s) for ${to.shortName}: ${dropped.join(', ')}`);
  }

  return {
    flavor: to,
    pattern: out,
    flags: normalizedFlags,
    status,
    notes,
  };
}

export function buildComparisonMatrix(pattern, flags, fromFlavorId) {
  return FLAVORS.map((target) => convertRegex(pattern, flags, fromFlavorId, target.id));
}
