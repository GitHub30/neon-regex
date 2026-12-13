/**
 * Gemini AI Assistant Client (Pro feature — Free tier + User BYOK GEMINI_API_KEY!).
 *
 * - Free tier (no user API key): calls Cloudflare Worker proxy at WORKER_BASE_URL/api/ai,
 *   which uses encrypted FREE_GEMINI_API_KEY and strictly locks model to gemini-3.5-flash-lite.
 * - BYOK tier (user provides GEMINI_API_KEY): calls Google Gemini API directly from browser
 *   via x-goog-api-key header (user key NEVER touches our Worker!), unlocking model selection.
 */

import { safeJsonParse } from './utils.js';

export const WORKER_BASE_URL = 'https://neon-regex-api.6j.workers.dev';
export const FREE_MODEL_ID = 'gemini-3.5-flash-lite';

export const BYOK_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Fastest)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Most Intelligent Flash)' },
  { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
];

const LANG_NAMES = {
  ja: 'Japanese (日本語)',
  en: 'English',
  zh: 'Simplified Chinese (简体中文)',
  ko: 'Korean (한국어)',
  vi: 'Vietnamese (Tiếng Việt)',
};

export function buildSystemInstruction(lang, context) {
  const langLabel = LANG_NAMES[lang] || 'English';
  const parts = [
    `You are NEON REGEX AI Assistant, an expert regular expression and text-processing engineer.`,
    `Always respond concisely and clearly in ${langLabel}.`,
    `Be strictly accurate for the active regex flavor (${context.flavor}). Check for ReDoS / catastrophic backtracking risks.`,
    `When proposing an actionable change (a new/fixed regex pattern, test strings, unit tests, or a text pipeline), append ONE fenced JSON block tagged \`\`\`neon-action with any relevant subset of these keys:`,
    `{`,
    `  "pattern": "raw regex pattern without enclosing slashes",`,
    `  "flags": "gm",`,
    `  "flavor": "${context.flavor}",`,
    `  "substitution": "optional replacement template",`,
    `  "testStrings": [{ "name": "Edge cases", "text": "line1\\nline2" }],`,
    `  "unitTests": [{ "title": "Matches valid ID", "input": "ORD-0042", "target": "regex", "assertion": "matches", "groupRef": "1", "expected": "" }],`,
    `  "pipeline": [{ "op": "regex_replace", "config": { "pattern": "...", "flags": "gm", "replacement": "..." } }]`,
    `}`,
    `Valid pipeline ops: regex_replace, regex_extract, filter_lines, sort_lines, dedupe_lines, trim_whitespace, case_transform, split_join, prefix_suffix, encode_decode, json_transform, csv_columns, slice_lines.`,
    `Valid unitTest targets: regex, fullMatch, group, substitution. Valid assertions: matches, notMatches, countEquals, equals, notEquals, contains, startsWith, endsWith, exists, notExists.`,
    `Never wrap regular text explanations inside the JSON block; put your clear human explanation before it.`,
  ];

  const ctxLines = [];
  if (context.attachPattern) {
    ctxLines.push(`Current flavor: ${context.flavor}`);
    ctxLines.push(`Current pattern: ${context.pattern ? `/${context.pattern}/${context.flags}` : '(empty)'}`);
    if (context.mode === 'substitution' && context.substitution) {
      ctxLines.push(`Substitution template: ${context.substitution}`);
    }
    if (context.error) ctxLines.push(`Syntax error: ${context.error}`);
    if (context.redosRisk && context.redosRisk !== 'safe') {
      ctxLines.push(`Static ReDoS warning: ${context.redosRisk}`);
    }
  }
  if (context.attachedInputs?.length) {
    ctxLines.push('Attached test strings:');
    for (const inp of context.attachedInputs) {
      ctxLines.push(`--- ${inp.name} (${inp.text.length} chars) ---\n${inp.text.slice(0, 2500)}`);
    }
  }
  if (context.attachedTests?.length) {
    ctxLines.push('Attached unit tests:');
    ctxLines.push(
      JSON.stringify(
        context.attachedTests.map((t) => ({
          title: t.title,
          input: t.input,
          target: t.target,
          assertion: t.assertion,
          groupRef: t.groupRef,
          expected: t.expected,
          passed: t.passed,
          actual: t.actual,
        })),
        null,
        2
      ).slice(0, 3000)
    );
  }
  if (context.attachedPipeline) {
    ctxLines.push('Attached Text Pipeline:');
    ctxLines.push(`Input:\n${String(context.attachedPipeline.input || '').slice(0, 2000)}`);
    ctxLines.push(`Layers: ${JSON.stringify(context.attachedPipeline.layers || []).slice(0, 2000)}`);
    if (context.attachedPipeline.expectedOutput) {
      ctxLines.push(`Expected output:\n${String(context.attachedPipeline.expectedOutput).slice(0, 2000)}`);
    }
  }

  if (ctxLines.length) {
    parts.push('\n[WORKSPACE CONTEXT]\n' + ctxLines.join('\n'));
  }

  return parts.join('\n');
}

