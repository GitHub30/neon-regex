/**
 * Interactive SVG Railroad Diagram builder (Pro feature — completely free!).
 * Converts parsed regex AST into a clean, responsive, clickable SVG diagram
 * with bidirectional data-node-id links, SVG export, and 2x high-DPI PNG export.
 */

import { escapeXml } from './utils.js';

const FONT_MONO = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";
const FONT_UI = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const CHAR_W = 7.8;
const BOX_H = 30;
const H_GAP = 16;
const V_GAP = 12;
const ARC = 10;

function measureLabel(text, minW = 36, pad = 20) {
  const s = String(text ?? '');
  let units = 0;
  for (const ch of s) {
    units += ch.codePointAt(0) > 0x2e80 ? 1.7 : 1;
  }
  return Math.max(minW, Math.ceil(units * CHAR_W + pad));
}

function truncate(text, max = 28) {
  const s = String(text ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function formatQuantBadge(q) {
  let base;
  if (q.min === 0 && q.max === Infinity) base = '0+';
  else if (q.min === 1 && q.max === Infinity) base = '1+';
  else if (q.min === 0 && q.max === 1) base = 'opt';
  else if (q.min === q.max) base = `${q.min}×`;
  else if (q.max === Infinity) base = `${q.min}+×`;
  else base = `${q.min}..${q.max}×`;
  if (q.lazy) return `${base} lazy`;
  if (q.possessive) return `${base} poss`;
  return base;
}

/**
 * Each layout element has: { w, up, down, render(x, y) -> svgString }
 * where `y` is the vertical coordinate of the entry/exit horizontal rail.
 */
function layoutTerminal(label, cls, nodeId, title, sub = '') {
  const display = truncate(label, 30);
  const w = measureLabel(display, sub ? Math.max(46, measureLabel(sub, 36, 14)) : 38, 22);
  const h = sub ? BOX_H + 10 : BOX_H;
  const up = h / 2;
  const down = h / 2;
  return {
    w,
    up,
    down,
    render(x, y) {
      const top = y - up;
      const rx = cls === 'rr-literal' ? 6 : cls === 'rr-anchor' ? 14 : 8;
      const attrs = nodeId ? ` data-node-id="${escapeXml(nodeId)}" tabindex="0" role="button"` : '';
      const tip = title ? `<title>${escapeXml(title)}</title>` : '';
      const textY = sub ? top + 16 : y + 4.5;
      const subEl = sub
        ? `<text class="rr-sub" x="${x + w / 2}" y="${top + h - 6}" text-anchor="middle">${escapeXml(truncate(sub, 20))}</text>`
        : '';
      return `<g class="rr-node ${cls}"${attrs}>${tip}<rect x="${x}" y="${top}" width="${w}" height="${h}" rx="${rx}"/><text class="rr-text" x="${x + w / 2}" y="${textY}" text-anchor="middle">${escapeXml(display)}</text>${subEl}</g>`;
    },
  };
}

function layoutSkip() {
  return {
    w: 24,
    up: 8,
    down: 8,
    render(x, y) {
      return `<line class="rr-track" x1="${x}" y1="${y}" x2="${x + 24}" y2="${y}"/>`;
    },
  };
}

function layoutSequence(children) {
  if (!children.length) return layoutSkip();
  if (children.length === 1) return children[0];
  let w = 0;
  let up = 0;
  let down = 0;
  for (let i = 0; i < children.length; i++) {
    w += children[i].w;
    if (i > 0) w += H_GAP;
    up = Math.max(up, children[i].up);
    down = Math.max(down, children[i].down);
  }
  return {
    w,
    up,
    down,
    render(x, y) {
      let cx = x;
      const parts = [];
      for (let i = 0; i < children.length; i++) {
        if (i > 0) {
          parts.push(`<line class="rr-track" x1="${cx - H_GAP}" y1="${y}" x2="${cx}" y2="${y}"/>`);
        }
        parts.push(children[i].render(cx, y));
        cx += children[i].w + H_GAP;
      }
      return parts.join('');
    },
  };
}

function layoutChoice(branches) {
  if (!branches.length) return layoutSkip();
  if (branches.length === 1) return branches[0];
  const innerW = Math.max(...branches.map((b) => b.w));
  const padX = ARC * 2.2;
  const w = innerW + padX * 2;
  const totalH =
    branches.reduce((acc, b) => acc + b.up + b.down, 0) + V_GAP * (branches.length - 1);
  // Align entry/exit rail with the middle of the alternation block
  const midIdx = Math.floor((branches.length - 1) / 2);
  let yOffsets = [];
  let cursor = 0;
  for (const b of branches) {
    yOffsets.push(cursor + b.up);
    cursor += b.up + b.down + V_GAP;
  }
  const railRelY = yOffsets[midIdx];
  const up = railRelY;
  const down = totalH - railRelY;

  return {
    w,
    up,
    down,
    render(x, y) {
      const top = y - up;
      const leftX = x;
      const rightX = x + w;
      const parts = [];

      for (let i = 0; i < branches.length; i++) {
        const b = branches[i];
        const by = top + yOffsets[i];
        const bx = leftX + padX + (innerW - b.w) / 2;
        const bRight = bx + b.w;

        if (Math.abs(by - y) < 0.5) {
          parts.push(`<line class="rr-track" x1="${leftX}" y1="${y}" x2="${bx}" y2="${y}"/>`);
          parts.push(`<line class="rr-track" x1="${bRight}" y1="${y}" x2="${rightX}" y2="${y}"/>`);
        } else {
          const dir = by > y ? 1 : -1;
          const r = Math.min(ARC, Math.abs(by - y) / 2);
          const lx = leftX + r;
          const rx = rightX - r;
          // Entry fork
          parts.push(
            `<path class="rr-track" d="M ${leftX} ${y} Q ${lx} ${y} ${lx} ${y + dir * r} L ${lx} ${by - dir * r} Q ${lx} ${by} ${lx + r} ${by} L ${bx} ${by}"/>`
          );
          // Exit merge
          parts.push(
            `<path class="rr-track" d="M ${bRight} ${by} L ${rx - r} ${by} Q ${rx} ${by} ${rx} ${by - dir * r} L ${rx} ${y + dir * r} Q ${rx} ${y} ${rightX} ${y}"/>`
          );
        }
        parts.push(b.render(bx, by));
      }
      return parts.join('');
    },
  };
}

function layoutOptional(child, label = '', nodeId = null) {
  const padX = ARC * 2.1;
  const bypassH = child.up + 14;
  const w = child.w + padX * 2;
  const up = bypassH + (label ? 12 : 4);
  const down = child.down;
  return {
    w,
    up,
    down,
    render(x, y) {
      const by = y - bypassH;
      const bx = x + padX;
      const r = ARC;
      const parts = [
        `<line class="rr-track" x1="${x}" y1="${y}" x2="${bx}" y2="${y}"/>`,
        `<line class="rr-track" x1="${bx + child.w}" y1="${y}" x2="${x + w}" y2="${y}"/>`,
        `<path class="rr-track rr-bypass" d="M ${x} ${y} Q ${x + r} ${y} ${x + r} ${y - r} L ${x + r} ${by + r} Q ${x + r} ${by} ${x + r * 2} ${by} L ${x + w - r * 2} ${by} Q ${x + w - r} ${by} ${x + w - r} ${by + r} L ${x + w - r} ${y - r} Q ${x + w - r} ${y} ${x + w} ${y}"/>`,
      ];
      if (label) {
        parts.push(
          `<text class="rr-qlabel" ${nodeId ? `data-node-id="${escapeXml(nodeId)}"` : ''} x="${x + w / 2}" y="${by - 4}" text-anchor="middle">${escapeXml(label)}</text>`
        );
      }
      parts.push(child.render(bx, y));
      return parts.join('');
    },
  };
}

function layoutLoop(child, label = '', optional = false, nodeId = null) {
  const padX = ARC * 2.2;
  const loopDrop = child.down + 16;
  const bypassLift = optional ? child.up + 15 : child.up;
  const w = child.w + padX * 2;
  const up = optional ? bypassLift + 8 : child.up + 2;
  const down = loopDrop + 16;

  return {
    w,
    up,
    down,
    render(x, y) {
      const bx = x + padX;
      const bRight = bx + child.w;
      const ly = y + loopDrop;
      const r = ARC;
      const parts = [
        `<line class="rr-track" x1="${x}" y1="${y}" x2="${bx}" y2="${y}"/>`,
        `<line class="rr-track" x1="${bRight}" y1="${y}" x2="${x + w}" y2="${y}"/>`,
        // Loop-back under rail (right -> left)
        `<path class="rr-track rr-loop" d="M ${bRight + 4} ${y} Q ${bRight + 4 + r} ${y} ${bRight + 4 + r} ${y + r} L ${bRight + 4 + r} ${ly - r} Q ${bRight + 4 + r} ${ly} ${bRight + 4} ${ly} L ${bx - 4} ${ly} Q ${bx - 4 - r} ${ly} ${bx - 4 - r} ${ly - r} L ${bx - 4 - r} ${y + r} Q ${bx - 4 - r} ${y} ${bx - 4} ${y}"/>`,
        // Small left-pointing arrow on loop-back
        `<path class="rr-arrow" d="M ${x + w / 2 + 4} ${ly - 3.5} L ${x + w / 2 - 3} ${ly} L ${x + w / 2 + 4} ${ly + 3.5}"/>`,
      ];
      if (optional) {
        const by = y - bypassLift;
        parts.push(
          `<path class="rr-track rr-bypass" d="M ${x} ${y} Q ${x + r} ${y} ${x + r} ${y - r} L ${x + r} ${by + r} Q ${x + r} ${by} ${x + r * 2} ${by} L ${x + w - r * 2} ${by} Q ${x + w - r} ${by} ${x + w - r} ${by + r} L ${x + w - r} ${y - r} Q ${x + w - r} ${y} ${x + w} ${y}"/>`
        );
      }
      if (label) {
        parts.push(
          `<text class="rr-qlabel" ${nodeId ? `data-node-id="${escapeXml(nodeId)}"` : ''} x="${x + w / 2}" y="${ly + 12}" text-anchor="middle">${escapeXml(label)}</text>`
        );
      }
      parts.push(child.render(bx, y));
      return parts.join('');
    },
  };
}

function layoutGroup(child, label, cls, nodeId, colorIdx = 0) {
  const padX = 14;
  const padTop = 22;
  const padBot = 10;
  const labelW = measureLabel(label, 50, 14);
  const innerW = Math.max(child.w, labelW);
  const w = innerW + padX * 2;
  const up = child.up + padTop;
  const down = child.down + padBot;

  return {
    w,
    up,
    down,
    render(x, y) {
      const top = y - up;
      const h = up + down;
      const cx = x + padX + (innerW - child.w) / 2;
      const colorCls = colorIdx ? ` rr-g${colorIdx}` : '';
      return `<g class="rr-group ${cls}${colorCls}" data-node-id="${escapeXml(nodeId)}">` +
        `<rect class="rr-group-box" x="${x}" y="${top}" width="${w}" height="${h}" rx="10"/>` +
        `<text class="rr-group-label" x="${x + 10}" y="${top + 13}">${escapeXml(truncate(label, 28))}</text>` +
        `<line class="rr-track" x1="${x}" y1="${y}" x2="${cx}" y2="${y}"/>` +
        `<line class="rr-track" x1="${cx + child.w}" y1="${y}" x2="${x + w}" y2="${y}"/>` +
        child.render(cx, y) +
        `</g>`;
    },
  };
}

function buildLayout(node, depth = 0) {
  if (!node || depth > 28) return layoutTerminal('…', 'rr-literal', node?.id, '');
  switch (node.type) {
    case 'Sequence': {
      const visible = node.items.filter((it) => it.type !== 'Comment');
      return layoutSequence(visible.map((it) => buildLayout(it, depth + 1)));
    }
    case 'Alternation':
      return layoutChoice(node.branches.map((b) => buildLayout(b, depth + 1)));

    case 'Quantifier': {
      const bodyLayout = buildLayout(node.body, depth + 1);
      const badge = formatQuantBadge(node);
      if (node.min === 0 && node.max === 1) {
        return layoutOptional(bodyLayout, badge, node.id);
      }
      if (node.min === 1 && node.max === 1) {
        return bodyLayout;
      }
      return layoutLoop(bodyLayout, badge, node.min === 0, node.id);
    }

    case 'Group': {
      const bodyLayout = buildLayout(node.body, depth + 1);
      if (node.kind === 'non-capturing') {
        return layoutGroup(bodyLayout, 'non-capturing', 'rr-group-nc', node.id, 0);
      }
      if (node.kind === 'named') {
        return layoutGroup(bodyLayout, `#${node.groupIndex} ${node.name}`, 'rr-group-cap', node.id, node.colorIdx);
      }
      if (node.kind === 'capturing') {
        return layoutGroup(bodyLayout, `group #${node.groupIndex}`, 'rr-group-cap', node.id, node.colorIdx);
      }
      const labelMap = {
        'lookahead-pos': 'lookahead (?=)',
        'lookahead-neg': 'neg lookahead (?!)',
        'lookbehind-pos': 'lookbehind (?<=)',
        'lookbehind-neg': 'neg lookbehind (?<!)',
        atomic: 'atomic (?>)',
        'branch-reset': 'branch reset (?|)',
        modifier: `flags (?${node.modifierFlags})`,
      };
      return layoutGroup(bodyLayout, labelMap[node.kind] || 'group', 'rr-group-look', node.id, 0);
    }

    case 'CharClass': {
      const sub = node.negated ? 'none of' : 'one of';
      return layoutTerminal(node.raw, node.negated ? 'rr-class-neg' : 'rr-class', node.id, node.raw, sub);
    }

    case 'Literal': {
      const shown = node.value === ' ' ? 'SPACE' : node.value;
      return layoutTerminal(`"${shown}"`, 'rr-literal', node.id, `Literal: ${node.raw}`);
    }

    case 'Dot':
      return layoutTerminal('any char', 'rr-escape', node.id, '. (any character)');

    case 'Anchor': {
      const names = {
        start: '^ start',
        end: '$ end',
        b: '\\b word',
        B: '\\B non-word',
        A: '\\A string start',
        z: '\\z string end',
        Z: '\\Z end',
        G: '\\G prev end',
      };
      return layoutTerminal(names[node.kind] || node.raw, 'rr-anchor', node.id, node.raw);
    }

    case 'CharEscapeClass': {
      const names = {
        d: 'digit (0-9)',
        D: 'non-digit',
        w: 'word char',
        W: 'non-word',
        s: 'whitespace',
        S: 'non-space',
        h: 'horiz space',
        H: 'non-h-space',
        v: 'vert space',
        V: 'non-v-space',
        R: 'linebreak',
      };
      return layoutTerminal(names[node.code] || node.raw, 'rr-escape', node.id, node.raw);
    }

    case 'UnicodeProperty':
      return layoutTerminal(node.raw, 'rr-escape', node.id, node.raw, node.negated ? 'not prop' : 'unicode');

    case 'Backreference':
      return layoutTerminal(
        node.name ? `backref <${node.name}>` : `backref #${node.index}`,
        'rr-backref',
        node.id,
        node.raw
      );

    case 'Escape':
      return layoutTerminal(node.raw, 'rr-escape', node.id, node.raw);

    case 'InlineFlag':
      return layoutTerminal(node.raw, 'rr-anchor', node.id, `Inline flags ${node.flags}`);

    default:
      return layoutTerminal(node.raw || '?', 'rr-literal', node.id, node.raw || '');
  }
}

export function getDiagramPalette(theme = 'dark') {
  if (theme === 'light') {
    return {
      bg: '#ffffff',
      track: '#64748b',
      text: '#0f172a',
      sub: '#475569',
      qlabel: '#0369a1',
      litBg: '#f1f5f9',
      litStroke: '#94a3b8',
      clsBg: '#e0f2fe',
      clsStroke: '#0284c7',
      clsNegBg: '#fee2e2',
      clsNegStroke: '#dc2626',
      escBg: '#ccfbf1',
      escStroke: '#0d9488',
      ancBg: '#fef3c7',
      ancStroke: '#d97706',
      backBg: '#e0e7ff',
      backStroke: '#4338ca',
      groupStroke: '#94a3b8',
      groupFill: 'rgba(15,23,42,0.03)',
      gColors: ['#0284c7', '#0d9488', '#059669', '#d97706', '#2563eb', '#e11d48'],
    };
  }
  return {
    bg: '#111722',
    track: '#64748b',
    text: '#f1f5f9',
    sub: '#94a3b8',
    qlabel: '#5eead4',
    litBg: '#1b2432',
    litStroke: '#475569',
    clsBg: '#0c2d42',
    clsStroke: '#38bdf8',
    clsNegBg: '#3b151c',
    clsNegStroke: '#f87171',
    escBg: '#0d3130',
    escStroke: '#2dd4bf',
    ancBg: '#36270e',
    ancStroke: '#fbbf24',
    backBg: '#1b2546',
    backStroke: '#60a5fa',
    groupStroke: '#475569',
    groupFill: 'rgba(255,255,255,0.025)',
    gColors: ['#38bdf8', '#2dd4bf', '#34d399', '#fbbf24', '#60a5fa', '#fb7185'],
  };
}

/**
 * Render a standalone SVG string (with embedded styles so exported SVG & PNG match perfectly).
 */
export function buildRailroadSvg(ast, options = {}) {
  const theme = options.theme || 'dark';
  const includeBg = Boolean(options.includeBg);
  const p = getDiagramPalette(theme);
  const body = ast?.root ? buildLayout(ast.root) : layoutSkip();

  const pad = 28;
  const startCap = 18;
  const width = Math.ceil(body.w + pad * 2 + startCap * 2);
  const height = Math.max(88, Math.ceil(body.up + body.down + pad * 2));
  const railY = Math.ceil(pad + body.up);
  const startX = pad;
  const endX = width - pad;

  const groupRules = p.gColors
    .map(
      (c, i) =>
        `.rr-g${i + 1} > .rr-group-box{stroke:${c};}` +
        `.rr-g${i + 1} > .rr-group-label{fill:${c};}`
    )
    .join('');

  const css = `
    .rr-track{fill:none;stroke:${p.track};stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
    .rr-bypass{stroke-dasharray:4 3;}
    .rr-arrow{fill:none;stroke:${p.track};stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}
    .rr-cap{fill:${p.qlabel};stroke:${p.track};stroke-width:1.5;}
    .rr-node{cursor:pointer;transition:filter .12s ease;}
    .rr-node:hover rect,.rr-node.is-active rect{stroke-width:2.5;filter:brightness(1.12);}
    .rr-node rect{stroke-width:1.4;}
    .rr-literal rect{fill:${p.litBg};stroke:${p.litStroke};}
    .rr-class rect{fill:${p.clsBg};stroke:${p.clsStroke};}
    .rr-class-neg rect{fill:${p.clsNegBg};stroke:${p.clsNegStroke};}
    .rr-escape rect{fill:${p.escBg};stroke:${p.escStroke};}
    .rr-anchor rect{fill:${p.ancBg};stroke:${p.ancStroke};}
    .rr-backref rect{fill:${p.backBg};stroke:${p.backStroke};}
    .rr-text{fill:${p.text};font-family:${FONT_MONO};font-size:12px;font-weight:500;}
    .rr-sub{fill:${p.sub};font-family:${FONT_UI};font-size:9.5px;text-transform:uppercase;letter-spacing:.04em;}
    .rr-qlabel{fill:${p.qlabel};font-family:${FONT_MONO};font-size:10px;font-weight:600;}
    .rr-group-box{fill:${p.groupFill};stroke:${p.groupStroke};stroke-width:1.3;stroke-dasharray:5 3;}
    .rr-group-look > .rr-group-box{stroke:${p.ancStroke};}
    .rr-group-label{fill:${p.sub};font-family:${FONT_UI};font-size:10px;font-weight:600;letter-spacing:.02em;}
    .rr-group.is-active > .rr-group-box{stroke-width:2.4;stroke-dasharray:none;}
    ${groupRules}
  `.replace(/\s+/g, ' ').trim();

  const bgRect = includeBg ? `<rect width="${width}" height="${height}" fill="${p.bg}" rx="8"/>` : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="rr-svg" role="img" aria-label="Regular expression railroad diagram">` +
    `<style>${css}</style>` +
    bgRect +
    `<line class="rr-track" x1="${startX + 6}" y1="${railY}" x2="${startX + startCap}" y2="${railY}"/>` +
    `<line class="rr-track" x1="${endX - startCap}" y1="${railY}" x2="${endX - 6}" y2="${railY}"/>` +
    body.render(startX + startCap, railY) +
    `<circle class="rr-cap" cx="${startX + 5}" cy="${railY}" r="4.5"/>` +
    `<circle class="rr-cap" cx="${endX - 5}" cy="${railY}" r="4.5"/>` +
    `</svg>`;

  return { svg, width, height };
}

/**
 * Render SVG string onto an offscreen 2x canvas and return a PNG Blob.
 */
export function svgToPngBlob(svgString, width, height, scale = 2) {
  return new Promise((resolve, reject) => {
    const safeW = Math.min(4096, Math.max(100, Math.round(width * scale)));
    const safeH = Math.min(4096, Math.max(80, Math.round(height * scale)));
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = safeW;
        canvas.height = safeH;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, safeW, safeH);
        URL.revokeObjectURL(url);
        canvas.toBlob((png) => {
          if (png) resolve(png);
          else reject(new Error('Failed to encode PNG'));
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to render SVG image'));
    };
    img.src = url;
  });
}
