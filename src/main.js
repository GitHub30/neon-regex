/**
 * NEON REGEX — Main Application Controller
 * Zero-framework, lazy-loaded, IME-safe, ReDoS-protected, offline-capable fullscreen PWA.
 */

import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { LANGUAGES, detectInitialLang, loadLanguage, getLang, getLangMeta, t } from './i18n/index.js';
import { FLAVORS, getFlavor, normalizeFlagsForFlavor } from './core/flavors.js';
import { parseRegexAST } from './core/parser.js';
import { renderRegexHighlightHtml } from './core/explainer.js';
import { executeMatch, executeSubstitution, executeExtraction, analyzeReDoS, evaluateUnitTest } from './core/matcher.js';
import {
  escapeHtml,
  safeJsonParse,
  debounce,
  formatDuration,
  getLineCol,
} from './core/utils.js';

import { getFlagSvg } from './ui/flags.js';
import { icon } from './ui/icons.js';
import { renderTestHighlightHtml, renderLineNumbers } from './ui/render-editor.js';
import { renderExplanationPanel } from './ui/render-inspector.js';

const FREE_MODEL_ID = 'gemini-3.5-flash-lite';
const STORAGE_STATE_KEY = 'neon_regex_workspace_v1';
const STORAGE_SAVED_KEY = 'neon_regex_saved_list_v1';
const STORAGE_APIKEY_KEY = 'neon_regex_gemini_key';
const STORAGE_PREFS_KEY = 'neon_regex_prefs_v1';

// ==================== LAZY MODULE LOADERS (Keeps initial mobile JS minimal for Lighthouse 100) ====================
const modCache = {};
async function loadDiagramMod() {
  if (!modCache.diagram) modCache.diagram = await import('./core/diagram.js');
  return modCache.diagram;
}
async function loadDebuggerMod() {
  if (!modCache.debugger) modCache.debugger = await import('./core/debugger.js');
  return modCache.debugger;
}
async function loadPipelineMods() {
  if (!modCache.pipeline) {
    const [core, ui, modes] = await Promise.all([
      import('./core/pipeline.js'),
      import('./ui/render-pipeline.js'),
      import('./ui/render-editor-modes.js'),
    ]);
    modCache.editorModes = modes;
    modCache.pipeline = { ...core, ...ui };
  }
  return modCache.pipeline;
}
async function loadLibraryMod() {
  if (!modCache.libraryUi) {
    const [ui, data] = await Promise.all([
      import('./ui/render-library.js'),
      import('./core/library.js'),
    ]);
    modCache.libraryUi = { ...ui, ...data };
  }
  return modCache.libraryUi;
}
async function loadToolsMod() {
  if (!modCache.tools) {
    const [ui, fmt, conv, exp] = await Promise.all([
      import('./ui/render-tools.js'),
      import('./core/formatter.js'),
      import('./core/converter.js'),
      import('./core/exporter.js'),
    ]);
    modCache.tools = { ...ui, ...fmt, ...conv, ...exp };
  }
  return modCache.tools;
}
async function loadAiMod() {
  if (!modCache.ai) modCache.ai = await import('./core/ai.js');
  return modCache.ai;
}
async function loadShareMod() {
  if (!modCache.share) modCache.share = await import('./core/share.js');
  return modCache.share;
}
async function loadFilesMod() {
  if (!modCache.files) modCache.files = await import('./core/files.js');
  return modCache.files;
}
async function loadIntellisenseMod() {
  if (!modCache.intellisense) modCache.intellisense = await import('./core/intellisense.js');
  return modCache.intellisense;
}
async function loadEditorModesMod() {
  if (!modCache.editorModes) modCache.editorModes = await import('./ui/render-editor-modes.js');
  return modCache.editorModes;
}
async function loadInspectorExtraMod() {
  if (!modCache.inspectorExtra) modCache.inspectorExtra = await import('./ui/render-inspector-extra.js');
  return modCache.inspectorExtra;
}
async function loadDocsMod() {
  if (!modCache.docs) modCache.docs = await import('./ui/render-docs.js');
  return modCache.docs;
}
let actionsInstance = null;
let actionsPromise = null;
function loadActionsMod() {
  if (actionsInstance) return Promise.resolve(actionsInstance);
  if (!actionsPromise) {
    actionsPromise = import('./actions.js').then((m) => {
      actionsInstance = m.createActions(getActionsCtx());
      return actionsInstance;
    });
  }
  return actionsPromise;
}

const DEFAULT_PATTERN =
  '(?<year>\\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>\\d{2})(?:T(?<time>\\d{2}:\\d{2}:\\d{2}))?';
const DEFAULT_INPUTS = [
  {
    id: 'inp_1',
    name: 'Input 1',
    text:
      'Release:  2026-12-07T06:35:12Z  (stable)\n' +
      'Tokyo:    2026-12-08T15:00:00+09:00\n' +
      'Deadline: 2027-01-15\n' +
      'Invalid:  2026-13-45  # skipped automatically',
  },
  {
    id: 'inp_2',
    name: 'Input 2',
    text:
      'apple banana pineapple\n' +
      'Deploy log 2026-11-30T23:59:59-05:00 OK\n' +
      'Backup     2026-12-01 OK',
  },
];
const DEFAULT_UNIT_TESTS = [
  { id: 'ut_1', title: 'Valid UTC ISO timestamp', input: '2026-12-07T06:35:12Z', target: 'regex', assertion: 'matches', groupRef: '1', expected: '' },
  { id: 'ut_2', title: 'Captures named year group', input: 'Date: 2026-12-07', target: 'group', assertion: 'equals', groupRef: 'year', expected: '2026' },
  { id: 'ut_3', title: 'Captures month group #2', input: 'Date: 2026-09-21', target: 'group', assertion: 'equals', groupRef: '2', expected: '09' },
  { id: 'ut_4', title: 'Rejects invalid month 13', input: '2026-13-01', target: 'regex', assertion: 'notMatches', groupRef: '1', expected: '' },
];

const DEFAULT_PIPELINE_INPUT =
  'Contact alice@example.com or Bob <BOB@COMPANY.ORG>.\nDuplicate: alice@example.com\nSupport: help+vip@neon.dev, invalid@@host\nSales: sales@example.co.jp';
const DEFAULT_PIPELINE_LAYERS = [
  { id: 'layer_1', op: 'regex_extract', enabled: true, config: { pattern: '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}', flags: 'g', template: '$0\\n', unique: false } },
  { id: 'layer_2', op: 'case_transform', enabled: true, config: { style: 'lower' } },
  { id: 'layer_3', op: 'trim_whitespace', enabled: true, config: { mode: 'trimLines', removeEmpty: true } },
  { id: 'layer_4', op: 'dedupe_lines', enabled: true, config: { insensitive: true, showCount: true } },
  { id: 'layer_5', op: 'sort_lines', enabled: true, config: { order: 'desc', numeric: true, insensitive: true } },
];

function loadSavedApiKey() {
  try {
    const sess = sessionStorage.getItem(STORAGE_APIKEY_KEY);
    if (sess) return { key: sess, scope: 'session' };
    const loc = localStorage.getItem(STORAGE_APIKEY_KEY);
    if (loc) return { key: loc, scope: 'local' };
  } catch {}
  return { key: '', scope: 'session' };
}

function loadPrefs() {
  try {
    return safeJsonParse(localStorage.getItem(STORAGE_PREFS_KEY) || '{}', {}) || {};
  } catch {
    return {};
  }
}

function loadSavedWorkspaces() {
  try {
    const arr = safeJsonParse(localStorage.getItem(STORAGE_SAVED_KEY) || '[]', []);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

const initKey = loadSavedApiKey();
const initPrefs = loadPrefs();
const initTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
const initPalette = document.documentElement.getAttribute('data-palette') || 'neon';

const state = {
  pattern: DEFAULT_PATTERN,
  flags: 'gm',
  flavor: 'javascript',
  mode: 'match',
  substitution: '$<year>/$<month>/$<day>',
  subView: 'output',
  extractTemplate: '$0\\n',
  extractUnique: false,
  extractCount: false,
  extractSort: 'none',
  inputs: DEFAULT_INPUTS.map((i) => ({ ...i })),
  activeInputId: 'inp_1',
  unitTests: DEFAULT_UNIT_TESTS.map((u) => ({ ...u })),
  eol: 'LF',

  view: 'editor',
  panel: 'explanation',
  mobileTab: 'editor',
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  drawerOpen: false,
  langMenuOpen: false,
  flagsOpen: false,
  findOpen: false,
  findQuery: '',
  showWhitespace: initPrefs.showWhitespace ?? true,
  showLineNums: initPrefs.showLineNums ?? false,
  wordWrap: initPrefs.wordWrap ?? true,
  fontSize: Number(initPrefs.fontSize) || 14.5,
  theme: initTheme,
  palette: initPalette,
  inspectorWidth: Number(initPrefs.inspectorWidth) || 390,

  activeNodeId: null,
  activeMatchIdx: -1,
  regexCursor: -1,
  testCursor: 0,
  diagramZoom: 1,

  isOpen: false,
  isItems: [],
  isIndex: 0,
  isTriggerLen: 0,

  qrSearch: '',
  qrCategory: 'all',
  libTab: 'builtin',
  libSearch: '',
  libCategory: 'all',
  savedWorkspaces: loadSavedWorkspaces(),

  pipelineInput: DEFAULT_PIPELINE_INPUT,
  pipelineLayers: DEFAULT_PIPELINE_LAYERS.map((l) => ({ ...l, config: { ...l.config } })),
  pipelineSelectedIdx: -1,
  pipelineView: 'text',
  pipelineExpected: '',

  userApiKey: initKey.key,
  apiKeyScope: initKey.scope,
  byokModel: initPrefs.byokModel || FREE_MODEL_ID,
  customModel: initPrefs.customModel || '',
  aiMessages: [],
  aiDraft: '',
  aiLoading: false,
  aiAttach: { pattern: true, inputs: true, tests: false, pipeline: false },

  modal: null,
  shareUrl: '',
  codegenLang: 'javascript',
  exportFormat: 'json-detailed',
  exportPositions: true,
  utCodeFramework: 'vitest',
  utResultFormat: 'json',
  fmtMode: 'pretty',
  fmtComments: true,
  fmtIndent: 2,
  debuggerResult: null,
  debuggerStep: 0,
  debuggerFilter: 'all',
  debuggerMaxSteps: 5000,
  debuggerPlaying: false,
  debuggerInputText: '',
  benchIterations: 1000,
  benchCompare: '',
  benchIncludeScaling: true,
  benchRunning: false,
  benchResult: null,
  benchError: null,

  canInstallPwa: false,
  isFullscreen: false,
};

let currentAst = { nodes: [], errors: [], groups: [] };
let currentRedos = { risk: 'safe', issues: [] };
let currentMatchResult = { ok: true, empty: true, matches: [], truncated: false, elapsedMs: 0, warnings: [], error: null };
let currentStepInfo = null;
const inputStatusMap = new Map();
let deferredInstallPrompt = null;
let aiAbortController = null;
let dbgPlayTimer = null;
let stepEstimateSeq = 0;

// ==================== UNIFIED WEB WORKER MANAGER (ReDoS SAFE, ZERO RACE CONDITIONS) ====================
let matchWorker = null;
let workerJobSeq = 0;
let activeMatchJobId = 0;
let activeBenchJobId = 0;
let activeMatchTimer = null;
let activeBenchTimer = null;
let pendingMatchApply = null;

function ensureWorker() {
  if (matchWorker || typeof Worker === 'undefined') return matchWorker;
  try {
    matchWorker = new Worker(new URL('./core/match-worker.js', import.meta.url), { type: 'module' });
    matchWorker.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'match' && msg.id === activeMatchJobId) {
        clearTimeout(activeMatchTimer);
        activeMatchTimer = null;
        if (pendingMatchApply) {
          const fn = pendingMatchApply;
          pendingMatchApply = null;
          fn(msg.result);
        }
      } else if (msg.type === 'benchmark' && msg.id === activeBenchJobId) {
        clearTimeout(activeBenchTimer);
        activeBenchTimer = null;
        state.benchRunning = false;
        state.benchResult = msg.result;
        state.benchError = null;
        renderModalSlot();
      }
    };
    matchWorker.onerror = () => {
      clearTimeout(activeMatchTimer);
      clearTimeout(activeBenchTimer);
      resetWorker();
      if (pendingMatchApply) {
        const fn = pendingMatchApply;
        pendingMatchApply = null;
        fn(executeMatch(state.pattern, state.flags, state.flavor, getActiveInput()?.text || ''));
      }
      if (state.benchRunning) {
        state.benchRunning = false;
        state.benchError = 'Benchmark worker error.';
        renderModalSlot();
      }
    };
  } catch {
    matchWorker = null;
  }
  return matchWorker;
}

