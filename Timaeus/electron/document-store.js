/* Timaeus - document disk storage, independent of Electron IPC. */
'use strict';
const { promises: diskFs } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { decodeText, encodeText, describeEol, inspectText } = require('./text-codec');
const publication = require('./publication');
const {windowsName} = require('../js/file-paths');

const renameRetryCodes = new Set(['EPERM', 'EACCES', 'EBUSY']);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const unsupportedText = '文件含有空字符（NUL），可能是二进制文件或编码不受支持。请先用其他工具将文本转换为 UTF-8。';

// Preserve the full filesystem identity internally. IPC versions still
// contain only size, milliseconds and the content digest.
const precise = {bigint:true};
const milliseconds = st => Number(st.mtimeMs) + Number(st.mtimeNs % 1000000n) / 1e6;
const sameFile = (a,b) => a.dev === b.dev && a.ino === b.ino;
function sameStat(a,b) {
  return sameFile(a,b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

function sameVersion(a, b) {
  if (!a || !b) return a === b;
  return a.size === b.size && a.mtimeMs === b.mtimeMs && a.digest === b.digest;
}

function conflict(snapshot) {
  const observedVersion = snapshot?.version ?? null;
  return {
    code: 'external-modified',
    error: observedVersion ? '文件已在其他程序中修改。' : '文件已被移动或删除。',
    ...(observedVersion && { mtime: observedVersion.mtimeMs }),
    observedVersion
  };
}

function publicationError(observed,current,canPublish,confirmTarget) {
  if (!sameVersion(observed?.version ?? null,current?.version ?? null) ||
      (observed && !sameFile(observed.stat,current.stat))) return conflict(current);
  if (canPublish && !canPublish()) return {code:'window-expired',error:'窗口已失效，写入已取消。'};
  if (confirmTarget?.()) return {...conflict(current),otherWindow:true};
}

const receipt = version => ({bytes:version.size,mtime:version.mtimeMs,version});

function createDocumentStore({ fsp = diskFs, wait = delay, platform = process.platform, publisher = publication } = {}) {
  const destinationWrites = new Map();
  const renameRetryDelays = platform === 'win32' ? [15, 30, 60, 120] : [];

  const pathKey = p => platform === 'win32' ? windowsName(path.toNamespacedPath(path.resolve(p))) : path.resolve(p);

  async function readSnapshot(p, keepBytes = false) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const file = await fsp.open(p, 'r');
      try {
        const before = await file.stat(precise);
        // Only decoding and format detection need the entire file in memory.
        // Bound the extra reads for the target and the displaced version.
        const hash = createHash('sha256');
        let bytes, size = 0;
        if (keepBytes || before.size <= 512 * 1024) {
          bytes = await file.readFile();
          size = bytes.length;
          hash.update(bytes);
        } else {
          const chunks = file.createReadStream({autoClose:false, highWaterMark:512 * 1024, end:Number(before.size)-1});
          for await (const chunk of chunks) {
            hash.update(chunk);
            size += chunk.length;
          }
        }
        const after = await file.stat(precise);
        if (size === Number(before.size) && sameStat(before, after) && sameStat(after, await fsp.stat(p,precise))) {
          return { bytes:keepBytes ? bytes : undefined, stat: after, version: { size, mtimeMs: milliseconds(after), digest: hash.digest('hex') } };
        }
      } finally {
        await file.close();
      }
    }
    throw new Error('文件在读取期间持续变化，请重试。');
  }

  async function observe(p, keepBytes) {
    try { return await readSnapshot(p, keepBytes); }
    catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async function readDoc(p) {
    const { bytes, version } = await readSnapshot(p,true);
    const decoded = decodeText(bytes);
    if (decoded.format.nul) throw new Error(unsupportedText);
    return { path: p, name: path.basename(p), ...decoded, bytes: bytes.length, mtime: version.mtimeMs, version };
  }

  function recovery(backup) {
    return {code:'save-race', recoveryPath:backup,
      error:'替换时磁盘文件发生变化或无法核对。请检查原路径与保留的磁盘副本。'};
  }

  // Keep the old file until BOTH the displaced version and the published
  // bytes have been verified. Recheck the backup name before deleting it.
  async function confirm(destination,expectedDigest,published,backup,observed) {
    let release;
    try {
      release = publisher.holdPublished?.(destination);
      const previous = backup && await readSnapshot(backup);
      if (previous && (!sameFile(previous.stat,observed.stat) || !sameVersion(previous.version,observed.version))) return recovery(backup);
      const result = await observe(destination);
      if (result?.version.digest !== expectedDigest || !sameFile(result.stat,published)) {
        const error = conflict(result);
        if (backup) error.recoveryPath = backup;
        return error;
      }
      if (backup) {
        if (!sameStat(previous.stat,await fsp.lstat(backup,precise))) return recovery(backup);
        await fsp.unlink(backup);
      }
      return receipt(result.version);
    } catch (err) {
      // A permission or read error here occurs after publication. The
      // renderer must not treat it as a refusal to replace the old file.
      if (!backup) return {code:'save-race',error:'文件已替换，但无法核对。请检查磁盘文件。'};
      return recovery(backup);
    } finally {
      release?.();
    }
  }

  // A second Ctrl+S must not replace the file or advance its mtime. The
  // initial read already checked every byte. Rehash after asynchronous
  // work or a metadata change, and follow links just as readSnapshot does.
  async function confirmUnchanged(destination,observed,document) {
    const {metrics,canPublish,confirmTarget} = document;
    const recheck = document.prepare || (document.convertedCopy && document.sourcePath);
    for (let attempt = 0; ; attempt++) {
      if (metrics) { metrics.stage = 'verify'; metrics.retries = attempt; }
      let release;
      try {
        release = publisher.holdPublished?.(destination);
        const stable = !recheck && attempt === 0 && sameStat(observed.stat,await fsp.stat(destination,precise));
        const current = stable ? observed : await observe(destination);
        return publicationError(observed,current,canPublish,confirmTarget) || receipt(current.version);
      } catch (err) {
        if (err.code === 'ENOENT') return conflict(await observe(destination));
        if (attempt === renameRetryDelays.length || !renameRetryCodes.has(err.code)) throw err;
      } finally {
        release?.();
      }
      await wait(renameRetryDelays[attempt]);
    }
  }

  async function atomicWrite(destination, data, observed, canPublish, metrics, confirmTarget) {
    const previousMtime = observed?.version.mtimeMs;
    const tmp = path.join(path.dirname(destination), '.timaeus-tmp-' + randomUUID());
    const backup = observed && path.join(path.dirname(destination),'.timaeus-previous-'+randomUUID()+'.bak');
    if (metrics) metrics.stage = 'temporary-write';
    const file = await fsp.open(tmp, 'wx');
    let renamed = false;
    try {
      try {
        await file.writeFile(data);
        if (previousMtime != null) {
          // Keep the published mtime distinguishable to older callers.
          const stat = await file.stat();
          if (stat.mtimeMs <= previousMtime + 1) {
            await file.utimes(stat.atime, (previousMtime + 2) / 1000);
            if ((await file.stat()).mtimeMs <= previousMtime + 1) {
              await file.utimes(stat.atime, (previousMtime + 2000) / 1000);
            }
          }
        }
        await file.sync();
      } finally {
        await file.close();
      }
      const st = await fsp.lstat(tmp,precise);
      if (previousMtime != null && milliseconds(st) <= previousMtime + 1) {
        throw new Error('无法更新时间戳。');
      }
      const expectedDigest = digest(data);
      for (let attempt = 0; ; attempt++) {
        if (metrics) { metrics.stage = 'verify'; metrics.retries = attempt; }
        let release;
        try {
          if (observed) release = publisher.hold?.(destination);
          const current = await observe(destination);
          const error = publicationError(observed,current,canPublish,confirmTarget);
          if (error) return error;
          if (metrics) metrics.stage = 'publish';
          await publisher.publish(tmp,destination,backup);
          renamed = true;
          if (metrics) metrics.stage = 'confirm';
          return await confirm(destination,expectedDigest,st,publisher.hasBackup && backup,observed);
        } catch (err) {
          if (renamed) throw err;
          // A partial Windows replacement can move the original to the
          // backup name before reporting failure. Do not retry over it.
          if (backup && publisher.hasBackup &&
              await fsp.lstat(backup).then(() => true,e => e.code !== 'ENOENT')) return recovery(backup);
          if (err.code === 'EEXIST' || (observed && err.code === 'ENOENT')) {
            return conflict(await observe(destination));
          }
          if (attempt === renameRetryDelays.length || !renameRetryCodes.has(err.code)) throw err;
        } finally {
          release?.();
        }
        await wait(renameRetryDelays[attempt]);
      }
    } finally {
      if (!renamed) await fsp.unlink(tmp).catch(() => {});
    }
  }

  async function enqueue(destination,write) {
    // A queue can conservatively serialize possible aliases. This broader
    // comparison must never confer permission to replace another file.
    const key = platform === 'win32' ? pathKey(destination).toUpperCase() : pathKey(destination);
    const previous = destinationWrites.get(key);
    const pending = (previous ? previous.catch(() => {}) : Promise.resolve()).then(write);
    destinationWrites.set(key, pending);
    try { return await pending; }
    finally { if (destinationWrites.get(key) === pending) destinationWrites.delete(key); }
  }

  // The chosen file may change while the print page waits for its fonts
  // or images. Publish against the version the user chose, even for PDF.
  async function prepareExport(filePath,canPublish) {
    const destination = path.resolve(filePath);
    const observed = await observe(destination);
    return data => enqueue(destination,() => atomicWrite(destination,
      Buffer.isBuffer(data) ? data : Buffer.from(data),observed,canPublish));
  }

  async function writeDestination(filePath, data, expectedMtime, document) {
    const destination = path.resolve(filePath);
    return enqueue(destination,async () => {
      if (document?.metrics) document.metrics.stage = 'observe';
      const observed = await observe(destination,!!document);
      if (document?.canPublish && !document.canPublish()) return {code:'window-expired',error:'窗口已失效，写入已取消。'};
      // A different window can claim an empty path. Its ownership is
      // independent of the observed bytes, including a missing file.
      if (document?.confirmTarget?.()) return { ...conflict(observed), otherWindow:true };
      if (document && Object.hasOwn(document, 'expectedVersion')) {
        if (!sameVersion(document.expectedVersion, observed?.version ?? null)) return conflict(observed);
      } else if (expectedMtime != null &&
          (!observed || Math.abs(observed.version.mtimeMs - expectedMtime) > 0.5)) {
        return conflict(observed);
      }
      if (!document) return atomicWrite(destination, Buffer.isBuffer(data) ? data : Buffer.from(data), observed);

      const targetFormat = observed && inspectText(observed.bytes);
      if (targetFormat?.nul) return {code:'unsupported-text',error:'未覆盖目标文件。'+unsupportedText};
      const { format, convertedCopy, sourcePath } = document;
      if (convertedCopy && sourcePath) {
        const source = await fsp.stat(sourcePath,precise).catch(err => {
          if (err.code === 'ENOENT') return null;
          throw err;
        });
        if (pathKey(sourcePath) === pathKey(destination) || (observed && source?.ino &&
            sameFile(source,observed.stat))) {
          return { code: 'lossy-encoding', error: '请选择与原文件不同的位置保存转换副本。' };
        }
      }
      if (targetFormat?.lossy || (format?.lossy && !convertedCopy)) {
        return { code: 'lossy-encoding', error: '原始字节无法无损解码，请另存为 UTF-8 副本。' };
      }

      // Buffer.from silently substitutes U+FFFD in UTF-8. UTF-16 would
      // write the lone surrogate and fail our own lossless read on reopen.
      if (!data.isWellFormed()) {
        return {code:'invalid-text',error:'稿件中有不完整的字符。请撤销最近的修改或重新输入该字符，原文件未改动。'};
      }
      if (data.includes('\0')) {
        return {code:'invalid-text',error:'稿件中有空字符（NUL），请在源码中删除该字符后重试。原文件未改动。'};
      }
      const outputFormat = convertedCopy ? {} : format || targetFormat || {};
      const encoding = outputFormat.encoding || 'utf8';
      // If the author inserted U+FEFF as the first character, distinguish
      // that character from the signature stripped by the reader.
      const bom = !!outputFormat.bom || data.startsWith('\ufeff');
      const output = encodeText(data, { encoding, bom });
      // Keep resource work inside this destination's queue. Never wait
      // for a user decision here. Both paths recheck the original snapshot.
      if (document.prepare) {
        const failure = await document.prepare();
        if (failure) return failure;
      }
      const saved = observed?.stat.isFile() && observed.bytes.equals(output)
        ? await confirmUnchanged(destination, observed, document)
        : await atomicWrite(destination, output, observed, document.canPublish, document.metrics, document.confirmTarget);
      if (saved.error) return saved;
      return { ...saved, format: { encoding, bom, ...describeEol(data), lossy: false } };
    });
  }

  async function statDoc(p) {
    try {
      const st = await fsp.stat(p);
      return { exists: true, size: st.size, mtime: st.mtimeMs };
    } catch (_) {
      return { exists: false };
    }
  }

  return { readDoc, writeDestination, prepareExport, statDoc, pathKey };
}

module.exports = { createDocumentStore };
