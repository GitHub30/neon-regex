/**
 * Regex flavor definitions (10 engines matching regex101 v14)
 * and transparent browser transpiler to ECMAScript RegExp.
 */

export const FLAVORS = [
  {
    id: 'javascript',
    name: 'ECMAScript (JavaScript)',
    shortName: 'JavaScript',
    delimiter: '/',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 's', 'u', 'v', 'y', 'd'],
    supportsFreeSpacing: false,
    supportsLookbehind: true,
    supportsVariableLookbehind: true,
    supportsBackref: true,
    supportsNamedGroups: 'angle', // (?<name>...)
    supportsPossessive: false,
    supportsAtomic: false,
    supportsPosix: false,
    supportsUnicodeProps: true,
    linearTime: false,
  },
  {
    id: 'pcre2',
    name: 'PCRE2 (PHP >=7.3)',
    shortName: 'PCRE2 (PHP)',
    delimiter: '/',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'u', 'U', 'J', 'A'],
    supportsFreeSpacing: true,
    supportsLookbehind: true,
    supportsVariableLookbehind: false,
    supportsBackref: true,
    supportsNamedGroups: 'angle',
    supportsPossessive: true,
    supportsAtomic: true,
    supportsPosix: true,
    supportsUnicodeProps: true,
    linearTime: false,
  },
  {
    id: 'python',
    name: 'Python (re)',
    shortName: 'Python',
    delimiter: 'r"',
    closeDelimiter: '"',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'u', 'a'],
    supportsFreeSpacing: true,
    supportsLookbehind: true,
    supportsVariableLookbehind: false,
    supportsBackref: true,
    supportsNamedGroups: 'python', // (?P<name>...)
    supportsPossessive: true,
    supportsAtomic: true,
    supportsPosix: false,
    supportsUnicodeProps: false,
    linearTime: false,
  },
  {
    id: 'golang',
    name: 'Golang (RE2)',
    shortName: 'Golang',
    delimiter: '`',
    closeDelimiter: '`',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 's', 'U'],
    supportsFreeSpacing: false,
    supportsLookbehind: false,
    supportsVariableLookbehind: false,
    supportsBackref: false,
    supportsNamedGroups: 'python',
    supportsPossessive: false,
    supportsAtomic: false,
    supportsPosix: true,
    supportsUnicodeProps: true,
    linearTime: true,
  },
  {
    id: 'java',
    name: 'Java 17+',
    shortName: 'Java',
    delimiter: '"',
    closeDelimiter: '"',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'u', 'U'],
    supportsFreeSpacing: true,
    supportsLookbehind: true,
    supportsVariableLookbehind: false,
    supportsBackref: true,
    supportsNamedGroups: 'angle',
    supportsPossessive: true,
    supportsAtomic: true,
    supportsPosix: false,
    supportsUnicodeProps: true,
    linearTime: false,
  },
  {
    id: 'dotnet',
    name: '.NET 10 (C#)',
    shortName: '.NET (C#)',
    delimiter: '@"',
    closeDelimiter: '"',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'n'],
    supportsFreeSpacing: true,
    supportsLookbehind: true,
    supportsVariableLookbehind: true,
    supportsBackref: true,
    supportsNamedGroups: 'angle',
    supportsPossessive: false,
    supportsAtomic: true,
    supportsPosix: false,
    supportsUnicodeProps: true,
    linearTime: false,
  },
  {
    id: 'rust',
    name: 'Rust (regex)',
    shortName: 'Rust',
    delimiter: 'r"',
    closeDelimiter: '"',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'u', 'U'],
    supportsFreeSpacing: true,
    supportsLookbehind: false,
    supportsVariableLookbehind: false,
    supportsBackref: false,
    supportsNamedGroups: 'angle',
    supportsPossessive: false,
    supportsAtomic: false,
    supportsPosix: true,
    supportsUnicodeProps: true,
    linearTime: true,
  },
  {
    id: 'posix_ere',
    name: 'POSIX ERE (grep -E / awk)',
    shortName: 'POSIX ERE',
    delimiter: '/',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i'],
    supportsFreeSpacing: false,
    supportsLookbehind: false,
    supportsVariableLookbehind: false,
    supportsBackref: false,
    supportsNamedGroups: 'none',
    supportsPossessive: false,
    supportsAtomic: false,
    supportsPosix: true,
    supportsUnicodeProps: false,
    linearTime: true,
  },
  {
    id: 'posix_bre',
    name: 'POSIX BRE (grep / sed)',
    shortName: 'POSIX BRE',
    delimiter: '/',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i'],
    supportsFreeSpacing: false,
    supportsLookbehind: false,
    supportsVariableLookbehind: false,
    supportsBackref: true,
    supportsNamedGroups: 'none',
    supportsPossessive: false,
    supportsAtomic: false,
    supportsPosix: true,
    supportsUnicodeProps: false,
    linearTime: false,
  },
  {
    id: 'pcre',
    name: 'PCRE (Legacy PHP <7.3)',
    shortName: 'PCRE (Legacy)',
    delimiter: '/',
    defaultFlags: 'gm',
    flags: ['g', 'm', 'i', 'x', 's', 'u', 'U', 'J'],
    supportsFreeSpacing: true,
    supportsLookbehind: true,
    supportsVariableLookbehind: false,
    supportsBackref: true,
    supportsNamedGroups: 'angle',
    supportsPossessive: true,
    supportsAtomic: true,
    supportsPosix: true,
    supportsUnicodeProps: true,
    linearTime: false,
  },
];

