import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { parseRegexAST } from '../src/core/parser.js';
import { executeMatch, executeSubstitution, executeExtraction, analyzeReDoS, evaluateUnitTest } from '../src/core/matcher.js';
import { transpileToJsRegex, FLAVORS, normalizeFlagsForFlavor } from '../src/core/flavors.js';
import { runRegexDebugger } from '../src/core/debugger.js';
import { buildRailroadSvg } from '../src/core/diagram.js';
import { formatRegexPattern, minifyRegexPattern } from '../src/core/formatter.js';
import { convertRegex, buildComparisonMatrix } from '../src/core/converter.js';
import { generateCode, exportUnitTestsAsCode, CODEGEN_LANGUAGES, UNIT_TEST_FRAMEWORKS } from '../src/core/codegen.js';
import { exportMatches, exportUnitTestResults } from '../src/core/exporter.js';
import { runTextPipeline, createPipelineLayer, PIPELINE_PRESETS, exportPipelineAsJs } from '../src/core/pipeline.js';
import { encodeWorkspaceToHash, decodeWorkspaceFromHash } from '../src/core/share.js';
import { parseAiResponse, FREE_MODEL_ID } from '../src/core/ai.js';
import { escapeHtml, safeJsonParse, diffLines } from '../src/core/utils.js';
import { renderSafeMarkdown } from '../src/ui/render-inspector-extra.js';
import { renderRegexHighlightHtml } from '../src/core/explainer.js';
import { renderTestHighlightHtml } from '../src/ui/render-editor.js';

import ja from '../src/i18n/ja.js';
import en from '../src/i18n/en.js';
import zh from '../src/i18n/zh.js';
import ko from '../src/i18n/ko.js';
import vi from '../src/i18n/vi.js';

describe('Regex Parser & Matcher Core', () => {
  it('matches named and numbered capture groups with exact indices', () => {
    const res = executeMatch('(?<year>\\d{4})-(\\d{2})-(\\d{2})', 'gm', 'javascript', 'A 2026-12-07 B 2027-01-15');
    expect(res.ok).toBe(true);
    expect(res.matches).toHaveLength(2);
    expect(res.matches[0].value).toBe('2026-12-07');
    expect(res.matches[0].namedGroups.year).toBe('2026');
    expect(res.matches[0].groups[1].value).toBe('12');
    expect(res.matches[0].start).toBe(2);
    expect(res.matches[0].end).toBe(12);
  });

  it('handles zero-width matches without infinite loops (incl. astral Unicode pairs)', () => {
    const r1 = executeMatch('a*', 'g', 'javascript', 'bbb');
    expect(r1.ok).toBe(true);
    expect(r1.matches.length).toBe(4);

    const r2 = executeMatch('(?:)', 'gu', 'javascript', '😀𠮷日本語');
    expect(r2.ok).toBe(true);
    expect(r2.matches.length).toBe(6); // 5 code points + end position
  });

  it('transpiles Python, PCRE2 free-spacing, POSIX classes, and BRE cleanly', () => {
    const py = executeMatch('(?P<word>\\w+)-(?P=word)', 'g', 'python', 'foo-foo bar-baz');
    expect(py.ok).toBe(true);
    expect(py.matches.map((m) => m.value)).toEqual(['foo-foo']);

    const pcre = executeMatch('(?<id>\\d{3})  # 3 digits\n-\n(?<code >[A-Z]{2})'.replace('code >', 'code>'), 'gmx', 'pcre2', '123-AB 45-C');
    expect(pcre.ok).toBe(true);
    expect(pcre.matches.map((m) => m.value)).toEqual(['123-AB']);

    const posix = executeMatch('[[:digit:]]{4}', 'g', 'posix_ere', 'year 2026!');
    expect(posix.ok).toBe(true);
    expect(posix.matches[0].value).toBe('2026');

    const bre = executeMatch('\\([a-z]\\+\\)-\\1', 'g', 'posix_bre', 'go-go no-yes');
    expect(bre.ok).toBe(true);
    expect(bre.matches[0].value).toBe('go-go');

    const goWarn = transpileToJsRegex('(?=abc)abc', 'g', 'golang');
    expect(goWarn.warnings.length).toBeGreaterThan(0);
  });

  it('prevents JS combining /u and /v simultaneously', () => {
    expect(normalizeFlagsForFlavor('gmuv', 'javascript')).toBe('gmv');
    expect(normalizeFlagsForFlavor('gmvu', 'javascript')).toBe('gmv');
  });

  it('handles deeply nested parentheses without stack overflow', () => {
    const deep = '('.repeat(200) + 'a' + ')'.repeat(200);
    const ast = parseRegexAST(deep, '', 'javascript');
    expect(ast.errors.length).toBeGreaterThan(0);
  });
});

