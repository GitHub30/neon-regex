/**
 * Syntax highlighter for regex pattern input and localized AST explanation builder.
 */

import { escapeHtml } from './utils.js';
import { FLAG_META } from './flavors.js';

/**
 * Render colorized HTML for the synchronized regex pattern input backdrop.
 */
export function renderRegexHighlightHtml(pattern, ast, activeNodeId = null, cursorPos = -1) {
  const src = String(pattern ?? '');
  if (!src) return '';

  // Find matching bracket pair around cursor
  let activePair = null;
  if (cursorPos >= 0 && ast?.pairs?.length) {
    for (const pair of ast.pairs) {
      if (
        (cursorPos >= pair.openStart && cursorPos <= pair.openEnd) ||
        (cursorPos >= pair.closeStart && cursorPos <= pair.closeEnd)
      ) {
        activePair = pair;
        break;
      }
    }
  }

  const tokens = (ast?.flatTokens || []).slice().sort((a, b) => a.start - b.start);
  let html = '';
  let cursor = 0;

  for (const tok of tokens) {
    if (tok.start < cursor) continue;
    if (tok.start > cursor) {
      html += escapeHtml(src.slice(cursor, tok.start));
    }
    const seg = escapeHtml(src.slice(tok.start, tok.end));
    const isLinked = activeNodeId && tok.nodeId === activeNodeId;
    const isPair =
      activePair &&
      ((tok.start === activePair.openStart && tok.end === activePair.openEnd) ||
        (tok.start === activePair.closeStart && tok.end === activePair.closeEnd));
    const cls = [`rx-t-${tok.type}`];
    if (isLinked) cls.push('rx-linked');
    if (isPair) cls.push('rx-pair');
    html += `<span class="${cls.join(' ')}">${seg}</span>`;
    cursor = tok.end;
  }

  if (cursor < src.length) {
    html += escapeHtml(src.slice(cursor));
  }
  // Keep trailing newline height matched in textarea backdrop
  if (src.endsWith('\n')) html += ' ';
  return html;
}

function describeQuantifier(q, t) {
  let rangeText;
  if (q.min === 0 && q.max === Infinity) rangeText = t('exp.qZeroOrMore');
  else if (q.min === 1 && q.max === Infinity) rangeText = t('exp.qOneOrMore');
  else if (q.min === 0 && q.max === 1) rangeText = t('exp.qOptional');
  else if (q.min === q.max) rangeText = t('exp.qExact', { n: q.min });
  else if (q.max === Infinity) rangeText = t('exp.qAtLeast', { n: q.min });
  else rangeText = t('exp.qBetween', { min: q.min, max: q.max });

  const mode = q.lazy
    ? t('exp.qLazy')
    : q.possessive
      ? t('exp.qPossessive')
      : t('exp.qGreedy');
  return `${rangeText} — ${mode}`;
}

function describeCharDisplay(ch) {
  if (ch === ' ') return 'SPACE (0x20)';
  if (ch === '\t') return 'TAB (\\t)';
  if (ch === '\n') return 'LF (\\n)';
  if (ch === '\r') return 'CR (\\r)';
  if (ch === '\0') return 'NUL (\\0)';
  return ch;
}

/**
 * Convert parsed AST into a structured explanation tree for both UI rendering
 * and the Regex Explanation JSON API view.
 */
