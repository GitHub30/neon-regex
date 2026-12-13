/**
 * Client-side Multi-File Importer (Regex101 Pro feature — 100% free, zero external bloat!).
 * Supports: plain text/code/logs/CSV/JSON, .gz (gzip), Office XML (.docx, .xlsx, .pptx, .odt),
 * and lightweight PDF text extraction.
 *
 * Security: enforces strict compressed/decompressed size caps (zip-bomb defense!).
 */

const MAX_RAW_FILE_BYTES = 8 * 1024 * 1024; // 8 MB compressed/raw input cap
const MAX_DECOMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB output text cap
const MAX_ZIP_ENTRIES = 128;

async function readStreamBounded(stream, maxBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Decompressed file exceeds safety limit (${Math.round(maxBytes / 1024 / 1024)} MB).`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

async function decompressBytes(bytes, format, maxBytes = MAX_DECOMPRESSED_BYTES) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(`Browser does not support DecompressionStream("${format}").`);
  }
  if (maxBytes <= 0) {
    throw new Error('Archive exceeds 5 MB safety decompression cap.');
  }
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return readStreamBounded(ds.readable, maxBytes);
}

/**
 * Minimal, zip-bomb-safe ZIP Central Directory parser supporting store (0) and deflate (8).
 */
async function extractZipXmlTexts(buffer, filterFn) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory signature 0x06054b50 from tail
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid Office/ZIP archive structure.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (totalEntries > 2000) {
    throw new Error('Archive has too many entries.');
  }

  const decoder = new TextDecoder('utf-8');
  const results = [];
  let ptr = cdOffset;
  let totalDecodedBytes = 0;

  for (let idx = 0; idx < totalEntries && results.length < MAX_ZIP_ENTRIES; idx++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const uncompSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);

    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!filterFn(name)) continue;
    const remainingBudget = MAX_DECOMPRESSED_BYTES - totalDecodedBytes;
    if (remainingBudget <= 0 || uncompSize > remainingBudget) {
      throw new Error('Archive exceeds 5 MB safety decompression cap.');
    }

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > bytes.length) continue;

    const compSlice = bytes.subarray(dataStart, dataStart + compSize);
    let raw;
    if (method === 0) {
      if (compSlice.byteLength > remainingBudget) {
        throw new Error('Archive exceeds 5 MB safety decompression cap.');
      }
      raw = compSlice;
    } else if (method === 8) {
      // Pass remainingBudget so spoofed ZIP uncompSize headers cannot exhaust memory
      raw = await decompressBytes(compSlice, 'deflate-raw', remainingBudget);
    } else {
      continue;
    }
    totalDecodedBytes += raw.byteLength;
    results.push({ name, text: decoder.decode(raw) });
  }

  return results;
}

function xmlToPlainText(xml, ext) {
  const withBreaks = xml
    .replace(/<\/(?:w:p|w:tr|text:p|text:h|a:p|row|si)>/gi, '\n')
    .replace(/<\/(?:w:tc|c)>/gi, '\t')
    .replace(/<w:tab\s*\/>/gi, '\t')
    .replace(/<w:br\s*\/>/gi, '\n');

  if (ext === 'xlsx') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const nodes = doc.querySelectorAll('t, v');
    if (nodes.length) {
      return Array.from(nodes).map((n) => n.textContent || '').join('\n');
    }
  }

  return withBreaks
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Lightweight client-side PDF literal/FlateDecode text extractor.
 */
async function extractPdfText(buffer) {
  const bytes = new Uint8Array(buffer);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const chunks = [];

  const collectTextOperators = (streamStr) => {
    // Match BT ... ET text blocks and extract (...) Tj and [(...)] TJ strings
    const blocks = streamStr.match(/BT[\s\S]*?ET/g) || [streamStr];
    for (const block of blocks) {
      const tjMatches = block.match(/\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")/g) || [];
      for (const m of tjMatches) {
        const inner = m.slice(1, m.lastIndexOf(')'));
        chunks.push(unescapePdfString(inner));
      }
      const arrMatches = block.match(/\[(?:[^\[\]]|\((?:\\.|[^\\()])*\))*\]\s*TJ/g) || [];
      for (const arr of arrMatches) {
        const parts = arr.match(/\((?:\\.|[^\\()])*\)/g) || [];
        if (parts.length) {
          chunks.push(parts.map((p) => unescapePdfString(p.slice(1, -1))).join(''));
        }
      }
    }
  };

  // Decompress FlateDecode streams with cumulative 5 MB budget
  const streamRegex = /stream\r?\n/g;
  let match;
  let streamCount = 0;
  let totalPdfBytes = 0;
  while ((match = streamRegex.exec(latin1)) !== null && streamCount < 100 && totalPdfBytes < MAX_DECOMPRESSED_BYTES) {
    streamCount++;
    const start = match.index + match[0].length;
    const end = latin1.indexOf('endstream', start);
    if (end === -1 || end - start > 2 * 1024 * 1024) continue;
    const header = latin1.slice(Math.max(0, match.index - 220), match.index);
    const remaining = MAX_DECOMPRESSED_BYTES - totalPdfBytes;
    if (/\/FlateDecode/.test(header)) {
      try {
        let slice = bytes.subarray(start, end);
        // Trim trailing CR/LF before endstream
        while (slice.length > 0 && (slice[slice.length - 1] === 10 || slice[slice.length - 1] === 13)) {
          slice = slice.subarray(0, slice.length - 1);
        }
        const inflated = await decompressBytes(slice, 'deflate', remaining);
        totalPdfBytes += inflated.byteLength;
        collectTextOperators(new TextDecoder('latin1').decode(inflated));
      } catch {
        // Skip non-zlib, oversized, or encrypted streams
      }
    } else {
      const rawSlice = latin1.slice(start, Math.min(end, start + remaining));
      totalPdfBytes += rawSlice.length;
      collectTextOperators(rawSlice);
    }
  }

  const out = chunks
    .map((s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim())
    .filter(Boolean)
    .join('\n');

  if (!out) {
    return '[PDF loaded: no uncompressed plain-text streams found — file may be scanned/CID-font encoded.]';
  }
  return out;
}

function unescapePdfString(s) {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

/**
 * Load a single File object and extract readable text safely.
 */
export async function readUploadedFile(file) {
  if (!file) throw new Error('No file provided');
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(`"${file.name}" is larger than 8 MB.`);
  }

  const lower = file.name.toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop() : '';

  if (ext === 'gz' || ext === 'gzip') {
    const buf = await file.arrayBuffer();
    const out = await decompressBytes(new Uint8Array(buf), 'gzip');
    return { name: file.name, text: new TextDecoder('utf-8').decode(out), kind: 'gzip' };
  }

  if (['docx', 'xlsx', 'pptx', 'odt'].includes(ext)) {
    const buf = await file.arrayBuffer();
    const entries = await extractZipXmlTexts(buf, (entryName) => {
      if (ext === 'docx') return /^word\/(document|header\d+|footer\d+)\.xml$/i.test(entryName);
      if (ext === 'xlsx') return /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/i.test(entryName);
      if (ext === 'pptx') return /^ppt\/slides\/slide\d+\.xml$/i.test(entryName);
      if (ext === 'odt') return entryName === 'content.xml';
      return false;
    });
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const text = entries.map((e) => xmlToPlainText(e.text, ext)).filter(Boolean).join('\n\n');
    return { name: file.name, text: text || '[Empty Office document]', kind: ext };
  }

  if (ext === 'pdf') {
    const buf = await file.arrayBuffer();
    const text = await extractPdfText(buf);
    return { name: file.name, text, kind: 'pdf' };
  }

  // Plain text / code / csv / json / xml / logs
  const text = await file.text();
  if (text.length > MAX_DECOMPRESSED_BYTES) {
    return { name: file.name, text: text.slice(0, MAX_DECOMPRESSED_BYTES), kind: 'text', truncated: true };
  }
  return { name: file.name, text, kind: 'text' };
}