export const FLAVOR_MAP = Object.fromEntries(FLAVORS.map((f) => [f.id, f]));

export const FLAG_META = {
  g: { code: 'g', name: 'global' },
  m: { code: 'm', name: 'multiline' },
  i: { code: 'i', name: 'insensitive' },
  s: { code: 's', name: 'singleline' },
  u: { code: 'u', name: 'unicode' },
  v: { code: 'v', name: 'unicodeSets' },
  y: { code: 'y', name: 'sticky' },
  d: { code: 'd', name: 'indices' },
  x: { code: 'x', name: 'extended' },
  U: { code: 'U', name: 'ungreedy' },
  J: { code: 'J', name: 'dupNames' },
  A: { code: 'A', name: 'anchored' },
  a: { code: 'a', name: 'ascii' },
  n: { code: 'n', name: 'explicitCapture' },
};

export const POSIX_TO_JS = Object.freeze({
  alnum: '0-9A-Za-z',
  alpha: 'A-Za-z',
  ascii: '\\x00-\\x7F',
  blank: ' \\t',
  cntrl: '\\x00-\\x1F\\x7F',
  digit: '0-9',
  graph: '\\x21-\\x7E',
  lower: 'a-z',
  print: '\\x20-\\x7E',
  punct: '!"#$%&\'()*+,\\-./:;<=>?@\\[\\\\\\]^_`{|}~',
  space: ' \\t\\r\\n\\v\\f',
  upper: 'A-Z',
  word: '0-9A-Za-z_',
  xdigit: '0-9A-Fa-f',
});

export function getFlavor(id) {
  return FLAVOR_MAP[id] || FLAVOR_MAP.javascript;
}

export function normalizeFlagsForFlavor(flags, flavorId) {
  const flavor = getFlavor(flavorId);
  const allowed = new Set(flavor.flags);
  const seen = new Set();
  let result = '';
  for (const ch of String(flags || '')) {
    if (allowed.has(ch) && !seen.has(ch)) {
      // JS forbids combining u and v simultaneously
      if (flavorId === 'javascript' && ch === 'v' && seen.has('u')) {
        result = result.replace('u', '');
        seen.delete('u');
      } else if (flavorId === 'javascript' && ch === 'u' && seen.has('v')) {
        continue;
      }
      seen.add(ch);
      result += ch;
    }
  }
  return result;
}

/**
 * Strip free-spacing comments (# ... \n) and unescaped whitespace outside [...].
 */