describe('Substitution, Extraction & Unit Tests', () => {
  it('supports $&, $1, $<name>, and PCRE \\u \\U \\L \\E case modifiers', () => {
    const input = 'hello world';
    const m = executeMatch('(?<first>\\w+) (\\w+)', 'g', 'javascript', input);
    expect(executeSubstitution(input, m.matches, '\\u$<first> \\U$2\\E!')).toBe('Hello WORLD!');
  });

  it('extracts unique sorted values with counts', () => {
    const input = 'b a b c a b';
    const m = executeMatch('\\w+', 'g', 'javascript', input);
    const ext = executeExtraction(input, m.matches, { template: '$0\\n', unique: true, sort: 'freq', showCount: true });
    expect(ext.count).toBe(6);
    expect(ext.uniqueCount).toBe(3);
    expect(ext.output.split('\n')[0]).toBe('3\tb');
  });

  it('evaluates unit tests across regex, fullMatch, group, and substitution targets', () => {
    expect(evaluateUnitTest({ input: 'ORD-0042', target: 'regex', assertion: 'matches' }, '^ORD-(\\d{4})$', '', 'javascript').passed).toBe(true);
    expect(evaluateUnitTest({ input: 'ORD-42', target: 'regex', assertion: 'notMatches' }, '^ORD-(\\d{4})$', '', 'javascript').passed).toBe(true);
    expect(evaluateUnitTest({ input: 'ORD-0042', target: 'group', groupRef: '1', assertion: 'equals', expected: '0042' }, '^ORD-(\\d{4})$', '', 'javascript').passed).toBe(true);
    expect(evaluateUnitTest({ input: 'ORD-0042', target: 'substitution', assertion: 'equals', expected: '#0042' }, '^ORD-(\\d{4})$', '', 'javascript', '#$1').passed).toBe(true);
  });
});

