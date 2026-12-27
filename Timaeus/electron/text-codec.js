/* Timaeus - byte-preserving document text formats. */
'use strict';
const { isUtf8 } = require('node:buffer');

const boms = {
  utf8: Buffer.from([0xef, 0xbb, 0xbf]),
  utf16le: Buffer.from([0xff, 0xfe]),
  utf16be: Buffer.from([0xfe, 0xff])
};

function isTextEncoding(encoding) {
  return typeof encoding === 'string' && Object.hasOwn(boms, encoding);
}

function describeEol(text) {
  // Uniform manuscripts need no match allocation or counters per line.
  // A bare CR or LF among CRLF pairs still requires the full histogram.
  if (!text.includes('\r')) return { dominantEol: text.includes('\n') ? '\n' : null, mixedEol: false };
  if (!text.includes('\n')) return { dominantEol: '\r', mixedEol: false };
  if (!/\r(?!\n)|(?<!\r)\n/.test(text)) return { dominantEol: '\r\n', mixedEol: false };

  const counts = new Map();
  const breaks = /\r\n|\n|\r/g;
  let match;
  while ((match = breaks.exec(text))) {
    counts.set(match[0], (counts.get(match[0]) || 0) + 1);
  }
  let dominantEol = null, max = 0;
  for (const [eol, count] of counts) {
    if (count > max) {
      dominantEol = eol;
      max = count;
    }
  }
  return { dominantEol, mixedEol: counts.size > 1 };
}

// Saving needs the old encoding and validity, but not a second copy of the
// original UTF-8 text or an EOL histogram for content about to be replaced.
function inspectText(bytes, preview = false) {
  const detected = Object.keys(boms).find(encoding => bytes.subarray(0, boms[encoding].length).equals(boms[encoding]));
  const encoding = detected || 'utf8';
  const body = detected ? bytes.subarray(boms[detected].length) : bytes;
  // Decode with replacement for preview, and validate the original bytes independently.
  const text = encoding === 'utf8' ? (preview ? body.toString('utf8') : undefined) :
    new TextDecoder(encoding === 'utf16le' ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(body);
  const lossy = encoding === 'utf8' ? !isUtf8(body) : !encodeText(text, { encoding }).equals(body);
  const format = { encoding, bom: !!detected, lossy };
  // Some binary data, UTF-32LE and unmarked UTF-16 can all pass the
  // encoding test. HTML editing cannot preserve a literal NUL.
  if (encoding === 'utf8' ? body.includes(0) : text.includes('\0')) format.nul = true;
  return preview ? { text, format: { ...format, ...describeEol(text) } } : format;
}

const decodeText = bytes => inspectText(bytes, true);

function encodeText(text, { encoding = 'utf8', bom = false } = {}) {
  if (!isTextEncoding(encoding)) throw new Error('不支持的文件编码。');
  const body = Buffer.from(text, encoding === 'utf8' ? 'utf8' : 'utf16le');
  if (encoding === 'utf16be') body.swap16();
  return bom ? Buffer.concat([boms[encoding], body]) : body;
}

module.exports = { decodeText, encodeText, describeEol, inspectText, isTextEncoding };
