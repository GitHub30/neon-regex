/**
 * Full Regex AST Parser with exact [start, end] source offsets, unique node IDs,
 * bracket pairing, capture group numbering, free-spacing support, and error reporting.
 * Drives: Explanation tree, Syntax Highlighter, Railroad Diagram, Formatter, and NFA Debugger.
 */

const MAX_AST_DEPTH = 64;
const MAX_PATTERN_LEN = 12000;

export function parseRegexAST(pattern, flags = '', flavorId = 'javascript') {
  const src = String(pattern ?? '').slice(0, MAX_PATTERN_LEN);
  const freeSpacing =
    flags.includes('x') &&
    ['pcre2', 'pcre', 'python', 'java', 'dotnet', 'rust'].includes(flavorId);

  let pos = 0;
  let nextId = 1;
  let groupCounter = 0;
  const errors = [];
  const pairs = []; // { openStart, openEnd, closeStart, closeEnd, depth, groupIndex }
  const groups = []; // { index, name, start, end }
  const flatTokens = []; // For syntax highlighter

  const makeId = () => `n${nextId++}`;

  function parseAlternation(depth) {
    const start = pos;
    const branches = [parseSequence(depth)];
    while (pos < src.length && src[pos] === '|') {
      const pipeStart = pos;
      flatTokens.push({ type: 'alternation', start: pos, end: pos + 1, nodeId: makeId() });
      pos++;
      branches.push(parseSequence(depth));
      if (branches.length > 400) {
        errors.push({ message: 'Too many alternation branches', start: pipeStart, end: pos });
        break;
      }
    }
    if (branches.length === 1) return branches[0];
    return {
      id: makeId(),
      type: 'Alternation',
      branches,
      start,
      end: pos,
      raw: src.slice(start, pos),
    };
  }

  function parseSequence(depth) {
    const start = pos;
    const items = [];

    while (pos < src.length) {
      const ch = src[pos];
      if (ch === ')' || ch === '|') break;

      if (freeSpacing) {
        if (/\s/.test(ch)) {
          const wsStart = pos;
          while (pos < src.length && /\s/.test(src[pos])) pos++;
          flatTokens.push({ type: 'whitespace', start: wsStart, end: pos });
          continue;
        }
        if (ch === '#') {
          const cStart = pos;
          while (pos < src.length && src[pos] !== '\n') pos++;
          const id = makeId();
          flatTokens.push({ type: 'comment', start: cStart, end: pos, nodeId: id });
          items.push({
            id,
            type: 'Comment',
            text: src.slice(cStart + 1, pos).trim(),
            raw: src.slice(cStart, pos),
            start: cStart,
            end: pos,
          });
          continue;
        }
      }

      const atom = parseAtom(depth);
      if (!atom) break;

      // Attempt to attach quantifier
      const quant = tryParseQuantifier();
      if (quant) {
        if (atom.type === 'Anchor' || atom.type === 'Comment' || atom.type === 'InlineFlag') {
          errors.push({
            message: `Nothing to repeat before "${quant.raw}"`,
            start: quant.start,
            end: quant.end,
          });
        }
        const qNode = {
          id: makeId(),
          type: 'Quantifier',
          min: quant.min,
          max: quant.max,
          greedy: quant.greedy,
          lazy: quant.lazy,
          possessive: quant.possessive,
          quantRaw: quant.raw,
          quantStart: quant.start,
          quantEnd: quant.end,
          body: atom,
          raw: src.slice(atom.start, quant.end),
          start: atom.start,
          end: quant.end,
        };
        flatTokens.push({
          type: 'quantifier',
          start: quant.start,
          end: quant.end,
          nodeId: qNode.id,
        });
        items.push(qNode);
      } else {
        // Coalesce adjacent simple single-char literals for cleaner explanations & diagrams
        const prev = items[items.length - 1];
        if (
          prev &&
          prev.type === 'Literal' &&
          atom.type === 'Literal' &&
          !prev.escaped &&
          !atom.escaped &&
          prev.end === atom.start
        ) {
          prev.value += atom.value;
          prev.raw += atom.raw;
          prev.end = atom.end;
          const prevTok = flatTokens[flatTokens.length - 1];
          if (prevTok && prevTok.type === 'literal' && prevTok.nodeId === atom.id) {
            prevTok.nodeId = prev.id;
          }
        } else {
          items.push(atom);
        }
      }
    }

    return {
      id: makeId(),
      type: 'Sequence',
      items,
      start,
      end: pos,
      raw: src.slice(start, pos),
    };
  }

  function tryParseQuantifier() {
    if (pos >= src.length) return null;
    const start = pos;
    const ch = src[pos];
    let min = 0;
    let max = Infinity;

    if (ch === '*') {
      min = 0;
      max = Infinity;
      pos++;
    } else if (ch === '+') {
      min = 1;
      max = Infinity;
      pos++;
    } else if (ch === '?') {
      min = 0;
      max = 1;
      pos++;
    } else if (ch === '{') {
      const m = src.slice(pos).match(/^\{(\d+)(?:,(\d*))?\}/);
      if (!m) return null;
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[2] === '' ? Infinity : Number(m[2]);
      pos += m[0].length;
      if (max < min) {
        errors.push({
          message: `Numbers out of order in quantifier "${m[0]}"`,
          start,
          end: pos,
        });
      }
    } else {
      return null;
    }

    let lazy = false;
    let possessive = false;
    if (pos < src.length && src[pos] === '?') {
      lazy = true;
      pos++;
    } else if (pos < src.length && src[pos] === '+') {
      possessive = true;
      pos++;
    }

    return {
      min,
      max,
      greedy: !lazy && !possessive,
      lazy,
      possessive,
      raw: src.slice(start, pos),
      start,
      end: pos,
    };
  }

  function parseAtom(depth) {
    if (pos >= src.length) return null;
    const start = pos;
    const ch = src[pos];

    if (ch === '^' || ch === '$') {
      const id = makeId();
      pos++;
      flatTokens.push({ type: 'anchor', start, end: pos, nodeId: id });
      return {
        id,
        type: 'Anchor',
        kind: ch === '^' ? 'start' : 'end',
        raw: ch,
        start,
        end: pos,
      };
    }

    if (ch === '.') {
      const id = makeId();
      pos++;
      flatTokens.push({ type: 'dot', start, end: pos, nodeId: id });
      return {
        id,
        type: 'Dot',
        raw: '.',
        start,
        end: pos,
      };
    }

    if (ch === '[') {
      return parseCharClass();
    }

    if (ch === '(') {
      return parseGroup(depth);
    }

    if (ch === '\\') {
      return parseEscape();
    }

    if (ch === '*' || ch === '+' || ch === '?') {
      const id = makeId();
      pos++;
      errors.push({ message: `Unescaped quantifier "${ch}" has nothing to repeat`, start, end: pos });
      flatTokens.push({ type: 'error', start, end: pos, nodeId: id });
      return { id, type: 'Literal', value: ch, escaped: false, raw: ch, start, end: pos };
    }

    // Handle astral Unicode surrogate pair safely
    const codePoint = src.codePointAt(pos);
    const charStr = String.fromCodePoint(codePoint);
    const id = makeId();
    pos += charStr.length;
    flatTokens.push({ type: 'literal', start, end: pos, nodeId: id });
    return {
      id,
      type: 'Literal',
      value: charStr,
      escaped: false,
      raw: charStr,
      start,
      end: pos,
    };
  }

  function parseEscape() {
    const start = pos;
    const id = makeId();
    if (pos + 1 >= src.length) {
      pos++;
      errors.push({ message: 'Trailing backslash at end of pattern', start, end: pos });
      flatTokens.push({ type: 'error', start, end: pos, nodeId: id });
      return { id, type: 'Escape', code: '\\', kind: 'error', raw: '\\', start, end: pos };
    }

    const next = src[pos + 1];

    // Anchors
    if ('bBAZzG'.includes(next)) {
      pos += 2;
      flatTokens.push({ type: 'anchor', start, end: pos, nodeId: id });
      return { id, type: 'Anchor', kind: next, raw: `\\${next}`, start, end: pos };
    }

    // Shorthand classes
    if ('dDwWsShHvVRX'.includes(next)) {
      pos += 2;
      flatTokens.push({ type: 'escape-class', start, end: pos, nodeId: id });
      return { id, type: 'CharEscapeClass', code: next, raw: `\\${next}`, start, end: pos };
    }

    // Unicode property escape \p{...} / \P{...}
    if ((next === 'p' || next === 'P') && src[pos + 2] === '{') {
      const close = src.indexOf('}', pos + 3);
      if (close !== -1) {
        const prop = src.slice(pos + 3, close);
        pos = close + 1;
        flatTokens.push({ type: 'escape-class', start, end: pos, nodeId: id });
        return {
          id,
          type: 'UnicodeProperty',
          negated: next === 'P',
          property: prop,
          raw: src.slice(start, pos),
          start,
          end: pos,
        };
      }
    }

    // Named backreference \k<name>
    if (next === 'k' && src[pos + 2] === '<') {
      const close = src.indexOf('>', pos + 3);
      if (close !== -1) {
        const name = src.slice(pos + 3, close);
        pos = close + 1;
        flatTokens.push({ type: 'backref', start, end: pos, nodeId: id });
        return {
          id,
          type: 'Backreference',
          name,
          raw: src.slice(start, pos),
          start,
          end: pos,
        };
      }
    }

    // Hex \xHH
    if (next === 'x') {
      const m = src.slice(pos).match(/^\\x([0-9a-fA-F]{2}|\{[0-9a-fA-F]+\})/);
      if (m) {
        pos += m[0].length;
        flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
        return { id, type: 'Escape', kind: 'hex', code: m[1], raw: m[0], start, end: pos };
      }
    }

    // Unicode \uHHHH or \u{H+}
    if (next === 'u') {
      const m = src.slice(pos).match(/^\\u([0-9a-fA-F]{4}|\{[0-9a-fA-F]+\})/);
      if (m) {
        pos += m[0].length;
        flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
        return { id, type: 'Escape', kind: 'unicode', code: m[1], raw: m[0], start, end: pos };
      }
    }

    // Control char \cX
    if (next === 'c' && pos + 2 < src.length && /[A-Za-z]/.test(src[pos + 2])) {
      const ctrl = src[pos + 2];
      pos += 3;
      flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
      return { id, type: 'Escape', kind: 'control', code: ctrl, raw: `\\c${ctrl}`, start, end: pos };
    }

    // Numeric backreference \1 .. \99
    if (next >= '1' && next <= '9') {
      const m = src.slice(pos).match(/^\\([1-9]\d?)/);
      pos += m[0].length;
      flatTokens.push({ type: 'backref', start, end: pos, nodeId: id });
      return {
        id,
        type: 'Backreference',
        index: Number(m[1]),
        raw: m[0],
        start,
        end: pos,
      };
    }

    // Literal quote block \Q...\E
    if (next === 'Q') {
      const endQ = src.indexOf('\\E', pos + 2);
      const inner = endQ === -1 ? src.slice(pos + 2) : src.slice(pos + 2, endQ);
      pos = endQ === -1 ? src.length : endQ + 2;
      flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
      return {
        id,
        type: 'Literal',
        value: inner,
        escaped: true,
        quoted: true,
        raw: src.slice(start, pos),
        start,
        end: pos,
      };
    }

    // Special control escapes \n \r \t \f \v \0
    if ('nrtfvea0'.includes(next)) {
      pos += 2;
      flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
      return { id, type: 'Escape', kind: 'special', code: next, raw: `\\${next}`, start, end: pos };
    }

    // Escaped literal
    pos += 2;
    flatTokens.push({ type: 'escape', start, end: pos, nodeId: id });
    return {
      id,
      type: 'Literal',
      value: next,
      escaped: true,
      raw: `\\${next}`,
      start,
      end: pos,
    };
  }

  function parseCharClass() {
    const start = pos;
    const id = makeId();
    pos++; // consume '['
    let negated = false;
    if (pos < src.length && src[pos] === '^') {
      negated = true;
      pos++;
    }
    const members = [];
    const firstPos = pos;

    while (pos < src.length) {
      if (src[pos] === ']' && pos > firstPos) {
        pos++;
        const raw = src.slice(start, pos);
        flatTokens.push({ type: 'char-class', start, end: pos, nodeId: id });
        pairs.push({
          openStart: start,
          openEnd: start + 1,
          closeStart: pos - 1,
          closeEnd: pos,
          depth: 0,
          kind: 'bracket',
        });
        return { id, type: 'CharClass', negated, members, raw, start, end: pos };
      }

      // POSIX class [:alpha:]
      if (src[pos] === '[' && src[pos + 1] === ':') {
        const pm = src.slice(pos).match(/^\[:(\^?)([a-z]+):\]/);
        if (pm) {
          members.push({ type: 'posix', negated: Boolean(pm[1]), name: pm[2], raw: pm[0] });
          pos += pm[0].length;
          continue;
        }
      }

      const item = readClassAtom();
      if (
        pos + 1 < src.length &&
        src[pos] === '-' &&
        src[pos + 1] !== ']' &&
        item.type === 'char'
      ) {
        pos++; // consume '-'
        const endAtom = readClassAtom();
        members.push({
          type: 'range',
          from: item.value,
          to: endAtom.value || endAtom.raw,
          raw: `${item.raw}-${endAtom.raw}`,
        });
      } else {
        members.push(item);
      }
    }

    errors.push({ message: 'Unterminated character class "["', start, end: pos });
    flatTokens.push({ type: 'error', start, end: pos, nodeId: id });
    return {
      id,
      type: 'CharClass',
      negated,
      members,
      unterminated: true,
      raw: src.slice(start, pos),
      start,
      end: pos,
    };
  }

  function readClassAtom() {
    const start = pos;
    if (src[pos] === '\\' && pos + 1 < src.length) {
      const next = src[pos + 1];
      if ('dDwWsS'.includes(next)) {
        pos += 2;
        return { type: 'shorthand', code: next, raw: `\\${next}` };
      }
      if ((next === 'p' || next === 'P') && src[pos + 2] === '{') {
        const close = src.indexOf('}', pos + 3);
        if (close !== -1) {
          const prop = src.slice(pos + 3, close);
          pos = close + 1;
          return { type: 'unicodeProp', negated: next === 'P', property: prop, raw: src.slice(start, pos) };
        }
      }
      if (next === 'x' && /^[0-9a-fA-F]{2}/.test(src.slice(pos + 2))) {
        const hex = src.slice(pos + 2, pos + 4);
        pos += 4;
        return { type: 'char', value: String.fromCharCode(parseInt(hex, 16)), raw: `\\x${hex}` };
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}/.test(src.slice(pos + 2))) {
        const hex = src.slice(pos + 2, pos + 6);
        pos += 6;
        return { type: 'char', value: String.fromCharCode(parseInt(hex, 16)), raw: `\\u${hex}` };
      }
      pos += 2;
      const specialMap = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', '0': '\0' };
      return { type: 'char', value: specialMap[next] ?? next, raw: `\\${next}` };
    }
    const cp = src.codePointAt(pos);
    const ch = String.fromCodePoint(cp);
    pos += ch.length;
    return { type: 'char', value: ch, raw: ch };
  }

  function parseGroup(depth) {
    const start = pos;
    const id = makeId();
    if (depth >= MAX_AST_DEPTH) {
      errors.push({ message: 'Maximum group nesting depth exceeded', start, end: pos + 1 });
      pos++;
      flatTokens.push({ type: 'error', start, end: pos, nodeId: id });
      return { id, type: 'Literal', value: '(', raw: '(', start, end: pos };
    }

    pos++; // consume '('
    let kind = 'capturing';
    let name = null;
    let groupIndex = null;
    let modifierFlags = null;

    if (src[pos] === '?') {
      const rest = src.slice(pos);
      if (rest.startsWith('?#')) {
        const close = src.indexOf(')', pos + 2);
        const end = close === -1 ? src.length : close + 1;
        const text = close === -1 ? src.slice(pos + 2) : src.slice(pos + 2, close);
        pos = end;
        flatTokens.push({ type: 'comment', start, end, nodeId: id });
        return { id, type: 'Comment', text, raw: src.slice(start, end), start, end };
      }
      if (rest.startsWith('?:')) {
        kind = 'non-capturing';
        pos += 2;
      } else if (rest.startsWith('?=')) {
        kind = 'lookahead-pos';
        pos += 2;
      } else if (rest.startsWith('?!')) {
        kind = 'lookahead-neg';
        pos += 2;
      } else if (rest.startsWith('?<=')) {
        kind = 'lookbehind-pos';
        pos += 3;
      } else if (rest.startsWith('?<!')) {
        kind = 'lookbehind-neg';
        pos += 3;
      } else if (rest.startsWith('?>')) {
        kind = 'atomic';
        pos += 2;
      } else if (rest.startsWith('?|')) {
        kind = 'branch-reset';
        pos += 2;
      } else {
        const namedMatch = rest.match(/^\?(?:P)?<([^>]+)>/);
        const sqNamedMatch = !namedMatch && rest.match(/^\?'([^']+)'/);
        const pyBackref = !namedMatch && !sqNamedMatch && rest.match(/^\?P=([A-Za-z_]\w*)\)/);
        const inlineModStandalone = rest.match(/^\?([imsxUJa-]+)\)/);
        const inlineModScoped = rest.match(/^\?([imsxUJa-]+):/);

        if (pyBackref) {
          pos += pyBackref[0].length;
          flatTokens.push({ type: 'backref', start, end: pos, nodeId: id });
          return {
            id,
            type: 'Backreference',
            name: pyBackref[1],
            raw: src.slice(start, pos),
            start,
            end: pos,
          };
        } else if (namedMatch) {
          kind = 'named';
          name = namedMatch[1];
          groupIndex = ++groupCounter;
          pos += namedMatch[0].length;
        } else if (sqNamedMatch) {
          kind = 'named';
          name = sqNamedMatch[1];
          groupIndex = ++groupCounter;
          pos += sqNamedMatch[0].length;
        } else if (inlineModStandalone) {
          pos += inlineModStandalone[0].length;
          flatTokens.push({ type: 'group-mod', start, end: pos, nodeId: id });
          return {
            id,
            type: 'InlineFlag',
            flags: inlineModStandalone[1],
            raw: src.slice(start, pos),
            start,
            end: pos,
          };
        } else if (inlineModScoped) {
          kind = 'modifier';
          modifierFlags = inlineModScoped[1];
          pos += inlineModScoped[0].length;
        } else {
          kind = 'non-capturing';
          pos++;
        }
      }
    } else {
      groupIndex = ++groupCounter;
    }

    const openEnd = pos;
    const colorIdx = groupIndex ? ((groupIndex - 1) % 6) + 1 : 0;
    const tokType = kind.startsWith('look')
      ? 'lookaround'
      : groupIndex
        ? `group-g${colorIdx}`
        : 'group-nc';
    flatTokens.push({ type: tokType, start, end: openEnd, nodeId: id });

    const body = parseAlternation(depth + 1);

    let closed = false;
    if (pos < src.length && src[pos] === ')') {
      const closeStart = pos;
      pos++;
      closed = true;
      flatTokens.push({ type: tokType, start: closeStart, end: pos, nodeId: id });
      pairs.push({
        openStart: start,
        openEnd,
        closeStart,
        closeEnd: pos,
        depth,
        groupIndex,
        kind: 'paren',
      });
    } else {
      errors.push({ message: 'Unmatched opening parenthesis "("', start, end: openEnd });
    }

    if (groupIndex) {
      groups.push({ index: groupIndex, name, start, end: pos });
    }

    return {
      id,
      type: 'Group',
      kind,
      name,
      groupIndex,
      colorIdx,
      modifierFlags,
      closed,
      body,
      openRaw: src.slice(start, openEnd),
      raw: src.slice(start, pos),
      start,
      end: pos,
    };
  }

  const root = parseAlternation(0);

  // Check for stray closing ')'
  while (pos < src.length) {
    if (src[pos] === ')') {
      errors.push({ message: 'Unmatched closing parenthesis ")"', start: pos, end: pos + 1 });
      flatTokens.push({ type: 'error', start: pos, end: pos + 1 });
      pos++;
    } else {
      const rest = parseAlternation(0);
      if (rest && rest.items?.length) {
        if (root.type === 'Sequence') root.items.push(...rest.items);
      } else {
        pos++;
      }
    }
  }

  return {
    root,
    groups,
    pairs,
    errors,
    flatTokens,
    pattern: src,
    flags,
    flavorId,
  };
}
