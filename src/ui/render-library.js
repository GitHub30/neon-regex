/**
 * Regex Library & My Saved Workspaces View Renderer.
 */

import '../styles/extra.css';
import { REGEX_LIBRARY } from '../core/library.js';
import { escapeHtml } from '../core/utils.js';
import { icon } from './icons.js';

export function renderLibraryView(state, t) {
  const q = (state.libSearch || '').trim().toLowerCase();
  const cat = state.libCategory || 'all';
  const cats = ['all', 'web', 'date', 'network', 'code', 'security', 'i18n', 'logs', 'text'];

  const builtin = REGEX_LIBRARY.filter(
    (item) =>
      (cat === 'all' || item.category === cat) &&
      (!q ||
        item.title.toLowerCase().includes(q) ||
        item.pattern.toLowerCase().includes(q) ||
        item.tags.some((tg) => tg.includes(q)))
  );

  const mine = (state.savedWorkspaces || []).filter(
    (w) =>
      !q ||
      (w.name || '').toLowerCase().includes(q) ||
      (w.pattern || '').toLowerCase().includes(q)
  );

  const listHtml =
    state.libTab === 'mine'
      ? mine.length
        ? mine
            .map(
              (w) => `<article class="lib-card">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                  <div style="font-weight:700;font-size:13.5px;">${escapeHtml(w.name)}</div>
                  <span class="pill pill-neutral">${escapeHtml(w.flavor)}</span>
                </div>
                <div class="lib-card-pat" title="${escapeHtml(w.pattern)}">/${escapeHtml(w.pattern)}/${escapeHtml(w.flags)}</div>
                <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(new Date(w.savedAt || Date.now()).toLocaleString())}</div>
                <div style="display:flex;gap:6px;margin-top:auto;">
                  <button type="button" class="btn btn-sm btn-primary" data-action="load-saved" data-id="${escapeHtml(w.id)}">${escapeHtml(t('lib.use'))}</button>
                  <button type="button" class="btn btn-sm btn-danger" data-action="delete-saved" data-id="${escapeHtml(w.id)}">${icon('trash', 13)}</button>
                </div>
              </article>`
            )
            .join('')
        : `<div class="empty-state" style="grid-column:1/-1;">${escapeHtml(t('lib.emptyMine'))}</div>`
      : builtin
          .map(
            (item) => `<article class="lib-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div style="font-weight:700;font-size:13.5px;">${escapeHtml(item.title)}</div>
                <span class="pill pill-accent">${escapeHtml(t(`lib.cat.${item.category}`))}</span>
              </div>
              <div class="lib-card-pat" title="${escapeHtml(item.pattern)}">/${escapeHtml(item.pattern)}/${escapeHtml(item.flags)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;">
                ${item.tags.map((tg) => `<span class="pill pill-neutral" style="font-size:10.5px;">#${escapeHtml(tg)}</span>`).join('')}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;">
                <span class="mono" style="font-size:11px;color:var(--text-muted);">${escapeHtml(item.flavor)}</span>
                <button type="button" class="btn btn-sm btn-primary" data-action="lib-use" data-id="${escapeHtml(item.id)}">${escapeHtml(t('lib.use'))}</button>
              </div>
            </article>`
          )
          .join('');

  return `
    <div class="library-view">
      <div class="pipeline-toolbar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:14px;font-weight:800;display:inline-flex;align-items:center;gap:6px;">${icon('library', 16)} ${escapeHtml(t('lib.title'))}</span>
          <button type="button" class="btn btn-sm ${state.libTab === 'builtin' ? 'btn-primary' : ''}" data-action="lib-tab" data-tab="builtin">${escapeHtml(t('lib.tabBuiltin', { n: REGEX_LIBRARY.length }))}</button>
          <button type="button" class="btn btn-sm ${state.libTab === 'mine' ? 'btn-primary' : ''}" data-action="lib-tab" data-tab="mine">${escapeHtml(t('lib.tabMine', { n: state.savedWorkspaces.length }))}</button>
        </div>
        <div class="statusbar-group" style="flex-wrap:wrap;">
          <input id="lib-search-input" type="search" class="field-input" style="width:230px;min-height:30px;font-size:12px;" value="${escapeHtml(state.libSearch)}" placeholder="${escapeHtml(t('lib.search'))}" aria-label="${escapeHtml(t('lib.search'))}" />
          <button type="button" class="btn btn-sm" data-action="open-modal" data-modal="share">${icon('save', 13)} ${escapeHtml(t('lib.saveCurrent'))}</button>
        </div>
      </div>
      ${
        state.libTab === 'builtin'
          ? `<div class="qr-cats" style="margin:0;">
              ${cats.map((c) => `<button type="button" class="qr-chip ${cat === c ? 'is-active' : ''}" data-action="lib-cat" data-cat="${c}">${escapeHtml(t(`lib.cat.${c}`))}</button>`).join('')}
            </div>`
          : ''
      }
      <div class="library-grid">${listHtml}</div>
    </div>
  `;
}