function resetWorker() {
  if (matchWorker) {
    try { matchWorker.terminate(); } catch {}
    matchWorker = null;
  }
}

function scheduleStepEstimate(pattern, flags, flavor, text) {
  const seq = ++stepEstimateSeq;
  if (!pattern || text.length > 6000 || currentRedos.risk === 'high') {
    currentStepInfo = null;
    return;
  }
  const run = async () => {
    if (seq !== stepEstimateSeq) return;
    try {
      const dbgMod = await loadDebuggerMod();
      if (seq !== stepEstimateSeq) return;
      currentStepInfo = dbgMod.estimateSteps(pattern, flags, flavor, text);
      const pill = document.getElementById('steps-pill');
      if (pill && currentStepInfo) {
        pill.textContent = t('editor.stepsCount', { steps: `${currentStepInfo.steps}${currentStepInfo.capped ? '+' : ''}` });
        pill.hidden = false;
      }
    } catch {}
  };
  if (modCache.debugger) {
    setTimeout(run, 120);
  } else if (typeof requestIdleCallback === 'function') {
    setTimeout(() => requestIdleCallback(() => { run(); }, { timeout: 1500 }), 3500);
  } else {
    setTimeout(run, 3500);
  }
}

function runMatchSafe(immediate = false, deferSteps = false, skipDomUpdate = false) {
  const activeInp = getActiveInput();
  const text = activeInp?.text || '';
  currentAst = parseRegexAST(state.pattern, state.flags, state.flavor);
  currentRedos = analyzeReDoS(currentAst);

  const updateOtherTabs = () => {
    for (const inp of state.inputs) {
      if (inp.id === activeInp.id) continue;
      if (inp.text.length <= 8000 && currentRedos.risk !== 'high') {
        const r = executeMatch(state.pattern, state.flags, state.flavor, inp.text, 200);
        inputStatusMap.set(inp.id, { count: r.matches.length, error: !r.ok });
        const dot = document.querySelector(`[data-tab-dot="${CSS.escape(inp.id)}"]`);
        if (dot) {
          dot.classList.toggle('has-error', !r.ok);
          dot.classList.toggle('has-match', r.ok && r.matches.length > 0);
        }
        const cnt = document.querySelector(`[data-tab-count="${CSS.escape(inp.id)}"]`);
        if (cnt) cnt.textContent = r.ok && r.matches.length > 0 ? String(r.matches.length) : '';
      }
    }
  };

  const applyResult = (res) => {
    currentMatchResult = res;
    inputStatusMap.set(activeInp.id, { count: res.matches.length, error: !res.ok || res.timedOut });
    if (skipDomUpdate) {
      setTimeout(updateOtherTabs, 120);
    } else {
      updateOtherTabs();
    }
    if (!deferSteps && res.ok && !res.empty && !res.timedOut && modCache.debugger && currentRedos.risk !== 'high') {
      currentStepInfo = modCache.debugger.estimateSteps(state.pattern, state.flags, state.flavor, text);
    } else if (res.ok && !res.empty && !res.timedOut) {
      scheduleStepEstimate(state.pattern, state.flags, state.flavor, text);
    } else {
      currentStepInfo = null;
    }
    if (!skipDomUpdate) updateLiveEditorOutputs();
  };

  if (!state.pattern) {
    applyResult({ ok: true, empty: true, matches: [], truncated: false, elapsedMs: 0, warnings: [], error: null });
    return;
  }

  if (immediate && text.length < 4000 && currentRedos.risk === 'safe') {
    applyResult(executeMatch(state.pattern, state.flags, state.flavor, text));
    return;
  }

  const worker = ensureWorker();
  if (!worker) {
    applyResult(executeMatch(state.pattern, state.flags, state.flavor, text));
    return;
  }

  const jobId = ++workerJobSeq;
  activeMatchJobId = jobId;
  pendingMatchApply = applyResult;
  if (activeMatchTimer) clearTimeout(activeMatchTimer);

  activeMatchTimer = setTimeout(() => {
    if (jobId !== activeMatchJobId) return;
    resetWorker();
    pendingMatchApply = null;
    applyResult({
      ok: false,
      empty: false,
      timedOut: true,
      matches: [],
      truncated: false,
      elapsedMs: 2000,
      warnings: [],
      error: t('editor.timeout'),
    });
  }, 2000);

  worker.postMessage({
    id: jobId,
    type: 'match',
    payload: {
      pattern: state.pattern,
      flags: state.flags,
      flavorId: state.flavor,
      text,
      maxMatches: 5000,
    },
  });
}

async function triggerBenchmark(customInputs = null) {
  await loadToolsMod();
  if (!state.pattern) {
    state.benchError = t('editor.emptyPattern');
    renderModalSlot();
    return;
  }
  state.benchRunning = true;
  state.benchError = null;
  state.benchResult = null;
  renderModalSlot();

  const targetInputs = customInputs || state.inputs.slice(0, 6);
  const worker = ensureWorker();
  if (!worker) {
    state.benchRunning = false;
    state.benchError = 'Web Worker unavailable in this environment.';
    renderModalSlot();
    return;
  }

  const jobId = ++workerJobSeq;
  activeBenchJobId = jobId;
  if (activeBenchTimer) clearTimeout(activeBenchTimer);
  activeBenchTimer = setTimeout(() => {
    if (jobId !== activeBenchJobId) return;
    resetWorker();
    state.benchRunning = false;
    state.benchError = t('editor.timeout');
    renderModalSlot();
  }, 5500);

  worker.postMessage({
    id: jobId,
    type: 'benchmark',
    payload: {
      pattern: state.pattern,
      flags: state.flags,
      flavorId: state.flavor,
      inputs: targetInputs,
      iterations: state.benchIterations,
      comparePattern: state.benchCompare.trim() || null,
      compareFlags: state.flags,
      includeScaling: state.benchIncludeScaling,
    },
  });
}

const debouncedMatch = debounce(() => runMatchSafe(false), 75);
const debouncedSaveWorkspace = debounce(() => {
  try {
    const snap = {
      pattern: state.pattern,
      flags: state.flags,
      flavor: state.flavor,
      mode: state.mode,
      substitution: state.substitution,
      extractTemplate: state.extractTemplate,
      inputs: state.inputs.slice(0, 15).map((i) => ({ ...i, text: i.text.slice(0, 50000) })),
      activeInputId: state.activeInputId,
      unitTests: state.unitTests.slice(0, 50),
    };
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(snap));
  } catch {}
}, 500);

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_PREFS_KEY,
      JSON.stringify({
        showWhitespace: state.showWhitespace,
        showLineNums: state.showLineNums,
        wordWrap: state.wordWrap,
        fontSize: state.fontSize,
        inspectorWidth: state.inspectorWidth,
        byokModel: state.byokModel,
        customModel: state.customModel,
      })
    );
  } catch {}
}

function getActiveInput() {
  return state.inputs.find((i) => i.id === state.activeInputId) || state.inputs[0];
}

