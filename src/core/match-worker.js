/**
 * Isolated Web Worker for ReDoS-safe regex matching and micro-benchmarking.
 * If a pattern causes catastrophic backtracking, the host terminates & respawns this worker.
 */

import { executeMatch } from './matcher.js';
import { transpileToJsRegex } from './flavors.js';

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

function runSingleBenchmark(pattern, flags, flavorId, text, iterations) {
  const compiled = transpileToJsRegex(pattern, flags, flavorId);
  if (!compiled.ok) {
    return { ok: false, error: compiled.error };
  }
  const { regex, jsFlags } = compiled;
  const isGlobal = jsFlags.includes('g');
  const isUnicode = jsFlags.includes('u') || jsFlags.includes('v');
  const input = String(text ?? '');

  // Warmup (up to 15ms or 50 runs)
  const warmStart = performance.now();
  for (let w = 0; w < 50 && performance.now() - warmStart < 15; w++) {
    regex.lastIndex = 0;
    if (isGlobal) {
      let m;
      while ((m = regex.exec(input)) !== null) {
        if (m[0].length === 0) {
          const cp = isUnicode && regex.lastIndex < input.length ? input.codePointAt(regex.lastIndex) : 0;
          regex.lastIndex += cp > 0xffff ? 2 : 1;
          if (regex.lastIndex > input.length) break;
        }
      }
    } else {
      regex.exec(input);
    }
  }

  // Calibrate batch size so each sample takes meaningful measurable time
  const totalRuns = Math.max(10, Math.min(iterations || 1000, 50000));
  const sampleCount = Math.min(totalRuns, 100);
  const batchSize = Math.max(1, Math.floor(totalRuns / sampleCount));
  const samples = [];
  let matchCount = 0;
  let actualRuns = 0;
  const overallStart = performance.now();

  for (let s = 0; s < sampleCount; s++) {
    const t0 = performance.now();
    for (let b = 0; b < batchSize; b++) {
      let count = 0;
      regex.lastIndex = 0;
      if (isGlobal) {
        let m;
        while ((m = regex.exec(input)) !== null) {
          count++;
          if (m[0].length === 0) {
            const cp = isUnicode && regex.lastIndex < input.length ? input.codePointAt(regex.lastIndex) : 0;
            regex.lastIndex += cp > 0xffff ? 2 : 1;
            if (regex.lastIndex > input.length) break;
          }
          if (count > 50000) break;
        }
      } else if (regex.exec(input)) {
        count = 1;
      }
      matchCount = count;
      actualRuns++;
    }
    const elapsed = performance.now() - t0;
    samples.push(elapsed / batchSize);
    if (performance.now() - overallStart > 2200) break;
  }

  const totalMs = performance.now() - overallStart;
  const sorted = samples.slice().sort((a, b) => a - b);
  const meanMs = samples.reduce((acc, v) => acc + v, 0) / samples.length;
  const opsPerSec = meanMs > 0 ? 1000 / meanMs : 0;
  const bytesPerRun = new TextEncoder().encode(input).byteLength;
  const throughputMBs = meanMs > 0 ? (bytesPerRun / (1024 * 1024)) / (meanMs / 1000) : 0;

  return {
    ok: true,
    runs: actualRuns,
    totalMs,
    matchCount,
    minMs: sorted[0] || 0,
    medianMs: quantile(sorted, 0.5),
    meanMs,
    p95Ms: quantile(sorted, 0.95),
    p99Ms: quantile(sorted, 0.99),
    maxMs: sorted[sorted.length - 1] || 0,
    opsPerSec,
    throughputMBs,
    samples: sorted,
  };
}

self.onmessage = (event) => {
  const { id, type, payload } = event.data || {};
  if (type === 'match') {
    const result = executeMatch(
      payload.pattern,
      payload.flags,
      payload.flavorId,
      payload.text,
      payload.maxMatches
    );
    self.postMessage({ id, type: 'match', result });
    return;
  }

  if (type === 'benchmark') {
    const { pattern, flags, flavorId, inputs, iterations, comparePattern, compareFlags, includeScaling } = payload;
    const perInput = inputs.map((inp) => ({
      id: inp.id,
      name: inp.name,
      length: (inp.text || '').length,
      primary: runSingleBenchmark(pattern, flags, flavorId, inp.text, iterations),
      compare: comparePattern
        ? runSingleBenchmark(comparePattern, compareFlags ?? flags, flavorId, inp.text, iterations)
        : null,
    }));

    let scaling = [];
    if (includeScaling && inputs[0]?.text) {
      const base = inputs[0].text.slice(0, 4000);
      for (const factor of [1, 2, 4, 8]) {
        const scaledText = base.repeat(factor);
        const r = runSingleBenchmark(pattern, flags, flavorId, scaledText, Math.min(200, iterations || 200));
        scaling.push({
          factor,
          length: scaledText.length,
          medianMs: r.ok ? r.medianMs : 0,
          ok: r.ok,
        });
      }
    }

    self.postMessage({ id, type: 'benchmark', result: { perInput, scaling } });
  }
};