export function buildExplanationTree(ast, flags, t) {
  const insensitive = String(flags || '').includes('i');
  const multiline = String(flags || '').includes('m');
  const dotAll = String(flags || '').includes('s');

  function visit(node, quantSuffix = null) {
    if (!node) return [];
    switch (node.type) {
      case 'Sequence':
        return node.items.flatMap((item) => visit(item));

      case 'Alternation':
        return [
          {
            id: node.id,
            badge: '|',
            kind: 'alternation',
            title: t('exp.alternation', { count: node.branches.length }),
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: node.start,
            end: node.end,
            children: node.branches.map((branch, idx) => ({
              id: branch.id,
              badge: `#${idx + 1}`,
              kind: 'branch',
              title: t('exp.branch', { n: idx + 1 }),
              raw: branch.raw || '∅',
              start: branch.start,
              end: branch.end,
              children: branch.items.length
                ? visit(branch)
                : [{ id: `${branch.id}_empty`, badge: '∅', kind: 'literal', title: t('exp.emptyBranch'), start: branch.start, end: branch.end, children: [] }],
            })),
          },
        ];

      case 'Quantifier':
        return visit(node.body, node);

      case 'Group': {
        let title = '';
        let badge = node.openRaw;
        if (node.kind === 'capturing') {
          title = t('exp.groupCapturing', { n: node.groupIndex });
          badge = `(#${node.groupIndex})`;
        } else if (node.kind === 'named') {
          title = t('exp.groupNamed', { n: node.groupIndex, name: node.name });
          badge = `(?<${node.name}>)`;
        } else if (node.kind === 'non-capturing') {
          title = t('exp.groupNonCapturing');
        } else if (node.kind === 'lookahead-pos') {
          title = t('exp.lookaheadPos');
        } else if (node.kind === 'lookahead-neg') {
          title = t('exp.lookaheadNeg');
        } else if (node.kind === 'lookbehind-pos') {
          title = t('exp.lookbehindPos');
        } else if (node.kind === 'lookbehind-neg') {
          title = t('exp.lookbehindNeg');
        } else if (node.kind === 'atomic') {
          title = t('exp.groupAtomic');
        } else if (node.kind === 'branch-reset') {
          title = t('exp.groupBranchReset');
        } else if (node.kind === 'modifier') {
          title = t('exp.groupModifier', { flags: node.modifierFlags });
        }
        return [
          {
            id: node.id,
            badge,
            kind: node.kind.startsWith('look') ? 'lookaround' : 'group',
            colorIdx: node.colorIdx || 0,
            raw: quantSuffix ? quantSuffix.raw : node.raw,
            title,
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: visit(node.body),
          },
        ];
      }

      case 'CharClass':
        return [
          {
            id: node.id,
            badge: node.raw.length > 24 ? node.raw.slice(0, 22) + '…]' : node.raw,
            kind: 'char-class',
            title: node.negated ? t('exp.classNegated') : t('exp.classPositive'),
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: node.members.map((m, idx) => {
              if (m.type === 'range') {
                return {
                  id: `${node.id}_m${idx}`,
                  badge: m.raw,
                  kind: 'class-item',
                  title: t('exp.classRange', {
                    from: describeCharDisplay(m.from),
                    to: describeCharDisplay(m.to),
                  }),
                  start: node.start,
                  end: node.end,
                  children: [],
                };
              }
              if (m.type === 'shorthand') {
                return {
                  id: `${node.id}_m${idx}`,
                  badge: m.raw,
                  kind: 'escape-class',
                  title: t(`exp.esc_${m.code}`) || m.raw,
                  start: node.start,
                  end: node.end,
                  children: [],
                };
              }
              if (m.type === 'posix') {
                return {
                  id: `${node.id}_m${idx}`,
                  badge: m.raw,
                  kind: 'escape-class',
                  title: t('exp.posixClass', { name: m.name }),
                  start: node.start,
                  end: node.end,
                  children: [],
                };
              }
              if (m.type === 'unicodeProp') {
                return {
                  id: `${node.id}_m${idx}`,
                  badge: m.raw,
                  kind: 'escape-class',
                  title: m.negated
                    ? t('exp.unicodePropNeg', { prop: m.property })
                    : t('exp.unicodeProp', { prop: m.property }),
                  start: node.start,
                  end: node.end,
                  children: [],
                };
              }
              return {
                id: `${node.id}_m${idx}`,
                badge: m.raw,
                kind: 'class-item',
                title: t('exp.classChar', { ch: describeCharDisplay(m.value) }),
                start: node.start,
                end: node.end,
                children: [],
              };
            }),
          },
        ];

      case 'Literal':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: node.escaped ? 'escape' : 'literal',
            title: t('exp.literal', {
              text: node.value,
              caseMode: insensitive ? t('exp.caseInsensitive') : t('exp.caseSensitive'),
            }),
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'Dot':
        return [
          {
            id: node.id,
            badge: '.',
            kind: 'dot',
            title: dotAll ? t('exp.dotAll') : t('exp.dot'),
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'Anchor': {
        const keyMap = {
          start: multiline ? 'exp.anchorLineStart' : 'exp.anchorStart',
          end: multiline ? 'exp.anchorLineEnd' : 'exp.anchorEnd',
          b: 'exp.anchorWordBoundary',
          B: 'exp.anchorNonWordBoundary',
          A: 'exp.anchorAbsStart',
          Z: 'exp.anchorEndBeforeNl',
          z: 'exp.anchorAbsEnd',
          G: 'exp.anchorPrevEnd',
        };
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'anchor',
            title: t(keyMap[node.kind] || 'exp.anchorStart'),
            start: node.start,
            end: node.end,
            children: [],
          },
        ];
      }

      case 'CharEscapeClass':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'escape-class',
            title: t(`exp.esc_${node.code}`) || node.raw,
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'UnicodeProperty':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'escape-class',
            title: node.negated
              ? t('exp.unicodePropNeg', { prop: node.property })
              : t('exp.unicodeProp', { prop: node.property }),
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'Backreference':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'backref',
            title: node.name
              ? t('exp.backrefNamed', { name: node.name })
              : t('exp.backrefNum', { n: node.index }),
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'Escape':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'escape',
            title:
              node.kind === 'hex'
                ? t('exp.escHex', { code: node.code })
                : node.kind === 'unicode'
                  ? t('exp.escUnicode', { code: node.code })
                  : node.kind === 'control'
                    ? t('exp.escControl', { code: node.code })
                    : t(`exp.esc_${node.code}`) || node.raw,
            quant: quantSuffix ? quantSuffix.quantRaw : null,
            detail: quantSuffix ? describeQuantifier(quantSuffix, t) : '',
            start: quantSuffix ? quantSuffix.start : node.start,
            end: quantSuffix ? quantSuffix.end : node.end,
            children: [],
          },
        ];

      case 'Comment':
        return [
          {
            id: node.id,
            badge: '#',
            kind: 'comment',
            title: t('exp.comment', { text: node.text }),
            start: node.start,
            end: node.end,
            children: [],
          },
        ];

      case 'InlineFlag':
        return [
          {
            id: node.id,
            badge: node.raw,
            kind: 'group',
            title: t('exp.inlineFlag', { flags: node.flags }),
            start: node.start,
            end: node.end,
            children: [],
          },
        ];

      default:
        return [];
    }
  }

  const nodes = ast?.root ? visit(ast.root) : [];
  const flagItems = [...new Set(String(flags || '').split(''))]
    .filter((f) => FLAG_META[f])
    .map((f) => ({
      flag: f,
      name: FLAG_META[f].name,
      description: t(`flags.${f}`),
    }));

  return {
    pattern: ast?.pattern || '',
    flags: flags || '',
    flavor: ast?.flavorId || 'javascript',
    captureGroups: ast?.groups?.length || 0,
    errors: ast?.errors || [],
    nodes,
    flagItems,
  };
}
