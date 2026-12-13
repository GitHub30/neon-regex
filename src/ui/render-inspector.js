/**
 * Right Inspector Pane — Explanation Tree (critical desktop initial panel).
 */

import { escapeHtml } from '../core/utils.js';
import { buildExplanationTree } from '../core/explainer.js';
import { icon } from './icons.js';

function renderExpNodes(nodes, activeNodeId) {
  if (!nodes || !nodes.length) return '';
  return `<ul class="exp-tree">${nodes
    .map((n) => {
      const badgeCls = n.colorIdx ? `exp-badge g-${n.colorIdx}` : `exp-badge k-${n.kind}`;
      const isAct = activeNodeId && activeNodeId === n.id ? ' is-active' : '';
      const qHtml = n.quant ? `<span class="exp-quant">${escapeHtml(n.quant)}</span>` : '';
      const dHtml = n.detail ? `<div class="exp-detail">${escapeHtml(n.detail)}</div>` : '';
      const kids = n.children?.length ? renderExpNodes(n.children, activeNodeId) : '';
      return `<li>
        <div class="exp-row${isAct}" data-link-node="${escapeHtml(n.id)}" data-start="${n.start ?? -1}" data-end="${n.end ?? -1}" tabindex="0">
          <span class="${badgeCls}" title="${escapeHtml(n.badge)}">${escapeHtml(n.badge)}</span>
          <div style="min-width:0;flex:1;">
            <div>${escapeHtml(n.title)}${qHtml}</div>
            ${dHtml}
          </div>
        </div>
        ${kids}
      </li>`;
    })
    .join('')}</ul>`;
}

export function explanationToPlainText(tree, t) {
  const lines = [`Pattern: /${tree.pattern}/${tree.flags} (${tree.flavor})`, ''];
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      const pad = '  '.repeat(depth);
      lines.push(`${pad}- ${n.badge}${n.quant || ''}: ${n.title}${n.detail ? ` [${n.detail}]` : ''}`);
      if (n.children?.length) walk(n.children, depth + 1);
    }
  };
  walk(tree.nodes, 0);
  if (tree.flagItems.length) {
    lines.push('', `${t('exp.flagsHeader')}:`);
    for (const f of tree.flagItems) lines.push(`  /${f.flag} — ${f.description}`);
  }
  return lines.join('\n');
}

export function renderExplanationPanel(state, ast, t) {
  if (!state.pattern) {
    return `<div class="empty-state">${escapeHtml(t('exp.empty'))}</div>`;
  }
  const tree = buildExplanationTree(ast, state.flags, t);
  const flagsHtml = tree.flagItems.length
    ? `<h3 class="exp-section-title">${escapeHtml(t('exp.flagsHeader'))}</h3>
       <ul class="exp-tree">${tree.flagItems
         .map(
           (f) =>
             `<li class="exp-row" style="cursor:default;"><span class="exp-badge" style="color:var(--accent);">${escapeHtml(f.flag)}</span><span>${escapeHtml(f.description)}</span></li>`
         )
         .join('')}</ul>`
    : '';

  return `
    <div style="display:flex;justify-content:flex-end;margin-bottom:6px;">
      <button type="button" class="btn btn-sm btn-ghost" data-action="copy-explanation">${icon('copy', 13)} ${escapeHtml(t('exp.copyText'))}</button>
    </div>
    ${renderExpNodes(tree.nodes, state.activeNodeId)}
    ${flagsHtml}
  `;
}

