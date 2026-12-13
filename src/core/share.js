/**
 * Permalink workspace sharing via URL hash fragment (#s=...)
 * Uses native deflate-raw compression + base64url encoding (100% client-side, never sent to server).
 * Strictly validates deserialized payload to prevent prototype pollution or huge allocations.
 */

import { safeJsonParse } from './utils.js';

const MAX_SHARE_JSON_BYTES = 256 * 1024;

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const norm = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function encodeWorkspaceToHash(state) {
  const payload = {
    v: 1,
    p: String(state.pattern || '').slice(0, 12000),
    f: String(state.flags || 'gm').slice(0, 16),
    fl: String(state.flavor || 'javascript').slice(0, 24),
    m: String(state.mode || 'match').slice(0, 20),
    s: String(state.substitution || '').slice(0, 8000),
    e: String(state.extractTemplate || '$0\\n').slice(0, 2000),
    i: (state.inputs || []).slice(0, 20).map((inp) => ({
      n: String(inp.name || 'Input').slice(0, 80),
      t: String(inp.text || '').slice(0, 25000),
    })),
    u: (state.unitTests || []).slice(0, 50).map((tc) => ({
      ti: String(tc.title || '').slice(0, 120),
      in: String(tc.input || '').slice(0, 4000),
      ta: String(tc.target || 'regex').slice(0, 20),
      as: String(tc.assertion || 'matches').slice(0, 20),
      gr: String(tc.groupRef || '1').slice(0, 40),
      ex: String(tc.expected ?? '').slice(0, 4000),
    })),
    pl: state.view === 'pipeline'
      ? {
          in: String(state.pipelineInput || '').slice(0, 20000),
          l: (state.pipelineLayers || []).slice(0, 30),
        }
      : undefined,
  };

  const json = JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const compBuf = await new Response(cs.readable).arrayBuffer();
      return `#s=z.${bytesToBase64Url(new Uint8Array(compBuf))}`;
    } catch {
      // Fallback to raw base64url
    }
  }
  return `#s=r.${bytesToBase64Url(rawBytes)}`;
}

export async function decodeWorkspaceFromHash(hash) {
  if (!hash || !hash.startsWith('#s=')) return null;
  const token = hash.slice(3).trim();
  if (!token || token.length > MAX_SHARE_JSON_BYTES * 2) return null;

  try {
    let jsonStr = '';
    if (token.startsWith('z.') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBytes(token.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_SHARE_JSON_BYTES) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
      const merged = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
      jsonStr = new TextDecoder('utf-8').decode(merged);
    } else if (token.startsWith('r.')) {
      const bytes = base64UrlToBytes(token.slice(2));
      if (bytes.byteLength > MAX_SHARE_JSON_BYTES) return null;
      jsonStr = new TextDecoder('utf-8').decode(bytes);
    } else {
      return null;
    }

    const data = safeJsonParse(jsonStr, null);
    if (!data || typeof data !== 'object' || data.v !== 1) return null;

    const validModes = new Set(['match', 'substitution', 'extraction', 'tests']);
    const inputs = Array.isArray(data.i) && data.i.length
      ? data.i.slice(0, 20).map((inp, idx) => ({
          id: `inp_shared_${idx + 1}`,
          name: typeof inp?.n === 'string' ? inp.n.slice(0, 80) : `Input ${idx + 1}`,
          text: typeof inp?.t === 'string' ? inp.t.slice(0, 25000) : '',
        }))
      : null;

    const unitTests = Array.isArray(data.u)
      ? data.u.slice(0, 50).map((tc, idx) => ({
          id: `ut_shared_${idx + 1}`,
          title: typeof tc?.ti === 'string' ? tc.ti.slice(0, 120) : `Test #${idx + 1}`,
          input: typeof tc?.in === 'string' ? tc.in.slice(0, 4000) : '',
          target: ['regex', 'fullMatch', 'group', 'substitution'].includes(tc?.ta) ? tc.ta : 'regex',
          assertion: ['matches', 'notMatches', 'countEquals', 'equals', 'notEquals', 'contains', 'startsWith', 'endsWith', 'exists', 'notExists'].includes(tc?.as)
            ? tc.as
            : 'matches',
          groupRef: typeof tc?.gr === 'string' ? tc.gr.slice(0, 40) : '1',
          expected: typeof tc?.ex === 'string' ? tc.ex.slice(0, 4000) : '',
        }))
      : null;

    return {
      pattern: typeof data.p === 'string' ? data.p.slice(0, 12000) : '',
      flags: typeof data.f === 'string' ? data.f.slice(0, 16) : 'gm',
      flavor: typeof data.fl === 'string' ? data.fl.slice(0, 24) : 'javascript',
      mode: validModes.has(data.m) ? data.m : 'match',
      substitution: typeof data.s === 'string' ? data.s.slice(0, 8000) : '',
      extractTemplate: typeof data.e === 'string' ? data.e.slice(0, 2000) : '$0\\n',
      inputs,
      unitTests,
      pipeline: data.pl && typeof data.pl === 'object' ? data.pl : null,
    };
  } catch {
    return null;
  }
}