// ==================== TOASTS ====================
function showToast(message, isError = false) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast${isError ? ' is-error' : ''}`;
  el.textContent = String(message);
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 2400);
}

function applyThemeTokens() {
  const rootEl = document.documentElement;
  if (rootEl.getAttribute('data-theme') !== state.theme) {
    rootEl.setAttribute('data-theme', state.theme);
    try { localStorage.setItem('neon_regex_theme', state.theme); } catch {}
    const metaTc = document.getElementById('meta-theme-color');
    if (metaTc) metaTc.setAttribute('content', state.theme === 'dark' ? '#10141b' : '#e8eef4');
  }
  if (rootEl.getAttribute('data-palette') !== state.palette) {
    rootEl.setAttribute('data-palette', state.palette);
    try { localStorage.setItem('neon_regex_palette', state.palette); } catch {}
  }
  const fsVal = `${state.fontSize}px`;
  if (state.fontSize !== 14.5 || rootEl.style.getPropertyValue('--editor-font-size')) {
    if (rootEl.style.getPropertyValue('--editor-font-size') !== fsVal) {
      rootEl.style.setProperty('--editor-font-size', fsVal);
    }
  }
  const iwVal = `${state.inspectorWidth}px`;
  if (state.inspectorWidth !== 390 || rootEl.style.getPropertyValue('--inspector-w')) {
    if (rootEl.style.getPropertyValue('--inspector-w') !== iwVal) {
      rootEl.style.setProperty('--inspector-w', iwVal);
    }
  }
}

// ==================== AUTO-RESIZE WRAPPED REGEX TEXTAREA ====================
// Auto-sizing is handled purely by CSS grid stacking (.regex-overlay-editor) with zero layout thrash or CLS.
function autoResizeRegex() {}

// ==================== VIEW RENDERING ====================
function renderStatusStripHtml() {
  if (!state.pattern) {
    return `<span class="pill pill-neutral">${escapeHtml(t('editor.emptyPattern'))}</span>`;
  }
  if (currentMatchResult.timedOut) {
    return `<span class="pill pill-danger">${escapeHtml(t('editor.timeout'))}</span>`;
  }
  if (!currentMatchResult.ok) {
    return `<span class="pill pill-danger">${escapeHtml(t('editor.syntaxError'))}</span>`;
  }
  const count = currentMatchResult.matches.length;
  const countPill =
    count > 0
      ? `<span class="pill pill-success">${escapeHtml(t('editor.matchCount', { count: count.toLocaleString() }))}</span>`
      : `<span class="pill pill-neutral">${escapeHtml(t('editor.noMatch'))}</span>`;
  const stepPill = currentStepInfo
    ? `<span class="pill pill-neutral" id="steps-pill">${escapeHtml(t('editor.stepsCount', { steps: `${currentStepInfo.steps}${currentStepInfo.capped ? '+' : ''}` }))}</span>`
    : `<span class="pill pill-neutral" id="steps-pill" hidden></span>`;
  const timePill = `<span class="pill pill-neutral">${escapeHtml(formatDuration(currentMatchResult.elapsedMs))}</span>`;
  const truncPill = currentMatchResult.truncated
    ? `<span class="pill pill-warn">${escapeHtml(t('editor.truncated', { max: 5000 }))}</span>`
    : '';
  return countPill + stepPill + timePill + truncPill;
}

function renderAlertStripHtml() {
  const items = [];
  if (!currentMatchResult.ok && currentMatchResult.error) {
    items.push(`<div class="alert-banner alert-danger"><span>${icon('alert', 14)} ${escapeHtml(currentMatchResult.error)}</span></div>`);
  }
  if (currentRedos.risk === 'high') {
    items.push(
      `<div class="alert-banner alert-danger">
        <span>${icon('alert', 14)} ${escapeHtml(t('editor.redosHigh'))}</span>
        <div class="statusbar-group">
          <button type="button" class="btn btn-sm" data-action="open-modal" data-modal="debugger">${icon('bug', 12)} ${escapeHtml(t('ut.debugTest'))}</button>
          <button type="button" class="btn btn-sm" data-action="ai-chip-open" data-chip="optimize">${icon('sparkle', 12)} ${escapeHtml(t('editor.redosExplain'))}</button>
        </div>
      </div>`
    );
  } else if (currentRedos.risk === 'medium') {
    items.push(
      `<div class="alert-banner alert-warn"><span>${icon('alert', 14)} ${escapeHtml(t('editor.redosMedium'))}</span></div>`
    );
  }
  if (currentMatchResult.warnings?.length) {
    for (const w of currentMatchResult.warnings.slice(0, 2)) {
      items.push(`<div class="alert-banner alert-info"><span>${escapeHtml(w)}</span></div>`);
    }
  }
  return items.join('');
}

function renderLangMenuHtml() {
  const lang = getLang();
  return LANGUAGES.map(
    (l) => `<button type="button" role="option" aria-selected="${l.code === lang}" class="lang-option ${l.code === lang ? 'is-selected' : ''}" data-action="set-lang" data-lang="${l.code}">
      <span class="lang-option-left">${getFlagSvg(l.code)} <span>${escapeHtml(l.nativeName)}</span></span>
      ${l.code === lang ? icon('check', 14) : ''}
    </button>`
  ).join('');
}

function renderFlagsPopoverHtml() {
  const flavor = getFlavor(state.flavor);
  const rows = flavor.flags
    .map((f) => {
      const on = state.flags.includes(f);
      return `<button type="button" class="flag-row ${on ? 'is-active' : ''}" data-action="toggle-flag" data-flag="${f}" role="menuitemcheckbox" aria-checked="${on}">
        <span class="flag-code">${f}</span>
        <span class="flag-desc">${escapeHtml(t(`flags.${f}`))}</span>
      </button>`;
    })
    .join('');
  return `<div class="sidebar-heading" style="padding:2px 6px 4px;">${escapeHtml(t('editor.flagsTitle'))}</div>${rows}`;
}

function renderTopbarHtml() {
  const lang = getLang();
  const langMeta = getLangMeta(lang);
  const langOptions = state.langMenuOpen ? renderLangMenuHtml() : '';

  return `
    <header class="topbar" id="top" role="banner">
      <div class="topbar-left">
        <button type="button" class="icon-btn desktop-sidebar-toggle" data-action="toggle-sidebar" aria-label="${escapeHtml(t('header.toggleSidebar'))}" aria-expanded="${!state.sidebarCollapsed}">
          ${icon('sidebar', 17)}
        </button>
        <button type="button" class="icon-btn mobile-only-btn" data-action="toggle-drawer" aria-label="${escapeHtml(t('header.menu'))}" aria-expanded="${state.drawerOpen}">
          ${icon('menu', 18)}
        </button>
        <a href="#top" class="brand" data-action="go-home">
          <svg viewBox="0 0 64 64" width="26" height="26" class="brand-logo" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0f1d32"/><rect x="2" y="2" width="60" height="60" rx="12" fill="none" stroke="rgba(45,212,191,.35)" stroke-width="1.5"/><path d="M18 46L26 18M44 46L52 18" stroke="#2dd4bf" stroke-width="4.5" stroke-linecap="round"/><circle cx="31" cy="35" r="3" fill="#f8fafc"/><path d="M39 24v8m-3.5-6l7 4m0-4l-7 4" stroke="#2dd4bf" stroke-width="2.6" stroke-linecap="round"/></svg>
          <h1 class="brand-name">NEON REGEX</h1>
          <span class="brand-sub">${escapeHtml(t('brand.subtitle'))}</span>
        </a>
        <span class="badge-pro-free">${escapeHtml(t('badge.allFree'))}</span>
      </div>

      <div class="topbar-right">
        <button type="button" class="btn btn-sm topbar-hide-sm" data-action="open-panel" data-panel="ai" style="color:var(--accent);" title="${escapeHtml(t('nav.ai'))}">
          ${icon('sparkle', 14)} <span class="sr-only-tablet">${escapeHtml(state.userApiKey ? 'Gemini BYOK' : 'Gemini 3.5 Lite')}</span>
        </button>
        <button type="button" class="btn btn-sm topbar-hide-sm" data-action="open-modal" data-modal="share" title="${escapeHtml(t('side.saveShare'))}">
          ${icon('share', 14)} <span class="sr-only-tablet">${escapeHtml(t('side.saveShare'))}</span>
        </button>

        <div class="lang-dropdown" id="lang-dropdown">
          <button type="button" id="lang-trigger" class="lang-trigger" data-action="toggle-lang-menu" aria-haspopup="listbox" aria-expanded="${state.langMenuOpen}" title="${escapeHtml(t('header.language'))}">
            ${getFlagSvg(lang)}
            <span class="lang-trigger-label">${escapeHtml(langMeta.name)}</span>
            ${icon('chevronDown', 13)}
          </button>
          <div id="lang-menu" class="lang-menu ${state.langMenuOpen ? 'is-open' : ''}" role="listbox" aria-label="${escapeHtml(t('header.language'))}">
            ${langOptions}
          </div>
        </div>

        <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${escapeHtml(state.theme === 'dark' ? t('header.themeLight') : t('header.themeDark'))}">
          ${icon(state.theme === 'dark' ? 'sun' : 'moon', 17)}
        </button>
        <button type="button" class="icon-btn topbar-hide-sm" data-action="toggle-fullscreen" aria-label="${escapeHtml(t('header.fullscreen'))}">
          ${icon(state.isFullscreen ? 'exitFullscreen' : 'fullscreen', 16)}
        </button>
        <button type="button" id="pwa-install-btn" class="btn btn-sm btn-primary" data-action="install-pwa" title="${escapeHtml(t('header.install'))}"${state.canInstallPwa ? '' : ' hidden'}>
          ${icon('install', 14)} <span class="sr-only-md">PWA</span>
        </button>
        <button type="button" class="icon-btn" data-action="open-modal" data-modal="settings" aria-label="${escapeHtml(t('nav.settings'))}">
          ${icon('settings', 17)}
        </button>
      </div>
    </header>
  `;
}

function renderSidebarHtml() {
  if (window.innerWidth < 1120 && !state.drawerOpen) {
    return `<aside class="sidebar" id="sidebar" aria-label="${escapeHtml(t('side.workspace'))}"></aside>`;
  }
  const freeBadge = `<span class="free-tag">${escapeHtml(t('badge.free'))}</span>`;
  return `
    <aside class="sidebar ${state.drawerOpen ? 'is-drawer-open' : ''}" id="sidebar" aria-label="${escapeHtml(t('side.workspace'))}">
      <div class="sidebar-section">
        <h2 class="sidebar-heading">${escapeHtml(t('side.workspace'))}</h2>
        <button type="button" class="side-item" data-action="open-modal" data-modal="share">
          <span class="side-item-main">${icon('save', 15)} ${escapeHtml(t('side.saveShare'))}</span>
        </button>
        <button type="button" class="side-item ${state.view === 'library' ? 'is-active' : ''}" data-action="switch-view" data-view="library">
          <span class="side-item-main">${icon('library', 15)} ${escapeHtml(t('nav.library'))}</span>
        </button>
        <button type="button" class="side-item ${state.view === 'pipeline' ? 'is-active' : ''}" data-action="switch-view" data-view="pipeline">
          <span class="side-item-main">${icon('pipeline', 15)} ${escapeHtml(t('nav.pipeline'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="reset-sample">
          <span class="side-item-main">${icon('wand', 15)} ${escapeHtml(t('side.reset'))}</span>
        </button>
      </div>

      <div class="sidebar-section">
        <h2 class="sidebar-heading">${escapeHtml(t('side.editor'))}</h2>
        <div class="flavor-select-wrap">
          <label for="flavor-select" class="sr-only">${escapeHtml(t('side.flavor'))}</label>
          <select id="flavor-select" class="field-select" style="min-height:31px;font-size:12px;font-weight:600;">
            ${FLAVORS.map((f) => `<option value="${f.id}" ${state.flavor === f.id ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}
          </select>
        </div>
        ${[
          ['match', 'terminal', t('side.modeMatch')],
          ['substitution', 'replace', t('side.modeSub')],
          ['extraction', 'filter', t('side.modeExtract')],
          ['tests', 'flask', t('side.modeTests')],
        ]
          .map(
            ([m, ic, lbl]) => `<button type="button" class="side-item ${state.view === 'editor' && state.mode === m ? 'is-active' : ''}" data-action="set-mode" data-mode="${m}">
              <span class="side-item-main">${icon(ic, 15)} ${escapeHtml(lbl)}</span>
              ${m === 'tests' && state.unitTests.length ? `<span class="mono" style="font-size:11px;color:var(--text-muted);">${state.unitTests.length}</span>` : state.view === 'editor' && state.mode === m ? icon('check', 14) : ''}
            </button>`
          )
          .join('')}
      </div>

      <div class="sidebar-section">
        <h2 class="sidebar-heading">${escapeHtml(t('side.tools'))}</h2>
        <button type="button" class="side-item" data-action="open-modal" data-modal="codegen">
          <span class="side-item-main">${icon('code', 15)} ${escapeHtml(t('side.codegen'))}</span>
        </button>
        <button type="button" class="side-item" data-action="open-modal" data-modal="export">
          <span class="side-item-main">${icon('download', 15)} ${escapeHtml(t('side.exportMatches'))}</span>
        </button>
        <button type="button" class="side-item" data-action="open-modal" data-modal="debugger">
          <span class="side-item-main">${icon('bug', 15)} ${escapeHtml(t('side.debugger'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="open-modal" data-modal="converter">
          <span class="side-item-main">${icon('convert', 15)} ${escapeHtml(t('side.converter'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="open-modal" data-modal="benchmark">
          <span class="side-item-main">${icon('gauge', 15)} ${escapeHtml(t('side.benchmark'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="open-modal" data-modal="formatter">
          <span class="side-item-main">${icon('wand', 15)} ${escapeHtml(t('side.formatter'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="open-panel" data-panel="diagram">
          <span class="side-item-main">${icon('diagram', 15)} ${escapeHtml(t('panel.diagram'))}</span>
          ${freeBadge}
        </button>
        <button type="button" class="side-item" data-action="open-panel" data-panel="ai">
          <span class="side-item-main">${icon('sparkle', 15)} ${escapeHtml(t('nav.ai'))}</span>
          ${freeBadge}
        </button>
      </div>

      <div class="sidebar-footer">
        <div style="display:flex;align-items:center;gap:6px;color:var(--success);font-weight:600;">
          <span class="tab-dot has-match"></span>
          <span>${escapeHtml(t('side.offlineReady'))}</span>
        </div>
        <a href="#guide" data-action="close-drawer">${escapeHtml(t('side.guideLink'))} →</a>
      </div>
    </aside>
  `;
}

function renderEditorCenterHtml() {
  const flavor = getFlavor(state.flavor);
  const activeInp = getActiveInput();
  const lc = getLineCol(activeInp.text, state.testCursor);
  const openDelim = flavor.delimiter || '/';
  const closeDelim = flavor.closeDelimiter || openDelim;
  const rxHighlight = renderRegexHighlightHtml(state.pattern, currentAst, state.activeNodeId, state.regexCursor);

  const flagsPopoverInner = state.flagsOpen ? renderFlagsPopoverHtml() : '';

  // Strictly valid ARIA tablist: direct children are ONLY role="tab" buttons
  const inputTabsHtml = state.inputs
    .map((inp) => {
      const isAct = inp.id === activeInp.id;
      const st = inputStatusMap.get(inp.id);
      const dotCls = st?.error ? 'has-error' : st?.count > 0 ? 'has-match' : '';
      return `<button type="button" role="tab" aria-selected="${isAct}" class="input-tab input-tab-btn ${isAct ? 'is-active' : ''}" data-action="select-input" data-id="${escapeHtml(inp.id)}" data-rename-id="${escapeHtml(inp.id)}" title="${escapeHtml(t('editor.renameInput'))}">
        <span class="tab-dot ${dotCls}" data-tab-dot="${escapeHtml(inp.id)}"></span>
        <span>${escapeHtml(inp.name)}</span>
        <span class="mono" style="font-size:10.5px;color:var(--text-muted);" data-tab-count="${escapeHtml(inp.id)}">${st && st.count > 0 && !st.error ? st.count : ''}</span>
      </button>`;
    })
    .join('');

  const regexCard = `
    <section class="editor-card" aria-label="${escapeHtml(t('editor.regexLabel'))}">
      <div class="card-bar regex-card-bar">
        <label class="card-label" for="regex-textarea">${escapeHtml(t('editor.regexLabel'))} <span style="font-weight:500;text-transform:none;letter-spacing:0;">(${escapeHtml(flavor.shortName)})</span></label>
        <div class="status-strip" id="status-strip">${renderStatusStripHtml()}</div>
      </div>
      <div class="regex-bar-wrap">
        <div class="regex-bar ${!currentMatchResult.ok && state.pattern ? 'has-error' : ''}" id="regex-bar">
          <span class="regex-delim" aria-hidden="true">${escapeHtml(openDelim)}</span>
          <div class="overlay-editor regex-overlay-editor ${state.wordWrap ? '' : 'nowrap'}">
            <div class="overlay-backdrop" id="regex-backdrop" aria-hidden="true">${rxHighlight}</div>
            <textarea id="regex-textarea" class="overlay-textarea" rows="1" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="${escapeHtml(t('editor.regexPlaceholder', { flavor: flavor.shortName }))}">${escapeHtml(state.pattern)}</textarea>
          </div>
          <span class="regex-delim regex-delim-close" aria-hidden="true">${escapeHtml(closeDelim)}</span>
          <div class="regex-actions">
            <button type="button" id="flags-btn" class="flags-btn" data-action="toggle-flags" aria-haspopup="menu" aria-expanded="${state.flagsOpen}" aria-label="${escapeHtml(t('editor.flagsBtn'))}: ${escapeHtml(state.flags || 'none')}">${escapeHtml(state.flags || '—')}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px;" data-action="open-modal" data-modal="formatter" title="${escapeHtml(t('editor.formatQuick'))}" aria-label="${escapeHtml(t('editor.formatQuick'))}">${icon('wand', 15)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px;" data-action="copy-regex" title="${escapeHtml(t('editor.copyRegex'))}" aria-label="${escapeHtml(t('editor.copyRegex'))}">${icon('copy', 15)}</button>
            ${state.pattern ? `<button type="button" class="icon-btn" style="width:30px;height:30px;" data-action="clear-regex" title="${escapeHtml(t('editor.clearRegex'))}" aria-label="${escapeHtml(t('editor.clearRegex'))}">${icon('x', 15)}</button>` : ''}
            <div class="flags-popover ${state.flagsOpen ? 'is-open' : ''}" id="flags-popover" role="menu" aria-label="${escapeHtml(t('editor.flagsTitle'))}">
              ${flagsPopoverInner}
            </div>
          </div>
        </div>
        <div class="intellisense-menu ${state.isOpen ? 'is-open' : ''}" id="intellisense-menu" role="listbox" aria-label="Regex IntelliSense"></div>
      </div>
    </section>
    <div id="alert-strip" style="display:flex;flex-direction:column;gap:6px;">${renderAlertStripHtml()}</div>
  `;

  if (state.mode === 'tests') {
    if (!modCache.editorModes) {
      loadEditorModesMod().then(() => { if (state.mode === 'tests') renderApp(); });
      return regexCard + `<div class="empty-state">Loading Unit Tests...</div>`;
    }
    const ut = modCache.editorModes.renderUnitTestsView(state, t);
    return regexCard + ut.html;
  }

  const testHl = renderTestHighlightHtml(activeInp.text, currentMatchResult.ok ? currentMatchResult.matches : [], {
    showWhitespace: state.showWhitespace,
    activeMatchIdx: state.activeMatchIdx,
    findQuery: state.findOpen ? state.findQuery : '',
  });

  const testCard = `
    <section class="editor-card editor-card-grow" aria-label="${escapeHtml(t('editor.testLabel'))}">
      <div class="input-tabs-bar">
        <div class="input-tabs-scroll" role="tablist" aria-label="${escapeHtml(t('editor.testLabel'))}">
          ${inputTabsHtml}
        </div>
        <button type="button" class="icon-btn" style="width:28px;height:28px;margin-bottom:3px;" data-action="add-input" title="${escapeHtml(t('editor.addInput'))}" aria-label="${escapeHtml(t('editor.addInput'))}">${icon('plus', 14)}</button>
        ${
          state.inputs.length > 1
            ? `<button type="button" class="icon-btn" style="width:26px;height:26px;margin-bottom:3px;" data-action="delete-input" data-id="${escapeHtml(activeInp.id)}" title="${escapeHtml(t('editor.deleteInput'))}" aria-label="${escapeHtml(t('editor.deleteInput'))}">${icon('trash', 13)}</button>`
            : ''
        }
        <div class="input-tabs-actions">
          <label class="btn btn-sm btn-ghost" style="cursor:pointer;" title="${escapeHtml(t('editor.dropHint'))}">
            ${icon('upload', 13)} <span class="sr-only-md">${escapeHtml(t('editor.browseFiles'))}</span>
            <input type="file" id="multi-file-input" multiple accept=".txt,.log,.md,.json,.csv,.tsv,.xml,.html,.js,.ts,.py,.php,.go,.rs,.java,.css,.yml,.yaml,.gz,.gzip,.docx,.xlsx,.pptx,.odt,.pdf" style="display:none;" />
          </label>
        </div>
      </div>
      <div class="test-editor-wrap" id="test-drop-zone" data-drop-hint="${escapeHtml(t('editor.dropHint'))}">
        ${state.showLineNums ? `<pre class="line-gutter" id="line-gutter" aria-hidden="true">${renderLineNumbers(activeInp.text)}</pre>` : ''}
        <div class="overlay-editor test-overlay ${state.wordWrap ? '' : 'nowrap'}">
          <div class="overlay-backdrop" id="test-backdrop" aria-hidden="true">${testHl}</div>
          <textarea id="test-textarea" class="overlay-textarea" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="${escapeHtml(t('editor.testLabel'))}" placeholder="${escapeHtml(t('editor.testPlaceholder'))}">${escapeHtml(activeInp.text)}</textarea>
        </div>
      </div>
      ${
        state.findOpen
          ? `<div class="find-bar">
              ${icon('search', 14)}
              <input id="find-in-input" type="search" class="field-input" value="${escapeHtml(state.findQuery)}" placeholder="${escapeHtml(t('editor.findPlaceholder'))}" aria-label="${escapeHtml(t('editor.findPlaceholder'))}" />
              <span class="mono" style="font-size:11.5px;color:var(--text-muted);" id="find-count"></span>
              <button type="button" class="icon-btn" style="width:26px;height:26px;margin-left:auto;" data-action="toggle-find" aria-label="${escapeHtml(t('common.close'))}">${icon('x', 14)}</button>
            </div>`
          : ''
      }
      <div class="editor-statusbar">
        <div class="statusbar-group">
          <button type="button" class="icon-btn ${state.findOpen ? 'is-active' : ''}" style="width:26px;height:26px;" data-action="toggle-find" title="${escapeHtml(t('editor.findBtn'))}" aria-label="${escapeHtml(t('editor.findBtn'))}">${icon('search', 14)}</button>
          <button type="button" class="btn btn-sm btn-ghost ${state.showWhitespace ? 'is-active' : ''}" style="min-height:24px;padding:0 7px;font-size:12px;color:${state.showWhitespace ? 'var(--accent)' : 'var(--text-secondary)'};" data-action="toggle-ws" title="${escapeHtml(t('editor.showWhitespace'))}">·↵</button>
          <button type="button" class="btn btn-sm btn-ghost" style="min-height:24px;padding:0 7px;font-size:12px;color:${state.showLineNums ? 'var(--accent)' : 'var(--text-secondary)'};" data-action="toggle-linenums" title="${escapeHtml(t('editor.showLineNums'))}">123</button>
        </div>
        <div class="statusbar-group mono" style="font-size:12px;">
          <span id="cursor-pos-label">${escapeHtml(t('editor.lineCol', lc))}</span>
          <span>·</span>
          <span id="char-count-label">${activeInp.text.length.toLocaleString()} ch</span>
          <span>·</span>
          <button type="button" style="font-family:var(--font-mono);font-size:12px;color:var(--text-primary);" data-action="toggle-eol" title="Toggle LF / CRLF">${state.eol}</button>
        </div>
      </div>
    </section>
  `;

  let lowerPanel = '';
  if (state.mode === 'substitution' || state.mode === 'extraction') {
    if (!modCache.editorModes) {
      loadEditorModesMod().then(() => { if (state.mode === 'substitution' || state.mode === 'extraction') renderApp(); });
      lowerPanel = `<div class="empty-state">Loading mode panel...</div>`;
    } else if (state.mode === 'substitution') {
      lowerPanel = modCache.editorModes.renderSubstitutionPanel(state, activeInp, currentMatchResult, t);
    } else {
      lowerPanel = modCache.editorModes.renderExtractionPanel(state, activeInp, currentMatchResult, t);
    }
  }

  return regexCard + testCard + lowerPanel;
}

function renderInspectorContentHtml() {
  if (state.panel === 'explanation') {
    return renderExplanationPanel(state, currentAst, t);
  }
  if (!modCache.inspectorExtra) {
    loadInspectorExtraMod().then(() => renderInspectorSlot());
    return `<div class="empty-state">Loading panel...</div>`;
  }
  const activeInp = getActiveInput();
  const extra = modCache.inspectorExtra;
  switch (state.panel) {
    case 'diagram':
      if (!modCache.diagram) {
        loadDiagramMod().then(() => { if (state.panel === 'diagram') renderInspectorSlot(); });
        return extra.renderDiagramPanel(state, currentAst, t, null);
      }
      return extra.renderDiagramPanel(state, currentAst, t, modCache.diagram.buildRailroadSvg);
    case 'matches': return extra.renderMatchesPanel(state, currentMatchResult, t);
    case 'quickref': return extra.renderQuickRefPanel(state, t);
    case 'ai': return extra.renderAiPanel(state, activeInp, t);
    case 'api': return extra.renderApiMcpPanel(state, currentAst, t);
    default:
      return renderExplanationPanel(state, currentAst, t);
  }
}

function getInspectorMeta() {
  const map = {
    explanation: ['explain', t('panel.explanation')],
    diagram: ['diagram', t('panel.diagram')],
    matches: ['matches', t('panel.matches')],
    quickref: ['book', t('panel.quickref')],
    ai: ['sparkle', t('ai.title')],
    api: ['api', t('panel.api')],
  };
  return map[state.panel] || map.explanation;
}

function renderApp(deferBind = false) {
  applyThemeTokens();
  const root = document.getElementById('app');
  if (!root) return;

  const [inspIcon, inspTitle] = getInspectorMeta();
  const bodyClasses = ['workbench-body'];
  if (state.sidebarCollapsed) bodyClasses.push('sidebar-collapsed');
  if (state.inspectorCollapsed) bodyClasses.push('inspector-collapsed');

  let centerHtml = '';
  if (state.view === 'pipeline') {
    if (modCache.pipeline) {
      centerHtml = modCache.pipeline.renderPipelineView(state, t).html;
    } else {
      centerHtml = `<div class="empty-state">Loading Text Pipeline...</div>`;
      loadPipelineMods().then(() => { if (state.view === 'pipeline') renderApp(); });
    }
  } else if (state.view === 'library') {
    if (modCache.libraryUi) {
      centerHtml = modCache.libraryUi.renderLibraryView(state, t);
    } else {
      centerHtml = `<div class="empty-state">Loading Library...</div>`;
      loadLibraryMod().then(() => { if (state.view === 'library') renderApp(); });
    }
  } else {
    centerHtml = renderEditorCenterHtml();
  }

  const inspectorPanels = [
    ['explanation', 'explain', t('panel.explanation')],
    ['diagram', 'diagram', t('panel.diagram')],
    ['matches', 'matches', t('panel.matches')],
    ['quickref', 'book', t('panel.quickref')],
    ['ai', 'sparkle', t('panel.ai')],
    ['api', 'api', t('panel.api')],
  ];

  const modalHtml = state.modal && modCache.tools
    ? modCache.tools.renderActiveModal(state, currentAst, getActiveInput(), currentMatchResult, t)
    : '';

  root.innerHTML = `
    <a href="#main-content" class="skip-link">${escapeHtml(t('skip.main'))}</a>
    <div class="workbench-shell">
      ${renderTopbarHtml()}

      <div class="${bodyClasses.join(' ')}" id="workbench-body" data-mobile-tab="${state.mobileTab}">
        ${window.innerWidth < 768 ? '' : `<nav class="icon-rail icon-rail-left" aria-label="Primary views">
          <div class="rail-group">
            <button type="button" class="rail-btn ${state.view === 'editor' ? 'is-active' : ''}" data-action="switch-view" data-view="editor" title="${escapeHtml(t('nav.editor'))}" aria-label="${escapeHtml(t('nav.editor'))}">${icon('regex', 19)}</button>
            <button type="button" class="rail-btn ${state.view === 'pipeline' ? 'is-active' : ''}" data-action="switch-view" data-view="pipeline" title="${escapeHtml(t('nav.pipeline'))}" aria-label="${escapeHtml(t('nav.pipeline'))}">${icon('pipeline', 18)}</button>
            <button type="button" class="rail-btn ${state.view === 'library' ? 'is-active' : ''}" data-action="switch-view" data-view="library" title="${escapeHtml(t('nav.library'))}" aria-label="${escapeHtml(t('nav.library'))}">${icon('library', 18)}</button>
            <button type="button" class="rail-btn ${state.panel === 'ai' && !state.inspectorCollapsed ? 'is-active' : ''}" data-action="open-panel" data-panel="ai" title="${escapeHtml(t('nav.ai'))}" aria-label="${escapeHtml(t('nav.ai'))}">${icon('sparkle', 18)}</button>
          </div>
          <div class="rail-group">
            <a href="#guide" class="rail-btn" title="${escapeHtml(t('nav.docs'))}" aria-label="${escapeHtml(t('nav.docs'))}">${icon('help', 18)}</a>
            <button type="button" class="rail-btn" data-action="open-modal" data-modal="settings" title="${escapeHtml(t('nav.settings'))}" aria-label="${escapeHtml(t('nav.settings'))}">${icon('settings', 18)}</button>
          </div>
        </nav>`}

        ${renderSidebarHtml()}
        <div class="drawer-backdrop ${state.drawerOpen ? 'is-open' : ''}" data-action="close-drawer"></div>

        <main id="main-content" class="center-pane" tabindex="-1">
          ${centerHtml}
        </main>

        ${window.innerWidth < 768 ? '' : `<div class="pane-resizer" id="pane-resizer" role="separator" aria-orientation="vertical" aria-label="Resize inspector panel"></div>`}

        ${(window.innerWidth < 768 && state.mobileTab === 'editor') ? '' : `<aside class="inspector-pane" id="inspector-pane" aria-label="${escapeHtml(inspTitle)}">
          <div class="inspector-tabs-bar" role="tablist" aria-label="${escapeHtml(t('nav.inspector'))}">
            ${inspectorPanels
              .map(
                ([id, , lbl]) => `<button type="button" role="tab" aria-selected="${state.panel === id}" class="inspector-tab-chip ${state.panel === id ? 'is-active' : ''}" data-action="open-panel" data-panel="${id}">${escapeHtml(lbl)}</button>`
              )
              .join('')}
          </div>
          <div class="inspector-header">
            <h2 class="inspector-title" id="inspector-title">${icon(inspIcon, 15)} ${escapeHtml(inspTitle)}</h2>
            <span class="free-tag">${escapeHtml(state.panel === 'explanation' || state.panel === 'diagram' || state.panel === 'ai' || state.panel === 'api' ? 'PRO · ' + t('badge.free') : t('badge.free'))}</span>
          </div>
          <div class="inspector-body ${state.panel === 'ai' ? 'no-pad' : ''}" id="inspector-body">
            ${renderInspectorContentHtml()}
          </div>
        </aside>`}

        ${window.innerWidth < 768 ? '' : `<nav class="icon-rail icon-rail-right" aria-label="${escapeHtml(t('nav.inspector'))}">
          <div class="rail-group">
            ${inspectorPanels
              .map(
                ([id, ic, lbl]) => `<button type="button" class="rail-btn ${state.panel === id && !state.inspectorCollapsed ? 'is-active' : ''}" data-action="toggle-panel" data-panel="${id}" title="${escapeHtml(lbl)}" aria-label="${escapeHtml(lbl)}">${icon(ic, 18)}</button>`
              )
              .join('')}
          </div>
        </nav>`}
      </div>

      <nav class="mobile-nav" aria-label="Mobile navigation">
        <button type="button" class="mobile-nav-btn ${state.view === 'editor' && state.mobileTab === 'editor' ? 'is-active' : ''}" data-action="mobile-tab" data-tab="editor">
          ${icon('regex', 18)}<span>${escapeHtml(t('nav.editor'))}</span>
        </button>
        <button type="button" class="mobile-nav-btn ${state.mobileTab === 'inspector' ? 'is-active' : ''}" data-action="mobile-tab" data-tab="inspector">
          ${icon('explain', 18)}<span>${escapeHtml(t('nav.inspector'))}</span>
        </button>
        <button type="button" class="mobile-nav-btn ${state.view === 'pipeline' && state.mobileTab === 'editor' ? 'is-active' : ''}" data-action="mobile-pipeline">
          ${icon('pipeline', 18)}<span>Pipeline</span>
        </button>
        <button type="button" class="mobile-nav-btn ${state.mobileTab === 'ai' ? 'is-active' : ''}" data-action="mobile-tab" data-tab="ai">
          ${icon('sparkle', 18)}<span>AI</span>
        </button>
        <button type="button" class="mobile-nav-btn" data-action="open-modal" data-modal="mobile-tools">
          ${icon('wand', 18)}<span>${escapeHtml(t('nav.tools'))}</span>
        </button>
      </nav>
    </div>

    <div id="docs-slot">${modCache.docs ? modCache.docs.renderDocsSection(t) : ''}</div>
    <div id="modal-slot">${modalHtml}</div>
  `;

  if (!deferBind) {
    bindDirectDomHandlers();
    if (state.panel === 'ai') scrollAiToBottom();
  }
}

function updateLiveEditorOutputs() {
  const activeInp = getActiveInput();
  const rxBackdrop = document.getElementById('regex-backdrop');
  if (rxBackdrop) {
    rxBackdrop.innerHTML = renderRegexHighlightHtml(state.pattern, currentAst, state.activeNodeId, state.regexCursor);
  }
  const rxBar = document.getElementById('regex-bar');
  if (rxBar) {
    rxBar.classList.toggle('has-error', !currentMatchResult.ok && Boolean(state.pattern));
  }
  const statusStrip = document.getElementById('status-strip');
  if (statusStrip) statusStrip.innerHTML = renderStatusStripHtml();

  const alertStrip = document.getElementById('alert-strip');
  if (alertStrip) alertStrip.innerHTML = renderAlertStripHtml();

  const testBackdrop = document.getElementById('test-backdrop');
  if (testBackdrop) {
    testBackdrop.innerHTML = renderTestHighlightHtml(
      activeInp.text,
      currentMatchResult.ok ? currentMatchResult.matches : [],
      {
        showWhitespace: state.showWhitespace,
        activeMatchIdx: state.activeMatchIdx,
        findQuery: state.findOpen ? state.findQuery : '',
      }
    );
  }

  const gutter = document.getElementById('line-gutter');
  if (gutter) gutter.textContent = renderLineNumbers(activeInp.text);

  const charLbl = document.getElementById('char-count-label');
  if (charLbl) charLbl.textContent = `${activeInp.text.length.toLocaleString()} ch`;

  for (const inp of state.inputs) {
    const st = inputStatusMap.get(inp.id);
    const dot = document.querySelector(`[data-tab-dot="${CSS.escape(inp.id)}"]`);
    if (dot) {
      dot.classList.toggle('has-error', Boolean(st?.error));
      dot.classList.toggle('has-match', Boolean(st && !st.error && st.count > 0));
    }
    const cnt = document.querySelector(`[data-tab-count="${CSS.escape(inp.id)}"]`);
    if (cnt) cnt.textContent = st && !st.error && st.count > 0 ? String(st.count) : '';
  }

  if (state.findOpen) {
    const fc = document.getElementById('find-count');
    if (fc) {
      if (!state.findQuery) fc.textContent = '';
      else {
        const low = activeInp.text.toLowerCase();
        const q = state.findQuery.toLowerCase();
        let n = 0;
        let idx = 0;
        while ((idx = low.indexOf(q, idx)) !== -1) { n++; idx += q.length; }
        fc.textContent = `${n}`;
      }
    }
  }

  if (state.mode === 'substitution') {
    const box = document.getElementById('sub-output-box');
    if (box) {
      const out = currentMatchResult.ok && !currentMatchResult.empty
        ? executeSubstitution(activeInp.text, currentMatchResult.matches, state.substitution)
        : activeInp.text;
      if (state.subView === 'diff' && modCache.editorModes) box.innerHTML = modCache.editorModes.renderDiffHtml(activeInp.text, out);
      else box.textContent = out;
    }
  } else if (state.mode === 'extraction') {
    const box = document.getElementById('ext-output-box');
    const pill = document.getElementById('ext-summary-pill');
    if (box) {
      const ext = currentMatchResult.ok && !currentMatchResult.empty
        ? executeExtraction(activeInp.text, currentMatchResult.matches, {
            template: state.extractTemplate,
            unique: state.extractUnique,
            sort: state.extractSort,
            showCount: state.extractCount,
          })
        : { output: '', count: 0, uniqueCount: 0 };
      box.textContent = ext.output;
      if (pill) pill.textContent = t('ext.summary', { count: ext.count, unique: ext.uniqueCount });
    }
  } else if (state.mode === 'tests' && document.activeElement?.id === 'regex-textarea') {
    const utList = document.getElementById('ut-list');
    const container = utList?.closest('.ut-container');
    if (container && modCache.editorModes) {
      const tmp = document.createElement('div');
      tmp.innerHTML = modCache.editorModes.renderUnitTestsView(state, t).html;
      container.replaceWith(tmp.firstElementChild);
    }
  }

  if (!state.inspectorCollapsed && state.panel !== 'ai' && state.panel !== 'quickref') {
    renderInspectorSlot();
  }
}

function renderInspectorSlot() {
  const body = document.getElementById('inspector-body');
  const title = document.getElementById('inspector-title');
  if (!body) return;
  const [ic, lbl] = getInspectorMeta();
  if (title) title.innerHTML = `${icon(ic, 15)} ${escapeHtml(lbl)}`;
  body.className = `inspector-body ${state.panel === 'ai' ? 'no-pad' : ''}`;
  body.innerHTML = renderInspectorContentHtml();
  if (state.panel === 'ai') scrollAiToBottom();
  if (state.panel === 'quickref') bindQuickRefInput();
  if (state.panel === 'ai') bindAiDraftInput();
}

function renderModalSlot() {
  const slot = document.getElementById('modal-slot');
  if (!slot) return;
  if (!state.modal) {
    slot.innerHTML = '';
    return;
  }
  if (!modCache.tools) {
    loadToolsMod().then(() => { if (state.modal) renderModalSlot(); });
    return;
  }
  slot.innerHTML = modCache.tools.renderActiveModal(state, currentAst, getActiveInput(), currentMatchResult, t);
  if (actionsInstance) actionsInstance.bindModalHandlers();
  else loadActionsMod().then((a) => a.bindModalHandlers());
}

function scrollAiToBottom() {
  const box = document.getElementById('ai-messages');
  if (box) box.scrollTop = box.scrollHeight;
}

// ==================== INTELLISENSE ====================
async function updateIntelliSense(ta, force = false) {
  const pos = ta.selectionStart;
  const before = ta.value.slice(0, pos);
  let trigger = '';
  if (before.endsWith('(?')) trigger = '(?';
  else if (before.endsWith('\\') && !before.endsWith('\\\\')) trigger = '\\';
  else if (before.endsWith('[')) trigger = '[';
  else if (force) trigger = '';

  if (!trigger && !force) {
    closeIntelliSense();
    return;
  }
  const { INTELLISENSE_ITEMS } = await loadIntellisenseMod();
  const matches = trigger
    ? INTELLISENSE_ITEMS.filter((it) => it.trigger === trigger)
    : INTELLISENSE_ITEMS;

  if (!matches.length) {
    closeIntelliSense();
    return;
  }
  state.isOpen = true;
  state.isItems = matches;
  state.isIndex = 0;
  state.isTriggerLen = trigger.length;
  renderIntelliSenseMenu();
}

function closeIntelliSense() {
  if (!state.isOpen) return;
  state.isOpen = false;
  state.isItems = [];
  document.getElementById('intellisense-menu')?.classList.remove('is-open');
}

function renderIntelliSenseMenu() {
  const menu = document.getElementById('intellisense-menu');
  if (!menu) return;
  menu.classList.toggle('is-open', state.isOpen);
  if (!state.isOpen) return;
  menu.innerHTML = state.isItems
    .map(
      (it, idx) => `<button type="button" role="option" aria-selected="${idx === state.isIndex}" class="is-item ${idx === state.isIndex ? 'is-selected' : ''}" data-action="is-pick" data-idx="${idx}">
        <code>${escapeHtml(it.label)}</code>
        <span style="color:var(--text-muted);font-size:11px;">${escapeHtml(it.detail)}</span>
      </button>`
    )
    .join('');
}

function insertIntoRegex(text, cursorOffset = 0, replaceBefore = 0) {
  const ta = document.getElementById('regex-textarea');
  if (!ta) {
    state.pattern += text;
    runMatchSafe(false);
    renderApp();
    return;
  }
  const start = Math.max(0, ta.selectionStart - replaceBefore);
  const end = ta.selectionEnd;
  const next = ta.value.slice(0, start) + text + ta.value.slice(end);
  ta.value = next;
  state.pattern = next;
  const newCursor = start + text.length + cursorOffset;
  ta.focus();
  ta.setSelectionRange(newCursor, newCursor);
  state.regexCursor = newCursor;
  autoResizeRegex(ta);
  closeIntelliSense();
  runMatchSafe(false);
  debouncedSaveWorkspace();
}

// ==================== DIRECT DOM HANDLERS ====================
function bindQuickRefInput() {
  const qr = document.getElementById('qr-search-input');
  if (!qr) return;
  qr.addEventListener('input', (e) => {
    state.qrSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderInspectorSlot();
    const again = document.getElementById('qr-search-input');
    if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  });
}

function bindAiDraftInput() {
  const aiTa = document.getElementById('ai-draft-input');
  if (!aiTa) return;
  aiTa.addEventListener('input', (e) => {
    state.aiDraft = e.target.value;
  });
  aiTa.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey) && !e.isComposing) {
      e.preventDefault();
      loadActionsMod().then((a) => a.handleSendAi());
    }
  });
}