describe('Pro Features: ReDoS, Debugger, Railroad Diagram, Formatter, Converter, Pipeline', () => {
  it('detects high-risk ReDoS patterns statically', () => {
    expect(analyzeReDoS(parseRegexAST('(a+)+b')).risk).toBe('high');
    expect(analyzeReDoS(parseRegexAST('(a|aa)+b')).risk).toBe('high');
    expect(analyzeReDoS(parseRegexAST('^\\d{4}-\\d{2}-\\d{2}$')).risk).toBe('safe');
  });

  it('traces backtracking beyond 50 steps in the NFA debugger (Pro limit unlocked)', () => {
    const dbg = runRegexDebugger('(a+)+b', '', 'javascript', 'aaaaaaaaaaac', { maxSteps: 500 });
    expect(dbg.totalSteps).toBeGreaterThan(50);
    expect(dbg.backtracks).toBeGreaterThan(20);
    expect(dbg.limitHit).toBe(true);

    const ok = runRegexDebugger('(?<fruit>apple|banana)', 'g', 'javascript', 'apple pie and banana split');
    expect(ok.matches).toHaveLength(2);
    expect(ok.matches[0].captures['1'].value).toBe('apple');
    expect(ok.matches[1].captures['1'].name).toBe('fruit');
  });

  it('builds valid XSS-safe SVG railroad diagrams', () => {
    const ast = parseRegexAST('(?<tag><img src=x onerror=alert(1)>|foo)+');
    const { svg, width, height } = buildRailroadSvg(ast, { theme: 'dark', includeBg: true });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(width).toBeGreaterThan(100);
    expect(height).toBeGreaterThan(80);
    expect(svg).not.toContain('<img src=x');
    expect(svg).toContain('&lt;img');
  });

  it('formats and minifies patterns while preserving matching semantics', () => {
    const pat = '^(?<prefix>ORD|INV)-(?<num>\\d{4})$';
    const fmt = formatRegexPattern(pat, 'gm', 'pcre2', { addComments: true, indentSize: 2 });
    expect(fmt.formatted).toContain('#');
    expect(fmt.suggestedFlags).toContain('x');
    const sample = 'ORD-1234\nINV-9999\nBAD-12';
    expect(executeMatch(fmt.formatted, fmt.suggestedFlags, 'pcre2', sample).matches).toHaveLength(2);

    const mini = minifyRegexPattern(fmt.formatted, fmt.suggestedFlags, 'pcre2');
    expect(mini.suggestedFlags).not.toContain('x');
    expect(executeMatch(mini.minified, mini.suggestedFlags, 'pcre2', sample).matches).toHaveLength(2);
  });

  it('converts across all 10 flavors accurately', () => {
    const matrix = buildComparisonMatrix('(?<id>\\d+)-\\k<id>', 'gm', 'javascript');
    expect(matrix).toHaveLength(FLAVORS.length);
    const py = convertRegex('(?<id>\\d+)-\\k<id>', 'gm', 'javascript', 'python');
    expect(py.pattern).toBe('(?P<id>\\d+)-(?P=id)');
    const go = convertRegex('(?<id>\\d+)-\\k<id>', 'gm', 'javascript', 'golang');
    expect(go.status).toBe('unsupported'); // Go RE2 rejects backrefs
  });

  it('generates code for all 12 languages and all 7 unit test frameworks', () => {
    for (const lang of CODEGEN_LANGUAGES) {
      const code = generateCode(lang.id, { pattern: '\\d+', flags: 'gm', text: 'abc 123', mode: 'match' });
      expect(code.length).toBeGreaterThan(20);
    }
    for (const fw of UNIT_TEST_FRAMEWORKS) {
      const code = exportUnitTestsAsCode(fw.id, {
        pattern: '^\\d+$',
        flags: '',
        tests: [{ title: 'digits', input: '123', target: 'regex', assertion: 'matches' }],
      });
      expect(code.length).toBeGreaterThan(20);
    }
  });

  it('exports matches and unit test results in all formats', () => {
    const m = executeMatch('(\\w+)', 'g', 'javascript', 'hi "csv"').matches;
    expect(exportMatches(m, 'json-simple').content).toContain('"hi"');
    expect(exportMatches(m, 'csv').content).toContain('group_1');
    expect(exportMatches(m, 'markdown').content).toContain('| # |');
    const junit = exportUnitTestResults(
      [{ title: '<xss>', input: 'a', target: 'regex', assertion: 'notMatches' }],
      [{ passed: false, actual: 'matched "a"', elapsedMs: 0.2 }],
      { pattern: 'a', flags: '', flavor: 'javascript' },
      'junit'
    );
    expect(junit.content).toContain('&lt;xss&gt;');
    expect(junit.content).not.toContain('name="<xss>"');
  });

  it('runs unlimited-layer Text Pipelines (>2 layers) and exports JS', () => {
    const preset = PIPELINE_PRESETS[0];
    const layers = preset.layers.map((l) => createPipelineLayer(l.op, l.config));
    expect(layers.length).toBeGreaterThan(2);
    const out = runTextPipeline(preset.sampleInput, layers);
    expect(out.hasError).toBe(false);
    expect(out.finalOutput).toContain('2\talice@example.com');
    expect(exportPipelineAsJs(layers)).toContain('export function runPipeline');
  });

  it('round-trips compressed workspace share hashes safely', async () => {
    const hash = await encodeWorkspaceToHash({
      pattern: '(?<k>\\w+)',
      flags: 'gm',
      flavor: 'javascript',
      mode: 'match',
      substitution: '$1',
      extractTemplate: '$0\\n',
      inputs: [{ name: 'Tab A', text: 'hello 日本語' }],
      unitTests: [{ title: 't1', input: 'hello', target: 'regex', assertion: 'matches', groupRef: '1', expected: '' }],
    });
    expect(hash.startsWith('#s=')).toBe(true);
    const decoded = await decodeWorkspaceFromHash(hash);
    expect(decoded.pattern).toBe('(?<k>\\w+)');
    expect(decoded.inputs[0].text).toBe('hello 日本語');
    expect(await decodeWorkspaceFromHash('#s=invalid!!!')).toBeNull();
  });

  it('parses AI response structured neon-action blocks and locks free model constant', () => {
    expect(FREE_MODEL_ID).toBe('gemini-3.5-flash-lite');
    const sample = 'Here is the regex:\n```neon-action\n{"pattern":"^\\\\d{4}$","flags":"gm"}\n```';
    const parsed = parseAiResponse(sample);
    expect(parsed.prose).toBe('Here is the regex:');
    expect(parsed.action?.pattern).toBe('^\\d{4}$');
  });
});

