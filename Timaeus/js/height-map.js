/* Shared Fenwick index for source lines and viewport heights. */
(function (global) {
  'use strict';
  var MF = global.MF || (global.MF = {});
  /* ====================================================================== *
   * Fenwick height map
   * ====================================================================== */
  function HeightMap(size) {
    this.size = size;
    this.h = new Float64Array(Math.max(0, size));
    this.bit = new Float64Array(Math.max(0, size) + 1);
    this.total = 0;
  }

  HeightMap.prototype._bump = function (i, delta) {
    for (var k = i + 1; k <= this.size; k += k & -k) this.bit[k] += delta;
  };

  HeightMap.prototype.set = function (i, v) {
    if (i < 0 || i >= this.size) return;
    var d = v - this.h[i];
    if (d === 0) return;
    this.h[i] = v;
    this.total += d;
    this._bump(i, d);
  };

  HeightMap.prototype.get = function (i) { return (i >= 0 && i < this.size) ? this.h[i] : 0; };

  /** Sum of heights of blocks [0, i). */
  HeightMap.prototype.prefix = function (i) {
    if (i > this.size) i = this.size;
    var s = 0;
    for (var k = i; k > 0; k -= k & -k) s += this.bit[k];
    return s;
  };

  /** Index of the block containing absolute offset y. */
  HeightMap.prototype.indexAt = function (y, skipZero) {
    if (this.size === 0) return 0;
    if (y < 0 || (y === 0 && !skipZero)) return 0;
    if (y >= this.total) return this.size - 1;
    var idx = 0;
    var step = 1;
    while (step <= this.size) step <<= 1;
    for (step >>= 1; step > 0; step >>= 1) {
      var next = idx + step;
      if (next <= this.size && this.bit[next] <= y) { y -= this.bit[next]; idx = next; }
    }
    return idx < this.size ? idx : this.size - 1;
  };

  // Leave a small amount of room for repeated splits. Drop the excess
  // after a large deletion so a small document never pins a large buffer.
  function resized(array, n) {
    if (array?.length === n) return array;
    const capacity = array ? array.buffer.byteLength / Float64Array.BYTES_PER_ELEMENT : 0;
    if (array && n <= capacity && capacity - n <= 2048) return new Float64Array(array.buffer,0,n);
    return new Float64Array(n < 4096 ? n : n + 1024).subarray(0,n);
  }

  HeightMap.prototype._buildBit = function () {
    const n = this.size, bit = this.bit = resized(this.bit,n+1);
    bit.set(this.h,1);
    let total = 0;
    for (let i = 1; i <= n; i++) {
      total += this.h[i-1];
      const parent = i + (i & -i);
      if (parent <= n) bit[parent] += bit[i];
    }
    this.total = total;
    return this;
  };

  // TypedArray.set supports overlapping views, including a right shift
  // into spare capacity. Finish estimates before touching any live data.
  HeightMap.prototype.splice = function (idx, removedCount, inserted, estimate) {
    const end = idx + removedCount, n = this.size - removedCount + inserted.length;
    const carry = new Map();
    if (this.ids) for (let i = idx; i < end; i++) carry.set(this.ids[i],this.h[i]);
    const heights = inserted.map((b,i) => carry.has(b.id) ? carry.get(b.id) : estimate(b,idx+i));
    const h = resized(this.h,n), ids = resized(this.ids,n);
    function shift(next,old) {
      if (!old) return;
      if (next.buffer !== old.buffer) next.set(old.subarray(0,idx));
      next.set(old.subarray(end),idx + inserted.length);
    }
    shift(h,this.h);
    shift(ids,this.ids);
    h.set(heights,idx);
    for (let i = 0; i < inserted.length; i++) ids[idx+i] = inserted[i].id;
    this.size = n;
    this.h = h;
    this.ids = ids;
    return this._buildBit();
  };

  /** Rebuild for a new block count, carrying measured heights across by block id unless reset is set. */
  HeightMap.prototype.rebuild = function (blocks, estimate, reset) {
    var n = blocks.length;
    var carry = null;
    if (!reset && this.ids) {
      carry = new Map();
      for (var i = 0; i < this.ids.length; i++) carry.set(this.ids[i], this.h[i]);
    }
    this.size = n;
    this.h = resized(null,n);
    this.ids = resized(null,n);
    for (var k = 0; k < n; k++) {
      var b = blocks[k];
      this.ids[k] = b.id;
      this.h[k] = (carry && carry.has(b.id)) ? carry.get(b.id) : estimate(b, k);
    }
    return this._buildBit();
  };

  HeightMap.prototype.clone = function () {
    var copy = new HeightMap(0);
    copy.size = this.size;
    copy.total = this.total;
    copy.h = this.h.slice();
    copy.bit = this.bit.slice();
    if (this.ids) copy.ids = this.ids.slice();
    return copy;
  };

  // One transaction changes [start,end) and may move the suffix once.
  // If splice reused storage, move that suffix back before restoring the
  // overwritten entries. Newly allocated arrays can simply be discarded.
  HeightMap.prototype.checkpoint = function (start,end,structural) {
    const {h,ids,bit,total} = this, saved = h.slice(start,end);
    const savedIds = structural && ids?.slice(start,end);
    function restore(old,current,values) {
      if (old.buffer !== current.buffer) return;
      if (old.length !== current.length) old.set(current.subarray(end+current.length-old.length),end);
      old.set(values,start);
    }
    return () => {
      restore(h,this.h,saved);
      if (savedIds) restore(ids,this.ids,savedIds);
      Object.assign(this,{size:h.length,h,ids,bit});
      HeightMap.prototype._buildBit.call(this);
      this.total = total;
    };
  };

  // A splice rewrites only the touched pages and their small directory.
  // Positions within a page stay valid when another page moves.
  const WIDTH = 1024;
  function pageAt(pages,i) {
    let lo = 0, hi = pages.length;
    while (lo+1 < hi) {
      const mid = (lo+hi) >>> 1;
      if (pages[mid].start <= i) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  function replacePages(pages,idx,removed,added,make) {
    const first = pageAt(pages,idx);
    let last = pageAt(pages,idx+Math.max(0,removed-1));
    const start = pages[first]?.start || 0, delta = added-removed;
    const end = () => pages.length ? pages[last].start + pages[last].size : 0;
    if (end()+delta-start < WIDTH/2 && last+1 < pages.length) last++;
    const limit = end()+delta, next = pages.slice(0,first);
    const step = Math.ceil((limit-start)/Math.max(1,Math.ceil((limit-start)/WIDTH)));
    for (let i = start; i < limit; i += step) {
      const size = Math.min(step,limit-i);
      next.push({start:i,size,...make(i,size)});
    }
    for (let k = last+1; k < pages.length; k++) {
      const p = pages[k];
      next.push({...p,start:p.start+delta});
    }
    return next;
  }

  class BlockIndex {
    constructor(other) {
      this.positions = new Map(other?.positions);
      this.pages = other?.pages || [];
      this.bases = other?.bases.slice() || [];
      this.free = other?.free.slice() || [];
    }
    get size() { return this.positions.size; }
    has(id) { return this.positions.has(id); }
    delete(id) { return this.positions.delete(id); }
    get(id) {
      const key = this.positions.get(id);
      return key === undefined ? undefined : this.bases[Math.floor(key/WIDTH)] + key%WIDTH;
    }
    set(id,i) {
      const p = this.pages[pageAt(this.pages,i)];
      this.positions.set(id,p.slot*WIDTH+i-p.start);
      return this;
    }
    *entries() { for (const id of this.positions.keys()) yield [id,this.get(id)]; }
    [Symbol.iterator]() { return this.entries(); }
    rebuild(blocks) {
      this.positions.clear();
      this.pages = [];
      this.bases = [];
      this.free = [];
      this.splice(blocks,0,[],blocks.length);
    }
    splice(blocks,idx,removed,added) {
      for (const b of removed) this.positions.delete(b.id);
      if (added === removed.length) {
        for (let i = idx; i < idx+added; i++) this.set(blocks[i].id,i);
        return;
      }
      const old = this.pages;
      this.pages = replacePages(old,idx,removed.length,added,(start,size) => {
        const slot = this.free.pop() ?? this.bases.length;
        this.bases[slot] = start;
        for (let i = 0; i < size; i++) this.positions.set(blocks[start+i].id,slot*WIDTH+i);
        return {slot};
      });
      for (const p of old) this.bases[p.slot] = -1;
      for (const p of this.pages) this.bases[p.slot] = p.start;
      for (const p of old) if (this.bases[p.slot] === -1) this.free.push(p.slot);
    }
  }

  // Line counts and viewport heights use identical two-level prefix sums.
  class PagedMetrics {
    constructor(pages = []) { this.install(pages); }
    install(pages) {
      this.pages = pages;
      const tail = pages.at(-1);
      this.size = tail ? tail.start+tail.size : 0;
      this.sums = new HeightMap(pages.length);
      for (let i = 0; i < pages.length; i++) this.sums.h[i] = pages[i].map.total;
      this.sums._buildBit();
      return this;
    }
    get total() { return this.sums.total; }
    get(i) {
      const p = this.pages[pageAt(this.pages,i)];
      return p ? p.map.get(i-p.start) : 0;
    }
    set(i,v) {
      const k = pageAt(this.pages,i), p = this.pages[k];
      if (!p) return;
      p.map.set(i-p.start,v);
      this.sums.set(k,p.map.total);
    }
    refresh(i,b,estimate) {
      const p = this.pages[pageAt(this.pages,i)], j = i-p.start;
      if (p.map.ids[j] === b.id) return;
      p.map.ids[j] = b.id;
      this.set(i,estimate(b,i));
    }
    prefix(i) {
      if (i <= 0) return 0;
      if (i >= this.size) return this.total;
      const k = pageAt(this.pages,i), p = this.pages[k];
      return this.sums.prefix(k) + p.map.prefix(i-p.start);
    }
    indexAt(y) {
      if (y <= 0 || !this.size) return 0;
      if (y >= this.total) return this.size-1;
      const k = this.sums.indexAt(y), p = this.pages[k];
      return p.start + p.map.indexAt(y-this.sums.prefix(k),true);
    }
    clone() {
      return new PagedMetrics(this.pages.map(p => ({...p,map:p.map.clone()})));
    }
    checkpoint(start,end,structural) {
      const pages = this.pages;
      // A splice replaces whole pages. The preceding separator may still
      // have been edited in place, so save its value as well.
      const saved = [];
      for (let i = start; i < Math.min(end,structural ? start+1 : end); i++) saved.push(this.get(i));
      return () => {
        this.install(pages);
        saved.forEach((value,i) => this.set(start+i,value));
      };
    }
    rebuild(blocks,estimate,reset) {
      return this.splice(0,this.size,blocks,estimate,reset);
    }
    splice(idx,count,inserted,estimate,reset = false) {
      const old = this.pages, carry = new Map();
      if (!reset) {
        for (let k = pageAt(old,idx); k < old.length && old[k].start < idx+count; k++) {
          const {start,size,map} = old[k];
          for (let i = Math.max(0,idx-start); i < Math.min(size,idx+count-start); i++)
            carry.set(map.ids[i],map.h[i]);
        }
      }
      return this.install(replacePages(old,idx,count,inserted.length,(start,size) => {
        const map = new HeightMap(size);
        map.ids = new Float64Array(size);
        for (let i = 0; i < size; i++) {
          const pos = start+i, j = pos-idx;
          if (j >= 0 && j < inserted.length) {
            const b = inserted[j];
            map.ids[i] = b.id;
            map.h[i] = carry.get(b.id) ?? estimate(b,pos);
          } else {
            const from = pos < idx ? pos : pos+count-inserted.length;
            const p = old[pageAt(old,from)];
            map.ids[i] = p.map.ids[from-p.start];
            map.h[i] = p.map.h[from-p.start];
          }
        }
        return {map:map._buildBit()};
      }));
    }
  }

  MF.BlockIndex = BlockIndex;
  MF.PagedMetrics = PagedMetrics;
  MF.HeightMap = HeightMap;
})(globalThis);
