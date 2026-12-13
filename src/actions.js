/**
 * NEON REGEX — Deferred Interactive Actions, Modals & AI Controller.
 * Lazy-loaded on first user interaction or deep link to keep initial entry JS tiny.
 */

import { loadLanguage, getLang, t } from './i18n/index.js';
import { FLAVORS, normalizeFlagsForFlavor } from './core/flavors.js';
import { buildExplanationTree } from './core/explainer.js';
import { executeSubstitution, evaluateUnitTest } from './core/matcher.js';
import { safeJsonParse, downloadText, downloadBlob, copyToClipboard, uid } from './core/utils.js';
import { explanationToPlainText } from './ui/render-inspector.js';

export function createActions(ctx) {
  const {
    state,
    modCache,
    getAst,
    getRedos,
    getMatchResult,
    getDeferredInstallPrompt,
    setDeferredInstallPrompt,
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
  } = ctx;

  let aiAbortController = null;
  let dbgPlayTimer = null;

  function bindModalHandlers() {
    document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    document.getElementById('dbg-slider')?.addEventListener('input', (e) => {
      stopDebuggerPlayback();
      state.debuggerStep = Number(e.target.value);
      renderModalSlot();
    });
    document.getElementById('dbg-max-steps')?.addEventListener('change', (e) => {
      state.debuggerMaxSteps = Number(e.target.value);
      openDebugger(state.debuggerInputText);
    });

    document.getElementById('bench-iterations')?.addEventListener('change', (e) => {
      state.benchIterations = Number(e.target.value);
    });
    document.getElementById('bench-compare-input')?.addEventListener('input', (e) => {
      state.benchCompare = e.target.value;
    });
    document.getElementById('bench-scaling-chk')?.addEventListener('change', (e) => {
      state.benchIncludeScaling = e.target.checked;
    });

    document.getElementById('fmt-comments-chk')?.addEventListener('change', (e) => {
      state.fmtComments = e.target.checked;
      renderModalSlot();
    });
    document.getElementById('fmt-indent-sel')?.addEventListener('change', (e) => {
      state.fmtIndent = Number(e.target.value);
      renderModalSlot();
    });

    document.getElementById('exp-pos-chk')?.addEventListener('change', (e) => {
      state.exportPositions = e.target.checked;
      renderModalSlot();
    });

    document.getElementById('set-font-size')?.addEventListener('input', (e) => {
      state.fontSize = Number(e.target.value);
      applyThemeTokens();
      const labelStrong = e.target.closest('label')?.querySelector('strong');
      if (labelStrong) labelStrong.textContent = `${state.fontSize}px`;
      const ta = document.getElementById('regex-textarea');
      if (ta) autoResizeRegex(ta);
    });
    document.getElementById('set-word-wrap')?.addEventListener('change', (e) => {
      state.wordWrap = e.target.checked;
      savePrefs();
      document.querySelectorAll('.overlay-editor').forEach((el) => el.classList.toggle('nowrap', !state.wordWrap));
      const ta = document.getElementById('regex-textarea');
      if (ta) autoResizeRegex(ta);
    });

    document.getElementById('share-import-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const txt = await file.text();
        const data = safeJsonParse(txt, null);
        if (!data || typeof data.pattern !== 'string') throw new Error('Invalid workspace JSON');
        applyWorkspaceData(data);
        closeModal();
        showToast(t('toast.imported'));
      } catch (err) {
        showToast(err.message || 'Import failed', true);
      }
    });
  }

  function applyWorkspaceData(data) {
    state.pattern = String(data.pattern || '').slice(0, 12000);
    state.flavor = FLAVORS.some((f) => f.id === data.flavor) ? data.flavor : 'javascript';
    state.flags = normalizeFlagsForFlavor(data.flags || 'gm', state.flavor);
    if (['match', 'substitution', 'extraction', 'tests'].includes(data.mode)) state.mode = data.mode;
    if (typeof data.substitution === 'string') state.substitution = data.substitution;
    if (typeof data.extractTemplate === 'string') state.extractTemplate = data.extractTemplate;
    if (Array.isArray(data.inputs) && data.inputs.length) {
      state.inputs = data.inputs.slice(0, 20).map((i, idx) => ({
        id: i.id || uid('inp'),
        name: String(i.name || `Input ${idx + 1}`).slice(0, 80),
        text: String(i.text || '').slice(0, 100000),
      }));
      state.activeInputId = state.inputs[0].id;
    }
    if (Array.isArray(data.unitTests)) {
      state.unitTests = data.unitTests.slice(0, 50).map((u, idx) => ({
        id: u.id || uid('ut'),
        title: String(u.title || `Test #${idx + 1}`).slice(0, 120),
        input: String(u.input || ''),
        target: ['regex', 'fullMatch', 'group', 'substitution'].includes(u.target) ? u.target : 'regex',
        assertion: String(u.assertion || 'matches'),
        groupRef: String(u.groupRef || '1'),
        expected: String(u.expected ?? ''),
      }));
    }
    state.view = 'editor';
    state.inspectorCollapsed = false;
    runMatchSafe(true);
    debouncedSaveWorkspace();
    renderApp();
  }

  async function handleFilesLoaded(fileList) {
    const { readUploadedFile } = await loadFilesMod();
    const files = Array.from(fileList || []).slice(0, 10);
    for (const file of files) {
      try {
        const loaded = await readUploadedFile(file);
        const id = uid('inp');
        state.inputs.push({ id, name: loaded.name.slice(0, 48), text: loaded.text });
        state.activeInputId = id;
        showToast(t('toast.loadedFile', { name: loaded.name }));
      } catch (err) {
        showToast(err?.message || `Failed to read ${file.name}`, true);
      }
    }
    runMatchSafe(false);
    debouncedSaveWorkspace();
    renderApp();
  }

  function stopDebuggerPlayback() {
    state.debuggerPlaying = false;
    if (dbgPlayTimer) {
      clearInterval(dbgPlayTimer);
      dbgPlayTimer = null;
    }
  }

  async function openDebugger(customText = null) {
    stopDebuggerPlayback();
    const [dbgMod] = await Promise.all([loadDebuggerMod(), loadToolsMod()]);
    const txt = customText !== null ? customText : getActiveInput().text;
    state.debuggerInputText = txt;
    state.debuggerResult = dbgMod.runRegexDebugger(state.pattern, state.flags, state.flavor, txt, {
      maxSteps: state.debuggerMaxSteps,
      recordEvents: true,
    });
    state.debuggerStep = 0;
    state.modal = 'debugger';
    renderModalSlot();
  }

  async function openShareModal() {
    await loadToolsMod();
    state.modal = 'share';
    state.shareUrl = 'Generating...';
    renderModalSlot();
    const { encodeWorkspaceToHash } = await loadShareMod();
    const hash = await encodeWorkspaceToHash(state);
    const base = `${window.location.origin}${window.location.pathname}`;
    state.shareUrl = `${base}${hash}`;
    const inp = document.getElementById('share-url-input');
    if (inp) inp.value = state.shareUrl;
  }

  function closeModal() {
    stopDebuggerPlayback();
    state.modal = null;
    renderModalSlot();
  }

  function switchMainView(nextView) {
    state.view = nextView;
    state.mobileTab = 'editor';
    state.drawerOpen = false;
    // Give Text Pipeline and Library generous full width on desktop automatically
    if (nextView === 'pipeline' || nextView === 'library') {
      state.inspectorCollapsed = true;
    } else {
      state.inspectorCollapsed = false;
    }
    renderApp();
  }

  // ==================== AI ASSISTANT CONTROLLER ====================
  function getAiChipPrompt(chip) {
    const lang = getLang();
    const prompts = {
      ja: {
        gen: '実用的なメールアドレス（名前付きグループ user, domain）の正規表現と、テスト文字列・ユニットテストを提案してください。',
        explain: '現在の正規表現の動作をステップごとに分かりやすく解説し、エッジケースも教えてください。',
        optimize: '現在の正規表現に ReDoS（壊滅的バックトラック）のリスクや冗長な記述がないか診断し、必要なら高速・安全な改善版を提案してください。',
        tests: '現在の正規表現に対して、正常系・異常系・境界値（空文字、記号、長文など）のユニットテストを5件提案してください。',
        fix: '添付した失敗中のユニットテストがすべて合格するように正規表現を修正してください。',
        pipeline: '現在のテキストパイプライン入力を期待出力へ変換する最適なパイプラインレイヤー構成を提案してください。',
      },
      en: {
        gen: 'Create a practical, ReDoS-safe regex for matching email addresses with named `user` and `domain` capture groups, plus sample test strings and unit tests.',
        explain: 'Explain the current regular expression step by step, including capture groups, flags, and subtle edge cases.',
        optimize: 'Audit the current regex for ReDoS (catastrophic backtracking) risks and redundancies. Provide a faster, safer pattern if improvements exist.',
        tests: 'Suggest 5 thorough unit tests for the current regex covering positive, negative, and boundary edge cases (empty input, extra chars, captures).',
        fix: 'Fix the current regex so that all attached failing unit tests pass while keeping passing tests intact.',
        pipeline: 'Build the cleanest Text Pipeline layers to transform the attached pipeline input into the expected output.',
      },
    };
    const set = prompts[lang] || prompts.en;
    return set[chip] || set.explain;
  }

  async function handleSendAi(overrideText = null) {
    if (state.aiLoading) return;
    const draft = (overrideText !== null ? overrideText : state.aiDraft).trim();
    if (!draft) return;

    state.aiDraft = '';
    state.aiMessages.push({ role: 'user', text: draft, rawText: draft });
    state.aiLoading = true;
    renderInspectorSlot();

    const { buildSystemInstruction, parseAiResponse, sendGeminiChat } = await loadAiMod();

    const attachedTests = state.aiAttach.tests
      ? state.unitTests.map((tc) => ({
          ...tc,
          ...evaluateUnitTest(tc, state.pattern, state.flags, state.flavor, state.substitution),
        }))
      : [];

    const systemInstruction = buildSystemInstruction(getLang(), {
      flavor: state.flavor,
      pattern: state.pattern,
      flags: state.flags,
      mode: state.mode,
      substitution: state.substitution,
      error: getMatchResult().ok ? null : getMatchResult().error,
      redosRisk: getRedos().risk,
      attachPattern: state.aiAttach.pattern,
      attachedInputs: state.aiAttach.inputs ? state.inputs.slice(0, 5) : [],
      attachedTests,
      attachedPipeline: state.aiAttach.pipeline
        ? {
            input: state.pipelineInput,
            layers: state.pipelineLayers,
            expectedOutput: state.pipelineExpected,
          }
        : null,
    });

    aiAbortController = new AbortController();
    try {
      const validHistory = state.aiMessages.filter((m) => m.role === 'user' || m.role === 'model');
      const selectedModel = state.customModel.trim() || state.byokModel || FREE_MODEL_ID;
      const reply = await sendGeminiChat({
        messages: validHistory,
        systemInstruction,
        userApiKey: state.userApiKey,
        selectedModel,
        signal: aiAbortController.signal,
      });
      const parsed = parseAiResponse(reply.text);
      state.aiMessages.push({
        role: 'model',
        rawText: reply.text,
        prose: parsed.prose || reply.text,
        action: parsed.action,
        model: reply.model,
        tier: reply.tier,
        usage: reply.usage,
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        state.aiMessages.push({
          role: 'error',
          text: err?.message || 'AI request failed',
          code: err?.code || null,
        });
      }
    } finally {
      state.aiLoading = false;
      aiAbortController = null;
      renderInspectorSlot();
    }
  }

  // ==================== GLOBAL DELEGATED EVENTS ====================
  async function handleDocumentClick(e) {
    const el = e.target.closest('[data-action]');

    if (state.langMenuOpen && !e.target.closest('#lang-dropdown')) {
      state.langMenuOpen = false;
      document.getElementById('lang-menu')?.classList.remove('is-open');
      document.getElementById('lang-trigger')?.setAttribute('aria-expanded', 'false');
    }
    if (state.flagsOpen && !e.target.closest('.regex-actions')) {
      state.flagsOpen = false;
      document.getElementById('flags-popover')?.classList.remove('is-open');
      document.getElementById('flags-btn')?.setAttribute('aria-expanded', 'false');
    }
    if (state.isOpen && !e.target.closest('.regex-bar-wrap')) {
      closeIntelliSense();
    }

    if (!el) {
      const expRow = e.target.closest('[data-link-node]');
      if (expRow) {
        const s = Number(expRow.dataset.start);
        const en = Number(expRow.dataset.end);
        const ta = document.getElementById('regex-textarea');
        if (ta && s >= 0 && en >= s) {
          ta.focus();
          ta.setSelectionRange(s, en);
        }
      }
      return;
    }

    const action = el.dataset.action;

    switch (action) {
      case 'go-home':
        switchMainView('editor');
        break;

      case 'toggle-sidebar':
        state.sidebarCollapsed = !state.sidebarCollapsed;
        renderApp();
        break;

      case 'toggle-drawer':
        state.drawerOpen = !state.drawerOpen;
        renderApp();
        break;

      case 'close-drawer':
        state.drawerOpen = false;
        document.getElementById('sidebar')?.classList.remove('is-drawer-open');
        document.querySelector('.drawer-backdrop')?.classList.remove('is-open');
        break;

      case 'toggle-lang-menu': {
        state.langMenuOpen = !state.langMenuOpen;
        const lm = document.getElementById('lang-menu');
        if (lm) {
          if (state.langMenuOpen && !lm.children.length) lm.innerHTML = renderLangMenuHtml();
          lm.classList.toggle('is-open', state.langMenuOpen);
        }
        document.getElementById('lang-trigger')?.setAttribute('aria-expanded', String(state.langMenuOpen));
        break;
      }

      case 'set-lang': {
        const code = el.dataset.lang;
        state.langMenuOpen = false;
        await loadLanguage(code);
        try {
          const u = new URL(window.location.href);
          u.searchParams.set('lang', code);
          window.history.replaceState(null, '', u.toString());
        } catch {}
        renderApp();
        break;
      }

      case 'toggle-theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        applyThemeTokens();
        renderApp();
        break;

      case 'set-palette':
        state.palette = el.dataset.palette;
        applyThemeTokens();
        renderModalSlot();
        break;

      case 'toggle-fullscreen':
        try {
          if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
          else await document.exitFullscreen();
        } catch {
          showToast('Press F11 for fullscreen mode');
        }
        break;

      case 'install-pwa': {
        const dip = getDeferredInstallPrompt();
        if (dip) {
          dip.prompt();
          await dip.userChoice;
          setDeferredInstallPrompt(null);
          state.canInstallPwa = false;
          renderApp();
        }
        break;
      }

      case 'switch-view':
        switchMainView(el.dataset.view);
        break;

      case 'switch-view-close':
        state.modal = null;
        switchMainView(el.dataset.view);
        break;

      case 'set-mode':
        state.view = 'editor';
        state.inspectorCollapsed = false;
        state.mode = el.dataset.mode;
        state.mobileTab = 'editor';
        state.drawerOpen = false;
        if (state.mode !== 'match') await loadEditorModesMod();
        renderApp();
        break;

      case 'open-panel':
        state.panel = el.dataset.panel;
        state.inspectorCollapsed = false;
        state.drawerOpen = false;
        if (window.innerWidth < 768) {
          state.mobileTab = state.panel === 'ai' ? 'ai' : 'inspector';
        }
        if (state.panel !== 'explanation') await loadInspectorExtraMod();
        if (state.panel === 'diagram') await loadDiagramMod();
        renderApp();
        break;

      case 'toggle-panel':
        if (state.panel === el.dataset.panel && !state.inspectorCollapsed) {
          state.inspectorCollapsed = true;
        } else {
          state.panel = el.dataset.panel;
          state.inspectorCollapsed = false;
          if (state.panel === 'diagram') await loadDiagramMod();
        }
        renderApp();
        break;

      case 'mobile-tab':
        state.mobileTab = el.dataset.tab;
        if (el.dataset.tab === 'ai') state.panel = 'ai';
        else if (el.dataset.tab === 'inspector' && state.panel === 'ai') state.panel = 'explanation';
        else if (el.dataset.tab === 'editor') state.view = 'editor';
        state.inspectorCollapsed = false;
        if (state.panel !== 'explanation') await loadInspectorExtraMod();
        if (state.panel === 'diagram') await loadDiagramMod();
        renderApp();
        break;

      case 'mobile-pipeline':
        switchMainView('pipeline');
        break;

      case 'toggle-flags': {
        state.flagsOpen = !state.flagsOpen;
        const fp = document.getElementById('flags-popover');
        if (fp) {
          if (state.flagsOpen && !fp.children.length) fp.innerHTML = renderFlagsPopoverHtml();
          fp.classList.toggle('is-open', state.flagsOpen);
        }
        document.getElementById('flags-btn')?.setAttribute('aria-expanded', String(state.flagsOpen));
        break;
      }

      case 'toggle-flag': {
        const f = el.dataset.flag;
        const next = state.flags.includes(f) ? state.flags.replace(f, '') : state.flags + f;
        state.flags = normalizeFlagsForFlavor(next, state.flavor);
        runMatchSafe(false);
        debouncedSaveWorkspace();
        state.flagsOpen = true;
        renderApp();
        break;
      }

      case 'copy-regex':
        await copyToClipboard(`/${state.pattern}/${state.flags}`);
        showToast(t('toast.copied'));
        break;

      case 'clear-regex':
        state.pattern = '';
        runMatchSafe(true);
        debouncedSaveWorkspace();
        renderApp();
        document.getElementById('regex-textarea')?.focus();
        break;

      case 'is-pick': {
        const picked = state.isItems[Number(el.dataset.idx)];
        if (picked) {
          const insertText = state.isTriggerLen > 0 ? picked.insert : picked.label.replace('...', '');
          insertIntoRegex(insertText, picked.cursorOffset || 0, 0);
        }
        break;
      }

      case 'select-input':
        state.activeInputId = el.dataset.id;
        state.activeMatchIdx = -1;
        runMatchSafe(false);
        renderApp();
        break;

      case 'add-input': {
        const id = uid('inp');
        state.inputs.push({ id, name: `Input ${state.inputs.length + 1}`, text: '' });
        state.activeInputId = id;
        runMatchSafe(false);
        debouncedSaveWorkspace();
        renderApp();
        document.getElementById('test-textarea')?.focus();
        break;
      }

      case 'delete-input': {
        if (state.inputs.length <= 1) return;
        const id = el.dataset.id;
        state.inputs = state.inputs.filter((i) => i.id !== id);
        if (state.activeInputId === id) state.activeInputId = state.inputs[0].id;
        runMatchSafe(false);
        debouncedSaveWorkspace();
        renderApp();
        break;
      }

      case 'toggle-ws':
        state.showWhitespace = !state.showWhitespace;
        savePrefs();
        renderApp();
        break;

      case 'toggle-linenums':
        state.showLineNums = !state.showLineNums;
        savePrefs();
        renderApp();
        break;

      case 'toggle-find':
        state.findOpen = !state.findOpen;
        renderApp();
        if (state.findOpen) document.getElementById('find-in-input')?.focus();
        break;

      case 'toggle-eol': {
        const inp = getActiveInput();
        if (state.eol === 'LF') {
          state.eol = 'CRLF';
          inp.text = inp.text.replace(/\r?\n/g, '\r\n');
        } else {
          state.eol = 'LF';
          inp.text = inp.text.replace(/\r\n/g, '\n');
        }
        runMatchSafe(false);
        renderApp();
        break;
      }

      case 'reset-sample':
        state.pattern = DEFAULT_PATTERN;
        state.flags = 'gm';
        state.flavor = 'javascript';
        state.substitution = '$<year>/$<month>/$<day>';
        state.inputs = DEFAULT_INPUTS.map((i) => ({ ...i }));
        state.activeInputId = 'inp_1';
        state.unitTests = DEFAULT_UNIT_TESTS.map((u) => ({ ...u }));
        state.view = 'editor';
        state.inspectorCollapsed = false;
        state.drawerOpen = false;
        runMatchSafe(true);
        debouncedSaveWorkspace();
        renderApp();
        showToast(t('toast.applied'));
        break;

      case 'set-sub-view':
        state.subView = el.dataset.value;
        renderApp();
        break;

      case 'apply-sub-to-input': {
        const inp = getActiveInput();
        if (getMatchResult().ok && !getMatchResult().empty) {
          inp.text = executeSubstitution(inp.text, getMatchResult().matches, state.substitution);
          runMatchSafe(false);
          debouncedSaveWorkspace();
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }

      case 'copy-sub-output': {
        const inp = getActiveInput();
        await copyToClipboard(executeSubstitution(inp.text, getMatchResult().matches || [], state.substitution));
        showToast(t('toast.copied'));
        break;
      }

      case 'download-sub-output': {
        const inp = getActiveInput();
        downloadText('substitution-output.txt', executeSubstitution(inp.text, getMatchResult().matches || [], state.substitution));
        break;
      }

      case 'copy-ext-output':
        await copyToClipboard(document.getElementById('ext-output-box')?.textContent || '');
        showToast(t('toast.copied'));
        break;

      case 'download-ext-output':
        downloadText('extracted-matches.txt', document.getElementById('ext-output-box')?.textContent || '');
        break;

      case 'ut-add':
        state.unitTests.push({
          id: uid('ut'),
          title: `Test #${state.unitTests.length + 1}`,
          input: '',
          target: 'regex',
          assertion: 'matches',
          groupRef: '1',
          expected: '',
        });
        debouncedSaveWorkspace();
        renderApp();
        break;

      case 'ut-dup': {
        const src = state.unitTests.find((u) => u.id === el.dataset.id);
        if (src) {
          state.unitTests.push({ ...src, id: uid('ut'), title: `${src.title} (copy)` });
          debouncedSaveWorkspace();
          renderApp();
        }
        break;
      }

      case 'ut-del':
        state.unitTests = state.unitTests.filter((u) => u.id !== el.dataset.id);
        debouncedSaveWorkspace();
        renderApp();
        break;

      case 'ut-debug': {
        const tc = state.unitTests.find((u) => u.id === el.dataset.id);
        if (tc) await openDebugger(tc.input);
        break;
      }

      case 'ut-bench': {
        const tc = state.unitTests.find((u) => u.id === el.dataset.id);
        if (tc) {
          state.modal = 'benchmark';
          await triggerBenchmark([{ id: tc.id, name: tc.title || 'Unit Test', text: tc.input }]);
        }
        break;
      }

      case 'ut-fix-ai':
        await loadInspectorExtraMod();
        state.aiAttach.pattern = true;
        state.aiAttach.tests = true;
        state.panel = 'ai';
        state.inspectorCollapsed = false;
        if (window.innerWidth < 768) state.mobileTab = 'ai';
        state.aiDraft = getAiChipPrompt('fix');
        renderApp();
        document.getElementById('ai-draft-input')?.focus();
        break;

      case 'copy-explanation': {
        const tree = buildExplanationTree(getAst(), state.flags, t);
        await copyToClipboard(explanationToPlainText(tree, t));
        showToast(t('toast.copied'));
        break;
      }

      case 'diag-zoom-in':
        state.diagramZoom = Math.min(2.4, Number((state.diagramZoom + 0.15).toFixed(2)));
        renderInspectorSlot();
        break;

      case 'diag-zoom-out':
        state.diagramZoom = Math.max(0.4, Number((state.diagramZoom - 0.15).toFixed(2)));
        renderInspectorSlot();
        break;

      case 'diag-zoom-reset':
        state.diagramZoom = 1;
        renderInspectorSlot();
        break;

      case 'diag-export-svg': {
        const { buildRailroadSvg } = await loadDiagramMod();
        const { svg } = buildRailroadSvg(getAst(), { theme: state.theme, includeBg: true });
        downloadText('neon-regex-diagram.svg', svg, 'image/svg+xml;charset=utf-8');
        break;
      }

      case 'diag-export-png': {
        try {
          const { buildRailroadSvg, svgToPngBlob } = await loadDiagramMod();
          const { svg, width, height } = buildRailroadSvg(getAst(), { theme: state.theme, includeBg: true });
          const blob = await svgToPngBlob(svg, width, height, 2);
          downloadBlob('neon-regex-diagram.png', blob);
        } catch (err) {
          showToast(err?.message || 'PNG export failed', true);
        }
        break;
      }

      case 'focus-match': {
        const idx = Number(el.dataset.idx);
        state.activeMatchIdx = idx;
        const m = getMatchResult().matches?.[idx];
        if (m) {
          if (window.innerWidth < 768) {
            state.mobileTab = 'editor';
            renderApp();
          } else {
            updateLiveEditorOutputs();
          }
          const ta = document.getElementById('test-textarea');
          if (ta) {
            ta.focus();
            ta.setSelectionRange(m.start, m.end);
          }
        }
        break;
      }

      case 'qr-cat':
        state.qrCategory = el.dataset.cat;
        renderInspectorSlot();
        break;

      case 'qr-insert':
        insertIntoRegex(el.dataset.insert || '', Number(el.dataset.offset) || 0, 0);
        break;

      case 'copy-api-json':
        await copyToClipboard(document.getElementById('api-json-pre')?.textContent || '');
        showToast(t('toast.copied'));
        break;
      case 'copy-api-curl':
        await copyToClipboard(document.getElementById('api-curl-pre')?.textContent || '');
        showToast(t('toast.copied'));
        break;
      case 'copy-api-mcp':
        await copyToClipboard(document.getElementById('api-mcp-pre')?.textContent || '');
        showToast(t('toast.copied'));
        break;

      case 'ai-chip':
        handleSendAi(getAiChipPrompt(el.dataset.chip));
        break;

      case 'ai-chip-open':
        await loadInspectorExtraMod();
        state.panel = 'ai';
        state.inspectorCollapsed = false;
        if (window.innerWidth < 768) state.mobileTab = 'ai';
        renderApp();
        handleSendAi(getAiChipPrompt(el.dataset.chip));
        break;

      case 'ai-toggle-attach':
        state.aiAttach[el.dataset.key] = !state.aiAttach[el.dataset.key];
        renderInspectorSlot();
        break;

      case 'ai-send':
        handleSendAi();
        break;

      case 'ai-stop':
        aiAbortController?.abort();
        break;

      case 'ai-clear':
        state.aiMessages = [];
        renderInspectorSlot();
        break;

      case 'ai-apply-pattern': {
        const msg = state.aiMessages[Number(el.dataset.msg)];
        const a = msg?.action;
        if (a && typeof a.pattern === 'string') {
          if (a.flavor && FLAVORS.some((f) => f.id === a.flavor)) state.flavor = a.flavor;
          state.pattern = a.pattern;
          if (typeof a.flags === 'string') state.flags = normalizeFlagsForFlavor(a.flags, state.flavor);
          if (typeof a.substitution === 'string') state.substitution = a.substitution;
          state.view = 'editor';
          runMatchSafe(false);
          debouncedSaveWorkspace();
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }

      case 'ai-apply-inputs': {
        const msg = state.aiMessages[Number(el.dataset.msg)];
        const list = msg?.action?.testStrings;
        if (Array.isArray(list) && list.length) {
          for (const item of list.slice(0, 8)) {
            const id = uid('inp');
            state.inputs.push({
              id,
              name: String(item?.name || `AI Sample ${state.inputs.length + 1}`).slice(0, 50),
              text: String(item?.text ?? item ?? ''),
            });
            state.activeInputId = id;
          }
          state.view = 'editor';
          runMatchSafe(false);
          debouncedSaveWorkspace();
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }

      case 'ai-apply-tests': {
        const msg = state.aiMessages[Number(el.dataset.msg)];
        const list = msg?.action?.unitTests;
        if (Array.isArray(list) && list.length) {
          for (const u of list.slice(0, 20)) {
            state.unitTests.push({
              id: uid('ut'),
              title: String(u?.title || 'AI Test').slice(0, 100),
              input: String(u?.input ?? ''),
              target: ['regex', 'fullMatch', 'group', 'substitution'].includes(u?.target) ? u.target : 'regex',
              assertion: String(u?.assertion || 'matches'),
              groupRef: String(u?.groupRef || '1'),
              expected: String(u?.expected ?? ''),
            });
          }
          state.view = 'editor';
          state.mode = 'tests';
          debouncedSaveWorkspace();
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }

      case 'ai-apply-pipeline': {
        const msg = state.aiMessages[Number(el.dataset.msg)];
        const list = msg?.action?.pipeline;
        if (Array.isArray(list) && list.length) {
          const pm = await loadPipelineMods();
          state.pipelineLayers = list.slice(0, 25).map((l) => pm.createPipelineLayer(l.op, l.config || {}));
          state.pipelineSelectedIdx = -1;
          state.view = 'pipeline';
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }

      case 'pipe-add': {
        const pm = await loadPipelineMods();
        const op = document.getElementById('pipe-add-op-sel')?.value || 'regex_replace';
        state.pipelineLayers.push(pm.createPipelineLayer(op));
        renderApp();
        break;
      }
      case 'pipe-toggle': {
        const idx = Number(el.dataset.idx);
        if (state.pipelineLayers[idx]) {
          state.pipelineLayers[idx].enabled = el.checked;
          renderApp();
        }
        break;
      }
      case 'pipe-select':
        state.pipelineSelectedIdx = Number(el.dataset.idx);
        renderApp();
        break;
      case 'pipe-up': {
        const i = Number(el.dataset.idx);
        if (i > 0) {
          [state.pipelineLayers[i - 1], state.pipelineLayers[i]] = [state.pipelineLayers[i], state.pipelineLayers[i - 1]];
          renderApp();
        }
        break;
      }
      case 'pipe-down': {
        const i = Number(el.dataset.idx);
        if (i < state.pipelineLayers.length - 1) {
          [state.pipelineLayers[i + 1], state.pipelineLayers[i]] = [state.pipelineLayers[i], state.pipelineLayers[i + 1]];
          renderApp();
        }
        break;
      }
      case 'pipe-del': {
        const i = Number(el.dataset.idx);
        state.pipelineLayers.splice(i, 1);
        if (state.pipelineSelectedIdx >= state.pipelineLayers.length) state.pipelineSelectedIdx = -1;
        renderApp();
        break;
      }
      case 'pipe-view':
        state.pipelineView = el.dataset.value;
        renderApp();
        break;
      case 'pipe-copy-out': {
        const pm = await loadPipelineMods();
        await copyToClipboard(pm.runTextPipeline(state.pipelineInput, state.pipelineLayers).finalOutput);
        showToast(t('toast.copied'));
        break;
      }
      case 'pipe-dl-out': {
        const pm = await loadPipelineMods();
        downloadText('pipeline-output.txt', pm.runTextPipeline(state.pipelineInput, state.pipelineLayers).finalOutput);
        break;
      }
      case 'pipe-export-js': {
        const pm = await loadPipelineMods();
        downloadText('neon-pipeline.js', pm.exportPipelineAsJs(state.pipelineLayers), 'application/javascript;charset=utf-8');
        break;
      }
      case 'pipe-export-json':
        downloadText(
          'neon-pipeline.json',
          JSON.stringify({ input: state.pipelineInput, layers: state.pipelineLayers }, null, 2),
          'application/json;charset=utf-8'
        );
        break;
      case 'pipe-ask-ai':
        await loadInspectorExtraMod();
        state.aiAttach.pipeline = true;
        state.panel = 'ai';
        state.inspectorCollapsed = false;
        if (window.innerWidth < 768) state.mobileTab = 'ai';
        state.aiDraft = getAiChipPrompt('pipeline');
        renderApp();
        document.getElementById('ai-draft-input')?.focus();
        break;

      case 'lib-tab':
        state.libTab = el.dataset.tab;
        renderApp();
        break;
      case 'lib-cat':
        state.libCategory = el.dataset.cat;
        renderApp();
        break;
      case 'lib-use': {
        const { REGEX_LIBRARY } = await loadLibraryMod();
        const item = REGEX_LIBRARY.find((r) => r.id === el.dataset.id);
        if (item) {
          state.pattern = item.pattern;
          state.flavor = item.flavor;
          state.flags = item.flags;
          state.inputs[0] = { ...state.inputs[0], text: item.sample };
          state.activeInputId = state.inputs[0].id;
          state.view = 'editor';
          state.inspectorCollapsed = false;
          state.mode = 'match';
          runMatchSafe(true);
          debouncedSaveWorkspace();
          renderApp();
          showToast(t('toast.applied'));
        }
        break;
      }
      case 'load-saved': {
        const w = state.savedWorkspaces.find((s) => s.id === el.dataset.id);
        if (w) {
          applyWorkspaceData(w);
          showToast(t('toast.applied'));
        }
        break;
      }
      case 'delete-saved':
        state.savedWorkspaces = state.savedWorkspaces.filter((s) => s.id !== el.dataset.id);
        try { localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(state.savedWorkspaces)); } catch {}
        renderApp();
        break;

      case 'open-modal': {
        const modal = el.dataset.modal;
        state.drawerOpen = false;
        if (modal === 'debugger') {
          await openDebugger();
        } else if (modal === 'share') {
          await openShareModal();
        } else if (modal === 'benchmark') {
          await loadToolsMod();
          state.modal = 'benchmark';
          state.benchResult = null;
          state.benchError = null;
          renderModalSlot();
        } else {
          await loadToolsMod();
          state.modal = modal;
          renderModalSlot();
        }
        break;
      }

      case 'close-modal':
        closeModal();
        break;

      case 'copy-el': {
        const txt = document.getElementById(el.dataset.target)?.textContent || '';
        await copyToClipboard(txt);
        showToast(t('toast.copied'));
        break;
      }

      case 'dbg-prev':
        stopDebuggerPlayback();
        state.debuggerStep = Math.max(0, state.debuggerStep - 1);
        renderModalSlot();
        break;
      case 'dbg-next':
        stopDebuggerPlayback();
        state.debuggerStep = Math.min(Math.max(0, (state.debuggerResult?.events?.length || 1) - 1), state.debuggerStep + 1);
        renderModalSlot();
        break;
      case 'dbg-goto':
        stopDebuggerPlayback();
        state.debuggerStep = Number(el.dataset.step) || 0;
        renderModalSlot();
        break;
      case 'dbg-filter':
        state.debuggerFilter = el.dataset.value;
        renderModalSlot();
        break;
      case 'dbg-jump-bt': {
        stopDebuggerPlayback();
        const evs = state.debuggerResult?.events || [];
        const next = evs.findIndex((ev, i) => i > state.debuggerStep && ev.kind === 'backtrack');
        if (next !== -1) { state.debuggerStep = next; renderModalSlot(); }
        break;
      }
      case 'dbg-jump-match': {
        stopDebuggerPlayback();
        const evs = state.debuggerResult?.events || [];
        const next = evs.findIndex((ev, i) => i > state.debuggerStep && ev.kind === 'success');
        if (next !== -1) { state.debuggerStep = next; renderModalSlot(); }
        break;
      }
      case 'dbg-play':
        if (state.debuggerPlaying) {
          stopDebuggerPlayback();
          renderModalSlot();
        } else {
          state.debuggerPlaying = true;
          renderModalSlot();
          dbgPlayTimer = setInterval(() => {
            const maxIdx = (state.debuggerResult?.events?.length || 1) - 1;
            if (state.debuggerStep >= maxIdx) stopDebuggerPlayback();
            else state.debuggerStep++;
            renderModalSlot();
          }, 120);
        }
        break;

      case 'bench-run':
        await triggerBenchmark();
        break;

      case 'conv-copy': {
        const { convertRegex } = await loadToolsMod();
        const c = convertRegex(state.pattern, state.flags, state.flavor, el.dataset.flavor);
        await copyToClipboard(`/${c.pattern}/${c.flags}`);
        showToast(t('toast.copied'));
        break;
      }
      case 'conv-apply': {
        const { convertRegex } = await loadToolsMod();
        const c = convertRegex(state.pattern, state.flags, state.flavor, el.dataset.flavor);
        state.flavor = c.flavor.id;
        state.pattern = c.pattern;
        state.flags = c.flags;
        closeModal();
        runMatchSafe(true);
        debouncedSaveWorkspace();
        renderApp();
        showToast(t('toast.applied'));
        break;
      }

      case 'fmt-mode':
        state.fmtMode = el.dataset.value;
        renderModalSlot();
        break;
      case 'fmt-copy':
        await copyToClipboard(document.getElementById('fmt-preview-pre')?.textContent || '');
        showToast(t('toast.copied'));
        break;
      case 'fmt-apply': {
        const { formatRegexPattern, minifyRegexPattern } = await loadToolsMod();
        if (state.fmtMode === 'pretty') {
          const res = formatRegexPattern(state.pattern, state.flags, state.flavor, {
            addComments: state.fmtComments,
            indentSize: state.fmtIndent,
          });
          if (!res.supportsFreeSpacing) {
            state.flavor = 'pcre2';
            state.flags = normalizeFlagsForFlavor(`${state.flags}x`, 'pcre2');
          } else {
            state.flags = res.suggestedFlags;
          }
          state.pattern = res.formatted;
        } else {
          const res = minifyRegexPattern(state.pattern, state.flags, state.flavor);
          state.pattern = res.minified;
          state.flags = res.suggestedFlags;
        }
        closeModal();
        runMatchSafe(true);
        debouncedSaveWorkspace();
        renderApp();
        showToast(t('toast.applied'));
        break;
      }

      case 'cg-lang':
        state.codegenLang = el.dataset.lang;
        renderModalSlot();
        break;
      case 'exp-fmt':
        state.exportFormat = el.dataset.fmt;
        renderModalSlot();
        break;
      case 'exp-download': {
        const { exportMatches } = await loadToolsMod();
        const out = exportMatches(getMatchResult().matches, state.exportFormat, {
          includePositions: state.exportPositions,
        });
        downloadText(`neon-regex-matches.${out.ext}`, out.content, out.mime);
        break;
      }
      case 'ut-fw':
        state.utCodeFramework = el.dataset.fw;
        renderModalSlot();
        break;
      case 'ut-code-dl':
        downloadText(`regex.${el.dataset.ext}`, document.getElementById('ut-code-pre')?.textContent || '');
        break;
      case 'ut-res-fmt':
        state.utResultFormat = el.dataset.fmt;
        renderModalSlot();
        break;
      case 'ut-res-dl': {
        const { exportUnitTestResults } = await loadToolsMod();
        const results = state.unitTests.map((tc) =>
          evaluateUnitTest(tc, state.pattern, state.flags, state.flavor, state.substitution)
        );
        const out = exportUnitTestResults(
          state.unitTests,
          results,
          { pattern: state.pattern, flags: state.flags, flavor: state.flavor },
          state.utResultFormat
        );
        downloadText(`regex-unit-tests.${out.ext}`, out.content, out.mime);
        break;
      }

      case 'share-copy-url':
        if (state.shareUrl && state.shareUrl.startsWith('http')) {
          await copyToClipboard(state.shareUrl);
          showToast(t('toast.copied'));
        }
        break;
      case 'share-save-local': {
        const name = (document.getElementById('share-name-input')?.value || '').trim() || `Pattern ${state.savedWorkspaces.length + 1}`;
        state.savedWorkspaces.unshift({
          id: uid('ws'),
          name: name.slice(0, 80),
          savedAt: Date.now(),
          pattern: state.pattern,
          flags: state.flags,
          flavor: state.flavor,
          mode: state.mode,
          substitution: state.substitution,
          extractTemplate: state.extractTemplate,
          inputs: state.inputs.slice(0, 10),
          unitTests: state.unitTests.slice(0, 50),
        });
        state.savedWorkspaces = state.savedWorkspaces.slice(0, 40);
        try { localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(state.savedWorkspaces)); } catch {}
        showToast(t('toast.saved'));
        closeModal();
        break;
      }
      case 'share-export-json':
        downloadText(
          'neon-regex-workspace.json',
          JSON.stringify(
            {
              version: 1,
              pattern: state.pattern,
              flags: state.flags,
              flavor: state.flavor,
              mode: state.mode,
              substitution: state.substitution,
              extractTemplate: state.extractTemplate,
              inputs: state.inputs,
              unitTests: state.unitTests,
            },
            null,
            2
          ),
          'application/json;charset=utf-8'
        );
        break;

      case 'settings-save': {
        const key = (document.getElementById('set-api-key')?.value || '').trim();
        const scope = document.getElementById('set-key-scope')?.value === 'local' ? 'local' : 'session';
        const byokModel = document.getElementById('set-byok-model')?.value || FREE_MODEL_ID;
        const customModel = (document.getElementById('set-custom-model')?.value || '').trim();
        state.userApiKey = key;
        state.apiKeyScope = scope;
        state.byokModel = byokModel;
        state.customModel = customModel;
        try {
          sessionStorage.removeItem(STORAGE_APIKEY_KEY);
          localStorage.removeItem(STORAGE_APIKEY_KEY);
          if (key) {
            (scope === 'local' ? localStorage : sessionStorage).setItem(STORAGE_APIKEY_KEY, key);
          }
        } catch {}
        savePrefs();
        closeModal();
        renderApp();
        showToast(t('toast.saved'));
        break;
      }
      case 'settings-clear-key':
        state.userApiKey = '';
        try {
          sessionStorage.removeItem(STORAGE_APIKEY_KEY);
          localStorage.removeItem(STORAGE_APIKEY_KEY);
        } catch {}
        renderModalSlot();
        renderInspectorSlot();
        showToast(t('toast.keyCleared'));
        break;
    }
  }

  return {
    bindModalHandlers,
    applyWorkspaceData,
    handleFilesLoaded,
    stopDebuggerPlayback,
    openDebugger,
    openShareModal,
    closeModal,
    switchMainView,
    handleSendAi,
    handleDocumentClick,
  };
}