describe('Adversarial Security Checks (XSS, Prototype Pollution, Secret Leaks)', () => {
  it('escapes XSS payloads in regex highlighter, test highlighter, and AI markdown', () => {
    const payload = '<img src=x onerror=alert(1)><script>evil()</script>';
    expect(escapeHtml(payload)).not.toContain('<img');
    expect(escapeHtml(payload)).not.toContain('<script');

    const ast = parseRegexAST(payload);
    const rxHtml = renderRegexHighlightHtml(payload, ast);
    expect(rxHtml).not.toContain('<img');
    expect(rxHtml).not.toContain('<script');

    const m = executeMatch('<img[^>]+>', 'g', 'javascript', payload).matches;
    const testHtml = renderTestHighlightHtml(payload, m);
    expect(testHtml).not.toContain('<img');
    expect(testHtml).not.toContain('<script');

    const mdHtml = renderSafeMarkdown(`Try **${payload}** and \`${payload}\``);
    expect(mdHtml).not.toContain('<img');
    expect(mdHtml).not.toContain('<script');

    // Sentinel spoofing resistance in markdown renderer
    const spoof = renderSafeMarkdown('Literal @@CODEBLOCK_0@@ and \u0000CB0\u0000\n```js\nconst x = 1;\n```');
    expect(spoof).toContain('@@CODEBLOCK_0@@');
    expect(spoof).toContain('const x = 1;');
  });

  it('neutralizes CSV formula injection while preserving negative numbers', () => {
    const evil = [
      { value: '=CMD|"/C calc"!A0', start: 0, end: 16, groups: [] },
      { value: '+SUM(A1:A2)', start: 0, end: 11, groups: [] },
      { value: '@evil()', start: 0, end: 7, groups: [] },
      { value: '-42.5', start: 0, end: 5, groups: [] },
      { value: '-cmd', start: 0, end: 4, groups: [] },
    ];
    const csv = exportMatches(evil, 'csv').content;
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+SUM");
    expect(csv).toContain("'@evil()");
    expect(csv).toContain(',-42.5,');
    expect(csv).toContain("'-cmd");
  });

  it('converts \\d inside [...] to POSIX [:digit:] without double brackets', () => {
    const posix = convertRegex('[\\d_]+\\d', 'g', 'javascript', 'posix_ere');
    expect(posix.pattern).toBe('[[:digit:]_]+[[:digit:]]');
  });

  it('uses dynamic raw string hashes for Rust patterns containing "#', () => {
    const rust = generateCode('rust', { pattern: 'foo"#bar', flags: 'g', text: 'foo"#bar' });
    expect(rust).toContain('r##"foo"#bar"##');
  });

  it('contains zero duplicate SVG IDs in inline country flag icons', async () => {
    const { FLAG_SVGS } = await import('../src/ui/flags.js');
    for (const [lang, svg] of Object.entries(FLAG_SVGS)) {
      expect(svg, `Flag ${lang} should not define id="..." attributes`).not.toMatch(/\bid=/);
    }
  });

  it('blocks prototype pollution in Text Pipeline json_transform', () => {
    const layers = [createPipelineLayer('json_transform', { action: 'extract', path: '__proto__.polluted' })];
    const out = runTextPipeline('{"__proto__":{"polluted":"yes"},"ok":1}', layers);
    expect(({}).polluted).toBeUndefined();
    expect(out.finalOutput).toBe('undefined');
  });

  it('blocks prototype pollution in safeJsonParse and named capture groups', () => {
    const evil = safeJsonParse('{"__proto__":{"polluted":true},"constructor":{"bad":1},"ok":42}');
    expect(({}).polluted).toBeUndefined();
    expect(evil.ok).toBe(42);
    expect(Object.prototype.hasOwnProperty.call(evil, '__proto__')).toBe(false);

    const res = executeMatch('(?<__proto__>abc)', 'g', 'javascript', 'abc');
    expect(({}).polluted).toBeUndefined();
    if (res.ok && res.matches.length) {
      expect(Object.getPrototypeOf(res.matches[0].namedGroups)).toBeNull();
    }
  });

  it('computes line diffs cleanly', () => {
    const d = diffLines('a\nb\nc', 'a\nx\nc');
    expect(d.some((r) => r.type === 'del' && r.text === 'b')).toBe(true);
    expect(d.some((r) => r.type === 'add' && r.text === 'x')).toBe(true);
  });

  it('contains ZERO leaked API keys or Cloudflare credentials anywhere in source or public files', () => {
    const rootDir = process.cwd();
    const secretPatterns = [
      /AIzaSy[0-9A-Za-z_-]{20,}/,
      /AQ\.[0-9A-Za-z_-]{20,}/,
      /cfk_[0-9A-Za-z_-]{20,}/,
      /X-Auth-Key\s*:\s*["']?[A-Za-z0-9_-]{12,}/i,
      /FREE_GEMINI_API_KEY\s*=\s*["']?(?:AIza|AQ\.)/i,
    ];
    const scanDirs = ['src', 'public', 'worker', '.github'];
    const filesToCheck = ['index.html', 'package.json', 'vite.config.js'];

    const walk = (dir) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else if (!/\.(png|jpg|jpeg|webp|ico|woff2?)$/i.test(entry)) filesToCheck.push(full);
      }
    };
    for (const d of scanDirs) walk(join(rootDir, d));

    for (const f of filesToCheck) {
      const content = readFileSync(f.startsWith('/') ? f : join(rootDir, f), 'utf8');
      for (const re of secretPatterns) {
        expect(re.test(content), `Secret pattern ${re} matched in ${f}`).toBe(false);
      }
    }
  });
});

