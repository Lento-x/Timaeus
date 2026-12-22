// Public compatibility fields for the application shell. Only plain block
// records, nested list/table data, reference definitions and arrays use the
// lazy view. Stateful indexes and history expose explicit queries instead.
(function (global) {
  'use strict';
  const MF = global.MF;
  function deny() { throw new TypeError('Document view is read-only'); }

  // Scope proxy identity to a single source index. A full traversal of a
  // previous book can then disappear with that book, tables and all.
  function createReader() {
    // Shard long scans by stable block ID to bound the cost of growing a table.
    const blockViews = [], nestedViews = new WeakMap();
    const readOnly = {
      set: deny, deleteProperty: deny, defineProperty: deny,
      setPrototypeOf: deny, preventExtensions: deny,
      get(target, key, receiver) {
        return view(Reflect.get(target, key, receiver));
      },
      getOwnPropertyDescriptor(target, key) {
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        if (descriptor && 'value' in descriptor) descriptor.value = view(descriptor.value);
        return descriptor;
      }
    };

    function view(value) {
      if (!value || typeof value !== 'object') return value;
      const views = typeof value.id === 'number'
        ? (blockViews[value.id & 63] ??= new WeakMap()) : nestedViews;
      let result = views.get(value);
      if (!result) {
        result = new Proxy(value, readOnly);
        views.set(value, result);
      }
      return result;
    }
    return view;
  }

  function lines(index) {
    return {
      text: index.text, count: index.count,
      lineStart: i => index.lineStart(i), lineEnd: i => index.lineEnd(i),
      get: i => index.get(i), sliceLines: (a, b) => index.sliceLines(a, b)
    };
  }

  function positions(index) {
    return {
      get size() { return index.size; },
      get: id => index.get(id), has: id => index.has(id)
    };
  }

  function sourceLines(index) {
    return {
      get total() { return index.total; },
      get size() { return index.size; },
      get: i => index.get(i), prefix: i => index.prefix(i), indexAt: offset => index.indexAt(offset)
    };
  }

  function history(stack) {
    return { get length() { return stack.length; } };
  }

  function expose(name, field, make) {
    const cache = new WeakMap();
    Object.defineProperty(MF.App.prototype, name, {
      get() {
        const value = this.doc[field];
        if (!value) return value;
        if (!make) return this.readDocumentData(value);
        if (!cache.has(value)) cache.set(value, Object.freeze(make(value)));
        return cache.get(value);
      }
    });
  }

  expose('readDocumentData', 'li', createReader);
  expose('blocks', 'blocks');
  expose('refs', 'refs');
  expose('li', 'li', lines);
  expose('idIndex', 'idIndex', positions);
  expose('_sourceLines', 'sourceLines', sourceLines);
  expose('undoStack', 'undoStack', history);
  expose('redoStack', 'redoStack', history);

  // The editor and finder keep these functions across loads. Resolve the
  // current partition on every call, including after rollback or a new book.
  MF.documentQueries = app => ({
    getDocId: () => app._docId,
    getRevision: () => app.doc.revision,
    getPartitionEpoch: () => app.doc.partitionEpoch,
    blockCount: () => app.doc.blockCount(),
    getBlock: idx => app.readDocumentData(app.doc.getBlock(idx)),
    getBlockText(block) {
      return MF.blockText(app.doc.li, typeof block === 'number' ? app.doc.getBlock(block) : block);
    },
    sourceLineOf: idx => app.doc.sourceLineOf(idx),
    indexOfId: id => app.doc.indexOfId(id)
  });
})(typeof window !== 'undefined' ? window : globalThis);
