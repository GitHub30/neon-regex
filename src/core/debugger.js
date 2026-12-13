/**
 * Step-by-step backtracking NFA Regex Debugger (Pro feature — unlocked up to 10,000 steps!).
 * Compiles the parsed regex AST into a lightweight backtracking bytecode/continuation VM
 * and emits detailed events: enter, match, fail, quantifier, backtrack, anchor, capture, lookaround, success.
 */

import { parseRegexAST } from './parser.js';

const DEFAULT_MAX_STEPS = 5000;

function isWordChar(ch) {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function isLineTerminator(ch) {
  return ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029';
}

function matchShorthand(code, ch) {
  if (ch === undefined) return false;
  switch (code) {
    case 'd': return ch >= '0' && ch <= '9';
    case 'D': return !(ch >= '0' && ch <= '9');
    case 'w': return /[A-Za-z0-9_]/.test(ch);
    case 'W': return !/[A-Za-z0-9_]/.test(ch);
    case 's': return /\s/.test(ch);
    case 'S': return !/\s/.test(ch);
    case 'h': return ch === ' ' || ch === '\t';
    case 'H': return ch !== ' ' && ch !== '\t';
    case 'v': return ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
    case 'V': return !(ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v');
    case 'R': return ch === '\n' || ch === '\r';
    default: return false;
  }
}

function matchCharClass(node, ch, insensitive) {
  if (ch === undefined) return false;
  const cmp = insensitive ? ch.toLowerCase() : ch;
  let matched = false;

  for (const m of node.members) {
    if (m.type === 'char') {
      const target = insensitive ? m.value.toLowerCase() : m.value;
      if (cmp === target) { matched = true; break; }
    } else if (m.type === 'range') {
      const lo = insensitive ? m.from.toLowerCase() : m.from;
      const hi = insensitive ? m.to.toLowerCase() : m.to;
      if (cmp >= lo && cmp <= hi) { matched = true; break; }
    } else if (m.type === 'shorthand') {
      if (matchShorthand(m.code, ch)) { matched = true; break; }
    } else if (m.type === 'unicodeProp') {
      if (/^[A-Za-z0-9_=:-]{1,64}$/.test(m.property)) {
        try {
          const re = new RegExp(`\\${m.negated ? 'P' : 'p'}{${m.property}}`, insensitive ? 'iu' : 'u');
          if (re.test(ch)) { matched = true; break; }
        } catch {
          // Ignore unknown property
        }
      }
    } else if (m.type === 'posix') {
      const map = {
        digit: /[0-9]/,
        alpha: /[A-Za-z]/,
        alnum: /[0-9A-Za-z]/,
        space: /\s/,
        lower: insensitive ? /[A-Za-z]/ : /[a-z]/,
        upper: insensitive ? /[A-Za-z]/ : /[A-Z]/,
        xdigit: /[0-9A-Fa-f]/,
        word: /[0-9A-Za-z_]/,
        blank: /[ \t]/,
        punct: /[!-/:-@[-`{-~]/,
        ascii: /[\x00-\x7F]/,
      };
      const re = map[m.name];
      if (re) {
        const hit = re.test(ch);
        if (m.negated ? !hit : hit) { matched = true; break; }
      }
    }
  }

  return node.negated ? !matched : matched;
}

function resolveSpecialEscape(node) {
  if (node.kind === 'hex' || node.kind === 'unicode') {
    const clean = node.code.replace(/[{}]/g, '');
    const cp = parseInt(clean, 16);
    if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
      return String.fromCodePoint(cp);
    }
  }
  if (node.kind === 'control') {
    return String.fromCharCode(node.code.toUpperCase().charCodeAt(0) % 32);
  }
  const map = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', '0': '\0', e: '\x1b', a: '\x07' };
  return map[node.code] ?? node.code;
}

/**
 * Run the step-by-step debugger trace across an input string.
 */
export function runRegexDebugger(
  pattern,
  flags = 'gm',
  flavorId = 'javascript',
  text = '',
  options = {}
) {
  const maxSteps = Math.max(50, Math.min(options.maxSteps || DEFAULT_MAX_STEPS, 15000));
  const recordEvents = options.recordEvents !== false;
  const input = String(text ?? '');
  const src = String(pattern ?? '');

  if (!src) {
    return {
      ok: true,
      events: [],
      totalSteps: 0,
      backtracks: 0,
      matches: [],
      limitHit: false,
      patternHeatmap: [],
      inputHeatmap: [],
      elapsedMs: 0,
    };
  }

  const ast = parseRegexAST(src, flags, flavorId);
  const insensitive = flags.includes('i');
  const multiline = flags.includes('m');
  const dotAll = flags.includes('s');
  const globalFlag = flags.includes('g');
  const stickyFlag = flags.includes('y');

  const events = [];
  const matches = [];
  const patternHeat = new Int32Array(Math.max(1, src.length));
  const inputHeat = new Int32Array(Math.max(1, input.length + 1));

  let steps = 0;
  let backtracks = 0;
  let limitHit = false;
  const t0 = performance.now();

  function cloneCaptures(caps) {
    const out = {};
    for (const [k, v] of Object.entries(caps)) {
      if (v) out[k] = { start: v.start, end: v.end, value: v.value, name: v.name || null };
    }
    return out;
  }

  function emit(kind, node, pos, endPos, detail, caps, depth = 0) {
    steps++;
    if (node && node.start >= 0) {
      const pEnd = Math.min(src.length, Math.max(node.start + 1, node.end));
      for (let i = node.start; i < pEnd; i++) patternHeat[i]++;
    }
    if (pos >= 0 && pos < inputHeat.length) {
      inputHeat[pos]++;
    }
    if (kind === 'backtrack') backtracks++;

    if (recordEvents && events.length < maxSteps) {
      events.push({
        step: steps,
        kind, // 'match' | 'fail' | 'backtrack' | 'branch' | 'enter' | 'capture' | 'anchor' | 'quant' | 'lookaround' | 'success' | 'attempt'
        token: node?.raw?.slice(0, 32) || '',
        patStart: node?.start ?? -1,
        patEnd: node?.end ?? -1,
        nodeId: node?.id || null,
        pos,
        endPos: endPos ?? pos,
        detail,
        depth,
        captures: cloneCaptures(caps),
      });
    }
    if (steps >= maxSteps) {
      limitHit = true;
      return false;
    }
    return true;
  }

  /**
   * Evaluate `node` at `pos` with `caps`, invoking `cont(nextPos, nextCaps)` for the remainder.
   * Returns `{ matched: true, endPos, caps }` on first full success, or `null` to backtrack.
   */
  function evalNode(node, pos, caps, cont, depth) {
    if (limitHit) return null;
    if (!node) return cont(pos, caps);

    switch (node.type) {
      case 'Comment':
      case 'InlineFlag':
        return cont(pos, caps);

      case 'Sequence':
        return evalSequence(node.items, 0, pos, caps, cont, depth);

      case 'Alternation': {
        for (let b = 0; b < node.branches.length; b++) {
          if (limitHit) return null;
          const branch = node.branches[b];
          emit('branch', branch, pos, pos, `Branch #${b + 1}/${node.branches.length}`, caps, depth);
          const res = evalNode(branch, pos, { ...caps }, cont, depth + 1);
          if (res) return res;
          if (b + 1 < node.branches.length && !limitHit) {
            emit('backtrack', branch, pos, pos, `Branch #${b + 1} failed → try #${b + 2}`, caps, depth);
          }
        }
        return null;
      }

      case 'Literal': {
        const val = node.value;
        const slice = input.slice(pos, pos + val.length);
        const ok =
          slice.length === val.length &&
          (insensitive ? slice.toLowerCase() === val.toLowerCase() : slice === val);
        if (ok) {
          emit('match', node, pos, pos + val.length, `Matched "${val}"`, caps, depth);
          const res = cont(pos + val.length, caps);
          if (res) return res;
          if (!limitHit) emit('backtrack', node, pos, pos + val.length, `Backtrack literal "${val}"`, caps, depth);
          return null;
        }
        emit('fail', node, pos, pos, `Expected "${val}", saw ${slice ? `"${slice}"` : 'EOF'}`, caps, depth);
        return null;
      }

      case 'Dot': {
        const ch = input[pos];
        const ok = ch !== undefined && (dotAll || !isLineTerminator(ch));
        if (ok) {
          emit('match', node, pos, pos + 1, `Matched "${ch === '\n' ? '\\n' : ch}"`, caps, depth);
          const res = cont(pos + 1, caps);
          if (res) return res;
          if (!limitHit) emit('backtrack', node, pos, pos + 1, 'Backtrack "."', caps, depth);
          return null;
        }
        emit('fail', node, pos, pos, ch === undefined ? 'At EOF' : 'Line terminator blocked "."', caps, depth);
        return null;
      }

      case 'CharEscapeClass': {
        const ch = input[pos];
        if (matchShorthand(node.code, ch)) {
          emit('match', node, pos, pos + 1, `${node.raw} matched "${ch === '\n' ? '\\n' : ch}"`, caps, depth);
          const res = cont(pos + 1, caps);
          if (res) return res;
          if (!limitHit) emit('backtrack', node, pos, pos + 1, `Backtrack ${node.raw}`, caps, depth);
          return null;
        }
        emit('fail', node, pos, pos, `${node.raw} failed at ${ch === undefined ? 'EOF' : `"${ch}"`}`, caps, depth);
        return null;
      }

      case 'UnicodeProperty': {
        const ch = input[pos];
        let ok = false;
        if (ch !== undefined && /^[A-Za-z0-9_=:-]{1,64}$/.test(node.property)) {
          try {
            const re = new RegExp(`\\${node.negated ? 'P' : 'p'}{${node.property}}`, insensitive ? 'iu' : 'u');
            const cpStr = String.fromCodePoint(input.codePointAt(pos));
            ok = re.test(cpStr);
            if (ok) {
              emit('match', node, pos, pos + cpStr.length, `${node.raw} matched "${cpStr}"`, caps, depth);
              const res = cont(pos + cpStr.length, caps);
              if (res) return res;
              if (!limitHit) emit('backtrack', node, pos, pos + cpStr.length, `Backtrack ${node.raw}`, caps, depth);
              return null;
            }
          } catch {
            ok = false;
          }
        }
        emit('fail', node, pos, pos, `${node.raw} failed`, caps, depth);
        return null;
      }

      case 'Escape': {
        const target = resolveSpecialEscape(node);
        const slice = input.slice(pos, pos + target.length);
        const ok =
          slice.length === target.length &&
          (insensitive ? slice.toLowerCase() === target.toLowerCase() : slice === target);
        if (ok) {
          emit('match', node, pos, pos + target.length, `Matched ${node.raw}`, caps, depth);
          const res = cont(pos + target.length, caps);
          if (res) return res;
          if (!limitHit) emit('backtrack', node, pos, pos + target.length, `Backtrack ${node.raw}`, caps, depth);
          return null;
        }
        emit('fail', node, pos, pos, `${node.raw} failed`, caps, depth);
        return null;
      }

      case 'CharClass': {
        const ch = input[pos];
        if (matchCharClass(node, ch, insensitive)) {
          emit('match', node, pos, pos + 1, `Class matched "${ch === '\n' ? '\\n' : ch}"`, caps, depth);
          const res = cont(pos + 1, caps);
          if (res) return res;
          if (!limitHit) emit('backtrack', node, pos, pos + 1, `Backtrack ${node.raw.slice(0, 16)}`, caps, depth);
          return null;
        }
        emit('fail', node, pos, pos, `Class failed at ${ch === undefined ? 'EOF' : `"${ch}"`}`, caps, depth);
        return null;
      }

      case 'Anchor': {
        let ok = false;
        const prev = pos > 0 ? input[pos - 1] : undefined;
        const curr = input[pos];
        if (node.kind === 'start') {
          ok = pos === 0 || (multiline && isLineTerminator(prev));
        } else if (node.kind === 'end') {
          ok = pos === input.length || (multiline && isLineTerminator(curr));
        } else if (node.kind === 'A') {
          ok = pos === 0;
        } else if (node.kind === 'z') {
          ok = pos === input.length;
        } else if (node.kind === 'Z') {
          ok = pos === input.length || (pos === input.length - 1 && curr === '\n');
        } else if (node.kind === 'b') {
          ok = isWordChar(prev) !== isWordChar(curr);
        } else if (node.kind === 'B') {
          ok = isWordChar(prev) === isWordChar(curr);
        } else {
          ok = true;
        }
        emit('anchor', node, pos, pos, `${node.raw} ${ok ? 'passed' : 'failed'}`, caps, depth);
        return ok ? cont(pos, caps) : null;
      }

      case 'Backreference': {
        let captured = null;
        if (node.name) {
          for (const entry of Object.values(caps)) {
            if (entry && entry.name === node.name) { captured = entry; break; }
          }
        } else {
          captured = caps[String(node.index)] || null;
        }
        if (!captured) {
          // ECMAScript treats unmatched backref as empty string
          emit('match', node, pos, pos, `Unset backref ${node.raw} → ""`, caps, depth);
          return cont(pos, caps);
        }
        const val = captured.value;
        const slice = input.slice(pos, pos + val.length);
        const ok = insensitive ? slice.toLowerCase() === val.toLowerCase() : slice === val;
        if (ok) {
          emit('match', node, pos, pos + val.length, `${node.raw} matched "${val}"`, caps, depth);
          return cont(pos + val.length, caps);
        }
        emit('fail', node, pos, pos, `${node.raw} expected "${val}"`, caps, depth);
        return null;
      }

      case 'Group': {
        if (node.kind === 'lookahead-pos' || node.kind === 'lookahead-neg') {
          const want = node.kind === 'lookahead-pos';
          emit('lookaround', node, pos, pos, `Enter ${want ? '(?=)' : '(?!)'}`, caps, depth);
          const sub = evalNode(node.body, pos, { ...caps }, (ep, nc) => ({ matched: true, endPos: ep, caps: nc }), depth + 1);
          const ok = want ? Boolean(sub) : !sub;
          emit('lookaround', node, pos, pos, `${want ? '(?=)' : '(?!)'} ${ok ? 'passed' : 'failed'}`, sub?.caps || caps, depth);
          return ok ? cont(pos, want && sub ? sub.caps : caps) : null;
        }

        if (node.kind === 'lookbehind-pos' || node.kind === 'lookbehind-neg') {
          const want = node.kind === 'lookbehind-pos';
          emit('lookaround', node, pos, pos, `Enter ${want ? '(?<=)' : '(?<!)'}`, caps, depth);
          let found = null;
          for (let start = pos; start >= 0 && !limitHit; start--) {
            const sub = evalNode(
              node.body,
              start,
              { ...caps },
              (ep, nc) => (ep === pos ? { matched: true, endPos: ep, caps: nc } : null),
              depth + 1
            );
            if (sub) { found = sub; break; }
          }
          const ok = want ? Boolean(found) : !found;
          emit('lookaround', node, pos, pos, `${want ? '(?<=)' : '(?<!)'} ${ok ? 'passed' : 'failed'}`, found?.caps || caps, depth);
          return ok ? cont(pos, want && found ? found.caps : caps) : null;
        }

        if (node.kind === 'atomic') {
          emit('enter', node, pos, pos, 'Enter atomic group (?>...)', caps, depth);
          const sub = evalNode(node.body, pos, { ...caps }, (ep, nc) => ({ matched: true, endPos: ep, caps: nc }), depth + 1);
          if (!sub) return null;
          return cont(sub.endPos, sub.caps);
        }

        const label = node.name
          ? `Group #${node.groupIndex} <${node.name}>`
          : node.groupIndex
            ? `Group #${node.groupIndex}`
            : 'Non-capturing group';
        emit('enter', node, pos, pos, `Enter ${label}`, caps, depth);
        const startPos = pos;
        return evalNode(
          node.body,
          pos,
          { ...caps },
          (endPos, nextCaps) => {
            const updated = { ...nextCaps };
            if (node.groupIndex) {
              updated[String(node.groupIndex)] = {
                start: startPos,
                end: endPos,
                value: input.slice(startPos, endPos),
                name: node.name || null,
              };
              emit(
                'capture',
                node,
                startPos,
                endPos,
                `Captured #${node.groupIndex}${node.name ? ` (${node.name})` : ''} = "${input.slice(startPos, endPos).slice(0, 40)}"`,
                updated,
                depth
              );
            }
            return cont(endPos, updated);
          },
          depth + 1
        );
      }

      case 'Quantifier':
        return evalQuantifier(node, 0, pos, caps, cont, depth);

      default:
        return cont(pos, caps);
    }
  }

  function evalSequence(items, idx, pos, caps, cont, depth) {
    if (limitHit) return null;
    if (idx >= items.length) return cont(pos, caps);
    return evalNode(
      items[idx],
      pos,
      caps,
      (nextPos, nextCaps) => evalSequence(items, idx + 1, nextPos, nextCaps, cont, depth),
      depth
    );
  }

  function evalQuantifier(qNode, count, pos, caps, cont, depth) {
    if (limitHit) return null;
    const cappedMax = Math.min(qNode.max, input.length + 2);

    // Must match at least `min` times first
    if (count < qNode.min) {
      return evalNode(
        qNode.body,
        pos,
        caps,
        (nextPos, nextCaps) => {
          // Guard against empty repetition infinite loop
          if (nextPos === pos && count >= qNode.min) return cont(nextPos, nextCaps);
          return evalQuantifier(qNode, count + 1, nextPos, nextCaps, cont, depth);
        },
        depth + 1
      );
    }

    if (count >= cappedMax) {
      return cont(pos, caps);
    }

    if (qNode.lazy) {
      emit('quant', qNode, pos, pos, `Lazy ${qNode.quantRaw} (${count}×) → try exit first`, caps, depth);
      const exitRes = cont(pos, caps);
      if (exitRes) return exitRes;
      if (limitHit) return null;
      emit('backtrack', qNode, pos, pos, `Lazy ${qNode.quantRaw} expand to ${count + 1}×`, caps, depth);
      return evalNode(
        qNode.body,
        pos,
        caps,
        (nextPos, nextCaps) => {
          if (nextPos === pos) return null;
          return evalQuantifier(qNode, count + 1, nextPos, nextCaps, cont, depth);
        },
        depth + 1
      );
    }

    if (qNode.possessive) {
      // Greedily consume as many as possible without backtracking
      let curPos = pos;
      let curCaps = { ...caps };
      let curCount = count;
      while (curCount < cappedMax && !limitHit) {
        const one = evalNode(
          qNode.body,
          curPos,
          { ...curCaps },
          (np, nc) => ({ matched: true, endPos: np, caps: nc }),
          depth + 1
        );
        if (!one || one.endPos === curPos) break;
        curPos = one.endPos;
        curCaps = one.caps;
        curCount++;
      }
      return cont(curPos, curCaps);
    }

    // Greedy: try repeating first, then backtrack to continuation
    emit('quant', qNode, pos, pos, `Greedy ${qNode.quantRaw} try #${count + 1}`, caps, depth);
    const repRes = evalNode(
      qNode.body,
      pos,
      { ...caps },
      (nextPos, nextCaps) => {
        if (nextPos === pos) return cont(nextPos, nextCaps);
        return evalQuantifier(qNode, count + 1, nextPos, nextCaps, cont, depth);
      },
      depth + 1
    );
    if (repRes) return repRes;
    if (limitHit) return null;
    emit('backtrack', qNode, pos, pos, `Greedy ${qNode.quantRaw} settle at ${count}×`, caps, depth);
    return cont(pos, caps);
  }

  // Outer scan loop across input string
  let startIdx = 0;
  while (startIdx <= input.length && !limitHit) {
    emit('attempt', null, startIdx, startIdx, `Attempt match at index ${startIdx}`, {}, 0);
    const res = evalNode(
      ast.root,
      startIdx,
      {},
      (endPos, finalCaps) => ({ matched: true, endPos, caps: finalCaps }),
      0
    );

    if (res) {
      const mVal = input.slice(startIdx, res.endPos);
      matches.push({
        index: matches.length,
        start: startIdx,
        end: res.endPos,
        value: mVal,
        captures: cloneCaptures(res.caps),
      });
      emit(
        'success',
        ast.root,
        startIdx,
        res.endPos,
        `Match #${matches.length}: "${mVal.slice(0, 48)}" [${startIdx}..${res.endPos}]`,
        res.caps,
        0
      );
      if (!globalFlag) break;
      startIdx = res.endPos === startIdx ? startIdx + 1 : res.endPos;
    } else {
      if (stickyFlag) break;
      startIdx++;
    }
  }

  return {
    ok: ast.errors.length === 0,
    events,
    totalSteps: steps,
    backtracks,
    matches,
    limitHit,
    patternHeatmap: Array.from(patternHeat),
    inputHeatmap: Array.from(inputHeat),
    elapsedMs: performance.now() - t0,
  };
}

/**
 * Fast step count estimate (used in the editor header pill without allocating full event objects).
 */
export function estimateSteps(pattern, flags, flavorId, text) {
  if (!pattern || text.length > 6000) return null;
  const res = runRegexDebugger(pattern, flags, flavorId, text, {
    maxSteps: 1200,
    recordEvents: false,
  });
  return { steps: res.totalSteps, backtracks: res.backtracks, capped: res.limitHit };
}
