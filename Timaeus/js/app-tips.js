/* The three reading aids share one target and one lifetime. Neither the
   transient slip nor a slow lookup is allowed to outlive its manuscript. */
(function (global) {
  'use strict';
  const {App} = global.MF;
  const reference = '.mf-fnref:not(.mf-has-markers) > a';
  const selector = [reference,'.mf-comment:not(.mf-comment-expanded)', '.mf-comment-toggle',
    '.mf-refdef-chip', '.mf-refdef-toggle'].join(',');
  const clamp = (v,min,max) => Math.max(min,Math.min(v,max));
  const gap = 8;

  function label(el) {
    if (el.matches('.mf-refdef-chip,.mf-refdef-toggle')) return 'Base64 图片';
    if (el.dataset.mfCommentEmpty === '1') return '空 HTML 注释';
    const lines = Number(el.dataset.mfCommentLines);
    return lines > 1 ? 'HTML 注释（'+lines+' 行）' : 'HTML 注释';
  }

  function commentTip(tip,el) {
    const tag = (kind,value) => {
      const span = document.createElement('span');
      span.className = 'mf-comment-tip-'+kind;
      span.textContent = value;
      return span;
    };
    const action = el.matches('.mf-refdef-toggle,.mf-comment-toggle') ? '点击收起' : '点击展开';
    tip.classList.toggle('mf-comment-tip-refdef',el.matches('.mf-refdef-chip,.mf-refdef-toggle'));
    tip.replaceChildren(tag('id',label(el)),tag('sep','·'),tag('act',action));
  }

  function noteTip(tip,el,r,note) {
    const available = Math.max(r.top,global.innerHeight-r.bottom)-gap*2;
    const body = tip.querySelector('.note-head'), open = tip.querySelector('button');
    body.replaceChildren(note.lead);
    open.hidden = true;
    const line = parseFloat(getComputedStyle(body).lineHeight);
    const lines = Math.min(5,Math.floor((available-24)/line));
    if (lines < 1) return false;
    tip.style.setProperty('--note-lines',lines);
    if (note.more || body.scrollHeight > body.clientHeight+1) {
      open.hidden = false;
      open.firstChild.data = el === document.activeElement ? '空格展开 · Enter 跳转' : '展开阅读';
      if (tip.offsetHeight > available) tip.style.setProperty('--note-lines',Math.max(1,lines-2));
    }
    return tip.offsetHeight <= available;
  }

  function present(tip,el,note) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (note) {
      if (!noteTip(tip,el,r,note)) return;
    } else commentTip(tip,el);
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const right = r.right+gap, left = r.left-w-gap;
    const flip = right+w > global.innerWidth-gap && left>=gap;
    let x = flip ? left : right, y = r.top+(r.height-h)/2;
    if (note || x+w > global.innerWidth-gap) {
      x = r.left+(r.width-w)/2;
      y = r.bottom+h+2*gap <= global.innerHeight ? r.bottom+gap : r.top-h-gap;
    }
    tip.style.left = Math.round(clamp(x,gap,global.innerWidth-w-gap))+'px';
    tip.style.top = Math.round(clamp(y,gap,global.innerHeight-h-gap)+(note ? 0 : h/2))+'px';
    tip.classList.toggle('flip-left',!note && flip);
    tip.setAttribute('aria-hidden','false');
    if (el === document.activeElement && !el.isContentEditable && !el.hasAttribute('aria-describedby'))
      el.setAttribute('aria-describedby',note ? 'note-summary' : tip.id);
    tip.classList.add('show');
  }

  App.prototype.bindReadingTips = function () {
    this.bindNoteReader();
    const {content,scroller} = this.dom, comment = document.getElementById('comment-hover-tip');
    const peek = document.getElementById('note-peek');
    let target, tip, timer;
    const hide = this.hideReadingTip = () => {
      if (!target) return;
      clearTimeout(timer);
      if (['note-summary',comment.id].includes(target.getAttribute('aria-describedby')))
        target.removeAttribute('aria-describedby');
      target = null;
      tip.classList.remove('show');
      tip.setAttribute('aria-hidden','true');
      if (tip === peek) peek.querySelector('.note-head').replaceChildren();
    };
    const start = e => {
      const el = e.target.closest(selector);
      if (!el || el === target) {
        if (el && tip.classList.contains('show')) clearTimeout(timer);
        return;
      }
      hide();
      if (this.editor.mouseSelecting || this.editor.composing || e.buttons || this._panel) return;
      target = el;
      tip = el.matches(reference) ? peek : comment;
      if (tip === comment) return present(tip,el);
      const editor = this.editor, version = editor.editVersion();
      const current = () => target === el && el.isConnected && this.mode === 'live' &&
        !this._panel && !this._modalResolve && !this.openMenu && !editor.composing && editor.isCurrentEdit(version);
      timer = setTimeout(async () => {
        const note = await this.noteSummary(el.parentElement?.dataset.fnId,current);
        if (current() && note) present(peek,el,note);
      },e.type === 'focusin' ? 0 : 280);
    };
    const leave = e => {
      if (!target || (e.currentTarget === content && !target.contains(e.target)) ||
          target.contains(e.relatedTarget) || peek.contains(e.relatedTarget)) return;
      clearTimeout(timer);
      if (e.type === 'mouseout' && tip === peek && peek.classList.contains('show'))
        timer = setTimeout(hide,160); // allow the pointer to cross the gap
      else hide();
    };
    for (const event of ['mouseover','focusin']) content.addEventListener(event,start);
    for (const event of ['mouseout','focusout']) content.addEventListener(event,leave);
    peek.addEventListener('mouseenter',() => clearTimeout(timer));
    peek.addEventListener('mouseleave',leave);
    peek.addEventListener('click',e => {
      const id = target?.parentElement?.dataset.fnId;
      if (!id || e.button !== 0) return;
      hide();
      if (e.ctrlKey || e.metaKey) this.scrollToAnchor('fn-'+id);
      else this.readNote(id);
    });
    scroller.addEventListener('scroll',hide,{capture:true,passive:true});
    document.addEventListener('mousedown',e => {
      if (peek.contains(e.target)) e.preventDefault();
      else hide();
    },true);
    document.addEventListener('keydown',e => {
      if (!e.isComposing && e.keyCode !== 229 && !this.editor.composing) {
        if (e.key === ' ' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
            !e.target.isContentEditable && e.target.matches?.(reference)) {
          e.preventDefault();
          e.stopPropagation();
          return this.readNote(e.target.parentElement.dataset.fnId);
        }
        if (!target || e.key === 'Control' || e.key === 'Meta') return;
        if (e.key === 'Escape' && tip.classList.contains('show')) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
      hide();
    },true);
    global.addEventListener('blur',hide);
    global.addEventListener('resize',hide);
  };
})(typeof window !== 'undefined' ? window : globalThis);