function bindDirectDomHandlers() {
  const flavorSel = document.getElementById('flavor-select');
  if (flavorSel) {
    flavorSel.addEventListener('change', (e) => {
      state.flavor = e.target.value;
      state.flags = normalizeFlagsForFlavor(state.flags, state.flavor);
      runMatchSafe(false);
      debouncedSaveWorkspace();
      renderApp();
    });
  }

  const rxTa = document.getElementById('regex-textarea');
  const rxBack = document.getElementById('regex-backdrop');
  if (rxTa) {
    rxTa.addEventListener('input', (e) => {
      state.pattern = e.target.value;
      state.regexCursor = e.target.selectionStart;
      autoResizeRegex(e.target);
      if (rxBack) {
        currentAst = parseRegexAST(state.pattern, state.flags, state.flavor);
        rxBack.innerHTML = renderRegexHighlightHtml(state.pattern, currentAst, state.activeNodeId, state.regexCursor);
      }
      updateIntelliSense(e.target, false);
      debouncedMatch();
      debouncedSaveWorkspace();
    });
    rxTa.addEventListener('scroll', () => {
      if (rxBack) {
        rxBack.scrollTop = rxTa.scrollTop;
        rxBack.scrollLeft = rxTa.scrollLeft;
      }
    });
    const updateRxCursor = () => {
      state.regexCursor = rxTa.selectionStart;
      if (rxBack) {
        rxBack.innerHTML = renderRegexHighlightHtml(state.pattern, currentAst, state.activeNodeId, state.regexCursor);
      }
    };
    rxTa.addEventListener('click', updateRxCursor);
    rxTa.addEventListener('keyup', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
        updateRxCursor();
      }
    });
    rxTa.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
        e.preventDefault();
        updateIntelliSense(rxTa, true);
        return;
      }
      if (state.isOpen) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          state.isIndex = (state.isIndex + 1) % state.isItems.length;
          renderIntelliSenseMenu();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          state.isIndex = (state.isIndex - 1 + state.isItems.length) % state.isItems.length;
          renderIntelliSenseMenu();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const picked = state.isItems[state.isIndex];
          if (picked) {
            const insertText = state.isTriggerLen > 0 ? picked.insert : picked.label.replace('...', '');
            insertIntoRegex(insertText, picked.cursorOffset || 0, 0);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeIntelliSense();
        }
      }
    });
  }

  const testTa = document.getElementById('test-textarea');
  const testBack = document.getElementById('test-backdrop');
  const gutter = document.getElementById('line-gutter');
  if (testTa) {
    testTa.addEventListener('input', (e) => {
      const inp = getActiveInput();
      inp.text = e.target.value;
      state.testCursor = e.target.selectionStart;
      state.activeMatchIdx = -1;
      const lbl = document.getElementById('cursor-pos-label');
      if (lbl) lbl.textContent = t('editor.lineCol', getLineCol(inp.text, state.testCursor));
      debouncedMatch();
      debouncedSaveWorkspace();
    });
    testTa.addEventListener('scroll', () => {
      if (testBack) {
        testBack.scrollTop = testTa.scrollTop;
        testBack.scrollLeft = testTa.scrollLeft;
      }
      if (gutter) gutter.scrollTop = testTa.scrollTop;
    });
    const syncCursor = () => {
      state.testCursor = testTa.selectionStart;
      const lbl = document.getElementById('cursor-pos-label');
      if (lbl) lbl.textContent = t('editor.lineCol', getLineCol(testTa.value, state.testCursor));
    };
    testTa.addEventListener('click', syncCursor);
    testTa.addEventListener('keyup', syncCursor);
  }

  document.querySelectorAll('[data-rename-id]').forEach((btn) => {
    btn.addEventListener('dblclick', () => {
      const id = btn.dataset.renameId;
      const inp = state.inputs.find((i) => i.id === id);
      if (!inp) return;
      const next = window.prompt(t('editor.renameInput'), inp.name);
      if (next && next.trim()) {
        inp.name = next.trim().slice(0, 60);
        debouncedSaveWorkspace();
        renderApp();
      }
    });
  });

  const fileInp = document.getElementById('multi-file-input');
  if (fileInp) {
    fileInp.addEventListener('change', async (e) => {
      const a = await loadActionsMod();
      await a.handleFilesLoaded(e.target.files);
      e.target.value = '';
    });
  }
  const dropZone = document.getElementById('test-drop-zone');
  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('is-dragover');
    });
    dropZone.addEventListener('dragleave', (e) => {
      if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('is-dragover');
    });
    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropZone.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) {
        const a = await loadActionsMod();
        await a.handleFilesLoaded(e.dataTransfer.files);
      }
    });
  }

  document.getElementById('find-in-input')?.addEventListener('input', (e) => {
    state.findQuery = e.target.value;
    updateLiveEditorOutputs();
  });

  document.getElementById('sub-template-input')?.addEventListener('input', (e) => {
    state.substitution = e.target.value;
    updateLiveEditorOutputs();
    debouncedSaveWorkspace();
  });
  document.getElementById('ext-template-input')?.addEventListener('input', (e) => {
    state.extractTemplate = e.target.value;
    updateLiveEditorOutputs();
    debouncedSaveWorkspace();
  });
  document.getElementById('ext-unique-chk')?.addEventListener('change', (e) => {
    state.extractUnique = e.target.checked;
    updateLiveEditorOutputs();
  });
  document.getElementById('ext-count-chk')?.addEventListener('change', (e) => {
    state.extractCount = e.target.checked;
    updateLiveEditorOutputs();
  });
  document.getElementById('ext-sort-sel')?.addEventListener('change', (e) => {
    state.extractSort = e.target.value;
    updateLiveEditorOutputs();
  });

  const utList = document.getElementById('ut-list');
  if (utList) {
    utList.addEventListener('input', (e) => {
      const field = e.target.dataset?.utField;
      const card = e.target.closest('[data-ut-id]');
      if (!field || !card) return;
      const tc = state.unitTests.find((u) => u.id === card.dataset.utId);
      if (!tc) return;
      tc[field] = e.target.value;
      debouncedSaveWorkspace();
      if (field !== 'title') {
        const res = evaluateUnitTest(tc, state.pattern, state.flags, state.flavor, state.substitution);
        card.classList.toggle('is-pass', res.passed);
        card.classList.toggle('is-fail', !res.passed);
        const badge = card.querySelector('.pill');
        if (badge) {
          badge.className = `pill ${res.passed ? 'pill-success' : 'pill-danger'}`;
          badge.textContent = res.passed ? t('ut.pass') : t('ut.fail');
        }
      }
    });
    utList.addEventListener('change', (e) => {
      const field = e.target.dataset?.utField;
      if (field === 'target' || field === 'assertion') {
        const card = e.target.closest('[data-ut-id]');
        const tc = state.unitTests.find((u) => u.id === card?.dataset.utId);
        if (tc) {
          tc[field] = e.target.value;
          if (field === 'target') tc.assertion = tc.target === 'regex' ? 'matches' : 'equals';
          debouncedSaveWorkspace();
          renderApp();
        }
      }
    });
  }

  document.getElementById('pipe-input-ta')?.addEventListener('input', (e) => {
    state.pipelineInput = e.target.value;
    updatePipelineOutputOnly();
  });
  document.getElementById('pipe-expected-ta')?.addEventListener('input', (e) => {
    state.pipelineExpected = e.target.value;
  });
  document.getElementById('pipe-preset-select')?.addEventListener('change', async (e) => {
    const pm = await loadPipelineMods();
    const preset = pm.PIPELINE_PRESETS.find((p) => p.id === e.target.value);
    if (!preset) return;
    state.pipelineInput = preset.sampleInput;
    state.pipelineLayers = preset.layers.map((l) => pm.createPipelineLayer(l.op, l.config));
    state.pipelineSelectedIdx = -1;
    renderApp();
  });
  const pipeLayersEl = document.getElementById('pipe-layers-list');
  if (pipeLayersEl) {
    const onPipeField = (e) => {
      const id = e.target.dataset?.pipeId;
      const key = e.target.dataset?.pipeKey;
      if (!id || !key) return;
      const layer = state.pipelineLayers.find((l) => l.id === id);
      if (!layer) return;
      layer.config[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (e.target.tagName === 'SELECT' && layer.op === 'json_transform') renderApp();
      else updatePipelineOutputOnly();
    };
    pipeLayersEl.addEventListener('input', onPipeField);
    pipeLayersEl.addEventListener('change', onPipeField);
  }

  const libSearch = document.getElementById('lib-search-input');
  if (libSearch) {
    libSearch.addEventListener('input', (e) => {
      state.libSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderApp();
      const again = document.getElementById('lib-search-input');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
  }

  const resizer = document.getElementById('pane-resizer');
  if (resizer) {
    resizer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      resizer.classList.add('is-dragging');
      const startX = e.clientX;
      const startW = state.inspectorWidth;
      const onMove = (ev) => {
        const delta = startX - ev.clientX;
        const maxW = Math.round(window.innerWidth * 0.56);
        state.inspectorWidth = Math.max(260, Math.min(maxW, startW + delta));
        document.documentElement.style.setProperty('--inspector-w', `${state.inspectorWidth}px`);
        const ta = document.getElementById('regex-textarea');
        if (ta) autoResizeRegex(ta);
      };
      const onUp = () => {
        resizer.classList.remove('is-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        savePrefs();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  const inspBody = document.getElementById('inspector-body');
  if (inspBody) {
    inspBody.addEventListener('mouseover', (e) => {
      const target = e.target.closest('[data-link-node], [data-node-id]');
      const id = target?.dataset?.linkNode || target?.dataset?.nodeId || null;
      if (id !== state.activeNodeId) {
        state.activeNodeId = id;
        const rb = document.getElementById('regex-backdrop');
        if (rb) rb.innerHTML = renderRegexHighlightHtml(state.pattern, currentAst, state.activeNodeId, state.regexCursor);
      }
    });
    inspBody.addEventListener('mouseleave', () => {
      if (state.activeNodeId) {
        state.activeNodeId = null;
        const rb = document.getElementById('regex-backdrop');
        if (rb) rb.innerHTML = renderRegexHighlightHtml(state.pattern, currentAst, null, state.regexCursor);
      }
    });
    inspBody.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const expRow = e.target.closest('[data-link-node]');
        if (expRow) {
          e.preventDefault();
          const s = Number(expRow.dataset.start);
          const en = Number(expRow.dataset.end);
          const ta = document.getElementById('regex-textarea');
          if (ta && s >= 0 && en >= s) {
            ta.focus();
            ta.setSelectionRange(s, en);
          }
        }
      }
    });
  }

  bindQuickRefInput();
  bindAiDraftInput();
  if (state.modal) {
    if (actionsInstance) actionsInstance.bindModalHandlers();
    else loadActionsMod().then((a) => a.bindModalHandlers());
  }
}

function updatePipelineOutputOnly() {
  if (!modCache.pipeline) return;
  const res = modCache.pipeline.runTextPipeline(state.pipelineInput, state.pipelineLayers);
  const box = document.getElementById('pipe-output-box');
  if (!box) return;
  const sel = state.pipelineSelectedIdx;
  const step = sel >= 0 && sel < res.steps.length ? res.steps[sel] : null;
  const before = step ? step.input : state.pipelineInput;
  const after = step ? step.output : res.finalOutput;
  if (state.pipelineView === 'diff' && modCache.editorModes) box.innerHTML = modCache.editorModes.renderDiffHtml(before, after);
  else box.textContent = after;
}

function getActionsCtx() {
  return {
    state,
    modCache,
    getAst: () => currentAst,
    getRedos: () => currentRedos,
    getMatchResult: () => currentMatchResult,
    getDeferredInstallPrompt: () => deferredInstallPrompt,
    setDeferredInstallPrompt: (v) => { deferredInstallPrompt = v; },
    loadDiagramMod,
    loadDebuggerMod,
    loadPipelineMods,
    loadLibraryMod,
    loadToolsMod,
    loadAiMod,
    loadShareMod,
    loadFilesMod,
    loadEditorModesMod,
    loadInspectorExtraMod,
    runMatchSafe,
    triggerBenchmark,
    savePrefs,
    debouncedSaveWorkspace,
    getActiveInput,
    showToast,
    applyThemeTokens,
    autoResizeRegex,
    renderApp,
    renderInspectorSlot,
    renderModalSlot,
    updateLiveEditorOutputs,
    renderLangMenuHtml,
    renderFlagsPopoverHtml,
    closeIntelliSense,
    insertIntoRegex,
    DEFAULT_PATTERN,
    DEFAULT_INPUTS,
    DEFAULT_UNIT_TESTS,
    STORAGE_SAVED_KEY,
    STORAGE_APIKEY_KEY,
    FREE_MODEL_ID,
  };
}

let docsMountScheduled = false;
async function mountDocsSlot() {
  const slot = document.getElementById('docs-slot');
  if (!slot) return;
  const docsMod = await loadDocsMod();
  const curSlot = document.getElementById('docs-slot');
  if (curSlot && !curSlot.children.length) {
    curSlot.innerHTML = docsMod.renderDocsSection(t);
  }
}

function scheduleDocsMount() {
  if (docsMountScheduled || modCache.docs) return;
  docsMountScheduled = true;
  const trigger = () => {
    window.removeEventListener('scroll', trigger);
    window.removeEventListener('hashchange', trigger);
    mountDocsSlot();
  };
  window.addEventListener('scroll', trigger, { passive: true, once: true });
  window.addEventListener('hashchange', trigger, { once: true });
  if (location.hash === '#guide' || location.hash === '#faq') {
    mountDocsSlot();
  } else if (typeof requestIdleCallback === 'function') {
    setTimeout(() => requestIdleCallback(() => mountDocsSlot(), { timeout: 2000 }), 2200);
  } else {
    setTimeout(mountDocsSlot, 2500);
  }
}

// Prefetch interactive actions softly on first pointer interaction so clicks feel instant
document.addEventListener('pointerdown', () => { loadActionsMod(); }, { passive: true, once: true });

// ==================== GLOBAL DELEGATED EVENTS ====================
document.addEventListener('click', async (e) => {
  const actions = await loadActionsMod();
  return actions.handleDocumentClick(e);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.modal) {
      if (actionsInstance) actionsInstance.closeModal();
      else loadActionsMod().then((a) => a.closeModal());
      return;
    }
    if (state.langMenuOpen) {
      state.langMenuOpen = false;
      document.getElementById('lang-menu')?.classList.remove('is-open');
      document.getElementById('lang-trigger')?.focus();
      return;
    }
    if (state.flagsOpen) {
      state.flagsOpen = false;
      document.getElementById('flags-popover')?.classList.remove('is-open');
      return;
    }
    if (state.drawerOpen) {
      state.drawerOpen = false;
      renderApp();
    }
  }
  if (state.langMenuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    const items = Array.from(document.querySelectorAll('#lang-menu .lang-option'));
    if (items.length) {
      e.preventDefault();
      const cur = items.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (cur + 1) % items.length : (cur - 1 + items.length) % items.length;
      items[next].focus();
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    document.getElementById('regex-textarea')?.focus();
  }
});

let lastViewportBucket = window.innerWidth < 768 ? 0 : window.innerWidth < 1120 ? 1 : 2;
window.addEventListener('resize', debounce(() => {
  const bucket = window.innerWidth < 768 ? 0 : window.innerWidth < 1120 ? 1 : 2;
  if (bucket !== lastViewportBucket) {
    lastViewportBucket = bucket;
    renderApp();
  }
}, 120));

document.addEventListener('fullscreenchange', () => {
  state.isFullscreen = Boolean(document.fullscreenElement);
  renderApp();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  state.canInstallPwa = true;
  const btn = document.getElementById('pwa-install-btn');
  if (btn) btn.hidden = false;
});

// ==================== BOOTSTRAP ====================
async function init() {
  const initialLang = detectInitialLang();
  await loadLanguage(initialLang);

  let restoredShare = false;
  if (window.location.hash.startsWith('#s=')) {
    const { decodeWorkspaceFromHash } = await loadShareMod();
    const shared = await decodeWorkspaceFromHash(window.location.hash);
    if (shared) {
      state.pattern = shared.pattern;
      state.flavor = FLAVORS.some((f) => f.id === shared.flavor) ? shared.flavor : 'javascript';
      state.flags = normalizeFlagsForFlavor(shared.flags, state.flavor);
      state.mode = shared.mode;
      state.substitution = shared.substitution;
      state.extractTemplate = shared.extractTemplate;
      if (shared.inputs) {
        state.inputs = shared.inputs;
        state.activeInputId = shared.inputs[0].id;
      }
      if (shared.unitTests) state.unitTests = shared.unitTests;
      if (shared.pipeline) {
        const pm = await loadPipelineMods();
        state.pipelineInput = String(shared.pipeline.in || '');
        if (Array.isArray(shared.pipeline.l)) {
          state.pipelineLayers = shared.pipeline.l.map((l) => pm.createPipelineLayer(l.op, l.config || {}));
        }
        state.view = 'pipeline';
        state.inspectorCollapsed = true;
      }
      restoredShare = true;
    }
  } else {
    try {
      const saved = safeJsonParse(localStorage.getItem(STORAGE_STATE_KEY) || 'null', null);
      if (saved && typeof saved.pattern === 'string') {
        state.pattern = saved.pattern;
        state.flavor = FLAVORS.some((f) => f.id === saved.flavor) ? saved.flavor : 'javascript';
        state.flags = normalizeFlagsForFlavor(saved.flags || 'gm', state.flavor);
        if (['match', 'substitution', 'extraction', 'tests'].includes(saved.mode)) state.mode = saved.mode;
        if (typeof saved.substitution === 'string') state.substitution = saved.substitution;
        if (typeof saved.extractTemplate === 'string') state.extractTemplate = saved.extractTemplate;
        if (Array.isArray(saved.inputs) && saved.inputs.length) {
          state.inputs = saved.inputs;
          state.activeInputId = saved.inputs.some((i) => i.id === saved.activeInputId)
            ? saved.activeInputId
            : saved.inputs[0].id;
        }
        if (Array.isArray(saved.unitTests)) state.unitTests = saved.unitTests;
      }
    } catch {}
  }

  const params = new URLSearchParams(window.location.search);
  const qTheme = params.get('theme');
  if (qTheme === 'dark' || qTheme === 'light') state.theme = qTheme;
  const qView = params.get('view');
  if (['editor', 'pipeline', 'library'].includes(qView)) {
    state.view = qView;
    if (qView === 'pipeline' || qView === 'library') state.inspectorCollapsed = true;
  }
  const qPanel = params.get('panel');
  if (['explanation', 'diagram', 'matches', 'quickref', 'ai', 'api'].includes(qPanel)) {
    state.panel = qPanel;
    state.inspectorCollapsed = false;
    if (window.innerWidth < 768) state.mobileTab = qPanel === 'ai' ? 'ai' : 'inspector';
  }
  const qTool = params.get('tool');

  // Preload only what the requested view/mode/panel/deep-link actually needs
  const preloadTasks = [];
  if (state.view === 'pipeline') preloadTasks.push(loadPipelineMods());
  else if (state.view === 'library') preloadTasks.push(loadLibraryMod());
  if (state.mode !== 'match') preloadTasks.push(loadEditorModesMod());
  if (state.panel !== 'explanation') preloadTasks.push(loadInspectorExtraMod());
  if (state.panel === 'diagram') preloadTasks.push(loadDiagramMod());
  if (preloadTasks.length) await Promise.all(preloadTasks);

  const yieldToMain = () => new Promise((r) => setTimeout(r, 0));

  runMatchSafe(true, true, true);
  await yieldToMain();
  renderApp(true);
  await yieldToMain();
  bindDirectDomHandlers();
  if (state.panel === 'ai') scrollAiToBottom();
  scheduleDocsMount();

  if (qTool === 'debugger') {
    const actions = await loadActionsMod();
    await actions.openDebugger();
  } else if (['benchmark', 'converter', 'formatter', 'codegen', 'export'].includes(qTool)) {
    await Promise.all([loadToolsMod(), loadActionsMod()]);
    state.modal = qTool;
    renderModalSlot();
  }

  if (restoredShare) {
    showToast(t('toast.sharedRestored'));
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const regSw = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (document.readyState === 'complete') setTimeout(regSw, 500);
    else window.addEventListener('load', () => setTimeout(regSw, 500));
  }
}

init();
