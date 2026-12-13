# NEON REGEX

Free, offline-first, fullscreen PWA regular expression workbench unlocking every **Regex101 Pro** capability — zero login, zero paywall, zero ads.

**Live App:** https://github30.github.io/neon-regex/

## Features

- **10 Regex Flavors**: JavaScript (ECMAScript), PCRE2 (PHP >= 7.3), Python, Golang (RE2), Java, .NET (C#), Rust, POSIX ERE, POSIX BRE, PCRE (Legacy)
- **Workbench Modes**: Live Match highlighting & capture groups, Substitution (with diff view & PCRE case modifiers `\u \l \U \L \E`), Extraction (unique/sort/count), and Unit Tests (with 7-framework code export & JSON/CSV/JUnit XML/Markdown result export)
- **Interactive SVG Railroad Diagrams**: AST-based railroad visualization linked to pattern nodes, zoom controls, fullscreen view, SVG and 2× PNG export
- **Extended Step-by-Step Regex Debugger**: Up to 10,000 backtracking NFA steps with capture register snapshots, playback controls, event filtering, and pattern/input hotspot heatmaps
- **Benchmark Regex & ReDoS Analyzer**: Isolated Web Worker latency benchmarking (p50/p95/p99, ops/sec, throughput), A/B pattern comparison, 1×–8× scaling chart, and AST static ReDoS detection
- **Format Regex & 10-Flavor Converter**: Free-spacing AST pretty-printer with auto `#` comments, safe minifier with match-count verification, and 10-engine compatibility matrix
- **Unlimited Text Pipeline**: Unlimited chained transformation layers (13 built-in operations), presets, per-layer diff/output inspection, JS script export, and AI pipeline assistant
- **Unlimited Test Tabs & Multi-File Drop**: Drag-and-drop `.txt`, `.json`, `.csv`, `.log`, `.gz`, `.docx`, `.xlsx`, `.pptx`, `.odt`, and `.pdf` files locally in the browser
- **Code Generator & Match Exporter**: 12 programming languages + 6 match export formats (JSON, CSV, TSV, Plain Text, Markdown, HTML)
- **Dual-Mode Gemini AI Assistant**:
  - **Free Mode**: Powered by `gemini-3.5-flash-lite` via an origin-restricted Cloudflare Worker proxy (no client-side secrets)
  - **BYOK Mode**: Bring your own `GEMINI_API_KEY` (obtainable for free at https://aistudio.google.com/apikey; stored locally in `sessionStorage` or `localStorage`, sent directly from your browser to Google Gemini API) with selectable Gemini 2.5 / 3.x / 4 models
- **5-Language UI**: Japanese (`ja`), English (`en`), Simplified Chinese (`zh`), Korean (`ko`), Vietnamese (`vi`) with crisp inline SVG country flags
- **Themes & Accessibility**: Light/Dark modes + 4 WCAG-checked color palettes, responsive Mobile/Tablet/Desktop layouts, Lighthouse 100 across Performance, Accessibility, Best Practices, and SEO
- **Fullscreen PWA + SEO/AIO/AEO/GEO/LLMO**: Offline-first Service Worker, `manifest.webmanifest` (`display: "fullscreen"`), OGP, JSON-LD structured data, `sitemap.xml`, `robots.txt`, `llms.txt`, and `llms-full.txt`

## Local Development

```bash
npm ci
npm run dev      # Start Vite dev server on http://localhost:5173
npm test         # Run Vitest unit & security test suite
npm run build    # Build production bundle to dist/
```

## Architecture

- `src/core/` — Pure client-side regex AST parser, explainer, multi-flavor transpiler, Web Worker matcher/benchmarker, NFA debugger, SVG railroad diagram engine, formatter, converter, code generator, exporter, text pipeline, file parser, URL share codec, and Gemini client
- `src/i18n/` — Lazy-loaded dictionaries for `ja`, `en`, `zh`, `ko`, `vi`
- `src/ui/` & `src/styles/` — Zero-framework Vanilla JS & CSS UI split into critical above-the-fold and deferred chunks
- `worker/` — Cloudflare Worker proxy for free `gemini-3.5-flash-lite` inference and `/api/explain` JSON endpoint (API key stored exclusively as an encrypted Cloudflare Worker secret)
