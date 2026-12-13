/**
 * Below-the-fold Semantic Guide, Comparison Table & FAQ (SEO / AIO / AEO / GEO / LLMO).
 * Localized in all 5 languages (ja, en, zh, ko, vi).
 */

import '../styles/extra.css';
import { escapeHtml } from '../core/utils.js';

const COMPARE_ROWS = [
  ['Regex Railroad Diagram (SVG / PNG)', '—', '€4.99/mo', '✓ Free'],
  ['Regex Debugger Trace', '50 events', 'Extended', '✓ 10,000 steps + Heatmap'],
  ['Benchmark Regex & Scaling Curve', '—', '€4.99/mo', '✓ Free + A/B Compare'],
  ['Format Regex (Free-spacing /x)', '—', '€4.99/mo', '✓ Free + Auto Comments'],
  ['Regex Converter (All 10 Flavors)', 'JS only', 'All flavors', '✓ All 10 + Matrix'],
  ['Multiple Test String Tabs', 'Max 2', 'Unlimited', '✓ Unlimited'],
  ['Text Pipeline Layers', 'Max 2', 'Unlimited', '✓ Unlimited (13 ops)'],
  ['Unit Test Code & Result Exports', '—', '€4.99/mo', '✓ 7 langs + JUnit/CSV/JSON'],
  ['Office / PDF / Gzip Multi-file', '—', '€4.99/mo', '✓ Free (Client-side)'],
  ['AI Assistant', '—', '€4.99/mo', '✓ Gemini 3.5 Flash Lite + BYOK'],
  ['Regex Explanation JSON API / MCP', '—', 'Account req.', '✓ Public API + Free'],
  ['Color Schemes & Dark/Light Mode', '2 palettes', 'All themes', '✓ 4 AAA Palettes × 2 Modes'],
  ['Offline Fullscreen PWA', '—', '—', '✓ Installable PWA'],
  ['Ads / Account Required', 'Ads', 'Login req.', '✓ Ad-free · No login'],
];

export function renderDocsSection(t) {
  return `
    <section id="guide" class="docs-section" aria-labelledby="docs-heading">
      <div class="docs-inner">
        <div>
          <p class="docs-kicker">${escapeHtml(t('docs.kicker'))}</p>
          <h2 id="docs-heading" class="docs-h2">${escapeHtml(t('docs.h2'))}</h2>
          <p class="docs-lead">${escapeHtml(t('docs.lead'))}</p>
        </div>

        <div>
          <h3 class="docs-h3">${escapeHtml(t('docs.compareTitle'))}</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('docs.colFeature'))}</th>
                  <th>${escapeHtml(t('docs.colFree'))}</th>
                  <th>${escapeHtml(t('docs.colPro'))}</th>
                  <th>${escapeHtml(t('docs.colNeon'))}</th>
                </tr>
              </thead>
              <tbody>
                ${COMPARE_ROWS.map(
                  ([feat, free, pro, neon]) => `<tr>
                    <td style="font-weight:600;color:var(--text-primary);">${escapeHtml(feat)}</td>
                    <td style="color:var(--text-muted);">${escapeHtml(free)}</td>
                    <td style="color:var(--text-muted);">${escapeHtml(pro)}</td>
                    <td style="color:var(--success);font-weight:700;">${escapeHtml(neon)}</td>
                  </tr>`
                ).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h3 class="docs-h3">${escapeHtml(t('docs.howTitle'))}</h3>
          <div class="steps-grid">
            <article class="step-card">
              <h4>${escapeHtml(t('docs.step1Title'))}</h4>
              <p>${escapeHtml(t('docs.step1Body'))}</p>
            </article>
            <article class="step-card">
              <h4>${escapeHtml(t('docs.step2Title'))}</h4>
              <p>${escapeHtml(t('docs.step2Body'))}</p>
            </article>
            <article class="step-card">
              <h4>${escapeHtml(t('docs.step3Title'))}</h4>
              <p>${escapeHtml(t('docs.step3Body'))}</p>
            </article>
          </div>
        </div>

        <div>
          <h3 class="docs-h3">${escapeHtml(t('docs.faqTitle'))}</h3>
          <div class="faq-list">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) => `<details class="faq-item"${n === 1 ? ' open' : ''}>
                  <summary>${escapeHtml(t(`docs.faq${n}Q`))}</summary>
                  <p>${escapeHtml(t(`docs.faq${n}A`))}</p>
                </details>`
              )
              .join('')}
          </div>
        </div>

        <footer class="site-footer" role="contentinfo">
          <span>${escapeHtml(t('docs.footerNote'))}</span>
          <nav class="footer-links" aria-label="Documentation links">
            <a href="llms.txt">llms.txt</a>
            <a href="llms-full.txt">llms-full.txt</a>
            <a href="sitemap.xml">sitemap.xml</a>
            <a href="https://github.com/GitHub30/neon-regex" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href="#top">↑ Top</a>
          </nav>
        </footer>
      </div>
    </section>
  `;
}