/**
 * Extract structured ```neon-action JSON block (if present) alongside clean prose.
 */
export function parseAiResponse(rawText) {
  const text = String(rawText ?? '');
  const fenceRegex = /```(?:neon-action|json)\s*\n([\s\S]*?)```/i;
  const match = text.match(fenceRegex);
  if (!match) {
    return { prose: text.trim(), action: null };
  }
  const parsed = safeJsonParse(match[1].trim(), null);
  const isValidAction =
    parsed &&
    typeof parsed === 'object' &&
    (typeof parsed.pattern === 'string' ||
      Array.isArray(parsed.testStrings) ||
      Array.isArray(parsed.unitTests) ||
      Array.isArray(parsed.pipeline));

  if (!isValidAction) {
    return { prose: text.trim(), action: null };
  }

  const prose = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
  return { prose, action: parsed };
}

/**
 * Send chat turn either through Free Cloudflare Worker (locked to gemini-3.5-flash-lite)
 * or directly to Google Gemini API using user's own GEMINI_API_KEY.
 */
export async function sendGeminiChat({
  messages,
  systemInstruction,
  userApiKey = '',
  selectedModel = FREE_MODEL_ID,
  signal,
}) {
  const cleanedContents = [];
  for (const m of (messages || []).slice(-14)) {
    const role = m.role === 'model' ? 'model' : 'user';
    const text = String(m.rawText ?? m.text ?? '').trim();
    if (!text) continue;
    if (cleanedContents.length && cleanedContents[cleanedContents.length - 1].role === role) {
      cleanedContents[cleanedContents.length - 1].parts.push({ text });
    } else {
      cleanedContents.push({ role, parts: [{ text }] });
    }
  }
  while (cleanedContents.length && cleanedContents[cleanedContents.length - 1].role === 'model') {
    cleanedContents.pop();
  }
  if (!cleanedContents.length) {
    throw new Error('Message cannot be empty.');
  }

  const trimmedKey = String(userApiKey || '').trim();

  // === BYOK MODE: Direct browser -> Google Gemini API ===
  if (trimmedKey) {
    const modelId = String(selectedModel || FREE_MODEL_ID)
      .trim()
      .replace(/^models\//, '');
    if (!/^[a-zA-Z0-9._-]{3,80}$/.test(modelId)) {
      throw new Error('Invalid Gemini model ID.');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
    const payload = {
      contents: cleanedContents,
      systemInstruction: { parts: [{ text: systemInstruction }] },
      generationConfig: {
        maxOutputTokens: 3072,
      },
    };
    // Note: Gemini 3.5+ / 4 models do not accept custom temperature/topK/topP/penalties

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': trimmedKey,
      },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data?.error?.message || `Gemini API HTTP ${res.status}`)
        .replace(/(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}/g, '[REDACTED]');
      const err = new Error(msg);
      if (res.status === 401 || res.status === 403 || /API key not valid|API_KEY_INVALID|API key expired/i.test(msg)) {
        err.code = 'BYOK_KEY_INVALID';
      }
      throw err;
    }
    const candidate = data?.candidates?.[0];
    const text = (candidate?.content?.parts || [])
      .filter((p) => typeof p.text === 'string' && !p.thought)
      .map((p) => p.text)
      .join('');
    return {
      text,
      model: modelId,
      tier: 'byok',
      usage: data?.usageMetadata
        ? {
            promptTokens: data.usageMetadata.promptTokenCount || 0,
            outputTokens: data.usageMetadata.candidatesTokenCount || 0,
          }
        : null,
    };
  }

  // === FREE MODE: Cloudflare Worker proxy strictly locked to gemini-3.5-flash-lite ===
  const res = await fetch(`${WORKER_BASE_URL}/api/ai`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: cleanedContents,
      systemInstruction,
      maxOutputTokens: 2560,
      thinkingLevel: 'LOW',
    }),
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error || `Free AI proxy error (HTTP ${res.status})`;
    const err = new Error(msg);
    if (data?.code) {
      err.code = data.code;
    } else if (res.status === 429) {
      err.code = 'FREE_KEY_QUOTA';
    } else if (res.status === 503 || /API key not valid|API_KEY_INVALID|API key expired/i.test(msg)) {
      err.code = 'FREE_KEY_UNAVAILABLE';
    }
    throw err;
  }
  return {
    text: data.text || '',
    model: FREE_MODEL_ID,
    tier: 'free',
    usage: data.usage || null,
    remaining: data.remaining,
  };
}