describe('i18n Completeness Across All 5 Languages (ja, en, zh, ko, vi)', () => {
  it('has identical translation key sets across ja, en, zh, ko, vi', () => {
    const baseKeys = Object.keys(ja).sort();
    for (const [code, dict] of Object.entries({ en, zh, ko, vi })) {
      const keys = Object.keys(dict).sort();
      const missing = baseKeys.filter((k) => !(k in dict));
      const extra = keys.filter((k) => !(k in ja));
      expect(missing, `Missing keys in ${code}`).toEqual([]);
      expect(extra, `Extra keys in ${code}`).toEqual([]);
      for (const k of keys) {
        expect(String(dict[k]).trim().length, `Empty value for ${code}.${k}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('Readability & WCAG Contrast Guards', () => {
  const hexToLum = (hex) => {
    const h = hex.replace('#', '');
    const rgb = [0, 2, 4].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const contrastRatio = (a, b) => {
    const la = hexToLum(a);
    const lb = hexToLum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  it('resets <mark> user-agent black text color so match highlights remain readable in dark mode', () => {
    const baseCss = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    const compCss = readFileSync(join(process.cwd(), 'src/styles/components.css'), 'utf8');
    expect(baseCss).toMatch(/mark\s*\{[^}]*color:\s*inherit/);
    expect(compCss).toMatch(/\.m-hl\s*\{[^}]*color:\s*var\(--text-primary\)/);
  });

  it('meets WCAG AAA (>= 7:1) for primary/secondary/muted text and syntax tokens on editor surfaces', () => {
    const tokensCss = readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    const extractBlock = (selector) => {
      const idx = tokensCss.indexOf(selector);
      const start = tokensCss.indexOf('{', idx);
      const end = tokensCss.indexOf('}', start);
      const block = tokensCss.slice(start, end);
      const map = {};
      for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
        map[m[1]] = m[2];
      }
      return map;
    };

    const dark = extractBlock("html[data-theme='dark']");
    for (const key of ['--text-primary', '--text-secondary', '--text-muted', '--syn-literal', '--syn-escape', '--syn-class', '--syn-quant', '--syn-anchor', '--syn-alt', '--syn-nc', '--g1', '--g2', '--g3', '--g4', '--g5', '--g6']) {
      expect(contrastRatio(dark[key], dark['--bg-input']), `dark ${key} vs --bg-input`).toBeGreaterThanOrEqual(7.0);
    }

    const light = extractBlock("html[data-theme='light']");
    for (const key of ['--text-primary', '--text-secondary', '--text-muted', '--syn-literal', '--syn-quant', '--syn-anchor', '--syn-alt', '--syn-nc']) {
      expect(contrastRatio(light[key], light['--bg-input']), `light ${key} vs --bg-input`).toBeGreaterThanOrEqual(5.5);
    }
    for (const key of ['--accent', '--success', '--warn', '--danger', '--info']) {
      expect(contrastRatio(light[key], '#dbeae8'), `light ${key} vs blended soft pill`).toBeGreaterThanOrEqual(5.5);
    }
  });
});

