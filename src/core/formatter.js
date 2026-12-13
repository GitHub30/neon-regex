/**
 * Format Regex (Free-spacing pretty-printer with optional auto-comments)
 * and safe Minifier (Pro feature — completely free!).
 */

import { parseRegexAST } from './parser.js';
import { getFlavor, stripFreeSpacing } from './flavors.js';

function escapeForFreeSpacing(raw) {
  // Escape literal spaces and '#' outside character classes so /x preserves semantics
  return raw.replace(/ /g, '\\ ').replace(/#/g, '\\#').replace(/\t/g, '\\t');
}

function shortHint(node) {
  switch (node.type) {
    case 'Anchor':
      return {
        start: 'start of line/string',
        end: 'end of line/string',
        b: 'word boundary',
        B: 'non-word boundary',
        A: 'start of string',
        z: 'end of string',
        Z: 'end before newline',
      }[node.kind] || 'anchor';
    case 'CharEscapeClass':
      return {
        d: 'digit',
        D: 'non-digit',
        w: 'word char',
        W: 'non-word',
        s: 'whitespace',
        S: 'non-whitespace',
      }[node.code] || node.raw;
    case 'Dot': return 'any char';
    case 'CharClass': return node.negated ? 'negated char class' : 'char class';
    case 'Backreference': return node.name ? `backref <${node.name}>` : `backref #${node.index}`;
    case 'UnicodeProperty': return `unicode ${node.property}`;
    case 'Group':
      if (node.kind === 'named') return `group #${node.groupIndex}: ${node.name}`;
      if (node.kind === 'capturing') return `group #${node.groupIndex}`;
      if (node.kind === 'non-capturing') return 'non-capturing group';
      return node.kind;
    default: return '';
  }
}

export function formatRegexPattern(pattern, flags = '', flavorId = 'pcre2', options = {}) {
  const indentSize = options.indentSize ?? 2;
  const addComments = Boolean(options.addComments);
  const flavor = getFlavor(flavorId);
  const ast = parseRegexAST(pattern, flags, flavorId);

  const pad = (depth) => ' '.repeat(depth * indentSize);

  function fmt(node, depth, quantRaw = '') {
    if (!node) return '';
    switch (node.type) {
      case 'Sequence': {
        const lines = [];
        for (const item of node.items) {
          if (item.type === 'Comment') {
            lines.push(`${pad(depth)}# ${item.text}`);
            continue;
          }
          const rendered = fmt(item, depth);
          if (rendered) lines.push(rendered);
        }
        return lines.join('\n');
      }

      case 'Alternation': {
        const isSimple = node.branches.every(
          (b) => b.raw.length <= 14 && !b.items.some((i) => i.type === 'Group' || i.type === 'Alternation')
        );
        if (isSimple) {
          const inline = node.branches.map((b) => escapeForFreeSpacing(b.raw)).join(' | ');
          return `${pad(depth)}${inline}${quantRaw}`;
        }
        return node.branches
          .map((b, i) => {
            const inner = fmt(b, depth);
            return i === 0 ? inner : `${pad(depth)}|\n${inner}`;
          })
          .join('\n');
      }

      case 'Quantifier':
        return fmt(node.body, depth, node.quantRaw);

      case 'Group': {
        const isCompact =
          node.raw.length <= 22 &&
          node.body.type === 'Sequence' &&
          !node.body.items.some((i) => i.type === 'Group' || i.type === 'Alternation' || i.type === 'Comment');
        const hint = addComments ? `  # ${shortHint(node)}` : '';
        if (isCompact) {
          const inner = node.body.items
            .map((i) => (i.type === 'Literal' && !i.escaped ? escapeForFreeSpacing(i.raw) : i.raw))
            .join('');
          return `${pad(depth)}${node.openRaw}${inner})${quantRaw}${hint}`;
        }
        const innerLines = fmt(node.body, depth + 1);
        return `${pad(depth)}${node.openRaw}${hint}\n${innerLines}\n${pad(depth)})${quantRaw}`;
      }

      case 'Literal': {
        const safe = node.escaped ? node.raw : escapeForFreeSpacing(node.raw);
        const hint = addComments && node.value.length <= 16 ? `  # literal "${node.value}"` : '';
        return `${pad(depth)}${safe}${quantRaw}${hint}`;
      }

      default: {
        const hint = addComments ? shortHint(node) : '';
        return `${pad(depth)}${node.raw}${quantRaw}${hint ? `  # ${hint}` : ''}`;
      }
    }
  }

  const formatted = fmt(ast.root, 0).trim();
  const needsXFlag = flavor.supportsFreeSpacing && !flags.includes('x');
  return {
    formatted,
    supportsFreeSpacing: flavor.supportsFreeSpacing,
    needsXFlag,
    suggestedFlags: needsXFlag ? `${flags}x` : flags,
    errors: ast.errors,
  };
}

export function minifyRegexPattern(pattern, flags = '', flavorId = 'pcre2') {
  const flavor = getFlavor(flavorId);
  const src = String(pattern ?? '');
  const stripped =
    flags.includes('x') || flavor.supportsFreeSpacing
      ? stripFreeSpacing(src)
      : src.replace(/\(\?#[^)]*\)/g, '');
  return {
    minified: stripped,
    suggestedFlags: flags.replace('x', ''),
  };
}
