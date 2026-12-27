/* Timaeus - committed Markdown document and block transactions. */
(function (global) {
  'use strict';

  var MF = global.MF || (global.MF = {});

  var STRUCTURAL_EXTENSIONS = ['tables', 'footnotes'];
  const INLINE_EXTENSIONS = ['mark','strike','math','html','autolink'];
  function syntaxOptions(opts) {
    var syntax = {};
    for (const key of [...STRUCTURAL_EXTENSIONS,...INLINE_EXTENSIONS]) syntax[key] = opts?.[key] !== false;
    return syntax;
  }

  function sameSyntax(a, b) {
    return !!a && STRUCTURAL_EXTENSIONS.every(key => a[key] === b[key]);
  }

  function DocumentModel(opts) {
    this.syntax = syntaxOptions(opts);
    this.syntaxChanged = false;
    this.li = new MF.LineIndex('');
    this.blocks = [];
    this.idIndex = new MF.BlockIndex();
    this.refs = null;
    this.sourceLines = new MF.HeightMap(0);
    this.undoStack = [];
    this.redoStack = [];
    this.revision = 0;
    this.changeSeq = 0;
    this.partitionEpoch = 0;
    this._emptyStates = new WeakMap();
    this.clearCounts();
  }

  function newlineCount(li, b) {
    if (b.raw == null) return Math.min(b.end, li.count - 1) - b.start;
    var n = 0;
    for (var i = b.raw.indexOf('\n'); i >= 0; i = b.raw.indexOf('\n', i + 1)) n++;
    return n;
  }

  function dormantSeparator(blocks, idx) {
    var next = blocks[idx + 1];
    return blocks[idx].type === 'blank' && next && next.ephemeral && next.empty && !next.raw;
  }

  DocumentModel.createEmptyParagraph = (line, hadNl) => MF.createEmptyParagraph(line, hadNl);

  function blockEol(li, b, fromStart) {
    var raw = b.raw, lf;
    if (raw == null) {
      // Unedited blocks can read the boundary directly from the source index.
      var end = Math.min(b.end, li.count - 1);
      if (b.start >= end) return '';
      raw = li.text;
      lf = li.lineStart(fromStart ? b.start + 1 : end) - 1;
    } else {
      lf = fromStart ? raw.indexOf('\n') : raw.lastIndexOf('\n');
      if (lf < 0) return '';
    }
    return raw.charCodeAt(lf - 1) === 13 ? '\r\n' : '\n';
  }

  DocumentModel.prototype.preferredEol = function (idx,fromStart = false) {
    const {li,blocks} = this;
    var eol = blockEol(li, blocks[idx], fromStart);
    // A placeholder or unterminated line may need to borrow a separator.
    for (var distance = 1; !eol && (idx >= distance || idx + distance < blocks.length); distance++) {
      var prev = blocks[idx - distance], next = blocks[idx + distance];
      eol = (prev && blockEol(li, prev, false)) || (next && blockEol(li, next, true));
    }
    return eol || '\n';
  };

  function copyBlock(b) { return {...b}; }

  // The rich editor can clear the live placeholder flags just before committing.
  function rememberEmpty(states, b) {
    if (b.empty) states.set(b, copyBlock(b));
  }

  DocumentModel.prototype.load = function (text) {
    var lexed = MF.lex(text, this.syntax);
    this.loadLexed(lexed.li, lexed.blocks, text);
  };

  DocumentModel.prototype.loadLexed = function (li, blocks, text, opts) {
    MF.work.finish(this.loadSteps(li,blocks,text,opts));
  };

  // Only a private candidate can pause during construction. Each yielded
  // batch has its final source positions and can be measured independently.
  DocumentModel.prototype.loadSteps = function* (li, blocks, text, opts) {
    if (opts) this.syntax = syntaxOptions(opts);
    this.syntaxChanged = false;
    yield* this._installPartition(li, blocks, text);
    this.undoStack = [];
    this.redoStack = [];
    this.revision = this.changeSeq = 0;
  };

  DocumentModel.prototype._installPartition = function* (li, blocks, text) {
    if (!text) {
      if (!blocks.length) blocks = [MF.createEmptyParagraph(0)];
      else {
        blocks[0].type = 'paragraph';
        blocks[0].raw = '';
        blocks[0].empty = true;
      }
    } else {
      blocks = MF.expandBlankBlocks(li, blocks);
    }
    this.refs = MF.collectRefDefs(li, blocks);
    this.partitionEpoch++;
    this.li = li;
    this.blocks = blocks;
    this._emptyStates = new WeakMap();
    yield* indexSteps(this);
    this.clearCounts();
  };

  DocumentModel.prototype._repartition = function (text) {
    var oldLi = this.li, blocks = this.blocks, old = 0;
    var lexed = MF.lex(text, this.syntax);
    var oldLines = this.totalSourceLines(), previousLines = this.sourceLines;
    MF.work.finish(this._installPartition(lexed.li, lexed.blocks, text));
    var oldLine = 0, nextLine = 0;
    for (var i = 0; i < this.blocks.length && old < blocks.length; i++) {
      // Match surviving blocks at the same source line. Placeholder and blank
      // blocks may share a source line, so consume only the actual match.
      while (old < blocks.length && oldLine < nextLine) oldLine += previousLines.get(old++);
      for (var k = old; k < blocks.length && oldLine === nextLine; k++) {
        var previous = blocks[k], current = this.blocks[i];
        if (previous.type === current.type && !!previous.empty === !!current.empty &&
            MF.blockText(oldLi, previous) === MF.blockText(this.li, current)) {
          this.idIndex.delete(current.id);
          current.id = previous.id;
          this.idIndex.set(current.id, i);
          while (old <= k) oldLine += previousLines.get(old++);
          break;
        }
        if (previousLines.get(k)) break;
      }
      nextLine += this.sourceLines.get(i);
    }
    var receipt = makeReceipt(0, blocks.length, this.blocks, this.revision, oldLines, this.totalSourceLines(), true, true);
    receipt.fullRefresh = true;
    return receipt;
  };

  DocumentModel.prototype.setSyntax = function (opts) {
    var syntax = syntaxOptions(opts);
    if (sameSyntax(syntax, this.syntax)) {
      if (INLINE_EXTENSIONS.some(key=>syntax[key]!==this.syntax[key])) this.syntax = syntax;
      return false;
    }
    if (!this.blocks.length) { this.syntax = syntax; return false; }
    // Repartition builds fresh blocks and indexes. Publish them only after
    // parsing and matching surviving IDs both succeed.
    var candidate = Object.assign(Object.create(DocumentModel.prototype), this, { syntax: syntax, syntaxChanged: true });
    candidate._repartition(this.serialize());
    Object.assign(this, candidate);
    return true;
  };

  function* indexSteps(doc) {
    const {li,blocks} = doc, size = 16384;
    const lines = (b,i) => dormantSeparator(blocks,i) ? 0 : newlineCount(li,b);
    doc.idIndex = new MF.BlockIndex();
    doc.sourceLines = blocks.length >= 8192 ? new MF.PagedMetrics() : new MF.HeightMap(0);
    for (let i = 0; i < blocks.length; i += size) {
      const batch = blocks.length <= size ? blocks : blocks.slice(i,i+size);
      doc.idIndex.splice(blocks,i,[],batch.length);
      for (const block of batch) rememberEmpty(doc._emptyStates,block);
      if (i === 0) doc.sourceLines.rebuild(batch,lines,true);
      else doc.sourceLines.splice(i,0,batch,lines,true);
      yield batch;
    }
  }

  DocumentModel.prototype.rebuildIndexes = function () {
    MF.work.finish(indexSteps(this));
  };

  DocumentModel.prototype.indexOfId = function (id) { var i = this.idIndex.get(id); return i === undefined ? -1 : i; };
  DocumentModel.prototype.blockCount = function () { return this.blocks.length; };
  DocumentModel.prototype.getBlock = function (idx) { return this.blocks[idx]; };
  DocumentModel.prototype.searchTextAt = function (idx) {
    var b = this.blocks[idx];
    return !b || b.type === 'blank' || b.empty ? null : MF.blockText(this.li, b);
  };
  DocumentModel.prototype.getBlockById = function (id) { return this.getBlock(this.indexOfId(id)); };
  DocumentModel.prototype.sourceLineOf = function (idx) { return this.sourceLines.prefix(idx) + 1; };
  // The index counts LF terminators. Even an empty document has one logical line.
  DocumentModel.prototype.totalSourceLines = function () { return this.sourceLines.total + 1; };
  DocumentModel.prototype.sourceGutter = function (idx, count) {
    var start = this.sourceLineOf(idx), numbers = [];
    for (var i = 0; i < count; i++) numbers.push(start + i);
    return numbers.join('\n');
  };

  DocumentModel.prototype.serializeDraft = function (edit) {
    if (!edit) return this.serialize();
    if (!this.blocks[edit.idx] || (edit.id != null && this.blocks[edit.idx].id !== edit.id) ||
        (edit.revision != null && this.revision !== edit.revision) ||
        (edit.sequence != null && this.changeSeq !== edit.sequence) ||
        (edit.epoch != null && this.partitionEpoch !== edit.epoch)) {
      throw new Error('文档已改变，无法使用过期的编辑草稿。');
    }
    return this._rawRange(0, edit.idx, edit.text ? edit.idx : undefined) + edit.text + this.serialize(edit.idx + 1);
  };

  DocumentModel.prototype.serialize = function (idx, count) {
    return this._rawRange(idx === undefined ? 0 : idx, count === undefined ? this.blocks.length : count);
  };
  DocumentModel.prototype.canUndo = function () { return this.undoStack.length > 0; };
  DocumentModel.prototype.canRedo = function () { return this.redoStack.length > 0; };
  DocumentModel.prototype.publishCounts = function (revision, epoch, chars, words) {
    if (this.revision !== revision || this.partitionEpoch !== epoch) return false;
    if (words === undefined) this.charCount = chars;
    else this.setCounts(chars, words);
    return true;
  };
  DocumentModel.prototype.setCounts = function (chars, words) {
    this.charCount = chars;
    this.wordCount = words;
    this.countsReady = true;
  };
  DocumentModel.prototype.clearCounts = function () {
    this.charCount = this.wordCount = 0;
    this.countsReady = false;
  };

  // Reparse, undo and rejoining a split can leave a materialized block
  // identical to its original lines. Do not copy the whole document around
  // it. Offsets alone are insufficient after a line insertion or deletion.
  function originalSpan(li,b) {
    const from = li.lineStart(b.start), to = li.lineStart(b.end) ?? li.text.length;
    return to - from === b.raw.length && li.text.startsWith(b.raw,from);
  }

  DocumentModel.prototype._rawRange = function (idx, count, materializeAt) {
    // Untouched blocks still point into the same immutable source. Slice a
    // continuous run once, including its original CRLFs and trailing spaces.
    const out = [], blocks = this.blocks, end = Math.min(idx + count,blocks.length);
    let from = -1, to = -1;
    const flush = () => {
      if (from >= 0) out.push(this.li.sliceLines(from,to));
      from = -1;
    };
    for (let i = idx; i < end; i++) {
      const b = blocks[i];
      if (b.empty && !b.raw || i + 1 !== materializeAt && dormantSeparator(blocks,i)) continue;
      if (b.raw != null && !originalSpan(this.li,b)) {
        flush();
        out.push(b.raw);
      } else {
        if (from >= 0 && b.start !== to) flush();
        if (from < 0) from = b.start;
        to = b.end;
      }
    }
    flush();
    return out.join('');
  };

  function isRefDef(b) { return b.type === 'refdef'; }

  // Opening a book and updating a paragraph count the same text. Large
  // recounts yield without making any partial totals visible.
  function* countSteps(li,blocks) {
    let chars = 0, words = 0;
    for (let i = 0; i < blocks.length; i++) {
      if (i && i % 256 === 0) yield;
      const b = blocks[i];
      if (!b || b.empty) continue;
      chars += MF.blockCharLen(li,b);
      if (b.type !== 'blank' && !(isRefDef(b) && b.isDataImg)) words += MF.countWords(MF.blockText(li,b));
    }
    return {chars,words};
  }

  DocumentModel.prototype.countSteps = function () { return countSteps(this.li,this.blocks); };

  DocumentModel.prototype._measureDeltaStats = function (slice) {
    return MF.work.finish(countSteps(this.li,slice));
  };

  function validRange(blocks, idx, count) {
    return Number.isInteger(idx) && Number.isInteger(count) && idx >= 0 && count > 0 && idx + count <= blocks.length;
  }

  function spliceBlocks(blocks, idx, count, nb) {
    var delta = nb.length - count;
    if (nb.length < 16384) {
      blocks.splice(idx, count, ...nb);
    } else {
      // Large block pastes can exceed the JavaScript function argument limit.
      var oldLength = blocks.length;
      blocks.length = Math.max(oldLength, oldLength + delta);
      blocks.copyWithin(idx + nb.length, idx + count, oldLength);
      for (var insert = 0; insert < nb.length; insert++) blocks[idx + insert] = nb[insert];
      blocks.length = oldLength + delta;
    }
  }

  function spliceIndexed(blocks, index, idx, count, nb) {
    var removed = blocks.slice(idx, idx + count);
    spliceBlocks(blocks, idx, count, nb);
    index.splice(blocks,idx,removed,nb.length);
  }

  function makeReceipt(idx, count, inserted, revision, oldLines, newLines, touchesRefs, anyHeading) {
    return {
      ok: true, changed: true, idx: idx, removedCount: count, inserted: inserted, insertedCount: inserted.length,
      delta: inserted.length - count, revision: revision, beforeRevision: revision,
      touchesRefs: touchesRefs, anyHeading: anyHeading, oldLines: oldLines, newLines: newLines,
      lineDelta: newLines - oldLines, fullRefresh: false, focusIndex: idx, totalReplaced: 1
    };
  }

  // A valid operation can have no effect, even at block zero. It must
  // neither clear a redo branch nor run the hooks for an actual write.
  function unchanged(doc,focusIndex) {
    const lines = doc.totalSourceLines();
    return {...makeReceipt(focusIndex,0,[],doc.revision,lines,lines,false,false),
      changed:false,totalReplaced:0};
  }

  function samePlan(doc,plan) {
    return plan.blocks.length === plan.count &&
      plan.blocks.every((b,i) => sameBlock(doc.li,doc.blocks[plan.idx+i],b));
  }

  function checkVersion(doc) {
    const {li,revision,partitionEpoch,changeSeq} = doc;
    return () => doc.li === li && doc.revision === revision &&
      doc.partitionEpoch === partitionEpoch && doc.changeSeq === changeSeq;
  }

  function prepareCommit(doc,hook) {
    if (!hook) return true;
    const current = checkVersion(doc);
    hook();
    return current();
  }

  DocumentModel.prototype._replaceBlocks = function (idx, count, insertedBlocks, exact, beforeCommit, finish) {
    if (!validRange(this.blocks, idx, count)) return null;
    var removed = this.blocks.slice(idx, idx + count);
    var nb = insertedBlocks.map(copyBlock);
    if (!nb.length) nb = [MF.makeBlankBlock(removed[0].start, this.preferredEol(idx,true))];
    if (!exact) nb[0].id = removed[0].id;
    var seen = new Set(), touchesRefs = false, anyHeading = false;
    for (var u = 0; u < nb.length; u++) {
      var b = nb[u], id = b.id, existing = this.indexOfId(id);
      if (id == null || seen.has(id) || (existing >= 0 && (existing < idx || existing >= idx + count))) {
        if (exact) return null;
        do { id = MF.nextBlockId(); } while (seen.has(id) || this.idIndex.has(id));
        b.id = id;
      }
      if (finish === undefined && existing >= 0 && this.blocks[existing] === insertedBlocks[u] && id === insertedBlocks[u].id) {
        nb[u] = insertedBlocks[u];
      }
      seen.add(id);
      touchesRefs = touchesRefs || isRefDef(b);
      anyHeading = anyHeading || b.type === 'heading';
    }
    for (var j = 0; j < removed.length; j++) {
      touchesRefs = touchesRefs || isRefDef(removed[j]);
      anyHeading = anyHeading || removed[j].type === 'heading';
    }
    if (!prepareCommit(this,beforeCommit)) return null;
    var beforeStats = this.countsReady ? this._measureDeltaStats(removed) : null;
    var afterStats = this.countsReady ? this._measureDeltaStats(nb) : null;
    var delta = nb.length - count, oldLines = this.totalSourceLines();
    var patchAt = idx > 0 && this.blocks[idx - 1].type === 'blank' ? idx - 1 : idx;
    if (!exact) Object.defineProperty(nb,'change',{value:this._historyChange(idx,removed,nb,patchAt)});
    // Internal batch calls omit the finalizer and can discard the whole draft.
    var live = finish !== undefined;
    var lines = this.sourceLines, restoreLines, history, spliced = false;
    if (live) {
      restoreLines = lines.checkpoint(patchAt,idx+count,delta !== 0);
      if (finish) history = preserveEditHistory(this);
    }
    var refs = this.refs, charCount = this.charCount, wordCount = this.wordCount;
    try {
      spliceBlocks(this.blocks, idx, count, nb);
      spliced = true;
      this.idIndex.splice(this.blocks,idx,removed,nb.length);
      if (delta) lines.splice(idx, count, nb, function () { return 0; });
      for (var k = patchAt; k < idx + nb.length; k++) {
        lines.set(k, dormantSeparator(this.blocks, k) ? 0 : newlineCount(this.li, this.blocks[k]));
      }
      if (beforeStats) {
        this.charCount = Math.max(0, charCount - beforeStats.chars + afterStats.chars);
        this.wordCount = Math.max(0, wordCount - beforeStats.words + afterStats.words);
      }
      if (touchesRefs) this.refs = MF.collectRefDefs(this.li, this.blocks);
      var receipt = makeReceipt(idx, count, nb, this.revision, oldLines, this.totalSourceLines(), touchesRefs, anyHeading);
      if (live && count > 1 && nb.length > 1) {
        const li = this.li, next = this.blocks[idx+nb.length];
        const sectionEnd = !next || next.type === 'heading';
        receipt.matchBlock = at => matchBlock(li,removed,nb,at,sectionEnd);
        const first = removed[0];
        if (count === nb.length && first.type === 'heading' && nb[0].type === 'heading' &&
            first.level === nb[0].level) {
          const closes = b => b?.type === 'heading' && b.level <= first.level;
          const complete = !next || closes(next) || next === this.blocks.at(-1) && endMarker(li,next);
          const last = removed.at(-1);
          let edge;
          if (closes(last) && closes(nb.at(-1)) && (!complete || last.level < first.level)) edge = 'heading';
          else if (!complete && next.type === 'blank' && closes(this.blocks[idx+nb.length+1])) edge = next;
          if (complete || edge) {
            receipt.headingMoves = needs => sectionMoves(li,removed,nb,needs,!next,false,edge);
            if (nb.change) {
              receipt.headingMoves.key = {};
              moveKeys.set(nb.change,{key:receipt.headingMoves.key,edge});
            }
          }
        }
      }
      for (var b of nb) rememberEmpty(this._emptyStates, b);
      return finish ? finish(receipt) : receipt;
    } catch (err) {
      if (live && spliced) {
        spliceBlocks(this.blocks, idx, nb.length, removed);
        this.idIndex.rebuild(this.blocks);
        restoreLines();
        this.refs = refs;
        this.charCount = charCount;
        this.wordCount = wordCount;
        for (var b of nb) this._emptyStates.delete(b);
        if (history) history();
      }
      throw err;
    }
  };

  // Prebuilt block replacement. Stage mode supports callers that manage their
  // own revision/history boundary. Exact staging keeps the supplied IDs.
  DocumentModel.prototype.replaceBlocks = function (idx, count, blocks, opts) {
    var stage = opts && opts.stage;
    var finish = stage ? null : receipt => this._finishEdit(receipt, !opts || opts.record !== false);
    return this._replaceBlocks(idx, count, blocks, stage && opts.exact, opts && opts.beforeCommit, finish);
  };

  function sameBlockShape(a, b) {
    return a.type === b.type && !!a.empty === !!b.empty && !!a.ephemeral === !!b.ephemeral &&
      !!a.hadNl === !!b.hadNl && !!a.isComment === !!b.isComment && a.end - a.start === b.end - b.start;
  }

  function sameBlock(li, a, b) {
    return sameBlockShape(a,b) && MF.blockText(li, a) === MF.blockText(li, b);
  }

  // Replay identifies the same operation without exposing or modifying its
  // history entry. Dropping the entry also releases any ambiguous choices.
  const moveKeys = new WeakMap();

  function endMarker(li,b) {
    return (b.type === 'blank' || b.empty && !b.ephemeral) && MF.blockCharLen(li,b) === 0;
  }

  // Only complete sibling sections, including descendants and separators.
  // A lead paragraph is a cheap candidate key. On a collision in the
  // original use a key for every block. Always compare complete sections.
  function sectionMoves(li,before,after,needs,eof,includeBody,edge,tokens) {
    const wanted = b => (includeBody || b.type === 'heading') && needs(b.id);
    if (!before.some(wanted) && !(edge?.type === 'blank' && wanted(edge))) return;
    // A source selection ending at column zero includes the next heading.
    // Ending at the previous paragraph leaves the separator outside the edit.
    // Compare both spellings as complete sections without changing the splice.
    if (edge?.type === 'blank' && !tokens) {
      before = before.concat(edge);
      after = after.concat(edge);
    }
    const level = before[0].level, groups = new Map();
    let end = before.length;
    if (edge === 'heading') {
      end--;
      if (before[end].level !== after[end].level || !sameBlock(li,before[end],after[end])) return;
    }
    if (eof && endMarker(li,before[end-1]) && sameBlock(li,before[end-1],after[end-1])) end--;
    for (const blocks of [before,after]) {
      for (let start = 0, i = 0; i < end; i++) {
        const next = blocks[i+1];
        if (i+1 < end && (next.type !== 'heading' || next.level > level)) continue;
        if (blocks[start].level !== level) return;
        const size = i-start+1;
        let key;
        if (tokens) {
          const path = [];
          for (let k = start; k <= i; k++) {
            const raw = MF.blockText(li,blocks[k]);
            if (!tokens.has(raw)) tokens.set(raw,tokens.size);
            path.push(tokens.get(raw));
          }
          key = path.join();
        } else {
          let j = start+1;
          while (j <= i && blocks[j].type === 'blank') j++;
          key = j <= i && blocks[j].type === 'paragraph' ? MF.blockText(li,blocks[j]) : blocks[start].text;
        }
        let group = groups.get(key);
        if (!group) {
          if (blocks === after) return;
          groups.set(key,group = {from:[],to:[],size});
        } else {
          for (let k = 0; k < size; k++) {
            const a = before[group.from[0]+k], b = blocks[start+k];
            // Each token names one exact source string. Equal comma-separated
            // sequences already prove every block's text, including endings.
            if (size === group.size && a.level === b.level &&
                (tokens ? sameBlockShape(a,b) : sameBlock(li,a,b))) continue;
            if (!tokens && blocks === before) return sectionMoves(li,before,after,needs,eof,includeBody,edge,new Map());
            return;
          }
        }
        (blocks === before ? group.from : group.to).push(start);
        start = i+1;
      }
    }
    if (groups.size < 2) return;
    const moves = [];
    for (const {from,to,size} of groups.values()) {
      if (from.length !== to.length) return;
      for (let i = 0; i < size; i++) {
        if (!includeBody && before[from[0]+i].type !== 'heading' || !from.some(j => needs(before[j+i].id))) continue;
        moves.push([from.map(j => before[j+i].id),to.map(j => after[j+i].id)]);
      }
    }
    if (edge === 'heading' && needs(before[end].id)) moves.push([[before[end].id],[after[end].id]]);
    return moves;
  }

  // Follow only the recorded path between two versions, on explicit return.
  // A dropped history entry or a different branch cannot prove a move.
  DocumentModel.prototype.readingId = function (id,revision) {
    const undo = revision > this.revision;
    let current = id;
    for (const op of undo ? this.redoStack : this.undoStack) {
      if (revision !== (undo ? op.afterRevision : op.beforeRevision)) continue;
      revision = undo ? op.beforeRevision : op.afterRevision;
      const move = moveKeys.get(op);
      if (!move || op.sourceIndex !== this.li) continue;
      const before = undo ? op.afterBlocks : op.beforeBlocks;
      const after = undo ? op.beforeBlocks : op.afterBlocks;
      const group = sectionMoves(this.li,before,after,key => key === current,op.nextId == null,true,move.edge)?.[0];
      if (!group) continue;
      if (group[0].length !== 1) return null;
      current = group[1][0];
    }
    return revision === this.revision ? current : id;
  };

  // Relexing a moved passage assigns fresh IDs. Only follow a source
  // fragment that occurs exactly once on both sides of this splice. The
  // adjacent blocks distinguish recurring headings and blank separators.
  function matchBlock(li,before,after,at,sectionEnd) {
    if (at < 0 || at >= before.length) return -1;
    const boundary = (blocks,i) => i === blocks.length ? sectionEnd : blocks[i].type === 'heading';
    function unique(blocks,start,end,section) {
      let found = -1;
      outer: for (let i = at-start; i <= blocks.length-(end-at); i++) {
        if (section && (blocks[i+start-at].type !== 'heading' || !boundary(blocks,i+end-at))) continue;
        if (!sameBlock(li,before[at],blocks[i])) continue;
        for (let j = start; j < end; j++) {
          if (j !== at && !sameBlock(li,before[j],blocks[i+j-at])) continue outer;
        }
        if (found !== -1) return null; // Ambiguous, not absent.
        found = i;
      }
      return found;
    }
    const start = Math.max(0,at-2), end = Math.min(before.length,at+3);
    if (unique(before,start,end) !== at) return -1;
    const match = unique(after,start,end);
    if (match !== -1) return match ?? -1;

    // Moving just one section changes the neighbours across its edges. Retry
    // only there, with the complete unchanged heading and body on both sides.
    const readable = b => b.type !== 'blank' && !b.empty && !b.ephemeral && !b.isComment && !isRefDef(b);
    if (!readable(before[at])) return -1;
    let first = at, last = at+1;
    while (first >= 0 && before[first].type !== 'heading') first--;
    if (first < 0) return -1;
    while (last < before.length && before[last].type !== 'heading') last++;
    if ((first <= start && last >= end) || !boundary(before,last)) return -1;
    let body = first+1;
    while (body < last && !readable(before[body])) body++;
    if (body === last || unique(before,first,last,true) !== at) return -1;
    return unique(after,first,last,true) ?? -1;
  }

  function unmatchedFrontmatter(li, first) {
    return first.type === 'hr' && /^ {0,3}---[ \t]*\r?\n?$/.test(MF.blockText(li, first));
  }

  DocumentModel.prototype._plainReplacement = function (idx, count, raw, base) {
    var blocks = this.blocks, n = blocks.length, end = idx + count;
    var old = blocks[idx];
    // A plain paragraph between separators cannot change either boundary.
    if (count === 1 && old.type === 'paragraph' && !old.empty && /^\S/.test(raw) &&
        (!idx || blocks[idx - 1].type === 'blank') && (end === n || (blocks[end].type === 'blank' && raw.endsWith('\n'))) &&
        raw.endsWith('\n') === MF.blockText(this.li, old).endsWith('\n') &&
        !(unmatchedFrontmatter(this.li, blocks[0]) && /^ {0,3}(?:---|\.\.\.)[ \t]*\r?$/m.test(raw))) {
      var local = MF.relex(raw, base == null ? this.sourceLines.prefix(idx) : base, end === n, this.syntax);
      if (local.length === 1 && local[0].type === 'paragraph') return local;
    }
    return null;
  };

  DocumentModel.prototype._parseReplacement = function (idx, count, raw) {
    var blocks = this.blocks, n = blocks.length, end = idx + count;
    // A previous list/indented block can look through an entire run of blank
    // lines. Reference definitions and table delimiters also look one line ahead.
    var left = idx, context = 0;
    while (left > 0 && context < 2) {
      var prev = blocks[--left];
      if (!prev.empty && prev.type !== 'blank') context++;
    }
    if (unmatchedFrontmatter(this.li, blocks[0])) left = 0;
    var prefix = this._rawRange(left, idx - left, raw ? idx : undefined) + raw;
    var right = Math.min(n, end + 4), parsed, suffix;
    var base = this.sourceLines.prefix(left);
    for (;;) {
      var text = prefix + this._rawRange(end, right - end);
      var eof = right === n;
      parsed = text ? MF.expandBlankBlocks(null, MF.relex(text, base, eof, this.syntax), {
        hasPrevOutside: left > 0, hasNextOutside: !eof
      }) : [MF.createEmptyParagraph(base)];
      suffix = 0;
      var real = 0;
      while (suffix < right - end && suffix < parsed.length &&
             sameBlock(this.li, blocks[right - 1 - suffix], parsed[parsed.length - 1 - suffix])) {
        var b = blocks[right - 1 - suffix++];
        if (!b.empty && b.type !== 'blank') real++;
      }
      // Two complete, unchanged nonblank blocks restore the scanner's lookahead.
      // A leading YAML delimiter may still close anywhere.
      var openYaml = !base && /^ {0,3}---[ \t]*(?:\r?\n|$)/.test(text) && parsed[0].type !== 'frontmatter';
      if (eof || (real >= 2 && !openYaml)) break;
      right = Math.min(n, right + Math.max(4, right - end));
    }
    // Keep an anchor even when deleting text coalesces both neighboring blocks.
    var skip = 0;
    while (left + skip < idx && skip + 1 < parsed.length &&
           sameBlock(this.li, blocks[left + skip], parsed[skip])) skip++;
    suffix = Math.min(suffix, parsed.length - skip - 1);
    return { idx: left + skip, count: right - suffix - left - skip,
      blocks: parsed.slice(skip, parsed.length - suffix) };
  };

  DocumentModel.prototype._replaceRange = function (idx, count, newRaw, beforeCommit, finish, joinTypes) {
    if (!validRange(this.blocks, idx, count)) return null;
    var plan, plain = this._plainReplacement(idx, count, newRaw);
    if (plain) {
      plan = { idx: idx, count: count, blocks: plain };
    } else {
      plan = this._parseReplacement(idx, count, newRaw);
    }
    if (joinTypes) {
      // Reuse the contextual parse. A boundary key must not absorb a third
      // block, create a new list/fence or turn a heading into a paragraph.
      const content = plan.blocks.filter(b => b.type !== 'blank' && !b.empty);
      if (plan.idx !== idx || plan.count !== count || content.length !== 1 ||
          !joinTypes.includes(content[0].type)) return null;
    }
    if (samePlan(this,plan)) return unchanged(this,idx);
    let finalize = finish;
    if (plan.idx !== idx) {
      // A Setext underline entered into a blank line belongs to the
      // preceding heading. The old index might now name unrelated prose.
      const line = this.sourceLines.prefix(idx);
      const at = plan.blocks.findIndex(b => b.end > line);
      const owner = plan.idx + (at < 0 ? plan.blocks.length-1 : at);
      finalize = receipt => {
        receipt.focusIndex = owner;
        return finish(receipt);
      };
    }
    return this._replaceBlocks(plan.idx, plan.count, plan.blocks, false, beforeCommit, finalize);
  };

  // Build the same contextual patch for a live edit and an undone draft.
  // Creating a redo entry never mounts the draft or writes to the document.
  DocumentModel.prototype._historyChange = function (idx,removed,nb,patchAt) {
    const patchLine = this.sourceLines.prefix(patchAt);
    const patchLead = patchAt !== idx ? this.blocks[patchAt] : null;
    const patchTail = this.blocks[idx + removed.length];
    var li = this.li, emptyStates = this._emptyStates;
    var change = {
      id: nb[0].id, beforeCount: removed.length, afterCount: nb.length,
      prevId: idx ? this.blocks[idx - 1].id : null,
      nextId: patchTail ? patchTail.id : null,
      beforeBlocks: removed.map(function (b) { return copyBlock(emptyStates.get(b) || b); }),
      afterBlocks: nb.map(copyBlock),
      get before() { return this.beforeBlocks.map(function (b) { return MF.blockText(li, b); }).join(''); },
      get after() { return this.afterBlocks.map(function (b) { return MF.blockText(li, b); }).join(''); }
    };
    // Saved block offsets refer to this specific line index, even if the
    // grammar switches away and back before the history entry is replayed.
    Object.defineProperty(change, 'sourceIndex', { value: li });
    change.patchLine = patchLine;
    Object.defineProperty(change, 'patchText', { value: function (undo) {
      var parts = undo ? this.afterBlocks : this.beforeBlocks;
      var raw = [];
      if (patchLead) raw.push(patchLead);
      raw = raw.concat(parts);
      return raw.map(function (block, at) {
        var next = raw[at + 1] || patchTail;
        if (block.empty && !block.raw || block.type === 'blank' && next && next.ephemeral && next.empty && !next.raw) return '';
        return MF.blockText(li, block);
      }).join('');
    } });
    return change;
  };

  // An intermediate fence, HTML terminator or reference can temporarily
  // absorb a neighbour. Only keep steps which still stand on their own.
  DocumentModel.prototype._isolatedDraft = function (idx,original,text) {
    const plan = this._parseReplacement(idx,1,text);
    if (plan.idx !== idx || plan.count !== 1 || plan.blocks.length !== 1 ||
        plan.blocks[0].type !== original.type || plan.blocks[0].raw !== text) return null;
    return {...plan.blocks[0],id:original.id};
  };

  // Plan against the block as it stands before undo. Do not replace the
  // existing redo branch or issue revisions until the undo is accepted.
  DocumentModel.prototype._prepareDraftRedo = function (idx,id,initial,steps) {
    let previous = this.blocks[idx];
    if (!previous || previous.id !== id || previous.empty || !steps.length) return false;
    const pending = [];
    const patchAt = idx > 0 && this.blocks[idx-1].type === 'blank' ? idx-1 : idx;
    let before = initial;
    for (const {text,caret} of steps) {
      if (!text || text === MF.blockText(this.li,previous)) continue;
      const next = this._isolatedDraft(idx,previous,text);
      if (!next) break;
      const op = this._historyChange(idx,[previous],[next],patchAt);
      op.carets = {before,after:caret};
      pending.push(op);
      previous = next;
      before = caret;
    }
    if (!pending.length) return false;
    let revision = this.revision;
    return () => {
      for (const op of pending) {
        op.beforeRevision = revision;
        op.afterRevision = revision = ++this.changeSeq;
      }
      this.redoStack = pending.reverse();
    };
  };

  DocumentModel.prototype.retainDraftRedo = function (idx,id,initial,steps) {
    const publish = this._prepareDraftRedo(idx,id,initial,steps);
    if (!publish) return false;
    publish();
    return true;
  };

  DocumentModel.prototype._record = function (op, receipt) {
    op.beforeRevision = receipt.beforeRevision;
    op.afterRevision = receipt.revision;
    this.undoStack.push(op);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack.length = 0;
  };

  function preserveEditHistory(doc) {
    var revision = doc.revision, seq = doc.changeSeq;
    var undo = doc.undoStack, redo = doc.redoStack;
    var undoEntries = undo.slice(), redoEntries = redo.slice();
    return function () {
      doc.revision = revision;
      doc.changeSeq = seq;
      doc.undoStack = undo;
      doc.redoStack = redo;
      undo.length = undoEntries.length;
      redo.length = redoEntries.length;
      for (var i = 0; i < undoEntries.length; i++) undo[i] = undoEntries[i];
      for (var j = 0; j < redoEntries.length; j++) redo[j] = redoEntries[j];
    };
  }

  // A structure write is atomic. Intermediate single-block drafts exist
  // only in history, so a failed parse or write cannot close the editor or
  // leave a half-committed document. Keep the same source patch anchors.
  DocumentModel.prototype._recordDrafts = function (receipt, history) {
    const change = receipt.inserted.change;
    const at = change.beforeBlocks.findIndex(block => block.id === history.id);
    if (at < 0) return;
    const original = change.beforeBlocks[at];
    let previous = MF.blockText(this.li,original);
    let before = history.initial;
    for (const draft of history.steps) {
      const raw = typeof draft === 'string' ? draft : draft.text;
      if (!raw || raw === previous || raw.endsWith('\n') !== previous.endsWith('\n')) continue;
      const next = change.beforeBlocks.slice();
      if (draft.caret?.input) {
        if (change.beforeCount !== 1 || change.afterCount !== 1) continue;
        next[at] = this._isolatedDraft(receipt.idx,original,raw);
        if (!next[at]) continue;
      } else {
        const parsed = MF.relex(raw,original.start,false,this.syntax);
        if (parsed.length !== 1 || parsed[0].raw !== raw ||
            !/^(paragraph|heading|list|quote|table|footnote)$/.test(parsed[0].type)) continue;
        next[at] = {...parsed[0],id:original.id};
      }
      if (next.length === change.afterCount && next.every((b,i) => sameBlock(this.li,b,change.afterBlocks[i]))) continue;
      const step = Object.defineProperties({},Object.getOwnPropertyDescriptors(change));
      step.afterBlocks = next;
      step.afterCount = next.length;
      if (draft.caret) {
        step.carets = {before,after:draft.caret};
        before = draft.caret;
      }
      this._record(step,{beforeRevision:this.revision,revision:++this.changeSeq});
      this.revision = this.changeSeq;
      previous = raw;
      change.beforeBlocks = next;
    }
    // A normal commit ends the session. Reuse logical points only if its
    // owner survived the reparse as a single block of the same kind.
    const final = change.afterBlocks[at];
    if (history.last && final?.type === original.type && change.afterCount === change.beforeBlocks.length) {
      change.carets = {before,after:{...history.last,id:final.id}};
    }
  };

  DocumentModel.prototype._finishEdit = function (receipt, record, focusIndex, history) {
    if (!receipt) return null;
    if (record && history?.steps) this._recordDrafts(receipt,history);
    if (record && history?.carets) receipt.inserted.change.carets = history.carets;
    const beforeRevision = this.revision;
    receipt.revision = this.revision = ++this.changeSeq;
    if (focusIndex !== undefined) receipt.focusIndex = focusIndex;
    if (record) {
      const change = receipt.inserted.change;
      this._record(change, {beforeRevision,revision:receipt.revision});
      // _recordDrafts attaches the final caret only if the same owner
      // survived. Never replay an unrelated draft into a split or join.
      if (history?.future?.length && history.last && change.carets?.after &&
          change.beforeCount === 1 && change.afterCount === 1) {
        this.retainDraftRedo(receipt.idx,history.id,change.carets.after,history.future);
      }
    }
    return receipt;
  };

  DocumentModel.prototype.applyEdit = function (idx, newRaw, opts) {
    if (!validRange(this.blocks, idx, 1) || typeof newRaw !== 'string') return null;
    var old = this.blocks[idx];
    if (!old.empty && MF.blockRaw(this.li, old) === newRaw) return unchanged(this,idx);
    return this._replaceRange(idx, 1, newRaw, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, !opts || opts.record !== false, undefined,opts?.history));
  };

  // Templates must become one independent block in their actual context.
  // Parsing the two halves in isolation would let an open fence swallow
  // the template when the file is reopened.
  DocumentModel.prototype.insertBlockAfter = function (idx,raw,history) {
    if (!validRange(this.blocks,idx,1) || !raw) return null;
    const b = this.blocks[idx], next = this.blocks[idx+1];
    const old = MF.blockText(this.li,b), nl = this.preferredEol(idx);
    // A zero-width EOF block after a single newline is not a blank line.
    // A real empty paragraph already owns its separator.
    const gap = b.empty || !idx && !old ? '' : b.type === 'blank' ?
      (old.endsWith('\n') ? '' : nl) : old.endsWith('\n') ? nl : nl+nl;
    const terminal = next || !old || old.endsWith('\n') || raw.endsWith('\n') ? nl : '';
    const body = raw.replace(/\r?\n$/,'').replace(/\r?\n/g,nl) + terminal;
    const tail = next && next.type !== 'blank' && !next.empty ? nl : '';
    return this._placeBlock(idx,1,old+gap+body+tail,body,history);
  };

  // Separators already in a cut belong to the author. Supply only the
  // missing lines in the receiving paragraph's convention.
  function blockGap(left,right,nl) {
    if (!left || !right || /\n[ \t]*\r?\n$/.test(left) || /^(?:[ \t]*\r?\n){2}/.test(right)) return '';
    const missing = 2 - Number(left.endsWith('\n')) - Number(/^[ \t]*\r?\n/.test(right));
    return nl.repeat(missing);
  }

  DocumentModel.prototype.replaceWithBlocks = function (first,last,{prefix,suffix,value,nl,terminal,type},history) {
    const count = last-first+1;
    if (!validRange(this.blocks,first,count) || !value) return null;
    const tail = suffix || !value.endsWith('\n') ? terminal : '';
    const raw = prefix + blockGap(prefix,value,nl) + value + blockGap(value,suffix,nl) + suffix + tail;
    const exact = type ? value + (suffix ? nl : terminal) : null;
    return this._placeBlock(first,count,raw,exact,history,{prefix,suffix,type});
  };

  // Validate the one contextual parse before committing. A paste may have
  // many blocks but none may swallow either surviving edge or the next chapter.
  DocumentModel.prototype._placeBlock = function (idx,count,raw,exact,history,expected) {
    const plan = this._parseReplacement(idx,count,raw);
    const parts = plan.blocks.filter(b => b.type !== 'blank' && !b.empty);
    const target = parts.at(expected?.suffix ? -2 : -1);
    if (!target || exact != null && target.raw !== exact) return null;
    if (expected) {
      const {prefix,suffix,type} = expected;
      const edge = (b,src,original) => !src ||
        b.type === (type ? 'paragraph' : original.type) && MF.blockSyntax.body(b.raw) === src;
      const neighbours = Number(!!prefix) + Number(!!suffix);
      if (plan.idx !== idx || plan.count !== count || parts.length <= neighbours ||
          !edge(parts[0],prefix,this.blocks[idx]) || !edge(parts.at(-1),suffix,this.blocks[idx+count-1])) return null;
      if (type && (parts.length !== neighbours+1 || target.type !== type ||
          (type === 'code' || type === 'math') && !target.closed)) return null;
    }
    const at = plan.blocks.indexOf(target);
    if (samePlan(this,plan)) return unchanged(this,plan.idx+at);
    return this._replaceBlocks(plan.idx,plan.count,plan.blocks,false,null,receipt =>
      this._finishEdit(receipt,true,plan.idx+at,history));
  };

  DocumentModel.prototype.splitBlockIntoTwo = function (idx, leftMd, rightMd, opts) {
    if (!validRange(this.blocks, idx, 1)) return null;
    var old = this.blocks[idx];
    var beforeRaw = old.empty ? '' : MF.blockRaw(this.li, old);
    var eol = this.preferredEol(idx);
    var base = this.sourceLines.prefix(idx);
    var left = leftMd ? MF.relex(leftMd + eol, base, false, this.syntax) : [MF.createEmptyParagraph(base, true)];
    var blank = MF.makeBlankBlock(base + 1, eol);
    const terminal = opts?.preserveTerminal && idx === this.blocks.length - 1 && !beforeRaw.endsWith('\n') ? '' : eol;
    var right = rightMd ? MF.relex(rightMd + terminal, base + (opts?.emptyBeforeRight ? 4 : 2), false, this.syntax) :
      [MF.createEmptyParagraph(base + 2, /\n$/.test(beforeRaw))];
    if (rightMd && opts && opts.emptyBeforeRight) {
      // Caret was at the end of a line that still has content after it: open an empty paragraph in between.
      right = [MF.createEmptyParagraph(base + 2, true), MF.makeBlankBlock(base + 3, eol)].concat(right);
    }
    var nextBlock = this.blocks[idx + 1];
    var inserted = left.concat([blank], right);
    if (nextBlock && nextBlock.type !== 'blank') {
      inserted.push(MF.makeBlankBlock(base + 3, eol));
    }
    return this._replaceBlocks(idx, 1, inserted, false, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, true, idx + left.length + 1,opts?.history));
  };

  DocumentModel.prototype.appendEmptyParagraphAfter = function (idx, ephemeral, opts) {
    if (!validRange(this.blocks, idx, 1)) return null;
    var old = this.blocks[idx];
    var beforeRaw = old.empty ? '' : MF.blockRaw(this.li, old);
    var eol = this.preferredEol(idx);
    var oldClone = Object.assign({}, old, { raw: beforeRaw || eol, empty: !!old.empty });
    if (!oldClone.empty && !/\n$/.test(oldClone.raw)) oldClone.raw += eol;
    var blank = MF.makeBlankBlock(old.end || 1, eol);
    var empty = MF.createEmptyParagraph((old.end || 1) + 1, true);
    if (ephemeral) empty.ephemeral = true;
    var nextBlock = this.blocks[idx + 1];
    var inserted = (nextBlock && nextBlock.type !== 'blank')
      ? [oldClone, blank, empty, MF.makeBlankBlock((old.end || 1) + 2, eol)]
      : [oldClone, blank, empty];
    return this._replaceBlocks(idx, 1, inserted, false, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, true, idx + 2, opts?.history));
  };

  DocumentModel.prototype.insertEmptyParagraphBefore = function (idx, opts) {
    if (!validRange(this.blocks, idx, 1)) return null;
    var old = this.blocks[idx];
    var beforeRaw = old.empty ? '' : MF.blockRaw(this.li, old);
    var eol = this.preferredEol(idx,true);
    var empty = MF.createEmptyParagraph(old.start || 0);
    var blank = MF.makeBlankBlock((old.start || 0) + 1, eol);
    var oldClone = Object.assign({}, old, { id: MF.nextBlockId(), raw: beforeRaw });
    if (typeof opts?.headingRaw === 'string') {
      const parsed = MF.relex(opts.headingRaw, this.sourceLines.prefix(idx), false, this.syntax);
      if (parsed.length !== 1 || parsed[0].type !== 'heading') return null;
      oldClone = parsed[0];
    }
    var prevBlock = idx > 0 ? this.blocks[idx - 1] : null;
    var needLeadingBlank = !!(prevBlock && prevBlock.type !== 'blank');
    var inserted = needLeadingBlank
      ? [MF.makeBlankBlock(old.start || 0, eol), empty, blank, oldClone]
      : [empty, blank, oldClone];
    var focusIdx = needLeadingBlank ? idx + 1 : idx;
    return this._replaceBlocks(idx, 1, inserted, false, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, true, focusIdx,opts?.history));
  };

  DocumentModel.prototype.convertBlockToEmptyParagraph = function (idx, opts) {
    if (!validRange(this.blocks, idx, 1)) return null;
    var old = this.blocks[idx];
    if (old.type === 'paragraph' && old.empty && !old.raw && !old.hadNl && !old.ephemeral) return unchanged(this,idx);
    return this._replaceBlocks(idx, 1, [MF.createEmptyParagraph(old.start || 0)], false, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, true, idx, opts?.history));
  };

  DocumentModel.prototype.removeEmptyBlockAt = function (idx, opts) {
    if (!validRange(this.blocks, idx, 1) || idx === 0) return null;
    var start = this.blocks[idx - 1].type === 'blank' ? idx - 1 : idx;
    if (start > 0) start--; // Anchor onto the preceding real block.
    var anchor = this.blocks[start];
    var keepRaw = anchor.empty ? '' : MF.blockRaw(this.li, anchor);
    return this._replaceRange(start, idx - start + 1, keepRaw, opts && opts.beforeCommit, receipt =>
      this._finishEdit(receipt, true));
  };

  DocumentModel.prototype.mergeBlocks = function (firstIdx, lastIdx, raw, opts) {
    if (!Number.isInteger(lastIdx) || typeof raw !== 'string') return null;
    return this._replaceRange(firstIdx, lastIdx - firstIdx + 1, raw, opts && opts.beforeCommit, receipt => {
      if (opts?.focusEmpty) {
        const empty = receipt.inserted.findIndex(b => b.empty);
        if (empty >= 0) receipt.focusIndex = receipt.idx + empty;
      }
      this._finishEdit(receipt, true, undefined,opts?.history);
      return receipt;
    }, opts?.joinTypes);
  };

  DocumentModel.prototype._finishRangeBatch = function (changes) {
    // Reparse the structural changes together so their boundaries can interact.
    var first = null, end = 0;
    for (var i = 0; i < changes.length; i++) {
      var change = changes[i];
      if (!change.needsContext) continue;
      var idx = this.indexOfId(change.id);
      if (first === null) first = idx;
      end = idx + change.afterCount;
    }
    if (first === null) return null;
    var count = end - first;
    var plan = this._parseReplacement(first, count, this._rawRange(first, count));
    // Align at byte offsets to retain IDs and source slices between matches.
    var old = plan.idx, oldEnd = old + plan.count, offset = 0, oldOffset = 0;
    for (var j = 0; j < plan.blocks.length; j++) {
      var b = plan.blocks[j];
      while (old < oldEnd && oldOffset < offset) oldOffset += MF.blockCharLen(this.li, this.blocks[old++]);
      if (old < oldEnd && offset === oldOffset && sameBlock(this.li, this.blocks[old], b)) {
        plan.blocks[j] = this.blocks[old++];
        oldOffset += MF.blockCharLen(this.li, b);
      }
      offset += MF.blockCharLen(this.li, b);
    }
    if (plan.count === plan.blocks.length &&
        plan.blocks.every(function (b, k) { return b === this.blocks[plan.idx + k]; }, this)) return null;
    return this._replaceBlocks(plan.idx, plan.count, plan.blocks);
  };

  function extendReceipt(range, next) {
    // The envelope is in post-splice coordinates. Extend it in the next splice's
    // input coordinates, then shift its end by that splice's delta.
    var end = Math.max(range.idx + range.insertedCount, next.idx + next.removedCount) + next.delta;
    range.idx = Math.min(range.idx, next.idx);
    range.delta += next.delta;
    range.insertedCount = end - range.idx;
    range.removedCount = range.insertedCount - range.delta;
    range.touchesRefs = range.touchesRefs || next.touchesRefs;
    range.anyHeading = range.anyHeading || next.anyHeading;
    range.newLines = next.newLines;
  }

  // A paragraph between separators, reparsed as one paragraph with the
  // same line count, cannot move any other block. Replay the same disjoint
  // source ranges in either direction. No index (or intervening block) is
  // copied, renumbered or made part of the history entry.
  function paragraphBatch(doc, op, undo) {
    const {paragraphs} = op;
    if (!paragraphs.length) return null;
    const blocks = doc.blocks.slice();
    let previous = -1;
    for (const p of paragraphs) {
      const b = blocks[p.idx];
      if (p.idx <= previous || b?.type !== 'paragraph' || b.id !== p.id ||
          doc.indexOfId(b.id) !== p.idx || MF.blockText(doc.li,b) !== (undo ? p.after : p.before)) return null;
      const raw = undo ? p.before : p.after;
      const next = {...b,raw};
      if (undo && p.original && originalSpan(doc.li,next)) next.raw = null;
      blocks[p.idx] = next;
      previous = p.idx;
    }
    const first = paragraphs[0].idx, end = previous+1;
    const inserted = !first && end === blocks.length ? blocks : blocks.slice(first,end);
    const lines = doc.totalSourceLines();
    const range = makeReceipt(first,end-first,inserted,doc.revision,lines,lines,false,false);
    range.totalReplaced = op.totalReplaced;
    range.fullRefresh = true;
    range.sameBlockOrder = true;
    const staged = Object.assign(Object.create(DocumentModel.prototype),doc,{blocks});
    if (doc.countsReady) {
      staged.charCount += undo ? -op.chars : op.chars;
      staged.wordCount += undo ? -op.words : op.words;
    }
    return {range,staged};
  }

  function structuralBatch(doc, plans, structural) {
    var staged = Object.assign(Object.create(DocumentModel.prototype), {
      li: doc.li, _emptyStates: doc._emptyStates, syntax: doc.syntax,
      blocks: doc.blocks.slice(), idIndex: new MF.BlockIndex(doc.idIndex),
      sourceLines: doc.sourceLines.clone(), refs: doc.refs,
      countsReady: doc.countsReady, charCount: doc.charCount, wordCount: doc.wordCount,
      revision: doc.revision, changeSeq: doc.changeSeq
    });
    var range, batch = [];
    var first = plans[0].idx, span = plans[plans.length - 1].idx - first + 1;
    // Bound extra history for distant matches. Dense structural edits share
    // one splice and one inverse, avoiding repeated suffix and Fenwick rebuilds.
    if (structural >= 32 && span <= plans.length * 16) {
      var combined = [], cursor = first;
      for (var plan of plans) {
        while (cursor < plan.idx) combined.push(doc.blocks[cursor++]);
        for (var block of plan.blocks) combined.push(block);
        cursor++;
      }
      range = staged._replaceBlocks(first, span, combined);
      range.inserted.change.needsContext = true;
      batch.push(range.inserted.change);
    } else {
      for (var step of plans) {
        var receipt = staged._replaceBlocks(step.idx + (range ? range.delta : 0), 1, step.blocks);
        receipt.inserted.change.needsContext = step.needsContext;
        batch.push(receipt.inserted.change);
        if (range) extendReceipt(range, receipt);
        else range = receipt;
      }
    }
    return {staged,range,batch};
  }

  /**
   * The callback receives (raw, block, idx) and returns { text, count } or
   * an iterator yielding fractions of one block before returning that result.
   * It must not mutate the document. All replacements undo together.
   */
  DocumentModel.prototype.applyBatchReplace = function (replaceBlock, opts) {
    return MF.work.finish(this.batchReplaceSteps(replaceBlock,opts));
  };

  // Either drain synchronously or pause between bounded groups of blocks.
  // Nothing has been published at a yield point. Abandoning the iterator
  // or resuming it against a different revision leaves the document intact.
  DocumentModel.prototype.batchReplaceSteps = function* (replaceBlock, opts) {
    const epoch = this.partitionEpoch, current = checkVersion(this);
    var plans = [], total = 0, shift = 0, lineShift = 0, structural = 0;
    let sameLines = true;
    const length = this.blocks.length;
    for (let i = 0; i < length; i++) {
      if (i && i % 512 === 0) {
        yield 0.8*i/length;
        if (!current()) return null;
      }
      const raw = this.searchTextAt(i);
      if (raw == null) continue;
      const b = this.blocks[i];
      let res = replaceBlock(raw,b,i+shift);
      if (typeof res?.next === 'function') {
        let step = res.next();
        while (!step.done) {
          yield 0.8*(i+step.value)/length;
          if (!current()) return null;
          step = res.next();
        }
        res = step.value;
      }
      if (!res?.count || typeof res.text !== 'string' || res.text === raw) continue;
      const base = this.sourceLines.prefix(i) + lineShift;
      const plain = this._plainReplacement(i,1,res.text,base);
      const local = plain || (res.text ? MF.relex(res.text,base,false,this.syntax) : [MF.createEmptyParagraph(base)]);
      local[0].id = b.id;
      plans.push({idx:i,blocks:local,needsContext:!plain,line:base});
      if (!plain) structural++;
      total += res.count;
      shift += local.length - 1;
      lineShift -= this.sourceLines.get(i);
      for (const part of local) lineShift += newlineCount(this.li,part);
      if (lineShift) sameLines = false;
    }
    if (!plans.length || !current()) return null;
    let staged, range, op;
    if (!structural && sameLines) {
      op = {paragraphs:[],epoch,totalReplaced:total,chars:0,words:0};
      for (const {idx,line,blocks} of plans) {
        if (op.paragraphs.length % 512 === 0) {
          yield 0.8 + 0.18*op.paragraphs.length/plans.length;
          if (!current()) return null;
        }
        const b = this.blocks[idx], before = MF.blockText(this.li,b), after = blocks[0].raw;
        op.paragraphs.push(Object.freeze({idx,id:b.id,line,before,after,original:b.raw == null}));
        op.chars += after.length - before.length;
        op.words += MF.countWords(after) - MF.countWords(before);
      }
      yield 0.98;
      if (!current()) return null;
      ({staged,range} = paragraphBatch(this,op,false));
    } else {
      yield 0.8;
      if (!current()) return null;
      const result = structuralBatch(this,plans,structural);
      ({staged,range} = result);
      op = {batch:result.batch,totalReplaced:total};
    }

    const batch = op.paragraphs || op.batch;
    var normalized = this._finishRangeBatch.call(staged, batch);
    if (normalized) {
      batch.push(normalized.inserted.change);
      extendReceipt(range, normalized);
    }
    // A disjoint batch exposes one equivalent splice, including unchanged
    // blocks between its endpoints.
    if (range.idx === 0 && range.insertedCount === staged.blocks.length) {
      range.inserted = staged.blocks;
    } else if (normalized && normalized.idx === range.idx && normalized.insertedCount === range.insertedCount) {
      range.inserted = normalized.inserted;
    } else if (!op.paragraphs && batch.length > 1) {
      range.inserted = staged.blocks.slice(range.idx, range.idx + range.insertedCount);
    }
    range.lineDelta = range.newLines - range.oldLines;
    range.focusIndex = range.idx;
    range.fullRefresh = true;
    range.totalReplaced = total;
    staged._finishEdit(range, false);
    return this._publishBatch(staged,range,current,opts,() => this._record(op,range));
  };

  DocumentModel.prototype._publishBatch = function (staged,range,current,opts,finish) {
    var previous = {
      blocks: this.blocks, idIndex: this.idIndex, sourceLines: this.sourceLines, refs: this.refs,
      charCount: this.charCount, wordCount: this.wordCount,
      revision: this.revision, changeSeq: this.changeSeq, undoStack: this.undoStack, redoStack: this.redoStack
    };
    // Record on separate stacks so history pruning and redo clearing can be rolled back.
    staged.undoStack = previous.undoStack.slice();
    staged.redoStack = previous.redoStack.slice();
    var fields = Object.keys(previous);
    if (opts && typeof opts.beforeCommit === 'function') opts.beforeCommit();
    if (!current()) return null;
    try {
      for (var field of fields) this[field] = staged[field];
      finish();
    } catch (err) {
      for (var field of fields) {
        if (this[field] !== previous[field]) this[field] = previous[field];
      }
      throw err;
    }
    return range;
  };

  function historyRange(li, blocks, index, op, undo) {
    if (!op || !Array.isArray(op.beforeBlocks) || !Array.isArray(op.afterBlocks)) return null;
    var from = undo ? op.afterBlocks : op.beforeBlocks, to = undo ? op.beforeBlocks : op.afterBlocks;
    var idx = index.get(op.id);
    if (!to.length || !validRange(blocks, idx, from.length) ||
        op.beforeCount !== op.beforeBlocks.length || op.afterCount !== op.afterBlocks.length ||
        !from[0] || !to[0] || from[0].id !== op.id || to[0].id !== op.id ||
        (idx ? blocks[idx - 1].id : null) !== op.prevId ||
        (blocks[idx + from.length] ? blocks[idx + from.length].id : null) !== op.nextId) return null;
    for (var k = 0; k < from.length; k++) {
      var live = blocks[idx + k];
      if (!from[k] || live.id !== from[k].id || index.get(live.id) !== idx + k || !sameBlock(li, live, from[k])) return null;
    }
    var ids = new Set();
    for (var j = 0; j < to.length; j++) {
      if (!to[j]) return null;
      var id = to[j].id, pos = index.get(id);
      if (id == null || ids.has(id) || (pos !== undefined && (pos < idx || pos >= idx + from.length))) return null;
      ids.add(id);
    }
    return { idx: idx, count: from.length, blocks: to };
  }

  DocumentModel.prototype._replaySourceHistory = function (op, undo, opts, finish) {
    if (!this.syntaxChanged) return null;
    var steps = op.batch ? (undo ? op.batch.slice().reverse() : op.batch) : op.paragraphs ? [] : [op];
    var text = this.serialize();
    if (op.paragraphs) {
      // A grammar switch invalidates block IDs but not source line numbers.
      const index = new MF.LineIndex(text), parts = [];
      let pos = 0;
      for (const p of op.paragraphs) {
        const at = index.lineStart(p.line), from = undo ? p.after : p.before;
        if (at === undefined || at < pos || !text.startsWith(from,at)) return null;
        parts.push(text.slice(pos,at),undo ? p.before : p.after);
        pos = at + from.length;
      }
      parts.push(text.slice(pos));
      text = parts.join('');
    }
    for (var i = 0; i < steps.length; i++) {
      var step = steps[i];
      if (!step.patchText) return null;
      var li = new MF.LineIndex(text);
      var at = li.lineStart(step.patchLine);
      if (at === undefined) return null;
      var before = step.patchText(undo);
      if (!text.startsWith(before, at)) return null;
      text = text.slice(0, at) + step.patchText(!undo) + text.slice(at + before.length);
    }
    if (!prepareCommit(this,opts?.beforeCommit)) return null;
    var previous = {
      sourceLines: this.sourceLines, partitionEpoch: this.partitionEpoch, li: this.li, blocks: this.blocks, idIndex: this.idIndex, refs: this.refs, _emptyStates: this._emptyStates,
      charCount: this.charCount, wordCount: this.wordCount, countsReady: this.countsReady
    };
    var restoreHistory = preserveEditHistory(this);
    try {
      return finish(this._repartition(text));
    } catch (err) {
      Object.assign(this, previous);
      restoreHistory();
      throw err;
    }
  };

  DocumentModel.prototype._replayHistory = function (undo, opts) {
    var stack = undo ? this.undoStack : this.redoStack, op = stack[stack.length - 1];
    if (!op || this.revision !== (undo ? op.afterRevision : op.beforeRevision)) return null;
    var plan;
    if (op.batch && op.batch.every(step => step.sourceIndex === this.li)) {
      if (!op.batch.length) return null;
      // Validate overlapping ranges against each intermediate state off-document.
      var draft = this.blocks.slice(), index = new MF.BlockIndex(this.idIndex);
      for (var i = 0; i < op.batch.length; i++) {
        var sub = op.batch[undo ? op.batch.length - 1 - i : i];
        plan = historyRange(this.li, draft, index, sub, undo);
        if (!plan) break;
        spliceIndexed(draft, index, plan.idx, plan.count, plan.blocks);
      }
      if (plan) {
        var first = 0, tail = 0;
        while (first < draft.length && draft[first] === this.blocks[first]) first++;
        while (tail < draft.length - first && tail < this.blocks.length - first &&
               draft[draft.length - 1 - tail] === this.blocks[this.blocks.length - 1 - tail]) tail++;
        plan = { idx: first, count: this.blocks.length - first - tail, blocks: draft.slice(first, draft.length - tail) };
      }
    } else if (op.sourceIndex === this.li) {
      plan = historyRange(this.li, this.blocks, this.idIndex, op, undo);
    }
    const future = undo && opts?.future;
    const publish = future && this._prepareDraftRedo(future.idx,future.id,future.initial,future.steps);
    var finish = receipt => {
      if (publish) publish();
      (undo ? this.undoStack : this.redoStack).pop();
      (undo ? this.redoStack : this.undoStack).push(op);
      receipt.revision = this.revision = undo ? op.beforeRevision : op.afterRevision;
      if (receipt.headingMoves) receipt.headingMoves.key = moveKeys.get(op)?.key;
      const caret = undo ? op.carets?.before : op.carets?.after;
      if (plan || caret?.source) receipt.caret = caret;
      if (plan && caret?.source) {
        receipt.sourcePatch = {line:op.patchLine,old:op.patchText(undo),raw:op.patchText(!undo)};
      }
      if (op.batch || op.paragraphs) receipt.totalReplaced = op.totalReplaced;
      return receipt;
    };
    if (op.paragraphs && op.epoch === this.partitionEpoch) {
      const replay = paragraphBatch(this,op,undo);
      if (!replay) return null;
      const blocks = this.blocks, seq = this.changeSeq;
      const current = () => this.blocks === blocks && this.changeSeq === seq && stack.at(-1) === op;
      return this._publishBatch(replay.staged,replay.range,current,opts,() => finish(replay.range));
    }
    return plan ? this._replaceBlocks(plan.idx, plan.count, plan.blocks, true, opts && opts.beforeCommit, finish) :
      this._replaySourceHistory(op, undo, opts, finish);
  };

  DocumentModel.prototype.undo = function (opts) { return this._replayHistory(true, opts); };
  DocumentModel.prototype.redo = function (opts) { return this._replayHistory(false, opts); };

  MF.DocumentModel = DocumentModel;
})(globalThis);
