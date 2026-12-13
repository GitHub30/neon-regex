/**
 * NEON REGEX — Cloudflare Worker Proxy
 *
 * Endpoints:
 *   GET  /api/health   - Service status & free model info
 *   POST /api/ai       - Gemini proxy using encrypted FREE_GEMINI_API_KEY secret
 *                        (strictly locked to gemini-3.5-flash-lite)
 *   POST /api/explain  - Public lightweight regex explanation JSON API
 *
 * Security:
 *   - FREE_GEMINI_API_KEY lives ONLY in Cloudflare Worker encrypted secrets.
 *   - Strict CORS origin allowlist (exact match, prevents suffix spoofing).
 *   - Model parameter from client is IGNORED on the free tier; always gemini-3.5-flash-lite.
 *   - Strips unsupported params for gemini-3.5-flash-lite (temperature, topP, topK, penalties).
 *   - Enforces final contents turn has role "user".
 *   - Payload size cap (64 KB) + message count cap + per-IP sliding window rate limiter.
 */

const FREE_MODEL_ID = 'gemini-3.5-flash-lite';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 12000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_PER_IP = 12;

// Best-effort in-isolate sliding window rate limit (resets on isolate recycle)
const ipBuckets = new Map();

function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const configured = (env.ALLOWED_ORIGINS || 'https://github30.github.io')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (configured.includes(parsed.origin)) return true;

  // Allow localhost / 127.0.0.1 over http for local development & Lighthouse testing
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return true;
  }
  return false;
}

function corsHeaders(origin, allowed) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  };
  if (allowed && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(data, status, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function checkRateLimit(ip, maxReq = RATE_LIMIT_PER_IP) {
  const now = Date.now();
  // Prune stale entries when map grows large
  if (ipBuckets.size > 2000) {
    for (const [k, list] of ipBuckets.entries()) {
      const fresh = list.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) ipBuckets.delete(k);
      else ipBuckets.set(k, fresh);
    }
  }
  const recent = (ipBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= maxReq) {
    const retryAfter = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - recent[0])) / 1000));
    return { ok: false, retryAfter, remaining: 0 };
  }
  recent.push(now);
  ipBuckets.set(ip, recent);
  return { ok: true, retryAfter: 0, remaining: maxReq - recent.length };
}

async function readBoundedJson(request, maxBytes) {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { error: 'Payload too large', status: 413 };
  }
  const reader = request.body?.getReader();
  if (!reader) return { error: 'Empty request body', status: 400 };
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      return { error: 'Payload too large', status: 413 };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(merged);
    return { data: JSON.parse(text) };
  } catch {
    return { error: 'Invalid JSON payload', status: 400 };
  }
}

function sanitizeContents(rawContents) {
  if (!Array.isArray(rawContents) || rawContents.length === 0) {
    return { error: 'contents must be a non-empty array' };
  }
  const sliced = rawContents.slice(-MAX_MESSAGES);
  const cleaned = [];
  for (const turn of sliced) {
    if (!turn || typeof turn !== 'object') continue;
    const role = turn.role === 'model' ? 'model' : 'user';
    const rawParts = Array.isArray(turn.parts) ? turn.parts : [];
    const parts = [];
    for (const p of rawParts) {
      if (p && typeof p.text === 'string' && p.text.length > 0) {
        parts.push({ text: p.text.slice(0, MAX_MESSAGE_CHARS) });
      }
    }
    if (parts.length > 0) {
      // Merge consecutive identical roles to keep Gemini conversation valid
      if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === role) {
        cleaned[cleaned.length - 1].parts.push(...parts);
      } else {
        cleaned.push({ role, parts });
      }
    }
  }
  // Gemini 3.5 Flash Lite forbids ending contents with role "model"
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'model') {
    cleaned.pop();
  }
  if (cleaned.length === 0) {
    return { error: 'Last conversation turn must be from user with non-empty text' };
  }
  return { contents: cleaned };
}

