/**
 * Export Matches (JSON, CSV, TSV, Text, Markdown, NDJSON)
 * and Pro Export Unit Test Results (JSON, CSV, JUnit XML, Markdown).
 */

import { escapeXml } from './utils.js';

function csvCell(val) {
  let s = String(val ?? '');
  // Neutralize spreadsheet formula injection while leaving negative numbers untouched
  if (/^[=+@\t\r]|^-(?![\d.])/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function mdCell(val) {
  return String(val ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '\\n');
}

export function exportMatches(matches, format = 'json-detailed', options = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const includePositions = options.includePositions !== false;

  switch (format) {
    case 'json-simple':
      return {
        ext: 'json',
        mime: 'application/json;charset=utf-8',
        content: JSON.stringify(list.map((m) => m.value), null, 2),
      };

    case 'json-detailed':
      return {
        ext: 'json',
        mime: 'application/json;charset=utf-8',
        content: JSON.stringify(
          list.map((m, i) => ({
            match: i + 1,
            value: m.value,
            ...(includePositions ? { start: m.start, end: m.end } : {}),
            groups: m.groups.map((g) => ({
              index: g.index,
              name: g.name,
              value: g.value,
              ...(includePositions ? { start: g.start, end: g.end } : {}),
            })),
          })),
          null,
          2
        ),
      };

    case 'ndjson':
      return {
        ext: 'ndjson',
        mime: 'application/x-ndjson;charset=utf-8',
        content: list
          .map((m, i) =>
            JSON.stringify({
              match: i + 1,
              value: m.value,
              start: m.start,
              end: m.end,
              groups: m.groups.map((g) => g.value),
            })
          )
          .join('\n'),
      };

    case 'csv':
    case 'tsv': {
      const sep = format === 'tsv' ? '\t' : ',';
      const maxG = list.reduce((mx, m) => Math.max(mx, m.groups.length), 0);
      const header = ['#', 'match'];
      if (includePositions) header.push('start', 'end');
      for (let g = 1; g <= maxG; g++) header.push(`group_${g}`);
      const rows = [header.join(sep)];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const row = [String(i + 1), format === 'csv' ? csvCell(m.value) : m.value.replace(/[\t\r\n]/g, ' ')];
        if (includePositions) row.push(String(m.start), String(m.end));
        for (let g = 0; g < maxG; g++) {
          const v = m.groups[g]?.value ?? '';
          row.push(format === 'csv' ? csvCell(v) : v.replace(/[\t\r\n]/g, ' '));
        }
        rows.push(row.join(sep));
      }
      return {
        ext: format,
        mime: format === 'csv' ? 'text/csv;charset=utf-8' : 'text/tab-separated-values;charset=utf-8',
        content: rows.join('\n'),
      };
    }

    case 'markdown': {
      const maxG = list.reduce((mx, m) => Math.max(mx, m.groups.length), 0);
      const header = ['#', 'Match'];
      if (includePositions) header.push('Range');
      for (let g = 1; g <= maxG; g++) header.push(`Group ${g}`);
      const sep = header.map(() => '---');
      const rows = [`| ${header.join(' | ')} |`, `| ${sep.join(' | ')} |`];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const cols = [String(i + 1), `\`${mdCell(m.value)}\``];
        if (includePositions) cols.push(`${m.start}..${m.end}`);
        for (let g = 0; g < maxG; g++) {
          const v = m.groups[g]?.value;
          cols.push(v === null || v === undefined ? '_null_' : `\`${mdCell(v)}\``);
        }
        rows.push(`| ${cols.join(' | ')} |`);
      }
      return {
        ext: 'md',
        mime: 'text/markdown;charset=utf-8',
        content: rows.join('\n'),
      };
    }

    case 'text':
    default:
      return {
        ext: 'txt',
        mime: 'text/plain;charset=utf-8',
        content: list.map((m) => m.value).join('\n'),
      };
  }
}

export function exportUnitTestResults(tests, results, meta, format = 'json') {
  const rows = tests.map((tc, i) => ({
    index: i + 1,
    title: tc.title || `Test #${i + 1}`,
    target: tc.target,
    assertion: tc.assertion,
    groupRef: tc.groupRef || '',
    input: tc.input,
    expected: tc.expected ?? '',
    passed: Boolean(results[i]?.passed),
    actual: results[i]?.actual ?? '',
    elapsedMs: Number((results[i]?.elapsedMs || 0).toFixed(4)),
    error: results[i]?.error || null,
  }));

  const passedCount = rows.filter((r) => r.passed).length;

  if (format === 'csv') {
    const header = ['#', 'Title', 'Status', 'Target', 'Assertion', 'Input', 'Expected', 'Actual', 'Time (ms)'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.index,
          csvCell(r.title),
          r.passed ? 'PASS' : 'FAIL',
          r.target,
          r.assertion,
          csvCell(r.input),
          csvCell(r.expected),
          csvCell(r.actual),
          r.elapsedMs,
        ].join(',')
      );
    }
    return { ext: 'csv', mime: 'text/csv;charset=utf-8', content: lines.join('\n') };
  }

  if (format === 'junit') {
    const failures = rows.length - passedCount;
    const totalSec = (rows.reduce((a, r) => a + r.elapsedMs, 0) / 1000).toFixed(5);
    const items = rows
      .map((r) => {
        const sec = (r.elapsedMs / 1000).toFixed(5);
        if (r.passed) {
          return `  <testcase name="${escapeXml(r.title)}" time="${sec}"/>`;
        }
        const msg = r.error || `Expected (${r.assertion}) "${r.expected}", got "${r.actual}"`;
        return `  <testcase name="${escapeXml(r.title)}" time="${sec}">\n    <failure message="${escapeXml(msg)}"/>\n  </testcase>`;
      })
      .join('\n');
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<testsuite name="NEON REGEX (${escapeXml(meta.flavor)})" tests="${rows.length}" failures="${failures}" time="${totalSec}">\n` +
      `${items}\n</testsuite>\n`;
    return { ext: 'xml', mime: 'application/xml;charset=utf-8', content: xml };
  }

  if (format === 'markdown') {
    const lines = [
      `# Regex Unit Test Report`,
      `- Pattern: \`/${mdCell(meta.pattern)}/${mdCell(meta.flags)}\` (${meta.flavor})`,
      `- Summary: **${passedCount} / ${rows.length} passed**`,
      '',
      '| # | Status | Title | Target | Assertion | Expected | Actual |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (r) =>
          `| ${r.index} | ${r.passed ? 'PASS' : 'FAIL'} | ${mdCell(r.title)} | ${r.target} | ${r.assertion} | \`${mdCell(r.expected)}\` | \`${mdCell(r.actual)}\` |`
      ),
    ];
    return { ext: 'md', mime: 'text/markdown;charset=utf-8', content: lines.join('\n') };
  }

  return {
    ext: 'json',
    mime: 'application/json;charset=utf-8',
    content: JSON.stringify(
      {
        pattern: meta.pattern,
        flags: meta.flags,
        flavor: meta.flavor,
        summary: { total: rows.length, passed: passedCount, failed: rows.length - passedCount },
        tests: rows,
      },
      null,
      2
    ),
  };
}