export function stripFreeSpacing(pattern) {
  let out = '';
  let inClass = false;
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      out += ch + pattern[i + 1];
      i += 2;
      continue;
    }
    if (!inClass && ch === '[') {
      inClass = true;
      out += ch;
      if (pattern[i + 1] === '^') {
        out += '^';
        i++;
      }
      if (pattern[i + 1] === ']') {
        out += ']';
        i++;
      }
      i++;
      continue;
    }
    if (inClass && ch === ']') {
      inClass = false;
      out += ch;
      i++;
      continue;
    }
    if (!inClass) {
      if (ch === '#') {
        while (i < pattern.length && pattern[i] !== '\n') i++;
        continue;
      }
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Expand \Q...\E literal quoting segments.
 */
function expandQuoteBlocks(pattern) {
  return pattern.replace(/\\Q([\s\S]*?)(?:\\E|$)/g, (_, inner) =>
    inner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  );
}

/**
 * Convert POSIX BRE syntax \(\), \{\}, \+, \?, \| to standard ERE/JS syntax.
 */
function transpilePosixBre(pattern) {
  let out = '';
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (!inClass && ch === '[') {
      inClass = true;
      out += ch;
      continue;
    }
    if (inClass && ch === ']') {
      inClass = false;
      out += ch;
      continue;
    }
    if (inClass) {
      out += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1];
      if ('(){}+?|'.includes(next)) {
        out += next;
      } else {
        out += ch + next;
      }
      i++;
      continue;
    }
    if ('(){}+?|'.includes(ch)) {
      out += '\\' + ch;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Invert quantifier greediness for PCRE/Go/Rust /U (ungreedy) flag.
 */
function applyUngreedyFlag(pattern) {
  let out = '';
  let inClass = false;
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      out += ch + pattern[i + 1];
      i += 2;
      continue;
    }
    if (!inClass && ch === '[') {
      inClass = true;
      out += ch;
      i++;
      continue;
    }
    if (inClass && ch === ']') {
      inClass = false;
      out += ch;
      i++;
      continue;
    }
    if (!inClass && (ch === '*' || ch === '+' || ch === '?')) {
      // Skip '?' right after '(' (group opener)
      if (ch === '?' && out.endsWith('(')) {
        out += ch;
        i++;
        continue;
      }
      if (pattern[i + 1] === '?') {
        out += ch;
        i += 2;
      } else if (pattern[i + 1] === '+') {
        out += ch + '+';
        i += 2;
      } else {
        out += ch + '?';
        i++;
      }
      continue;
    }
    if (!inClass && ch === '{') {
      const m = pattern.slice(i).match(/^\{(\d+(?:,\d*)?)\}([?+]?)/);
      if (m) {
        if (m[2] === '?') out += `{${m[1]}}`;
        else if (m[2] === '+') out += m[0];
        else out += `{${m[1]}}?`;
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Transpile a pattern from any supported flavor into an executable JS RegExp,
 * collecting accurate compatibility notes/warnings without hiding limitations.
 */
export function transpileToJsRegex(pattern, flags, flavorId = 'javascript') {
  const flavor = getFlavor(flavorId);
  const warnings = [];
  let src = String(pattern ?? '');
  const flagSet = new Set(String(flags || '').split(''));

  if (flavorId === 'posix_bre') {
    src = transpilePosixBre(src);
  }

  // Inline comments (?#...)
  if (flavorId !== 'javascript' && flavorId !== 'posix_ere' && flavorId !== 'posix_bre') {
    if (/\(\?#[^)]*\)/.test(src)) {
      src = src.replace(/\(\?#[^)]*\)/g, '');
    }
    // Expand \Q...\E
    if (src.includes('\\Q')) {
      src = expandQuoteBlocks(src);
    }
  }

  // Leading inline flags e.g. (?imsxU)
  const leadingMod = src.match(/^\(\?([imsxU]+)\)/);
  if (leadingMod && flavorId !== 'javascript') {
    for (const f of leadingMod[1]) flagSet.add(f);
    src = src.slice(leadingMod[0].length);
  }

  // Free-spacing mode (/x)
  if (flagSet.has('x') && flavor.supportsFreeSpacing) {
    src = stripFreeSpacing(src);
  }

  // Replace POSIX character classes inside [...]
  if (flavor.supportsPosix && /\[:\^?[a-z]+:\]/.test(src)) {
    src = src.replace(/\[:(\^?)([a-z]+):\]/g, (full, neg, name) => {
      if (POSIX_TO_JS[name]) {
        if (neg) warnings.push(`Negated POSIX class ${full} approximated in JS engine.`);
        return POSIX_TO_JS[name];
      }
      return full;
    });
  }

  // Python/Go named groups (?P<name>...) -> (?<name>...) & (?P=name) -> \k<name>
  if (flavorId !== 'javascript') {
    src = src.replace(/\(\?P<([A-Za-z_]\w*)>/g, '(?<$1>');
    src = src.replace(/\(\?P=([A-Za-z_]\w*)\)/g, '\\k<$1>');
    // PCRE single-quote named groups (?'name'...)
    src = src.replace(/\(\?'([A-Za-z_]\w*)'/g, '(?<$1>');
    // PCRE branch reset (?|...) -> (?:...)
    if (src.includes('(?|')) {
      src = src.replace(/\(\?\|/g, '(?:');
      warnings.push('Branch reset (?|...) approximated as non-capturing group in browser preview.');
    }
    // Atomic groups (?>...) -> (?:...)
    if (src.includes('(?>')) {
      src = src.replace(/\(\?>/g, '(?:');
      warnings.push('Atomic group (?>...) simulated without backtrack pruning in JS RegExp.');
    }
    // Possessive quantifiers *+, ++, ?+, {m,n}+
    if (/(?:[*+?]|{\d+(?:,\d*)?})\+/.test(src)) {
      src = src.replace(/((?:[*+?]|{\d+(?:,\d*)?}))\+/g, '$1');
      warnings.push('Possessive quantifiers (*+, ++, ?+) run as greedy in JS preview.');
    }
    // Start/End of string anchors \A, \Z, \z
    if (/\\[AZz]/.test(src)) {
      src = src.replace(/(^|[^\\])\\A/g, '$1^').replace(/(^|[^\\])\\[Zz]/g, '$1$');
      if (flagSet.has('m')) {
        warnings.push('\\A/\\Z/\\z mapped to ^/$ (differs from multiline ^/$ in native engine).');
      }
    }
    // .NET explicit capture (/n): plain ( becomes (?:
    if (flavorId === 'dotnet' && flagSet.has('n')) {
      src = src.replace(/(^|[^\\])\((?!\?)/g, '$1(?:');
    }
  }

  // Linear-time flavor checks (Go RE2, Rust regex)
  if (flavor.linearTime) {
    if (/\(\?[=!<]/.test(src)) {
      warnings.push(`${flavor.shortName} does not natively support lookarounds ((?=), (?!), (?<=), (?<!)).`);
    }
    if (/(^|[^\\])\\[1-9]/.test(src) || /\\k<[^>]+>/.test(src)) {
      warnings.push(`${flavor.shortName} does not natively support backreferences (RE2/linear-time engine).`);
    }
  }

  // Ungreedy flag /U
  if (flagSet.has('U') && (flavorId === 'pcre2' || flavorId === 'pcre' || flavorId === 'golang' || flavorId === 'rust')) {
    src = applyUngreedyFlag(src);
  }

  // Anchored flag /A
  if (flagSet.has('A') && flavorId === 'pcre2') {
    flagSet.add('y');
  }

  // Auto-enable Unicode flag if \p{...} or \P{...} is present
  if (/\\[pP]\{[^}]+\}/.test(src) && !flagSet.has('v')) {
    flagSet.add('u');
  }

  // Build valid JS flags (include 'd' if runtime supports match indices)
  const jsFlagsArr = [];
  for (const f of ['g', 'i', 'm', 's', 'u', 'v', 'y', 'd']) {
    if (flagSet.has(f)) {
      if (f === 'u' && flagSet.has('v')) continue;
      jsFlagsArr.push(f);
    }
  }
  if (!jsFlagsArr.includes('d')) {
    jsFlagsArr.push('d');
  }

  const jsFlags = jsFlagsArr.join('');
  try {
    const regex = new RegExp(src, jsFlags);
    return { ok: true, regex, jsPattern: src, jsFlags, warnings, error: null };
  } catch (err) {
    // Retry without 'd' for older engines just in case
    if (jsFlags.includes('d')) {
      try {
        const fallbackFlags = jsFlags.replace('d', '');
        const regex = new RegExp(src, fallbackFlags);
        return { ok: true, regex, jsPattern: src, jsFlags: fallbackFlags, warnings, error: null };
      } catch {
        // Fall through to return primary error
      }
    }
    return {
      ok: false,
      regex: null,
      jsPattern: src,
      jsFlags,
      warnings,
      error: err?.message || 'Invalid regular expression',
    };
  }
}