function tokenizeSimpleRegex(pattern, flags = 'gm') {
  const tokens = [];
  let i = 0;
  let groupCount = 0;
  const ESC_MAP = {
    d: 'Matches any ASCII digit (0-9)',
    D: 'Matches any non-digit character',
    w: 'Matches any word character (a-z, A-Z, 0-9, _)',
    W: 'Matches any non-word character',
    s: 'Matches any whitespace character',
    S: 'Matches any non-whitespace character',
    b: 'Matches a word boundary',
    B: 'Matches a non-word boundary',
    n: 'Matches a line feed (LF)',
    r: 'Matches a carriage return (CR)',
    t: 'Matches a tab character',
    A: 'Matches start of string',
    Z: 'Matches end of string (before optional trailing newline)',
    z: 'Matches absolute end of string',
  };
  while (i < pattern.length && tokens.length < 500) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1];
      tokens.push({
        type: 'escape',
        raw: `\\${next}`,
        start: i,
        end: i + 2,
        description: ESC_MAP[next] || `Matches literal character "${next}"`,
      });
      i += 2;
    } else if (ch === '[') {
      let j = i + 1;
      if (j < pattern.length && pattern[j] === '^') j++;
      if (j < pattern.length && pattern[j] === ']') j++;
      while (j < pattern.length && pattern[j] !== ']') {
        if (pattern[j] === '\\' && j + 1 < pattern.length) j += 2;
        else j++;
      }
      const end = j < pattern.length ? j + 1 : pattern.length;
      const raw = pattern.slice(i, end);
      const negated = raw.startsWith('[^');
      tokens.push({
        type: 'charClass',
        raw,
        start: i,
        end,
        description: negated
          ? `Matches any single character NOT in ${raw}`
          : `Matches a single character in ${raw}`,
      });
      i = end;
    } else if (ch === '(') {
      const rest = pattern.slice(i);
      if (rest.startsWith('(?:')) {
        tokens.push({ type: 'groupOpen', raw: '(?:', start: i, end: i + 3, description: 'Non-capturing group start' });
        i += 3;
      } else if (rest.startsWith('(?=')) {
        tokens.push({ type: 'lookaround', raw: '(?=', start: i, end: i + 3, description: 'Positive lookahead start' });
        i += 3;
      } else if (rest.startsWith('(?!')) {
        tokens.push({ type: 'lookaround', raw: '(?!', start: i, end: i + 3, description: 'Negative lookahead start' });
        i += 3;
      } else if (rest.startsWith('(?<=')) {
        tokens.push({ type: 'lookaround', raw: '(?<=', start: i, end: i + 4, description: 'Positive lookbehind start' });
        i += 4;
      } else if (rest.startsWith('(?<!')) {
        tokens.push({ type: 'lookaround', raw: '(?<!', start: i, end: i + 4, description: 'Negative lookbehind start' });
        i += 4;
      } else {
        const named = rest.match(/^\(\?(?:P)?<([A-Za-z_]\w*)>/);
        groupCount++;
        if (named) {
          tokens.push({
            type: 'groupOpen',
            raw: named[0],
            start: i,
            end: i + named[0].length,
            group: groupCount,
            name: named[1],
            description: `Named capturing group #${groupCount} ("${named[1]}") start`,
          });
          i += named[0].length;
        } else {
          tokens.push({ type: 'groupOpen', raw: '(', start: i, end: i + 1, group: groupCount, description: `Capturing group #${groupCount} start` });
          i += 1;
        }
      }
    } else if (ch === ')') {
      tokens.push({ type: 'groupClose', raw: ')', start: i, end: i + 1, description: 'Group end' });
      i += 1;
    } else if (ch === '^' || ch === '$') {
      tokens.push({
        type: 'anchor',
        raw: ch,
        start: i,
        end: i + 1,
        description: ch === '^' ? 'Asserts position at start of line/string' : 'Asserts position at end of line/string',
      });
      i += 1;
    } else if (ch === '|') {
      tokens.push({ type: 'alternation', raw: '|', start: i, end: i + 1, description: 'Alternation (OR branch)' });
      i += 1;
    } else if (ch === '.') {
      tokens.push({ type: 'dot', raw: '.', start: i, end: i + 1, description: 'Matches any character (except line terminators unless /s)' });
      i += 1;
    } else if (ch === '*' || ch === '+' || ch === '?') {
      const mod = pattern[i + 1] === '?' || pattern[i + 1] === '+' ? pattern[i + 1] : '';
      const raw = ch + mod;
      const base = ch === '*' ? '0 or more times' : ch === '+' ? '1 or more times' : '0 or 1 time';
      const mode = mod === '?' ? ' (lazy)' : mod === '+' ? ' (possessive)' : ' (greedy)';
      tokens.push({ type: 'quantifier', raw, start: i, end: i + raw.length, description: `Matches previous token ${base}${mode}` });
      i += raw.length;
    } else if (ch === '{') {
      const q = pattern.slice(i).match(/^\{(\d+)(?:,(\d*))?\}([?+]?)/);
      if (q) {
        const range = q[2] === undefined ? `exactly ${q[1]} times` : q[2] === '' ? `${q[1]} or more times` : `between ${q[1]} and ${q[2]} times`;
        tokens.push({ type: 'quantifier', raw: q[0], start: i, end: i + q[0].length, description: `Matches previous token ${range}` });
        i += q[0].length;
      } else {
        tokens.push({ type: 'literal', raw: '{', start: i, end: i + 1, description: 'Matches literal "{"' });
        i += 1;
      }
    } else {
      let j = i + 1;
      while (j < pattern.length && !'\\[]()^$.|*+?{}'.includes(pattern[j])) j++;
      // Keep last char separate if immediately quantified
      if (j - i > 1 && j < pattern.length && '*+?{'.includes(pattern[j])) j--;
      const raw = pattern.slice(i, j);
      tokens.push({ type: 'literal', raw, start: i, end: j, description: `Matches literal "${raw}"` });
      i = j;
    }
  }
  const FLAG_DESC = {
    g: 'global: find all matches',
    i: 'insensitive: case-insensitive matching',
    m: 'multiline: ^ and $ match line boundaries',
    s: 'dotAll: . matches newline characters',
    u: 'unicode: full Unicode pattern support',
    v: 'unicodeSets: extended Unicode character classes',
    y: 'sticky: match only at lastIndex',
    d: 'indices: include start/end indices for captures',
    x: 'extended: ignore unescaped whitespace and # comments',
    U: 'ungreedy: invert quantifier greediness',
  };
  return {
    pattern,
    flags,
    captureGroups: groupCount,
    tokens,
    flagDetails: [...new Set(String(flags).split(''))]
      .filter((f) => FLAG_DESC[f])
      .map((f) => ({ flag: f, description: FLAG_DESC[f] })),
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowedOrigin = isAllowedOrigin(origin, env);
    const isExplainEndpoint = url.pathname === '/api/explain';
    const isHealthEndpoint = url.pathname === '/api/health';

    // Public read/explain endpoints allow broad CORS for curl & developer tools
    const headers = (isExplainEndpoint || isHealthEndpoint)
      ? {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        }
      : corsHeaders(origin, allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (isHealthEndpoint && request.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          service: 'neon-regex-api',
          freeModel: env.FREE_MODEL || FREE_MODEL_ID,
          configured: Boolean(env.FREE_GEMINI_API_KEY),
        },
        200,
        headers
      );
    }

    if (isExplainEndpoint && request.method === 'POST') {
      const explainIp = `ex:${request.headers.get('CF-Connecting-IP') || 'unknown'}`;
      const explainLimit = checkRateLimit(explainIp, 60);
      if (!explainLimit.ok) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429, {
          ...headers,
          'Retry-After': String(explainLimit.retryAfter),
        });
      }
      const parsed = await readBoundedJson(request, 16 * 1024);
      if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, headers);
      const pattern = typeof parsed.data?.pattern === 'string' ? parsed.data.pattern.slice(0, 4000) : '';
      const flags = typeof parsed.data?.flags === 'string' ? parsed.data.flags.slice(0, 16) : 'gm';
      const flavor = typeof parsed.data?.flavor === 'string' ? parsed.data.flavor.slice(0, 32) : 'javascript';
      return jsonResponse({ flavor, ...tokenizeSimpleRegex(pattern, flags) }, 200, headers);
    }

    if (url.pathname === '/api/ai') {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405, headers);
      }

      // Enforce strict Origin allowlist to protect free Gemini quota
      if (!allowedOrigin) {
        return jsonResponse({ error: 'Origin not allowed' }, 403, headers);
      }

      if (!env.FREE_GEMINI_API_KEY) {
        return jsonResponse({ error: 'Free Gemini API key is not configured on server' }, 503, headers);
      }

      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      const limit = checkRateLimit(clientIp, RATE_LIMIT_PER_IP);
      if (!limit.ok) {
        return jsonResponse(
          { error: 'Rate limit exceeded. Please wait a moment or use your own GEMINI_API_KEY.' },
          429,
          { ...headers, 'Retry-After': String(limit.retryAfter) }
        );
      }

      const parsed = await readBoundedJson(request, MAX_BODY_BYTES);
      if (parsed.error) {
        return jsonResponse({ error: parsed.error }, parsed.status, headers);
      }

      const body = parsed.data;
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid request object' }, 400, headers);
      }

      const sanitized = sanitizeContents(body.contents);
      if (sanitized.error) {
        return jsonResponse({ error: sanitized.error }, 400, headers);
      }

      // STRICTLY lock model to Gemini 3.5 Flash Lite for FREE_GEMINI_API_KEY
      const lockedModel = FREE_MODEL_ID;
      const upstreamPayload = {
        contents: sanitized.contents,
      };

      if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
        upstreamPayload.systemInstruction = {
          parts: [{ text: body.systemInstruction.slice(0, 6000) }],
        };
      } else if (body.systemInstruction?.parts?.[0]?.text) {
        upstreamPayload.systemInstruction = {
          parts: [{ text: String(body.systemInstruction.parts[0].text).slice(0, 6000) }],
        };
      }

      // Build safe generationConfig compatible with gemini-3.5-flash-lite
      // (omit temperature, topK, topP, frequencyPenalty, presencePenalty!)
      const genConfig = {
        maxOutputTokens: Math.min(Math.max(Number(body.maxOutputTokens) || 2048, 128), 4096),
      };
      if (body.responseMimeType === 'application/json') {
        genConfig.responseMimeType = 'application/json';
      }
      if (body.thinkingLevel && ['MINIMAL', 'LOW'].includes(String(body.thinkingLevel).toUpperCase())) {
        genConfig.thinkingConfig = {
          thinkingLevel: String(body.thinkingLevel).toUpperCase(),
        };
      }
      upstreamPayload.generationConfig = genConfig;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(lockedModel)}:generateContent`;

      try {
        let upstreamRes = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          upstreamRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.FREE_GEMINI_API_KEY,
            },
            body: JSON.stringify(upstreamPayload),
            signal: AbortSignal.timeout(22000),
          });
          if (upstreamRes.status !== 503 || attempt === 1) break;
          await new Promise((r) => setTimeout(r, 900));
        }

        const upstreamJson = await upstreamRes.json().catch(() => null);
        if (!upstreamRes.ok) {
          const rawErr = String(upstreamJson?.error?.message || '');
          const isKeyErr =
            upstreamRes.status === 401 ||
            upstreamRes.status === 403 ||
            /API key not valid|API_KEY_INVALID|API key expired|invalid api key/i.test(rawErr);
          if (isKeyErr) {
            return jsonResponse(
              {
                code: 'FREE_KEY_UNAVAILABLE',
                error:
                  'Shared free Gemini API key is currently unavailable. Please get a free GEMINI_API_KEY at https://aistudio.google.com/apikey and enter it in Settings.',
                model: lockedModel,
              },
              503,
              headers
            );
          }
          if (upstreamRes.status === 429) {
            return jsonResponse(
              {
                code: 'FREE_KEY_QUOTA',
                error:
                  'Free tier quota temporarily reached. Please wait a moment or get a free GEMINI_API_KEY at https://aistudio.google.com/apikey.',
                model: lockedModel,
              },
              429,
              headers
            );
          }
          const safeStatus = upstreamRes.status >= 500 ? 502 : upstreamRes.status;
          const safeMsg = (rawErr || 'Upstream Gemini request failed')
            .replace(/(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}/g, '[REDACTED]')
            .slice(0, 300);
          return jsonResponse({ error: safeMsg, model: lockedModel }, safeStatus, headers);
        }

        const candidate = upstreamJson?.candidates?.[0];
        const text = (candidate?.content?.parts || [])
          .filter((p) => typeof p.text === 'string' && !p.thought)
          .map((p) => p.text)
          .join('');

        return jsonResponse(
          {
            model: lockedModel,
            tier: 'free',
            text,
            finishReason: candidate?.finishReason || 'STOP',
            usage: upstreamJson?.usageMetadata
              ? {
                  promptTokens: upstreamJson.usageMetadata.promptTokenCount || 0,
                  outputTokens: upstreamJson.usageMetadata.candidatesTokenCount || 0,
                }
              : null,
            remaining: limit.remaining,
          },
          200,
          headers
        );
      } catch {
        return jsonResponse({ error: 'Failed to reach Gemini API', model: lockedModel }, 502, headers);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404, headers);
  },
};
