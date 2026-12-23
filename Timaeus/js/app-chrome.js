/*!
 * Timaeus - UI chrome, sidebar, settings, dialogs & menus
 */
(function (global) {
  'use strict';

  var MF = global.MF;
  var PF = global.PF;
  var App = MF && MF.App;
  if (!App) return;
  var H = App._internal;
  var byId = H.byId;
  var DEFAULTS = H.DEFAULTS;
  var THEME_NAMES = H.THEME_NAMES;
  var TYPORA_THEME_NAMES = { github: 'GitHub', newsprint: 'Newsprint', night: 'Night', pixyll: 'Pixyll', whitey: 'Whitey' };


  const formats = MF.commands.format;
  const headings = Array.from({length:6}, (_, i) => formats['h'+(i+1)]);
  var HELP_GROUPS = [
    {
      cat: 'shortcuts', title: '文件与工作区',
      items: [
        { label: '新建文档', keys: ['Ctrl', 'N'] },
        { label: '新建独立窗口', keys: ['Ctrl', 'Shift', 'N'] },
        { label: '切换文档窗口', keys: ['Ctrl', 'F6'], altKeys: ['Ctrl', 'Shift', 'F6'] },
        { label: '在正文与顶部工具栏之间切换', keys: ['F6'], note: '显示工具栏时可用。左右键选命令，下键展开菜单。Esc 逐层退出，F6 返回文稿。' },
        { label: '打开文件（可多选，分窗口打开）', keys: ['Ctrl', 'O'] },
        { label: '打开文件夹工作区', keys: ['Ctrl', 'Shift', 'O'] },
        { label: '保存当前文档', keys: ['Ctrl', 'S'] },
        { label: '另存为', keys: ['Ctrl', 'Shift', 'S'], note: '保存成功后，当前窗口改用新文件。' },
        { label: '恢复稿件', code: '偏好设置 → 隐私与恢复', note: '打开「管理恢复草稿」，选择「恢复为副本」。需事先开启崩溃恢复并成功备份。' },
        { label: '打印文档', keys: ['Ctrl', 'P'] },
        { label: '打开偏好设置', keys: ['Ctrl', ','] },
        { label: '操作指南与快捷键', keys: ['F1'], altKeys: ['Ctrl', '?'] },
        { label: '关闭当前窗口', keys: ['Ctrl', 'W'] },
        { label: '退出程序', keys: ['Ctrl', 'Q'] }
      ]
    },
    {
      cat: 'shortcuts', title: '编辑与查找替换',
      items: [
        { label: '撤销（含拆分、合并和全文替换）', keys: ['Ctrl', 'Z'] },
        { label: '重做', keys: ['Ctrl', 'Shift', 'Z'], altKeys: ['Ctrl', 'Y'], note: '实时模式和源码模式均可使用这两组快捷键。' },
        { ...MF.commands.find, note:'大小写 Alt+C · 全字 Alt+W · 正则 Alt+R' },
        { ...MF.commands.replace, note:'Enter 替换单处 · Ctrl+Enter 预览全文匹配，确认后一次替换' },
        { label: '跳至下一处 / 上一处匹配', keys: ['F3'], altKeys: ['Shift', 'F3'] },
        { label:'复制选区', keys:['Ctrl','C'], note:'同时复制文字和可用的富文本。粘回 Timaeus 时尽量保留 Markdown。' },
        { label:'复制为纯文本', code:'右键菜单或编辑菜单', note:'只复制选中文字。源码、代码和公式编辑框中的标记按原文保留。' },
        { label:'复制为 Markdown', keys:['Ctrl','Shift','C'], note:'保留标记和链接地址。未选中时复制当前区块，源码模式下复制当前行。' },
        { label: '粘贴为纯文本', keys: ['Ctrl', 'Shift', 'V'] },
        { label: '作为 Markdown 粘贴（按源码解析渲染）', keys: ['Ctrl', 'Alt', 'V'] },
        { label: '段落内硬换行（不新建段落）', keys: ['Shift', 'Enter'] },
        { label: '完成代码块/公式块编辑并续写新段', keys: ['Ctrl', 'Enter'] }
      ]
    },
    {
      cat: 'shortcuts', title: '段落与块级结构',
      items: [
        { label: '普通段落（取消当前标题样式）', keys: formats.paragraph.keys },
        { label: '一级至六级标题（再按退回正文）', keys: ['Ctrl', '1…6'],
          aliases: headings.map(h => h.label+' '+h.shortcut).join(' ') },
        formats.list, formats.olist,
        { label: '任务列表 / 切换待办复选框', keys: formats.tasklist.keys },
        { label: '列表增加缩进 / 嵌套子列表（一级 → 二级 → 三级…）', keys: ['Tab'], altKeys: formats.indent.keys, note: '亦可使用顶部工具栏缩进按钮、「正文/列表」菜单或列表项右键菜单' },
        { label: '列表减少缩进 / 提升列表层级', keys: ['Shift', 'Tab'], altKeys: formats.outdent.keys, note: '在最外层减少缩进，这一项就会退回正文。' },
        { label: '引用块（再按取消引用）', keys: formats.quote.keys },
        { label: '插入 / 转换表格', keys: formats.table.keys },
        { label: '插入代码块', keys: formats.codeblock.keys },
        { label: '插入数学公式块（$$）', keys: formats.mathblock.keys },
        { label: '插入水平分隔线（---）', keys: formats.hr.keys },
        { label: '插入 HTML 注释（<!-- -->）', keys: formats.comment.keys },
        { label: '插入 Mermaid 图表 / 脚注定义 / 前置元数据 (YAML)', code: '顶部「插入」菜单', note: '也可通过系统菜单栏「段落」快速插入上述扩展块级语法' }
      ]
    },
    {
      cat: 'shortcuts', title: '行内格式与多媒体',
      items: [
        formats.bold, formats.italic, formats.underline, formats.strike, formats.code,
        { label: '高亮标记', keys: formats.mark.keys },
        { label: '行内数学公式（$...$）', keys: formats.mathinline.keys, note: '选中文本直接转为公式，未选中则弹窗输入 LaTeX。双击已有公式可编辑' },
        { label: '插入或编辑超链接', keys: formats.link.keys },
        { label: '插入脚注引用（光标触及时展开 [^ 和 ] 界定符）', keys: formats.footnote.keys },
        { label: '插入图片地址', keys: formats.image.keys }
      ]
    },
    {
      cat: 'shortcuts', title: '视图、主题与阅读模式',
      items: [
        { ...MF.commands.source, note:'只看源文或直接修改 Markdown 标记。支持跨段选取、删除和粘贴。Ctrl+A 全选源码，再按 '+MF.commands.source.shortcut+' 返回实时模式。' },
        { ...MF.commands.back, note:'从大纲、脚注、文内链接或查找回到刚才读到的原句。Esc 关闭查找会停在当前结果。同一次查找只需返回一次。' },
        { label: '显示 / 隐藏侧边栏', keys: ['Ctrl', '\\'], note: '宽度超过 900 像素时，有章节的文稿会自动展开大纲。无标题或只有开篇标题时可手动展开。' },
        { label: '在大纲中筛选和跳转', keys: ['Ctrl', 'Shift', '1'], note: '输入标题中的文字，按 ↓ 进入结果，按 Enter 跳转。Esc 回到原处。' },
        { label: '侧边栏：切换至「文件」树视图', keys: ['Ctrl', 'Shift', '2'] },
        { label: '专注模式（弱化非当前段落）', keys: ['F8'] },
        { label: '打字机模式（光标保持纵向居中）', keys: ['F9'] },
        { label: '切换阅读主题', keys: ['Ctrl', 'Shift', 'L'] },
        { label: '放大 / 缩小 / 重置正文字号', keys: ['Ctrl', '+ / - / 0'], note: '亦支持按住 Ctrl 滚动鼠标滚轮缩放' },
        { label: '跳至文档顶部 / 底部', keys: ['Ctrl', 'Home / End'] }
      ]
    },
    {
      cat: 'syntax', title: '正文和 Markdown 标记',
      items: [
        { label: '直接写正文', code: '*  _  ~  ==  #  >  -  [^1]', note: '在正文中直接输入这些符号时，会按可见文字保留。需要时，源码会自动补上转义符 \\。' },
        { label: '修改淡色标记', code: '把光标移进格式', note: '靠近粗体、链接或脚注时会显示 Markdown 标记。单击标记或用方向键移进去修改，也可用工具栏、快捷键或源码模式。' },
        { label: '取消转义', code: '\\* · \\# · \\~ · \\=', note: '移到符号旁，删除淡色的 \\，这段文字会按 Markdown 重新解析。在符号后按 Backspace 则删除符号本身。' },
        { label: '调整标题和引用层级', code: '### 标题 · > 引用', note: '进入段落后，在行首增删 # 或 >。删掉前缀可以退回普通段落。' }
      ]
    },
    {
      cat: 'syntax', title: '常用格式与扩展语法',
      items: [
        { label: '行内格式', code: '** 或 __ · * 或 _ · ~~ 或 ~ · == · ` · <u>', note: '修改或删去淡色标记就能更改格式。按 Ctrl+Z 可恢复原标记和光标。' },
        { label: '超链接和引用式链接', code: '[轻舟](地址) · [轻舟][标签]', note: '可以就地修改链接文字、地址或引用标签。尖括号自动链接会显示 < >，直接写出的网址可按普通文字编辑。' },
        { label: '图片', code: '![描述](路径) · ![描述][标签]', note: '单击图片或把光标移到旁边，上方会显示源码。删除 ! 可转为链接。很长的内嵌 Base64 数据会折叠显示。' },
        { label: '脚注引用和定义', code: '[^1] · [^1]: 注文', note: '按住 Ctrl 单击脚注序号可跳到定义。返回原句可使用底部的返回按钮。' },
        { label: '有序、无序和任务列表', code: 'Tab · Shift+Tab', note: '用 Tab 或 Ctrl+] 缩进成子列表，用 Shift+Tab 或 Ctrl+[ 减少缩进。' },
        { label: '编辑表格', code: 'Ctrl+T · 单元格右键菜单', note: '可跨单元格拖选文字加格式。滚动长表格时，表格工具会停在上方。' },
        { label: '代码、Mermaid 图表和 KaTeX 公式', code: '工具栏 → 插入', note: '可以插入代码块、流程图、行内公式和公式块，也可以插入 HTML 注释、脚注定义和 YAML 前置元数据。' },
        { label: '给选中文字加括号或引号', code: '【 ( 「 《 “ [', note: '选中文字后按左括号或左引号，成对插入可见符号，保留原有格式。' }
      ]
    },
    {
      cat: 'tips', title: '侧边栏与大纲',
      items: [
        { label: '浏览文件和最近文稿', code: '↑ ↓ · Home / End · ← →', note: '在侧边栏文件列表或首页最近记录中，上下键换行，左右键选择当前窗口或新窗口，Enter 打开。' },
        { label: '调整侧边栏宽度', code: '拖动右边缘', note: '软件会记住调整后的宽度。双击分界线恢复默认宽度。' },
        { label: '跳转到标题并定位光标', code: '单击标题文字', note: '光标移到标题文字开头，源码模式会跳过行首的 # 和空格。窄窗口会自动收起侧边栏。' },
        { label: '用键盘浏览大纲', code: '↑ ↓ · Home / End · ← →', note: '上下移动，Home 和 End 到首末项。左右收起或展开分支，按 Enter 跳转。' },
        { label: '阅读时访问链接和任务', code: 'Tab · Enter · 空格', note: '从本页起用 Tab 选择，Enter 打开链接或脚注，空格勾选任务。' },
        { label: '展开或收起子标题', code: '单击标题左侧箭头', note: '收起上级标题后，下级标题各自的折叠状态会保留。' },
        { label: '全部收起 / 全部展开', code: '单击顶部双箭头', note: '有分支展开时全部收起。所有分支都收起时全部展开。' },
        { label: '查找折叠中的标题', code: '在大纲顶部筛选', note: '清空筛选框即可恢复原来的折叠状态。' }
      ]
    },
    {
      cat: 'tips', title: '实时模式下的段落、列表与引用',
      items: [
        { label: '创建与调整多级嵌套列表（二级、三级及更深层级）', keys: ['Tab'], altKeys: ['Shift', 'Tab'], note: '在非首项的列表项中按 Tab 或 Ctrl+] 缩进为下一级子列表，按 Shift+Tab 或 Ctrl+[ 升级回上一级；顶部工具栏与右键菜单也提供直观的缩进/升级入口，块级按钮会实时显示当前层级（如「无序 · 2级」）。' },
        { label: '退出列表与删除空行', keys: ['Backspace'], altKeys: ['Enter'], note: '清空列表项后按 Backspace 或 Enter：子列表会先提升一级，顶层列表项会转为独立正文空行；再按 Backspace 即可自然删除该空行并回到上方区块。' },
        { label: '为多个段落设置格式', code: '跨段选取后应用格式', note: '选中多段正文按 Ctrl+Shift+Q，合成一个引用块，保留段落间隔。转换为代码块也会合并所选段落。' },
        { label: '在引用中另起一段', keys: ['Enter'], note: '新段落保留当前引用层级。连续回车可以留出空段。按 Shift+Enter 可在段内换行。' },
        { label: '逐层退出引用', keys: ['Backspace'], note: '在段首按一次退格键，只退出一层引用。回到正文后再按一次，可接到上一段末尾。空段也可以移出引用，留作批注。' },
        { label: '将下段接入引用', keys: ['Delete'], note: '在段末按删除键，下一段文字接到光标处，沿用当前引用层级。遇到表格、列表或代码块时会保留其结构。' },
        { label: '在代码块内换行', keys: ['Enter'], note: '按 Ctrl+Enter 离开代码块，在下方另起一段。' }
      ]
    },
    {
      cat: 'tips', title: '工具栏与常用操作',
      items: [
        { label: '精简工具栏', code: '偏好设置 → 阅读与排版', note: '宽窗也可用「更多」展开或收起次要命令。底部「工具栏」控制整行显示。' },
        { label: '用键盘打开右键菜单', keys: ['Shift','F10'], note: '用方向键选择命令，按 Enter 执行，按 Esc 返回原来的选区。' },
        { label: '打开超链接或跳转到脚注定义', code: 'Ctrl + 单击', note: '普通单击或移近脚注序号可修改 [^6] 等标记。按住 Ctrl 单击可跳转到对应定义。' },
        { label: '截图自动落盘', code: 'Ctrl + V 粘贴剪贴板图片', note: '自动存入文档同目录的 .assets/ 并插入相对路径' },
        { label: '修改已渲染格式源码或公式', code: '光标移近文本 / 双击行内公式', note: '光标靠近自动浮现源码定界符；双击公式弹窗编辑' },
        { label: '展开或收起表格工具', code: '单击工具栏右端', note: '光标进入表格时，工具栏浮在表格上方。空间不足时会移到下方或视口边缘。点右端箭头临时收起，再点小表格图标展开。离开表格后自动隐藏。' },
        { label: '跨单元格设置格式', code: '拖选后使用工具栏或快捷键', note: '在表格中，加粗、斜体、高亮、删除线、下划线和行内代码只作用于各格内选中的文字。按 Ctrl+Z 一次撤销。' },
        { label: '在表格内移动和添行', code: 'Tab · Shift+Tab · Enter', note: '用 Tab 前进，Shift+Tab 后退。在表尾按 Tab 或 Enter 会新增一行。单元格右键菜单中也有表格操作。' },
        { label: '拖放打开或插图', code: '拖入多个 .md 文件或图片', note: '拖入多个文档自动在多窗口同时打开；编辑中拖入图片直接插入正文' },
        { label: '多窗口同时阅读与编辑', code: 'Ctrl+O / 侧边栏 Ctrl+单击', note: '已打开文档时再打开其他文件自动新建窗口；文件树悬停按钮或中键也可新窗口打开' },
        { label: '查看文件位置和文稿统计', code: '底部路径或字数', note: '单击路径在资源管理器中定位文件。单击统计数字可查看行数、阅读时间和当前渲染情况。' }
      ]
    }
  ];

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }


  /* ---------------- modes / theme / sidebar (Outline + Files) ---------------- */
  // Commit and translate the live endpoints under the old grammar. A modal
  // can outlive several reparses, so keep only the first source position.
  App.prototype.changeSyntax = function (apply) {
    const previous = this._settingsPrevious || this._helpPrevious;
    const point = previous ? previous.position : livePosition(this);
    if (!this.commitActiveEdit()) return false;
    const source = point && this.editor.sourcePosition(point);
    if (point && previous) {
      previous.position = null;
      previous.source = source;
      previous.version = MF.DocumentSession.sourceVersion(this);
    }
    apply();
    this.editor.clearDocSelection(false);
    var oldTop = this.virt.visibleRange().first;
    var anchor = this.doc.sourceLineOf(Math.max(0, oldTop));
    var repartitioned = this.doc.setSyntax(this.settings);
    this.virt.setDocument(this.li, this.doc.blocks, true);
    if (repartitioned) {
      var idx = this.doc.sourceLines.indexAt(anchor - 1);
      if (idx !== oldTop) this.virt.scrollToIndex(idx, 'start');
      this.editor.lastIndex = -1;
      this.buildOutline();
      this.updateStatus(true);
      if (this.finder) this.finder.onDocumentEdit();
    }
    if (source && !previous) this.editor.restoreSourcePosition(source);
    return true;
  };

  // Return an explicit handoff to the current editing surface or the reader.
  App.prototype.focusDocument = function () {
    if (this.dom.welcome.offsetHeight) return this.dom.welcome.querySelector('.primary').focus();
    if (this.mode === 'source') return this.sourcePane.cm.focus();
    const block = this.virt.getMountedElement(this.editor.editing);
    const field = this.editor.rawHistoryInput(block) || block?.querySelector('.mf-view');
    (field || this.dom.scroller).focus({preventScroll:true});
  };

  // PageUp/PageDown need a scroll target. Leave any focused control alone.
  App.prototype.focusReader = function () {
    const scroller = this.dom.scroller, page = scroller?.ownerDocument;
    if (this.mode !== 'live' || !page) return;
    if (page.activeElement === page.body || page.activeElement?.closest('#source-pane')) {
      scroller.focus({preventScroll:true});
    }
  };

  // One mounted block may span many pages. Starting Tab traversal at its
  // first DOM link can pull the reader back to the beginning of a chapter.
  App.prototype.tabFromPage = function (e) {
    const {scroller,content} = this.dom;
    if (e.target !== scroller || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !scroller.scrollTop) return;
    const page = scroller.getBoundingClientRect();
    for (const el of content.querySelectorAll('a[href],button:enabled,input:enabled,textarea:enabled,summary,[tabindex],[contenteditable=true]')) {
      if (el.tabIndex < 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom <= page.top || !rect.height) continue;
      if (rect.top >= page.bottom) break;
      el.focus({preventScroll:true});
      if (el === document.activeElement) return e.preventDefault();
    }
    const next = document.querySelector('#statusbar button:enabled:not(.hidden)');
    if (next?.getClientRects().length) {
      next.focus({preventScroll:true});
      e.preventDefault();
    }
  };

  App.prototype.setMode = async function (m) {
    if (this.mode === m || !this.dom.loading.classList.contains('hidden')) return;
    if (m === 'source' && !this.blocks.length) {
      if (!await this.newFile() || !this.blocks.length) return;
    }
    const source = m === 'source';
    let ticket, prepared, position;
    try {
      if (source) this.sourcePane ||= new MF.SourcePane(this);
      if (source && MF.SourcePane.large(this.doc.totalSourceLines())) {
        if (!this.commitActiveEdit({keepEditing:true})) return;
        const session = MF.DocumentSession, version = session.sourceVersion(this);
        ticket = ++this._openToken;
        this.sourcePane.preparing = ticket;
        const current = () => ticket === this._openToken && session.isSourceCurrent(this,version);
        this.showLoading('正在准备源码…',0);
        const steps = this.sourcePane.prepare(this.doc.serialize(),this.doc.li,true);
        prepared = await MF.work.inSlices(steps,current,p => this.setLoadProgress(p));
        await this.waitForLoadClick(ticket);
        if (!prepared || !current()) return;
      }
      // Capture the most recent selection only once the new view is ready.
      position = source ? this.editor.livePosition() : this.sourcePane.livePosition();
      const anchor = this.editor.isEditing() ? this.editor.editing : this.virt.visibleRange().first;
      if (!this.commitActiveEdit()) return;
      this._displayMode(m,position,anchor,prepared);
    } catch (error) {
      if (!source) throw error;
      this._sourceFailed(error,position);
    } finally {
      if (ticket && ticket === this._openToken) this.hideLoading();
      if (ticket && this.sourcePane?.preparing === ticket) {
        if (this.mode === 'live') this._hideSource();
        else this.sourcePane.preparing = null;
      }
    }
  };

  App.prototype._hideSource = function () {
    this.sourcePane.preparing = null;
    try { this.sourcePane.hide(); }
    catch (error) {
      // A failed swap can also prevent resetting to a blank document.
      console.error('Could not reset source pane',error);
      this.sourcePane = null;
    }
  };

  // The model is authoritative after a commit, a book change or a replay.
  // A broken view must never accept input for the previous version.
  App.prototype._sourceFailed = function (error,position) {
    console.error('Could not display source',error);
    if (this.mode === 'source') this._displayMode('live',position);
    this.toast('源码无法显示，文稿已保留，已返回正文。','error');
  };

  App.prototype._displayMode = function (m,position,anchor,prepared) {
    const source = m === 'source';
    this.editor.clearDocSelection(false);
    this.hideFloatingBar();
    this.mode = m;
    document.body.classList.toggle('source-mode', source);
    this.dom.stMode.textContent = source ? '源码' : '实时';
    if (source) {
      this.sourcePane.load(this.doc.sourceLineOf(Math.max(0,anchor))-1,true,this.editor.sourcePosition(position),prepared);
      this.updateFormatButtons({});
    } else {
      this._hideSource();
      // Source receipts have already updated the hidden live view. Keep
      // measured heights and mounted blocks when returning to the page.
      this.virt.render(true);
      this.focusReader();
      if (this.blocks.length && position) this.editor.restoreStructuralCaret(position);
    }
    this.updateChrome();
    this.updateStatus();
    this.updateScrollStatus();
    if (this.finder?.isOpen()) this.finder.paintHighlights();
  };
  App.prototype.toggleSource = function () {
    this.closeSettings();
    this.closeHelp();
    return this.setMode(this.mode === 'live' ? 'source' : 'live');
  };

  App.prototype.toggleFocusMode = function () {
    this.settings.focusMode = !this.settings.focusMode;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    this.toast(this.settings.focusMode ? '已开启专注模式 (F8)' : '已关闭专注模式');
  };
  App.prototype.toggleTypewriter = function () {
    this.settings.typewriter = !this.settings.typewriter;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    if (this.settings.typewriter && this.editor) this.editor.keepTypewriterScroll();
    this.toast(this.settings.typewriter ? '已开启打字机模式 (F9)' : '已关闭打字机模式');
  };
  App.prototype.toggleToolbar = function () {
    this.settings.showToolbar = this.settings.showToolbar === false;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    this.virt.invalidateAll();
  };

  App.prototype.setTheme = function (t) {
    var imported = isTyporaTheme(t) && this.typoraThemes?.[t.slice(7)];
    if (!imported && (typeof t !== 'string' || !Object.prototype.hasOwnProperty.call(THEME_NAMES, t))) t = DEFAULTS.theme;
    // A colour change needn't end the draft or collapse its selection. Keep
    // the same refusal for IME and drafts that cannot be read back safely.
    if (this.editor.composing || this.sourcePane?.composing) return false;
    try {
      if (this.editor.hasUncommittedChanges() && !this.editor.snapshotEdit()) return false;
    } catch (_) {
      this.toast('暂时无法读取正在编辑的内容，已保留当前主题。');
      return false;
    }
    this.settings.theme = t;
    this.saveSettings();
    this.applyTheme(t);
    this.syncSettingsUI();
    this.refreshSettingsView();
    return true;
  };
  function isTyporaTheme(t) { return typeof t === 'string' && t.startsWith('typora:') && t.length > 7; }

  App.prototype.themeForDisplay = function () {
    var theme = this.settings.theme;
    return this._typoraReady && isTyporaTheme(theme) && !this.typoraThemes?.[theme.slice(7)]
      ? DEFAULTS.theme : theme;
  };
  App.prototype.applyTheme = function (t) {
    var vars = isTyporaTheme(t) && this.typoraThemes?.[t.slice(7)];
    if (isTyporaTheme(t) && !vars) {
      if (!this._typoraReady) return;
      t = DEFAULTS.theme;
    }
    var root = document.documentElement;
    if (this._themeKeys) { this._themeKeys.forEach(function (k) { root.style.removeProperty(k); }); this._themeKeys = null; }
    if (vars) {
      this._themeKeys = Object.keys(vars);
      this._themeKeys.forEach(function (k) { root.style.setProperty(k, vars[k]); });
    }
    root.setAttribute('data-theme', vars ? 'typora' : t);
    if (this.sourcePane?.active) this.sourcePane.layout();
    if (global.mermaid) {
      var theme = vars ? vars['--mermaid-theme'] || 'default' : (/^(dark|nord|terminal)$/.test(t) ? 'dark' : 'default');
      try { global.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme }); } catch (e) {}
    }
    if (PF.setThemeBg) {
      try {
        var rgb = getComputedStyle(document.body).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        var bg = rgb ? '#' + rgb.slice(1).map(function (n) { return Number(n).toString(16).padStart(2, '0'); }).join('') : null;
        Promise.resolve(PF.setThemeBg(bg)).catch(function () {});
      } catch (e) {}
    }
  };
  App.prototype.loadTyporaThemes = async function () {
    var raw;
    try { raw = await PF.typoraRaw(); } catch (e) {}
    if (raw && raw.files) {
      this.typoraThemes = Object.create(null);
      Object.keys(raw.files).forEach(function (key) {
        if (key.indexOf('/') >= 0 || !/\.css$/.test(key) || /\.dark\.css$/.test(key)) return;
        try {
          this.typoraThemes[key.replace(/\.css$/, '')] = MF.Typora.compile(MF.Typora.resolve(raw.files[key], raw.files, key, 0));
        } catch (e) {}
      }, this);
    }
    this._typoraReady = true;
    this.applyTheme(this.settings.theme);
    this.buildThemeMenu();
    this.syncSettingsUI();
    this.refreshSettingsView();
  };
  App.prototype.themeName = function (t) {
    if (Object.prototype.hasOwnProperty.call(THEME_NAMES, t)) return THEME_NAMES[t];
    var name = t && t.indexOf('typora:') === 0 ? t.slice(7) : t;
    if (!name) return THEME_NAMES.light;
    var key = name.toLowerCase();
    return Object.prototype.hasOwnProperty.call(TYPORA_THEME_NAMES, key)
      ? TYPORA_THEME_NAMES[key] : name.charAt(0).toUpperCase() + name.slice(1);
  };
  App.prototype.toggleTheme = function () { this.toggleMenu('theme-menu', true); };

  // Sidebar, settings and help expose the same tablist keyboard contract.
  function tabKeys(list) {
    list.addEventListener('keydown',e => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const vertical = list.getAttribute('aria-orientation') === 'vertical';
      const tabs = [...list.querySelectorAll('[role=tab]')];
      let i = tabs.indexOf(e.target);
      if (i < 0) return;
      if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = tabs.length-1;
      else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) i = (i+tabs.length-1)%tabs.length;
      else if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) i = (i+1)%tabs.length;
      else return;
      e.preventDefault();
      tabs[i].focus();
      tabs[i].click();
    });
  }

  function cycleModalFocus(layer,e) {
    const controls = [...layer.querySelectorAll('button:enabled,input:enabled,select:enabled,[tabindex="0"]')]
      .filter(el => el.tabIndex >= 0 && el.getClientRects().length && (el.type !== 'radio' || el.checked));
    if (document.activeElement === controls[e.shiftKey ? 0 : controls.length-1] ||
        !controls.includes(document.activeElement)) {
      e.preventDefault();
      controls[e.shiftKey ? controls.length-1 : 0]?.focus();
    }
  }

  App.prototype.bindSidebar = function () {
    var self = this, d = this.dom;
    this._folded = new Set();
    tabKeys(d.outline.querySelector('[role=tablist]'));
    document.addEventListener('focusout', e => {
      if (d.outline.contains(e.relatedTarget) && !d.outline.contains(e.target) && !e.target.closest('.modal-layer,#settings')) {
        this._beforeSidebar = this.chromeFocus(e.target);
      }
    });
    d.outline.addEventListener('keydown', e => {
      if (e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (global.innerWidth <= 900) this.toggleOutline();
        if (this.sourcePane?.active) this.sourcePane.cm.focus();
        else this.restoreChromeFocus(this._beforeSidebar);
        this._beforeSidebar = null;
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Enter') return;
      const up = e.key === 'ArrowUp';
      if (e.target === d.outlineFilter) {
        e.preventDefault();
        const list = this._outlineView;
        const i = up ? list.rows.length-1 : 0;
        if (e.key === 'Enter' && list.rows[i]) this.focusOutlineHeading(list.rows[i].id);
        else list.focusRow(i);
      } else if (e.target === d.filesFilter) {
        e.preventDefault();
        const item = [...d.filesList.querySelectorAll('.file-item')].at(up ? -1 : 0);
        if (e.key === 'Enter') item?.click();
        else item?.focus();
      }
    });
    const grip = byId('sidebar-grip');
    let preferred = 264;
    try { preferred = Number(localStorage.getItem('timaeus.sidebarWidth')) || preferred; } catch (_) {}
    const resize = (width, persist) => {
      const max = Math.max(210, Math.min(innerWidth - 40, innerWidth > 900 ? innerWidth - 560 : 540));
      const size = Math.round(Math.max(210, Math.min(max, width)));
      d.outline.style.setProperty('--sidebar-width', size + 'px');
      grip.setAttribute('aria-valuemin', 210);
      grip.setAttribute('aria-valuemax', max);
      grip.setAttribute('aria-valuenow', size);
      if (persist) {
        preferred = size;
        try { localStorage.setItem('timaeus.sidebarWidth', size); } catch (_) {}
      }
    };
    resize(preferred);
    window.addEventListener('resize', () => {
      resize(preferred);
      // A docked outline becomes an overlay when the window narrows.
      if (d.findbar.contains(document.activeElement)) this.closeOverlaySidebar();
    });
    grip.onpointerdown = e => {
      if (e.button || !e.isPrimary || grip.classList.contains('dragging')) return;
      e.preventDefault();
      const start = d.outline.offsetWidth - e.clientX;
      const drag = new AbortController();
      const opts = {signal:drag.signal, capture:true};
      const finish = event => {
        if (event.pointerId != null && event.pointerId !== e.pointerId) return;
        drag.abort();
        grip.classList.remove('dragging');
        document.body.classList.remove('resizing-sidebar');
        resize(event.type === 'pointerup' ? start + event.clientX : d.outline.offsetWidth, true);
      };
      grip.classList.add('dragging');
      document.body.classList.add('resizing-sidebar');
      if (e.buttons) grip.setPointerCapture(e.pointerId);
      window.addEventListener('pointermove', event => {
        if (event.pointerId === e.pointerId) resize(start + event.clientX);
      }, opts);
      for (const name of ['pointerup','pointercancel','blur']) window.addEventListener(name,finish,{signal:drag.signal});
      grip.addEventListener('lostpointercapture',finish,opts);
    };
    grip.ondblclick = () => resize(264,true);
    grip.onkeydown = e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      resize(d.outline.offsetWidth + (e.key === 'ArrowLeft' ? -12 : 12), true);
    };
    byId('outline-fold').onclick = () => {
      self.outlineQuery = '';
      d.outlineFilter.value = '';
      const branches = self.outline.filter(o => o.branch);
      const collapse = branches.some(o => !self._folded.has(o.id));
      self._folded = new Set(collapse ? branches.map(o => o.id) : []);
      self.renderOutline(true);
    };
    // Keep the editor selection available until the jump captures it.
    d.outlineList.addEventListener('mousedown', e => {
      if (e.button === 0 && e.target.closest('.ol-item')) e.preventDefault();
    });
    d.outlineList.addEventListener('click', function (e) {
      const turn = e.target.closest('button.ol-turn');
      if (turn) {
        const key = +turn.dataset.id;
        if (!self._folded.delete(key)) self._folded.add(key);
        self.renderOutline(true);
        d.outlineList.querySelector('button.ol-turn[data-id="' + key + '"]')?.focus({preventScroll:true});
        return;
      }
      var it = e.target.closest('.ol-item'); if (!it) return;
      var id = parseInt(it.getAttribute('data-id'), 10);
      const heading = self._outlineView.rows[+it.parentNode.dataset.row];
      if (self.focusOutlineHeading(id)) self._outlineView.select(heading,true);
    });
    if (d.outlineFilter) {
      d.outlineFilter.addEventListener('input', function () {
        self.outlineQuery = this.value.trim().toLowerCase();
        self.renderOutline();
      });
    }
    if (d.filesFilter) {
      d.filesFilter.addEventListener('input', function () {
        self.filesQuery = this.value.trim().toLowerCase();
        self.renderFilesList();
      });
    }
    bindFileRows(this,d.filesList);
    bindFileRows(this,d.recentList);
  };

  function newWindowButton(type,label) {
    return '<button type="button" class="'+type+'-newwin" data-open-new-win title="在新窗口中打开" '+
      'aria-label="在新窗口中打开 '+MF.escapeHtml(label)+'">'+
      '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-outside"/></svg></button>';
  }

  // Both lists have one path per row, with two destinations for opening it.
  // Use sibling rows so an arrow press never scans a whole directory.
  function bindFileRows(app,list) {
    if (!list) return;
    function open(e) {
      const button = e.target.closest('button'), path = button?.closest('[data-path]')?.dataset.path;
      if (!path || (e.type === 'auxclick' && e.button !== 1)) return;
      if (e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || button.hasAttribute('data-open-new-win')) {
        e.preventDefault();
        app.newWindow(path);
      } else app.openPath(path);
    }
    // On a scrollable list Chromium can start auto-scroll on middle down
    // and swallow both auxclick and the next press used to stop scrolling.
    list.addEventListener('mousedown',e => {
      if (e.button === 1 && e.target.closest('button')) e.preventDefault();
    });
    list.addEventListener('click',open);
    list.addEventListener('auxclick',open);
    list.addEventListener('keydown',e => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const row = e.target.closest('[data-path]');
      if (!row) return;
      let next = row, secondary = e.target.hasAttribute('data-open-new-win');
      switch (e.key) {
        case 'ArrowLeft': secondary = false; break;
        case 'ArrowRight': secondary = true; break;
        case 'ArrowUp': next = row.previousElementSibling; break;
        case 'ArrowDown': next = row.nextElementSibling; break;
        case 'Home': next = list.firstElementChild; break;
        case 'End':
          next = list.lastElementChild;
          while (next && !next.dataset.path) next = next.previousElementSibling;
          break;
        default: return;
      }
      e.preventDefault();
      if (next?.dataset.path) (secondary ? next.lastElementChild : next.firstElementChild).focus();
    });
  }

  App.prototype.focusOutlineHeading = function (id) {
    if (this.dom.outline.contains(document.activeElement) && this._beforeSidebar?.caret) {
      this.restoreChromeFocus(this._beforeSidebar);
    }
    this._beforeSidebar = null;
    // Committing a draft can move the target. Resolve its stable ID afterwards.
    const origin = this.beginNavigation('outline');
    if (!origin) return false;
    const idx = this.indexOfId(id);
    if (idx < 0 || this.doc.getBlock(idx).type !== 'heading') {
      this.resumeReading(origin);
      return false;
    }
    this.rememberOrigin(origin);
    this.closeOverlaySidebar();
    if (this.sourcePane?.active) {
      const line = this.doc.sourceLineOf(idx) - 1;
      const text = this.sourcePane.cm.getLine(line);
      const prefix = this.doc.getBlock(idx).setext ? /^ */ : /^ {0,3}#{1,6}[ \t]*/;
      this.sourcePane.goto(line,true,text.match(prefix)?.[0].length || 0);
    } else {
      const el = this.virt.scrollToIndex(idx,'start');
      const heading = el?.querySelector('.mf-view > .mf-h');
      if (!heading) return false;
      // Start outside any leading link, emphasis or inline object.
      const range = document.createRange();
      range.setStart(heading,0);
      range.collapse(true);
      this.editor.enter(idx,{range});
    }
    return true;
  };

  App.prototype.openDocumentSidebar = function (headings) {
    const panel = this.dom.outline;
    const filesOpen = this.sidebarTab === 'files' && !panel.classList.contains('hidden');
    // A lone title at the start offers nowhere to navigate.
    const sections = headings.length > 1 || headings[0]?.idx > 0;
    const show = global.innerWidth > 900 && (filesOpen || sections);
    if (show && !filesOpen && this.sidebarTab === 'files') this.showSidebarTab('outline');
    panel.classList.toggle('hidden', !show);
  };

  App.prototype.showSidebarTab = function (tab,focus) {
    if (focus) {
      this.closeSettings();
      this.closeHelp();
    }
    this.sidebarTab = tab === 'files' ? 'files' : 'outline';
    this.dom.outline.classList.remove('hidden');
    var isFiles = this.sidebarTab === 'files';
    byId('outline-fold').classList.toggle('hidden', isFiles);
    this.dom.paneOutline.classList.toggle('hidden', isFiles);
    this.dom.paneFiles.classList.toggle('hidden', !isFiles);
    this.dom.tabOutline.classList.toggle('active', !isFiles);
    this.dom.tabOutline.setAttribute('aria-selected', !isFiles ? 'true' : 'false');
    this.dom.tabFiles.classList.toggle('active', isFiles);
    this.dom.tabFiles.setAttribute('aria-selected', isFiles ? 'true' : 'false');
    this.dom.tabOutline.tabIndex = isFiles ? -1 : 0;
    this.dom.tabFiles.tabIndex = isFiles ? 0 : -1;
    if (!isFiles) this.renderOutline();
    else this.renderFilesList();
    if (focus) {
      const input = isFiles ? this.dom.filesFilter : this.dom.outlineFilter;
      input.focus({preventScroll:true});
      input.select();
    }
    this.updateChrome();
    this.virt.invalidateAll();
  };

  App.prototype.closeOverlaySidebar = function () {
    if (global.innerWidth <= 900 && !this.dom.outline.classList.contains('hidden')) this.toggleOutline();
  };

  App.prototype.toggleOutline = function () {
    this.dom.outline.classList.toggle('hidden');
    if (!this.dom.outline.classList.contains('hidden')) {
      if (this.sidebarTab === 'files') this.renderFilesList();
      else this.buildOutline();
    }
    this.updateChrome();
    this.virt.invalidateAll();
  };

  App.prototype.renderFilesList = function () {
    var d = this.dom;
    if (!d.filesList) return;
    if (!this.folderData || !this.folderData.files) {
      d.folderName.textContent = '未打开文件夹';
      d.filesList.innerHTML = '<div class="ol-empty">打开任意本地 Markdown 文件后会自动列出同目录文档，也可点击上方「打开目录」。</div>';
      return;
    }
    d.folderName.textContent = this.folderData.name || this.folderData.root;
    d.folderName.title = this.folderData.root || '';
    var q = this.filesQuery;
    var list = this.folderData.files.filter(function (f) {
      return !q || f.rel.toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) {
      d.filesList.innerHTML = '<div class="ol-empty">' + (this.folderData.partial ? '部分目录读取失败' : this.folderData.truncated ? '已达到扫描上限' : q ? '无匹配文件' : '该目录下暂无 Markdown 文件') + '</div>';
      return;
    }
    var h = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var isCurrent = this.filePath && f.path.toLowerCase() === this.filePath.toLowerCase();
      var large = f.size >= 2 * 1048576;
      h.push(
        '<div class="file-row' + (isCurrent ? ' active' : '') + '" data-path="' + MF.escapeHtml(f.path) + '">' +
          '<button type="button" class="file-item' + (isCurrent ? ' active' : '') + '"' +
            (isCurrent ? ' aria-current="page"' : '') + ' title="' + MF.escapeHtml(f.rel + ' · ' + formatBytes(f.size) + '（Ctrl+点击或中键在新窗口打开）') + '">' +
            '<svg class="ic file-ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<span class="file-label"><bdi>' + MF.escapeHtml(f.name) + '</bdi>' +
              (f.folderLabel || f.dir ? '<small>' + MF.escapeHtml(f.folderLabel || f.dir) + '</small>' : '') + '</span>' +
            '<span class="file-size' + (large ? ' large' : '') + '">' + formatBytes(f.size) + '</span>' +
          '</button>' +
          newWindowButton('file',f.rel) +
        '</div>'
      );
    }
    if (this.folderData.partial) h.push('<div class="ol-empty">部分目录或文件读取失败</div>');
    if (this.folderData.truncated) h.push('<div class="ol-empty">已达到扫描深度或文件数量上限</div>');
    d.filesList.innerHTML = h.join('');
  };

  App.prototype.buildOutline = function (out = MF.outline.headings(this.doc)) {
    clearTimeout(this._olT);
    this._olT = null;
    this._folded = new Set(out.filter(o => o.branch && this._folded?.has(o.id)).map(o => o.id));
    this.outline = out;
    this.renderOutline();
  };

  App.prototype.renderOutline = function (keepScroll) {
    const el = this.dom.outlineList, fold = byId('outline-fold');
    this._outlineView ??= new MF.outline.OutlineList(el,H.labelEnds,byId('outline-caption'));
    const branches = this.outline.filter(o => o.branch);
    const collapse = branches.some(o => !this._folded.has(o.id));
    fold.disabled = !branches.length;
    fold.title = collapse ? '全部收起' : '全部展开';
    fold.setAttribute('aria-label',fold.title);
    fold.querySelector('use').setAttribute('href',collapse ? '#i-fold' : '#i-unfold');
    const heading = this.virt && this.syncChapter();
    this._outlineView.reset(this.outline,this.outlineQuery,this._folded,heading,keepScroll);
  };

  Object.defineProperty(App.prototype,'_activeOutlineBtn',{get() { return this._outlineView?.current || null; }});
  App.prototype.syncChapter = function (first) {
    // A folded or filtered outline can point at an ancestor. The status
    // bar always identifies the actual section under the reading line.
    const heading = this.outline.length ?
      MF.outline.at(this.outline,first ?? this.sourcePane?.firstBlock() ?? this.virt.readingBlock()) : null;
    this.updateChapter(heading?.text || '');
    return heading;
  };
  App.prototype.updateOutlineActive = function (first, keepScroll) {
    const heading = this.syncChapter(first);
    if (this.dom.outline && (this.dom.outline.classList.contains('hidden') || this.sidebarTab !== 'outline')) return;
    this._outlineView?.select(heading,keepScroll);
  };
  App.prototype.scheduleOutline = function (change) {
    // Coalesce structural changes without postponing the first refresh on
    // every keystroke. While one is pending the old tree is not authoritative.
    if (this._olT) return;
    if (this._outlineView?.rename(this.outline,this.doc,change)) return this.updateOutlineActive(null,true);
    this._olT = setTimeout(() => this.buildOutline(),40);
  };


  App.prototype.updateTitle = function () {
    this.updateFileStatus();
    PF.setTitle((this.dirty ? '• ' : '') + this.fileName + ' — Timaeus');
    this.syncWindowMeta();
    this.updateChrome();
  };

  App.prototype.updateFormatButtons = function (context = this.formatContext) {
    this.formatContext = context || {};
    const opts = this.renderOpts();
    const state = {canIndent:false,canOutdent:false,...this.formatContext};
    // These controls move between toolbar layouts but are never recreated.
    // A disabled command can still explain why a click was refused.
    this._formatControls ??= Array.from(document.querySelectorAll('button[data-act]'))
      .filter(button => MF.commands.isFormat(button.dataset.act));
    for (const button of this._formatControls) {
      const act = button.dataset.act;
      const reason = this.editor.formatReason(act,state,opts);
      const active = !!state[act];
      if (reason !== (button.getAttribute('aria-description') || '')) {
        if (reason) button.setAttribute('aria-description',reason);
        else button.removeAttribute('aria-description');
      }
      if (!!reason !== (button.getAttribute('aria-disabled') === 'true')) {
        button.setAttribute('aria-disabled',String(!!reason));
        if (act === 'codeblock') {
          if (reason && button.title) {
            button.dataset.enabledTitle = button.title;
            button.removeAttribute('title');
          } else if (!reason && button.dataset.enabledTitle) {
            button.title = button.dataset.enabledTitle;
            delete button.dataset.enabledTitle;
          }
        }
      }
      button.classList.toggle('active',active);
      const toggle = button.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed';
      if (button.hasAttribute(toggle) && button.getAttribute(toggle) !== String(active))
        button.setAttribute(toggle,String(active));
    }
    // The label and pictogram always describe the same innermost block.
    const ctx = this.formatContext;
    const list = ctx.innerListKind || (ctx.tasklist ? 'tasklist' : ctx.list ? 'list' : ctx.olist ? 'olist' : '');
    const heading = ['h1','h2','h3','h4','h5','h6'].find(key => ctx[key]);
    let label = heading ? heading.toUpperCase() : '正文';
    let icon = heading ? 'heading' : 'paragraph';
    if (list) {
      const kind = list === 'tasklist' ? '任务' : list === 'olist' ? '有序' : '无序';
      label = kind + (ctx.listDepth > 1 ? ' · ' + ctx.listDepth + '级' : '列表');
      icon = list === 'tasklist' ? 'task' : list;
    } else if (ctx.quote) {
      label = '引用';
      icon = 'quote';
    } else if (ctx.codeblock) {
      label = '代码块';
      icon = 'codeblock';
    }
    const block = byId('btn-block-format');
    if (block && byId('block-format-label').textContent !== label) {
      byId('block-format-label').textContent = label;
      block.querySelector('use').setAttribute('href','#i-' + icon);
      block.setAttribute('aria-label','正文格式与列表，当前' + label);
      block.classList.toggle('active',icon !== 'paragraph');
    }
    var insertBtn = byId('btn-insert');
    if (insertBtn) insertBtn.classList.toggle('active', !!(this.formatContext.table || this.formatContext.mathblock || this.formatContext.mathinline || this.formatContext.image));
  };

  // Keep the header, pinned controls and a neighbouring row on each
  // side of a table selection clear. A row can contain several lines.
  function tableSpace(first, last) {
    const table = first.closest('table');
    if (!table.contains(last)) return null;
    const above = first.previousElementSibling || first;
    const below = last.nextElementSibling || (table.tHead?.contains(last) && table.tBodies[0]?.firstElementChild) || last;
    const tools = byId('table-tools-float'), bar = tools.getBoundingClientRect();
    const bottom = bar.height && tools.classList.contains('at-bottom');
    return {
      before:above.getBoundingClientRect().top, after:below.getBoundingClientRect().bottom,
      ceiling:Math.max(table.tHead?.getBoundingClientRect().bottom || 0,bottom ? 0 : bar.bottom),
      floor:bottom ? bar.top : Infinity
    };
  }

  function proseSpace(start, end, rect) {
    const line = el => parseFloat(getComputedStyle(el).lineHeight) || rect.height;
    const leading = line(start), block = start.closest('.mf-block');
    const room = {before:rect.top-leading,after:rect.bottom+(start === end ? leading : line(end))};
    let prev = block?.previousElementSibling, next = block?.nextElementSibling;
    if (prev?.matches('.mf-block-blank')) prev = prev.previousElementSibling;
    if (next?.matches('.mf-block-blank')) next = next.nextElementSibling;
    if (prev?.matches('.mf-block-heading')) room.ceiling = prev.querySelector('.mf-h')?.getBoundingClientRect().bottom;
    if (next?.matches('.mf-block-heading,.mf-block-table,.mf-block-code'))
      room.floor = next.querySelector('.mf-view > :first-child')?.getBoundingClientRect().top;

    // Prefer the empty margin beside a short paragraph. Only measure its
    // text if it fits on one line, even in a very long active block.
    const p = start.closest('p');
    if (p?.contains(end) && p.offsetHeight <= leading*1.3) {
      const text = document.createRange();
      text.selectNodeContents(p);
      room.right = text.getBoundingClientRect().right+24;
      if ((!next || next.matches('.mf-empty-block')) && p.matches('.mf-view > p:last-child'))
        room.after = p.getBoundingClientRect().bottom;
    }
    return room;
  }

  App.prototype.updateFloatingBar = function (sel = global.getSelection()) {
    const bar = this.dom.floatBar;
    if (!bar) return;
    if (!sel?.rangeCount || sel.isCollapsed || this.mode === 'source' ||
        this.editor?.mouseSelecting || this.editor?.composing) return this.hideFloatingBar();
    const owner = n => n.nodeType === 1 ? n : n.parentElement;
    const range = sel.getRangeAt(0), anchor = owner(sel.anchorNode);
    if (!this.dom.content.contains(anchor) || anchor.closest('.mf-fnref') || !range.toString().trim()) return this.hideFloatingBar();
    const rect = range.getBoundingClientRect(), paper = this.dom.scroller.getBoundingClientRect();
    if (rect.bottom <= paper.top || rect.top >= paper.bottom || !rect.height) return this.hideFloatingBar();
    bar.classList.remove('hidden');
    const w = bar.offsetWidth, h = bar.offsetHeight;
    const min = paper.left+10, max = paper.right-w-10;
    if (!w || max < min) return this.hideFloatingBar();
    let left = Math.max(min,Math.min(max,rect.left+(rect.width-w)/2));
    let top, ceiling = paper.top+6, floor = paper.bottom-6;
    if (this.editor?.selectionIndex() === -2) {
      // Leave Shift+click targets in adjacent paragraphs clear.
      left = rect.right+12;
      top = Math.max(ceiling,rect.top);
    } else {
      const start = owner(range.startContainer), end = owner(range.endContainer);
      const row = start.closest('.mf-table tr');
      const room = row ? tableSpace(row,end.closest('tr')) : proseSpace(start,end,rect);
      if (!room) return this.hideFloatingBar();
      ceiling = Math.max(ceiling,(room.ceiling || 0)+6);
      if (room.floor) floor = Math.min(floor,room.floor-6);
      const beside = rect.top+(rect.height-h)/2;
      if (room.right >= rect.right && room.right <= max && room.right-rect.right < w/2 &&
          beside >= ceiling && beside+h <= floor) {
        left = room.right;
        top = beside;
      } else {
        top = room.before-h-6;
        if (top < ceiling) {
          top = room.after+6;
          if (!row) left = Math.max(left,paper.left+(paper.width-w)/2);
        }
      }
    }
    if (left < min || left > max || top < ceiling || top+h > floor) return this.hideFloatingBar();
    const frame = byId('editor-wrap').getBoundingClientRect();
    bar.style.left = Math.round(left-frame.left)+'px';
    bar.style.top = Math.round(top-frame.top)+'px';
  };
  App.prototype.hideFloatingBar = function () {
    if (this.dom.floatBar) this.dom.floatBar.classList.add('hidden');
  };

  App.prototype.updateChrome = function () {
    var d = this.dom;
    if (!d.btnUndo) return;
    const history = this.editor?.isEditing() ? this.editor : this.doc;
    const pending = this.sourcePane?.active && this.sourcePane.pending;
    d.btnUndo.disabled = !pending && !history.canUndo();
    d.btnRedo.disabled = !!pending || !history.canRedo();
    d.btnSave.disabled = !!this._savePromise;
    d.btnSave.title = this._savePromise ? '正在保存…' : (this.dirty ? '保存未保存的修改 (Ctrl+S)' : '保存 (Ctrl+S)');
    d.btnSave.setAttribute('aria-label', this.dirty ? '保存（有未保存修改）' : '保存');
    var sidebarOpen = !d.outline.classList.contains('hidden');
    const searching = this.finder?.isOpen();
    const replacing = searching && this.finder.isReplaceOpen();
    var states = [
      [d.btnSource, this.mode === 'source'],
      [d.btnFind, !!searching && !replacing],
      [d.btnReplace, !!replacing],
      [d.btnOutline, sidebarOpen],
      [d.btnSettings, !d.settings.classList.contains('hidden')],
      [byId('st-btn-sidebar'), sidebarOpen],
      [d.stSource, this.mode === 'source'],
      [byId('st-btn-focus'), !!this.settings.focusMode],
      [byId('st-btn-tw'), !!this.settings.typewriter],
      [byId('st-btn-tb'), this.settings.showToolbar !== false],
      [byId('st-btn-help'), !!(d.helpModal && !d.helpModal.classList.contains('hidden'))]
    ];
    states.forEach(function (s) {
      if (!s[0]) return;
      s[0].classList.toggle('active', s[1]);
      s[0].setAttribute('aria-pressed', s[1] ? 'true' : 'false');
    });
    const next = this.mode === 'source' ? '返回实时模式' : '查看源码';
    for (const button of [d.btnSource,d.stSource]) {
      button.title = next+' ('+MF.commands.source.shortcut+')';
      button.setAttribute('aria-label',next);
    }
    var themeLabel = '主题：' + this.themeName(this.themeForDisplay());
    d.btnTheme.setAttribute('aria-label', themeLabel);
    d.btnTheme.title = themeLabel + ' · 点击选择 (Ctrl+Shift+L)';
    if (this.openMenu) this.positionMenu();
  };

  /* ---------------- find & replace (delegated to MF.FindReplace) ---------------- */
  App.prototype.bindFind = function () { if (this.finder) this.finder.bind(); };
  App.prototype.openFind = function (withReplace) {
    this.closeMenus();
    this.closeSettings();
    this.closeHelp();
    if (this.finder) this.finder.open(withReplace);
  };
  App.prototype.toggleReplaceRow = function () { if (this.finder) this.finder.toggleReplaceRow(); };
  App.prototype.toggleFindCase = function () { if (this.finder) this.finder.toggleCase(); };
  App.prototype.toggleFindWord = function () { if (this.finder) this.finder.toggleWord(); };
  App.prototype.toggleFindRegex = function () { if (this.finder) this.finder.toggleRegex(); };
  App.prototype.closeFind = function () { if (this.finder) this.finder.close(); };
  App.prototype.updateFindState = function (done) { if (this.finder) this.finder.updateUI(done); };
  App.prototype.runFind = function (q, opts) { return this.finder?.runFind(q, opts); };
  App.prototype.findNext = function () { if (this.finder) this.finder.findNext(); };
  App.prototype.findPrev = function () { if (this.finder) this.finder.findPrev(); };
  App.prototype.gotoMatch = function () {
    if (this.finder) this.finder.gotoMatch();
  };
  App.prototype.replaceOne = function () { return this.finder ? this.finder.replaceOne() : false; };
  App.prototype.replaceAll = function () { return this.finder ? this.finder.replaceAll() : 0; };

  /* ---------------- right-click context menu & clipboard helpers ---------------- */
  App.prototype.bindContextMenu = function () {
    var self = this, menu = this.dom.ctxMenu;
    if (!menu) return;
    byId('editor-wrap').addEventListener('contextmenu', function (e) {
      if (e.target.closest('#findbar,#welcome') || self.editor?.composing || self.sourcePane?.composing) return;
      e.preventDefault();
      self.closeMenus();
      // Chromium targets the editing host for Shift+F10, not the list item
      // or cell that owns the active end of the selection.
      const keyboard = e.button < 0;
      const focus = keyboard && global.getSelection()?.focusNode;
      const target = focus && e.target.contains(focus) ? focus : e.target;
      const targetEl = target.nodeType === 1 ? target : target.parentElement;
      var idx = self.editor.blockIndexFrom(targetEl);
      if (idx >= 0) self.editor.lastIndex = idx;

      var ctxTable = null;
      if (self.mode !== 'source' && targetEl && targetEl.closest && !targetEl.closest('.mf-table-tools')) {
        var cell = targetEl.closest('.mf-table td, .mf-table th');
        var wrap = cell ? cell.closest('.mf-table-wrap') : targetEl.closest('.mf-table-wrap');
        var tbl = wrap && wrap.querySelector('table');
        if (tbl && tbl.rows.length) {
          if (!cell) {
            cell = (self.editor._activeCell && tbl.contains(self.editor._activeCell))
              ? self.editor._activeCell
              : tbl.rows[0].cells[0];
          }
          if (cell && cell.parentElement) {
            ctxTable = {
              blockIdx: idx,
              rowIdx: cell.parentElement.rowIndex,
              colIdx: cell.cellIndex,
              cell: cell,
              wrap: wrap
            };
            self.editor.syncTableMenu(self.dom.ctxTableSection,tbl,cell);
          }
        }
      }
      var ctxList = null;
      if (self.mode !== 'source' && !ctxTable && idx >= 0 && targetEl && targetEl.closest) {
        var ctxView = targetEl.closest('.mf-view');
        var ctxLi = ctxView ? targetEl.closest('li') : null;
        if (ctxLi && ctxView.contains(ctxLi)) {
          var depth = 0, walk = ctxLi;
          while (walk && walk !== ctxView) {
            if (walk.tagName === 'UL' || walk.tagName === 'OL') depth++;
            walk = walk.parentElement;
          }
          var parentList = ctxLi.parentElement;
          var kindLabel = ctxLi.classList.contains('mf-li-task') ? '任务列表' : (parentList && parentList.tagName === 'OL' ? '有序列表' : '无序列表');
          var canIndentHere = !!(ctxLi.previousElementSibling && ctxLi.previousElementSibling.tagName === 'LI');
          const sel = global.getSelection();
          if (sel?.rangeCount && !sel.isCollapsed && sel.getRangeAt(0).intersectsNode(ctxLi)) {
            canIndentHere = self.editor.listCommandState(ctxView,sel).canIndent;
          }
          ctxList = { blockIdx: idx, li: ctxLi, depth: depth || 1, canIndent: canIndentHere };
          if (self.dom.ctxListDim) self.dom.ctxListDim.textContent = (depth || 1) + ' 级' + kindLabel;
          var ctxIndBtn = self.dom.ctxListSection && self.dom.ctxListSection.querySelector('[data-act="indent"]');
          if (ctxIndBtn) ctxIndBtn.setAttribute('aria-disabled', String(!canIndentHere));
        }
      }
      if (self.dom.ctxListSection) self.dom.ctxListSection.classList.toggle('hidden', !ctxList);
      if (self.dom.ctxTableSection) self.dom.ctxTableSection.classList.toggle('hidden', !ctxTable);
      if (self.dom.ctxBlockSection) self.dom.ctxBlockSection.classList.toggle('hidden', !!ctxTable);

      self.showMenu(menu,keyboard,{x:e.clientX,y:e.clientY,list:ctxList,table:ctxTable});
    });
    document.addEventListener('mousedown', e => {
      if (self.openMenu === menu.id && !menu.contains(e.target)) self.closeMenus();
    });
  };

  App.prototype.prepareContextListTarget = function (ctxList) {
    if (!ctxList || !this.editor || this.mode === 'source') return false;
    var li = ctxList.li;
    if (!li || !li.isConnected || ctxList.blockIdx < 0 || !this.blocks[ctxList.blockIdx]) return false;
    const blockId = this.blocks[ctxList.blockIdx].id;
    if (li.closest('.mf-block')?.getAttribute('data-id') !== String(blockId)) return false;
    var sel = global.getSelection();
    if (this.editor.editing === ctxList.blockIdx && sel && sel.rangeCount && !sel.isCollapsed) {
      var curRange = sel.getRangeAt(0);
      if (curRange.intersectsNode(li)) return true;
    }
    var target = li.querySelector(':scope > p') || li;
    var range = document.createRange();
    var firstText = null;
    for (var i = 0; i < target.childNodes.length; i++) {
      var ch = target.childNodes[i];
      if (ch.nodeType === 3 && ch.nodeValue.replace(/\u200b/g, '').length) { firstText = ch; break; }
    }
    if (firstText) range.setStart(firstText, 0);
    else {
      var idx0 = 0;
      while (idx0 < target.childNodes.length && target.childNodes[idx0].nodeType === 1 && target.childNodes[idx0].classList.contains('mf-task')) idx0++;
      range.setStart(target, idx0);
    }
    range.collapse(true);
    if (this.editor.editing !== ctxList.blockIdx) {
      this.editor.enter(ctxList.blockIdx, { range: range });
      if (this.blocks[this.editor.editing]?.id !== blockId ||
          !this.editor.activeView()?.contains(li)) return false;
    } else if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
      this.editor.updateContext();
    }
    return true;
  };

  App.prototype.runTableAction = function (tblAct,ctx) {
    if (!tblAct || !this.editor) return false;
    var wrap = null;
    if (ctx && ctx.blockIdx >= 0 && this.blocks[ctx.blockIdx]) {
      if (this.editor.editing !== ctx.blockIdx) {
        this.editor.enter(ctx.blockIdx, { focus: true });
      }
      var view = this.editor.activeView();
      if (view) {
        wrap = (ctx.wrap && view.contains(ctx.wrap)) ? ctx.wrap : view.querySelector('.mf-table-wrap');
        var tbl = wrap && wrap.querySelector('table');
        if (tbl && tbl.rows.length) {
          var targetCell = (ctx.cell && tbl.contains(ctx.cell)) ? ctx.cell : null;
          if (!targetCell) {
            var r = Math.max(0, Math.min(ctx.rowIdx || 0, tbl.rows.length - 1));
            var c = Math.max(0, Math.min(ctx.colIdx || 0, tbl.rows[r].cells.length - 1));
            targetCell = tbl.rows[r].cells[c];
          }
          if (targetCell) this.editor._activeCell = targetCell;
        }
      }
    } else {
      var activeView = this.editor.activeView();
      if (activeView) {
        wrap = (this.editor._activeCell && activeView.contains(this.editor._activeCell))
          ? this.editor._activeCell.closest('.mf-table-wrap')
          : activeView.querySelector('.mf-table-wrap');
      }
    }
    if (!wrap) return false;
    this.editor.handleTableAction(tblAct, wrap);
    return true;
  };

  App.prototype.copySelectionText = async function (format) {
    const markdown = format === 'markdown';
    const cm = this.sourcePane?.active && this.sourcePane.cm, editor = this.editor;
    const copying = !cm && editor.copyDocSelectionDirect(false,format);
    if (copying) {
      if (!await copying) return false;
    } else {
      const text = cm ? cm.getSelection() || (markdown ? cm.getLine(cm.getCursor().line) : null)
        : editor.textForCopy(format);
      if (text == null) { this.toast('请先选中要复制的文字'); return false; }
      if (!await editor.copyText(text)) return false;
    }
    this.toast(markdown ? '已复制为 Markdown' : '已复制为纯文本');
    return true;
  };

  App.prototype.readClipboardPlainText = async function () {
    if (PF.isElectron && PF.readClipboardText) {
      var nativeText = await PF.readClipboardText();
      if (typeof nativeText === 'string') return nativeText;
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      return await navigator.clipboard.readText();
    }
    return '';
  };

  function insertionCheck(app) {
    const {editor,mode,filePath} = app, version = editor.editVersion();
    const source = app.sourcePane?.active && app.sourcePane.selectionCheck();
    const selection = editor.getDocSelectionBounds();
    return () => editor === app.editor && mode === app.mode && app.filePath === filePath &&
      editor.isCurrentEdit(version) && (source ? source() : editor.sameDocSelection(selection));
  }

  async function pasteText(app,value,markdown) {
    try {
      if (typeof value !== 'string') {
        const valid = insertionCheck(app);
        value = await app.readClipboardPlainText();
        if (!valid()) return false;
      }
      if (!value) return false;
      if (app.sourcePane?.active) {
        app.sourcePane.cm.replaceSelection(value,'end','paste');
        app.sourcePane.cm.focus();
        return true;
      }
      return markdown ? app.editor.pasteMarkdownText(value) : app.editor.pastePlainText(value);
    } catch (_) { return false; }
  }

  App.prototype.pasteAsPlainText = function (text) { return pasteText(this,text,false); };
  App.prototype.pasteAsMarkdown = function (text) { return pasteText(this,text,true); };

  App.prototype.insertLocalImage = async function () {
    if (!PF.isElectron || !PF.pickImage) return this.fmt('image');
    const valid = insertionCheck(this);
    const picked = await PF.pickImage(this.filePath);
    if (!picked || !valid()) return false;
    if (picked.error) { this.toast('无法插入图片。'+picked.error,'error'); return false; }
    const alt = (picked.name || '图片').replace(/\.[^.]+$/, '');
    if (this.editor.rich) return this.editor.insertImage(picked.src,alt);
    return this.insertBlock('![' + alt + '](' + picked.src + ')');
  };

  /* ---------------- settings ---------------- */
  function validSettings(value) {
    if (!value || typeof value !== 'object') return null;
    var prototype = Object.getPrototypeOf(value);
    return (prototype === Object.prototype || prototype === null) && Object.keys(value).length ? value : null;
  }

  function normalizeSettings(raw) {
    var s = raw || {};
    var settings = Object.assign({}, DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) {
      if (typeof DEFAULTS[k] === 'boolean' && typeof s[k] === 'boolean') settings[k] = s[k];
    });
    if (s.gfm === false) {
      ['tables', 'tasks', 'strike', 'autolink'].forEach(function (k) {
        if (typeof s[k] !== 'boolean') settings[k] = false;
      });
    }
    function boundedNumber(k, min, max) {
      var value = s[k];
      var number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
      return Math.max(min, Math.min(max, number || DEFAULTS[k]));
    }
    settings.fontSize = boundedNumber('fontSize', 12, 32);
    settings.lineWidth = boundedNumber('lineWidth', 560, 1400);
    if (s.clickMode === 'double') settings.clickMode = 'double';
    if (typeof s.theme === 'string' && (Object.prototype.hasOwnProperty.call(THEME_NAMES, s.theme) || isTyporaTheme(s.theme))) settings.theme = s.theme;
    return settings;
  }

  function readDesktopSettings() {
    try { return validSettings(PF.loadSettingsSync()); } catch (e) { return null; }
  }

  App.prototype.loadSettings = function () {
    var raw = readDesktopSettings(), seed = false;
    if (!raw) {
      try { raw = validSettings(JSON.parse(localStorage.getItem('markflow.settings'))); } catch (e) {}
      seed = !!raw && PF.isElectron;
    }
    this.settings = normalizeSettings(raw);
    this._settingsBaseline = Object.assign({}, this.settings);
    this._settingsPending = new Map();
    this._settingsVersion = -1;
    this._settingsRequest = 0;
    if (raw) this.mirrorSettings();
    this._settingsSeed = seed;
    if (seed) this.saveSettings();
  };
  App.prototype.mirrorSettings = function () {
    try { localStorage.setItem('markflow.settings', JSON.stringify(this.settings)); } catch (e) {}
  };
  // Compare each key to its latest pending or confirmed value. A successful
  // receipt for line width cannot confirm a failed font size in another patch.
  function changedSettings(app) {
    return Object.keys(DEFAULTS).filter(key => {
      const pending = app._settingsPending.get(key);
      return app.settings[key] !== (pending ? pending.value : app._settingsBaseline[key]);
    });
  }
  function settingsWarning(app,failed) {
    const el = app.dom?.settings?.querySelector('#settings-error');
    if (el) el.hidden = !failed;
    if (failed) app.toast('偏好设置尚未写入磁盘，请检查配置目录权限后重试。','error');
  }
  App.prototype.saveSettings = function () {
    clearTimeout(this._settingsTimer);
    this._settingsTimer = null;
    this.mirrorSettings();
    if (!PF.isElectron) return;
    const keys = changedSettings(this);
    const seed = this._settingsSeed && !keys.length;
    if (!keys.length && !seed) {
      if (!this._settingsPending.size) settingsWarning(this,false);
      return this._settingsWrite;
    }
    var requestId = ++this._settingsRequest;
    var data = Object.assign({}, this.settings);
    for (var key of keys) this._settingsPending.set(key, { requestId: requestId, value: data[key] });
    return this._settingsWrite = PF.patchSettings({ data, changedKeys: keys, requestId, seed: !!seed })
      .catch(function () { return null; }).then(receipt => {
        var ok = receipt && receipt.ok && receipt.requestId === requestId;
        for (var key of keys) {
          if (this._settingsPending.get(key)?.requestId !== requestId) continue;
          this._settingsPending.delete(key);
          if (ok && receipt.version >= this._settingsVersion) this._settingsBaseline[key] = data[key];
        }
        if (ok) {
          this._settingsSeed = false;
          this.syncDesktopSettings(receipt);
        }
        if (requestId === this._settingsRequest) this._settingsWrite = null;
        if (!this._settingsPending.size && !this._settingsTimer) {
          settingsWarning(this,this._settingsSeed || changedSettings(this).length > 0);
        }
        return !!ok;
      });
  };
  App.prototype.hasPendingSettings = function () {
    return !!(this._settingsTimer || this._settingsWrite || this._settingsSeed ||
      (PF.isElectron && this._settingsPending && (this._settingsPending.size || changedSettings(this).length)));
  };
  App.prototype.flushSettings = async function () {
    if (!PF.isElectron || !this._settingsPending) return true;
    if (this._settingsTimer || !this._settingsPending.size) this.saveSettings();
    var timer;
    try {
      return await Promise.race([
        Promise.resolve(this._settingsWrite).then(ok => ok !== false && !this.hasPendingSettings()),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 2000); })
      ]);
    } finally { clearTimeout(timer); }
  };
  App.prototype.syncDesktopSettings = function (receipt) {
    if (!receipt || receipt.version < this._settingsVersion) return;
    var settings = normalizeSettings(receipt.settings);
    var previous = this._settingsBaseline;
    var changed = Object.keys(settings).filter(function (k) {
      return settings[k] !== previous[k] && !this._settingsPending.has(k) && this.settings[k] === previous[k];
    }, this);
    this._settingsVersion = receipt.version;
    if (!changed.length) return;
    var syntaxChanged = changed.some(function (key) {
      return /^(tables|tasks|strike|autolink|mark|footnotes|math|frontmatter|html|sanitize)$/.test(key);
    });
    const apply = () => {
      for (const key of changed) this.settings[key] = previous[key] = settings[key];
      this.mirrorSettings();
      this.applySettings();
      if (changed.includes('theme')) this.applyTheme(this.settings.theme);
      if (changed.includes('recovery')) this.scheduleRecovery?.();
      if (changed.includes('autoSave')) this.scheduleAutoSave();
      if (changed.includes('autoSave') || changed.includes('recovery')) this.updateFileStatus();
      this.syncSettingsUI();
    };
    if (syntaxChanged) this.changeSyntax(apply);
    else {
      apply();
      this.refreshSettingsView(changed.includes('theme'));
    }
  };
  App.prototype.refreshSettingsView = function (theme = true) {
    // The live page is styled by CSS. Only Mermaid bakes colours into its SVG.
    if (theme) this.virt.forEachMounted((el,i) => {
      const b = this.doc.getBlock(i);
      if (i !== this.editor.editing && b?.type === 'code' && b.lang === 'mermaid') this.renderMermaid(el,b);
    });
    this.virt.invalidateAll();
  };
  App.prototype.applySettings = function () {
    var r = document.documentElement.style;
    r.setProperty('--font-size', this.settings.fontSize + 'px');
    r.setProperty('--line-width', this.settings.lineWidth + 'px');
    if (this.sourcePane?.active) this.sourcePane.layout();
    document.body.classList.toggle('focus-mode', !!this.settings.focusMode);
    document.body.classList.toggle('typewriter-mode', !!this.settings.typewriter);
    if (this.dom.toolbar) {
      this.dom.toolbar.classList.toggle('hidden', this.settings.showToolbar === false);
      this.dom.toolbar.classList.toggle('compact', this.settings.compactToolbar);
    }
    if (this.openMenu) this.positionMenu();
  };
  const sliders = { 'set-font':'fontSize', 'set-width':'lineWidth' };
  function showSlider(input) {
    document.querySelector('output[for="'+input.id+'"]').textContent = input.value + 'px';
    const fraction = (input.valueAsNumber - input.min)/(input.max - input.min);
    input.style.setProperty('--filled',fraction*100+'%');
  }

  App.prototype.syncSettingsUI = function () {
    var s = this.settings;
    for (const [id,key] of Object.entries(sliders)) {
      const input = byId(id);
      input.value = s[key];
      showSlider(input);
    }
    this.dom.settings.querySelectorAll('input[name="click-mode"]').forEach(function (radio) { radio.checked = radio.value === s.clickMode; });
    if (byId('set-recovery')) byId('set-recovery').checked = !!s.recovery;
    byId('set-hide-recent').checked = s.hideRecent;
    if (byId('set-autosave')) byId('set-autosave').checked = !!s.autoSave;
    if (byId('set-smart-paste-spaces')) byId('set-smart-paste-spaces').checked = s.smartPasteSpaces !== false;
    if (byId('set-focus')) byId('set-focus').checked = !!s.focusMode;
    if (byId('set-typewriter')) byId('set-typewriter').checked = !!s.typewriter;
    byId('set-toolbar').checked = s.showToolbar !== false;
    byId('set-compact-toolbar').checked = s.compactToolbar;
    ['tables', 'tasks', 'strike', 'autolink', 'mark', 'footnotes', 'math', 'frontmatter', 'html'].forEach(function (k) { byId('set-' + k).checked = s[k] !== false; });
    byId('set-sanitize').checked = s.sanitize !== false;
    byId('set-sanitize').disabled = s.html === false;
    byId('sanitize-note').textContent = s.html === false ? '开启原始 HTML 渲染后可用。' : '渲染原始 HTML 时过滤不安全的内容。';
    this.syncExtensionPresets();
    this.syncThemeMenu();
    this.updateChrome();
  };
  App.prototype.syncExtensionPresets = function () {
    var s = this.settings;
    var presets = H.EXTENSION_PRESETS;
    Object.keys(presets).forEach(function (name) {
      var expected = presets[name];
      var active = Object.keys(expected).every(function (k) { return (s[k] !== false) === expected[k]; });
      var btn = document.querySelector('[data-act="' + name + '"]');
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  App.prototype.bindSettings = function () {
    var self = this, layer = this.dom.settings;
    var tabs = Array.from(layer.querySelectorAll('[role="tab"]'));
    var tablist = layer.querySelector('[role="tablist"]');
    var horizontal = global.matchMedia('(max-width:640px)');
    function updateOrientation() { tablist.setAttribute('aria-orientation', horizontal.matches ? 'horizontal' : 'vertical'); }
    function selectTab(tab) {
      tabs.forEach(function (button) {
        var selected = button === tab;
        button.tabIndex = selected ? 0 : -1;
        button.setAttribute('aria-selected', String(selected));
        byId(button.getAttribute('aria-controls')).hidden = !selected;
      });
      layer.querySelector('.settings-body').scrollTop = 0;
      tab.focus();
    }
    updateOrientation();
    tabKeys(tablist);
    horizontal.addEventListener('change', updateOrientation);
    layer.addEventListener('mousedown', function (e) { if (e.target === layer) e.preventDefault(); });
    layer.addEventListener('click', function (e) {
      if (e.target === layer) self.closeSettings();
      var tab = e.target.closest('[role="tab"]');
      if (tab) selectTab(tab);
    });
    document.addEventListener('focusin', function (e) {
      if (self.isSettingsOpen() && !layer.contains(e.target)) {
        tablist.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
      }
    });
    document.addEventListener('keydown', function (e) {
      if (!self.isSettingsOpen() || e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); self.closeSettings(); return;
      }
      if (e.key === 'Tab') cycleModalFocus(layer,e);
    }, true);
    for (const [id,key] of Object.entries(sliders)) {
      const input = byId(id);
      input.addEventListener('input', function () {
        self.settings[key] = input.valueAsNumber;
        showSlider(input);
        self.applySettings();
        self.virt.invalidateAll();
        clearTimeout(self._settingsTimer);
        self._settingsTimer = setTimeout(() => self.saveSettings(), 180);
      });
      input.addEventListener('change', () => self.saveSettings());
    }
    byId('recent-controls').hidden = !PF.isElectron;
    byId('set-hide-recent').onchange = function () {
      self.settings.hideRecent = this.checked;
      self.saveSettings();
    };
    layer.querySelectorAll('input[name="click-mode"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!this.checked) return;
        self.settings.clickMode = this.value;
        self.saveSettings();
      });
    });
    if (byId('set-autosave')) byId('set-autosave').addEventListener('change', function () {
      self.settings.autoSave = this.checked;
      self.saveSettings();
      self.scheduleAutoSave();
      self.updateFileStatus();
    });
    if (byId('set-smart-paste-spaces')) byId('set-smart-paste-spaces').addEventListener('change', function () { self.settings.smartPasteSpaces = this.checked; self.saveSettings(); });
    byId('set-focus').addEventListener('change', function () { if (this.checked !== self.settings.focusMode) self.toggleFocusMode(); });
    byId('set-typewriter').addEventListener('change', function () { if (this.checked !== self.settings.typewriter) self.toggleTypewriter(); });
    byId('set-toolbar').addEventListener('change', function () { if (this.checked !== self.settings.showToolbar) self.toggleToolbar(); });
    byId('set-compact-toolbar').addEventListener('change', function () {
      self.settings.compactToolbar = this.checked;
      self.applySettings();
      self.saveSettings();
    });
    ['tables', 'tasks', 'strike', 'autolink', 'mark', 'footnotes', 'math', 'frontmatter', 'html'].forEach(function (k) {
      byId('set-' + k).addEventListener('change', function () { self.setExtensions({ [k]: this.checked }); });
    });
    byId('set-sanitize').addEventListener('change', function () { self.setExtensions({ sanitize: this.checked }); });
  };
  App.prototype.isSettingsOpen = function () { return !this.dom.settings.classList.contains('hidden'); };
  App.prototype.toggleSettings = function () {
    if (this._modalResolve) return;
    if (this.isSettingsOpen()) return this.closeSettings();
    this.closeMenus();
    this.closeHelp();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    this._settingsPrevious = this.modalFocus();
    this.dom.settings.classList.remove('hidden');
    byId('app').inert = true;
    this.syncSettingsUI();
    this.dom.settings.querySelector('[role="tab"][aria-selected="true"]').focus();
  };
  // An input's select() can replace Chromium's selection in the underlying
  // contenteditable. Reuse the history coordinates only on the same live draft.
  App.prototype.chromeFocus = function (el = document.activeElement) {
    const caret = this.editor.rich && el === this.editor.activeView() && this.editor.captureRichCaret(el);
    return {el,caret};
  };
  function livePosition(app) {
    if (app.mode === 'live' && app.blocks.length && app.dom.scroller.contains(document.activeElement)) {
      return app.editor.livePosition();
    }
  }
  App.prototype.modalFocus = function () {
    return {...this.chromeFocus(),position:livePosition(this)};
  };
  App.prototype.restoreChromeFocus = function (previous) {
    if (previous?.source && this.mode === 'live' && MF.DocumentSession.isSourceCurrent(this,previous.version)) {
      this.dom.scroller.focus({preventScroll:true});
      this.editor.restoreSourcePosition(previous.source);
      return;
    }
    const el = previous?.el;
    if (el && el !== document.body && el.getClientRects().length) {
      el.focus({ preventScroll: true });
      if (document.activeElement === el) {
        if (previous.caret && this.editor.rich && el === this.editor.activeView()) {
          this.editor.restoreRichCaret(el,previous.caret);
          this.editor.updateContext();
        }
        return;
      }
    }
    this.dom.scroller.focus({ preventScroll: true });
  };
  App.prototype.closeSettings = function () {
    if (!this.isSettingsOpen()) return;
    this.dom.settings.classList.add('hidden');
    byId('app').inert = false;
    this.updateChrome();
    this.restoreChromeFocus(this._settingsPrevious);
    this._settingsPrevious = null;
  };
  App.prototype.resetSettings = function () {
    const ok = this.changeSyntax(() => {
      this.settings = Object.assign({}, DEFAULTS, {hideRecent:this.settings.hideRecent});
      this.saveSettings();
      this.scheduleAutoSave();
      this.applyTheme(this.settings.theme);
      this.applySettings();
      this.syncSettingsUI();
    });
    if (ok) this.toast('已恢复默认设置');
    return ok;
  };
  App.prototype.setExtensions = function (map) {
    const ok = this.changeSyntax(() => {
      Object.assign(this.settings, map);
      this.saveSettings();
      this.syncSettingsUI();
    });
    if (!ok) this.syncSettingsUI();
    return ok;
  };


  /* ---------------- dialogs / chrome ---------------- */
  // Search, replacement review and conflicting versions all describe the
  // original source. Trim the context at whole characters, never the edit.
  function markedText(token) {
    return ({__proto__:null,'\r\n':'CRLF','\n':'LF','\r':'CR','\t':'Tab',' ':'␠'})[token] ||
      token.replace(/\r\n?|\n/g,'↵');
  }
  function sourceExcerpt(text,from,to,lead,tail,limit) {
    const spans = MF.inline.graphemes.segment(text);
    const edge = index => spans.containing(Math.max(0,index))?.index ?? text.length;
    const start = edge(from-lead), end = edge(to+tail);
    const stop = to-from > limit ? edge(from+limit) : to;
    const focus = markedText(text.slice(from,stop)) || (from === text.length ? '文末' : '空位置');
    return {
      before:(start ? '…' : '') + text.slice(start,from),
      focus:focus + (stop < to ? '…' : ''),
      after:text.slice(to,end) + (end < text.length ? '…' : '')
    };
  }
  App.prototype.describeMatch = function (match) {
    const context = this.dom.findContext;
    if (!context) return;
    let message = '';
    if (match) {
      const {before,focus,after} = sourceExcerpt(match.snapshot.raw,match.offset,match.offset+match.length,16,16,32);
      const left = before.split(/\r\n?|\n/).at(-1), right = after.split(/\r\n?|\n/)[0];
      message = [left && '前文「'+left+'」','当前匹配「'+focus+'」',right && '后文「'+right+'」'].filter(Boolean).join('，');
    }
    if (context.textContent !== message) context.textContent = message;
  };

  function appendSourceSample(parent,{label,text,from,to,change}) {
    const row = document.createElement('span'), head = document.createElement('strong');
    row.className = 'source-sample';
    head.textContent = label;
    const {before,focus,after} = sourceExcerpt(text,from,to,30,48,90);
    const mark = document.createElement('mark');
    mark.textContent = focus;
    const context = s => s.replace(/\r\n?|\n/g,'↵');
    row.append(head,context(before),mark);
    if (change === '') {
      const removal = document.createElement('em');
      removal.textContent = '删除此处';
      row.append(' → ',removal);
    } else if (change != null) {
      const ins = document.createElement('ins');
      const cut = change.length > 90 ? MF.inline.graphemes.segment(change).containing(90).index : change.length;
      ins.textContent = markedText(change.slice(0,cut))+(cut<change.length?'…':'');
      row.append(' → ',ins);
    }
    row.append(context(after));
    parent.append(row);
  }

  App.prototype.bindDialog = function () {
    var self = this, layer = byId('modal');
    layer.addEventListener('mousedown', function (e) { if (e.target === layer) self.closeDialog('cancel'); });
    layer.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); self.closeDialog('cancel'); return; }
      if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && self._modalDefault) { e.preventDefault(); self.closeDialog(self._modalDefault); return; }
      if (e.key === 'Tab') {
        var focusables = Array.prototype.filter.call(
          byId('modal').querySelectorAll('[tabindex="0"], input:not(.hidden), button'),
          function (el) { return el.offsetParent !== null && !el.disabled; }
        );
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  };
  App.prototype.showDialog = function (opts) {
    var self = this;
    if (this._modalResolve) this.closeDialog('cancel');
    this.closeMenus();
    this.closeSettings();
    var card = byId('modal').querySelector('.modal-card');
    var tone = opts.tone || (opts.input ? 'info' : 'neutral');
    if (card) card.setAttribute('data-tone', tone);
    var badge = byId('modal-badge');
    if (badge) {
      var iconId = opts.icon || (tone === 'warning' ? 'i-save' : tone === 'danger' ? 'i-alert' : opts.input ? 'i-link' : 'i-doc');
      badge.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#' + iconId + '"/></svg>';
      badge.classList.toggle('hidden', opts.hideIcon === true);
    }
    byId('modal-title').textContent = opts.title || '';
    byId('modal-message').textContent = opts.message || '';
    const detail = byId('modal-detail');
    detail.textContent = opts.detail || '';
    for (const sample of opts.samples || []) appendSourceSample(detail,sample);
    var modalInput = byId('modal-input');
    if (modalInput) {
      if (opts.input) {
        modalInput.classList.remove('hidden');
        modalInput.value = opts.value != null ? String(opts.value) : '';
        modalInput.placeholder = opts.placeholder || '';
      } else {
        modalInput.classList.add('hidden');
        modalInput.value = '';
      }
    }
    var actions = byId('modal-actions'); actions.innerHTML = '';
    this._modalDefault = null;
    (opts.buttons || [{ id: 'cancel', label: '关闭' }]).forEach(function (spec) {
      var btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'btn' + (spec.primary ? ' primary' : '') + (spec.danger ? ' danger' : '') + (spec.dangerGhost ? ' danger-ghost' : '') + (spec.splitLeft ? ' modal-btn-left' : '');
      btn.textContent = spec.label; btn.setAttribute('data-choice', spec.id);
      if (spec.default) { self._modalDefault = spec.id; btn.setAttribute('data-default', 'true'); }
      btn.addEventListener('click', function () { self.closeDialog(spec.id); });
      actions.appendChild(btn);
    });
    this._modalPrevious = document.activeElement;
    byId('modal').classList.remove('hidden');
    const body = card.querySelector('.modal-body');
    body.scrollTop = 0;
    body.tabIndex = body.scrollHeight > body.clientHeight ? 0 : -1;
    return new Promise(function (resolve) {
      self._modalResolve = resolve;
      if (opts.input && modalInput) {
        modalInput.focus();
        modalInput.select();
      } else {
        var focus = actions.querySelector('[data-default]') || actions.querySelector('.primary') || actions.querySelector('button');
        if (focus) focus.focus();
      }
    });
  };
  App.prototype.promptInput = function (opts) {
    if (typeof global.prompt === 'function' && global.prompt !== this._nativePrompt) {
      return global.prompt(opts.message || opts.title || '', opts.value || '');
    }
    return this.showDialog({
      title: opts.title || '输入',
      message: opts.message || '',
      detail: opts.detail,
      input: true,
      value: opts.value || '',
      placeholder: opts.placeholder || '',
      buttons: [
        { id: 'cancel', label: '取消' },
        { id: 'ok', label: '确定', primary: true, default: true }
      ]
    }).then(function (choice) {
      if (choice !== 'ok') return null;
      var inp = byId('modal-input');
      return inp ? inp.value : null;
    });
  };
  App.prototype.closeDialog = function (choice) {
    if (!this._modalResolve) return;
    var resolve = this._modalResolve; this._modalResolve = null;
    byId('modal').classList.add('hidden'); resolve(choice);
    var previous = this._modalPrevious; this._modalPrevious = null;
    if (previous && previous.isConnected && previous.focus) previous.focus({ preventScroll: true });
    this._resumeAutoSave();
  };
  App.prototype.bindLoading = function () {
    const stop = this.dom.loadCancel;
    stop.addEventListener('mousedown',e => e.preventDefault());
    // Escape must reach the loader before the underlying editing surface.
    window.addEventListener('keydown',e => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || this._modalResolve ||
          this.editor?.composing || this.sourcePane?.composing || this.dom.loading.classList.contains('hidden')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop.click();
    },true);

    // A press queued during the last layout can hit the paragraph or checkbox
    // replacing the loader. Keep its release and click on the inert wrapper.
    byId('editor-wrap').addEventListener('pointerdown', e => {
      if (!e.isTrusted || e.button !== 0 || e.timeStamp >= this._uncoveredAt || this.dom.loading.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
    }, true);
  };
  App.prototype.showLoading = function (text, p, onCancel) {
    this.dom.loadCancel.onclick = () => {
      ++this._openToken;
      this.hideLoading();
      onCancel?.();
      this.focusReader();
    };
    this.dom.loadText.textContent = text; this.setLoadProgress(p || 0); this.dom.loading.classList.remove('hidden');
  };
  // Leave the button in place between press and release. The browser decides
  // whether releasing here (cancel) or elsewhere (continue) produces a click.
  App.prototype.waitForLoadClick = async function (ticket) {
    while (ticket === this._openToken && this.dom.loadCancel?.matches(':active') &&
           !document.hidden && document.hasFocus()) {
      await new Promise(resolve => setTimeout(resolve,16));
    }
  };
  App.prototype.setLoadProgress = function (p) {
    var value = Math.round(Math.max(0, Math.min(1, p || 0)) * 100);
    this.dom.loadBar.style.width = value + '%'; byId('load-progress').setAttribute('aria-valuenow', String(value));
  };
  App.prototype.hideLoading = function () {
    this.dom.loadCancel.onclick = null;
    this.dom.loading.classList.add('hidden');
    // No click can be aimed at the new page before its first render step.
    this._uncoveredAt = Infinity;
    requestAnimationFrame(() => { this._uncoveredAt = performance.now(); });
  };
  App.prototype.toast = function (msg, type) {
    var t = this.dom.toast; t.textContent = msg; t.classList.toggle('error', type === 'error'); t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.classList.remove('hidden'); t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => {
      t.classList.remove('show');
      this._toastT = setTimeout(() => t.classList.add('hidden'), 220);
    }, type === 'error' ? 4800 : 2400);
  };
  App.prototype.refreshRecent = async function () {
    const {welcome, recentList, recentWrap} = this.dom;
    const request = ++this._recentRequest;
    const items = PF.isElectron && !welcome.classList.contains('hidden') ? await PF.recent() : [];
    if (request !== this._recentRequest) return;
    const active = document.activeElement;
    const focused = active?.closest('#recent-list li');
    const oldIndex = focused && Array.from(recentList.children).indexOf(focused);
    const rows = Array.isArray(items) ? items : [];
    recentWrap.classList.toggle('hidden', !rows.length);
    recentList.innerHTML = rows.map(item => {
      const ep = MF.escapeHtml(item.path);
      const parent = item.folderLabel || item.path.split(/[\\/]/).at(-2) || '';
      const label = item.name + ' · ' + parent;
      return '<li data-path="' + ep + '">' +
          '<button type="button" class="recent-item" title="' + ep + '（Ctrl+点击或中键在新窗口打开）">' +
            '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<bdi class="recent-name"></bdi><span class="rpath">' + MF.escapeHtml(parent) + '</span>' +
          '</button>' +
          newWindowButton('recent',label) +
        '</li>';
    }).join('');
    rows.forEach((item,i) => H.labelEnds(recentList.children[i].querySelector('.recent-name'),item.name));
    if (focused && !welcome.classList.contains('hidden')) {
      const current = rows.findIndex(item => item.path === focused.dataset.path);
      const row = recentList.children[current >= 0 ? current : Math.min(oldIndex,rows.length-1)];
      const next = row?.querySelector(active.matches('.recent-newwin') ? '.recent-newwin' : '.recent-item');
      (next || welcome.querySelector('[data-act="open"]')).focus();
    }
  };
  App.prototype.revealInFolder = async function (path = this.filePath) {
    if (!path) { this.toast('请先将文档保存到本地磁盘'); return false; }
    if (!PF.revealInFolder) return false;
    var r = await PF.revealInFolder(path);
    if (r && r.error) { this.toast(r.error, 'error'); return false; }
    return true;
  };
  App.prototype.bindHelp = function () {
    const {helpModal:layer,helpFilter,helpBody} = this.dom;
    if (!layer) return;
    const list = layer.querySelector('[role=tablist]'), tabs = [...list.querySelectorAll('[role=tab]')];
    tabKeys(list);
    for (const tab of tabs) {
      tab.tabIndex = tab.ariaSelected === 'true' ? 0 : -1;
      tab.setAttribute('aria-controls',helpBody.id);
    }
    layer.addEventListener('mousedown', e => { if (e.target === layer) this.closeHelp(); });
    list.addEventListener('click',e => {
      const tab = e.target.closest('[role=tab]');
      if (!tab) return;
      for (const button of tabs) {
        button.tabIndex = button === tab ? 0 : -1;
        button.ariaSelected = String(button === tab);
      }
      this.renderHelp();
    });
    layer.addEventListener('keydown',e => {
      if (e.isComposing) return;
      if (e.key === 'Tab') cycleModalFocus(layer,e);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeHelp(); }
    });
    helpFilter.addEventListener('input',() => this.renderHelp());
    byId('help-clear').addEventListener('click',() => {
      helpFilter.value = '';
      this.renderHelp();
      helpFilter.focus();
    });
  };

  const helpText = value => value.trim().toLowerCase().replace(/\s*[+＋]\s*/g,'+');
  function helpRow({label,keys,altKeys,code,note}) {
    const esc = MF.escapeHtml;
    const chord = keys => '<span class="help-chord">'+keys.map(key => '<kbd>'+esc(key)+'</kbd>').join('+')+'</span>';
    const right = keys ? '<span class="help-key">'+chord(keys)+(altKeys ? ' / '+chord(altKeys) : '')+'</span>' :
      code ? '<code class="help-code">'+esc(code)+'</code>' : '';
    return '<div class="help-row"><span class="help-label">'+esc(label)+'</span>'+right+
      (note ? '<span class="help-note">'+esc(note)+'</span>' : '')+'</div>';
  }

  App.prototype.renderHelp = function () {
    const {helpModal,helpFilter,helpBody} = this.dom;
    const cat = helpModal.querySelector('[role=tab][aria-selected=true]').dataset.helpCat;
    const query = helpText(helpFilter.value);
    const groups = [];
    let count = 0;
    for (const group of HELP_GROUPS) {
      if (cat !== 'all' && group.cat !== cat) continue;
      const rows = group.items.filter(it => !query ||
        [group.title,it.label,it.note,it.code,it.aliases,it.keys?.join('+'),it.altKeys?.join('+')]
          .some(text => text && helpText(text).includes(query)));
      if (!rows.length) continue;
      count += rows.length;
      groups.push('<section class="help-group"><h3 class="help-group-title">'+MF.escapeHtml(group.title)+'</h3>'+
        rows.map(helpRow).join('')+'</section>');
    }
    byId('help-count').textContent = count+' 项';
    helpBody.scrollTop = 0;
    helpBody.innerHTML = count ? '<div class="help-grid">'+groups.join('')+'</div>' :
      '<div class="help-empty">未找到“'+MF.escapeHtml(helpFilter.value.trim())+'”'+
      (cat === 'all' ? '，请换个关键词。' : '，可切换到「全部」继续搜索。')+'</div>';
  };
  App.prototype.openHelp = function () {
    var layer = this.dom.helpModal;
    if (!layer) return false;
    this.closeMenus();
    this.closeSettings();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    this._helpPrevious = this.modalFocus();
    byId('app').inert = true;
    layer.classList.remove('hidden');
    this.renderHelp();
    this.updateChrome();
    if (this.dom.helpFilter) {
      this.dom.helpFilter.focus();
      this.dom.helpFilter.select();
    }
    return true;
  };
  App.prototype.closeHelp = function () {
    var layer = this.dom.helpModal;
    if (!layer || layer.classList.contains('hidden')) return false;
    layer.classList.add('hidden');
    this.updateChrome();
    var prev = this._helpPrevious; this._helpPrevious = null;
    byId('app').inert = false;
    this.restoreChromeFocus(prev);
    return true;
  };
  App.prototype.toggleHelp = function () {
    var layer = this.dom.helpModal;
    if (!layer) return false;
    return layer.classList.contains('hidden') ? this.openHelp() : this.closeHelp();
  };

  App.prototype.about = async function () { var info = await PF.info(); this.toast('Timaeus v' + (info.version || '3.6.0') + ' · ' + (info.electron ? 'Electron ' + info.electron : info.platform) + ' · 无文件大小上限'); };
  App.prototype.aboutLarge = function () { this.toast('虚拟化渲染：仅渲染可视区块（约40个节点）；Fenwick 树增量管理高度；编辑只重排当前区块。'); };


  // Horizontal movement follows reading order. Vertical movement follows
  // rendered rows, including a short last row or a change of column count.
  function adjacentButton(items, current, key) {
    const index = items.indexOf(current);
    if (index < 0) return ['ArrowUp','ArrowLeft','End'].includes(key) ? items.at(-1) : items[0];
    if (key === 'Home') return items[0];
    if (key === 'End') return items.at(-1);
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const rows = Object.values(Object.groupBy(items, item => item.offsetTop));
      const row = rows.findIndex(line => line.includes(current));
      const column = rows[row].indexOf(current);
      const step = key === 'ArrowDown' ? 1 : -1;
      const next = rows[(row + step + rows.length) % rows.length];
      return next[Math.min(column, next.length - 1)];
    }
    const rtl = getComputedStyle(current).direction === 'rtl';
    const forward = (key === 'ArrowRight') !== rtl;
    return items[(index + (forward ? 1 : -1) + items.length) % items.length];
  }

  // The native menu, keyboard, help and buttons share command definitions.
  // A context menu may use a more specific verb, e.g. 插入表格.
  function labelCommands() {
    for (const button of document.querySelectorAll('button[data-act]')) {
      const act = button.dataset.act;
      const cmd = formats[act] || MF.commands[act];
      if (!cmd?.shortcut) continue;
      const tab = act === 'indent' ? 'Tab' : act === 'outdent' ? 'Shift+Tab' : '';
      const name = button.dataset.label || cmd.label;
      button.setAttribute('aria-keyshortcuts',cmd.aria);
      button.setAttribute('aria-label',name);
      const hint = act === 'footnote' ? ' [^]' : act === 'tasklist' ? ' / 切换复选框' : '';
      button.title = name + hint + ' (' + (tab ? tab+' / ' : '') + cmd.shortcut + ')';
      if (button.classList.contains('menu-item')) {
        const label = document.createElement('span'), keys = document.createElement('kbd');
        label.textContent = name;
        keys.textContent = tab ? tab.replace('+',' ') : cmd.keys.join(' ');
        button.append(label,keys);
      }
    }
  }

  App.prototype.bindToolbar = function () {
    labelCommands();
    var self = this;
    document.addEventListener('mousedown', function (e) {
      if (e.target.closest('#toolbar button, #float-bar button, #ctx-menu button')) e.preventDefault();
    });
    document.addEventListener('click', function (e) { var btn = e.target.closest('[data-act]'); if (btn && !btn.disabled) self.dispatch(btn.getAttribute('data-act')); });

    const tb = this.dom.toolbar, more = byId('btn-tools');
    // Build both shortcuts from the toolbar before assigning tab stops.
    // All three use the same delegated actions and format state.
    const commands = [...tb.querySelectorAll('.tb-inline > button')];
    function copy(command, className) {
      const button = command.cloneNode(true);
      button.className = className;
      return button;
    }
    this.dom.floatBar.prepend(...commands.map(b => copy(b,'fb-btn')));
    this.dom.ctxMenu.querySelector('.ctx-inline-row').append(...commands.map(b => copy(b,'ctx-icon-btn')));
    const expanded = () => more.getAttribute('aria-expanded') === 'true';
    function showTools(show) {
      more.setAttribute('aria-expanded',String(show));
      more.querySelector('span').textContent = show ? '收起' : '更多';
    }
    more.addEventListener('click', () => showTools(!expanded()));

    // One tab stop even as commands change rows. CSS keeps the original
    // order within a row, so only an expanded toolbar needs a stable sort.
    const buttons = Array.from(tb.querySelectorAll('.tb'));
    let stop = buttons[0];
    for (const button of buttons) button.tabIndex = button === stop ? 0 : -1;
    function tabStop(button) {
      if (stop === button) return;
      stop.tabIndex = -1;
      stop = button;
      stop.tabIndex = 0;
    }
    tb.addEventListener('focusin', e => { if (buttons.includes(e.target)) tabStop(e.target); });
    tb.addEventListener('focusout', e => {
      if (tb.contains(e.relatedTarget)) return;
      tabStop(buttons[0]);
      if (e.relatedTarget || !tb.getClientRects().length) return;
      // A completed command can disable itself. Let a restored caret win.
      if (e.target.disabled) self.focusDocument();
      else if (!e.target.getClientRects().length) {
        const next = more.getClientRects().length ? more : buttons[0];
        next.focus({preventScroll:true});
      }
    });
    tb.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229 || !buttons.includes(e.target)) return;
      if (e.key === 'Escape' && !self.openMenu) {
        e.preventDefault();
        e.stopPropagation();
        if (expanded() && more.getClientRects().length) {
          more.focus({preventScroll:true});
          showTools(false);
        } else self.focusDocument();
        return;
      }
      const down = e.target === more && e.key === 'ArrowDown';
      if (!down && !['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
      if (down) showTools(true);
      const items = buttons.filter(b => !b.disabled && b.offsetParent !== null);
      if (expanded()) items.sort((a,b) => a.offsetTop-b.offsetTop);
      const next = down ? items.find(b => b.offsetTop > more.offsetTop) : adjacentButton(items,e.target,e.key);
      e.preventDefault();
      next?.focus();
    });
  };

  Object.defineProperty(App.prototype,'openMenu',{get() { return this._menu?.menu.id || null; }});
  App.prototype.bindMenus = function () {
    var self = this;
    this.dom.ctxTableSection.insertAdjacentHTML('beforeend',MF.tableMenuButtons);
    for (const item of document.querySelectorAll('#toolbar .dropdown button,#ctx-menu button')) {
      if (item.hasAttribute('aria-pressed')) {
        item.setAttribute('role','menuitemcheckbox');
        item.setAttribute('aria-checked',item.getAttribute('aria-pressed'));
        item.removeAttribute('aria-pressed');
      } else if (!item.hasAttribute('role')) item.setAttribute('role','menuitem');
    }
    global.addEventListener('resize', function () {
      if (!self.openMenu) return;
      self.positionMenu();
      const active = document.activeElement;
      if (self._menu.menu.contains(active)) active.scrollIntoView({block:'nearest'});
    });
    global.addEventListener('keydown', function (e) {
      // A pointer can open a menu without taking focus from a live draft or CodeMirror.
      if (self.openMenu && e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 &&
          !self.editor?.composing && !self.sourcePane?.composing) {
        e.preventDefault(); e.stopPropagation(); self.closeMenus(true);
      }
    }, true);
    document.addEventListener('keydown', function (e) {
      if (self._modalResolve || e.isComposing || e.keyCode === 229) return;
      var trigger = e.target.closest?.('#toolbar [aria-haspopup="menu"]');
      if (trigger && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); self.toggleMenu(trigger.getAttribute('aria-controls'), true); return;
      }
      const menu = e.target.closest?.('.dropdown,#ctx-menu');
      if (!menu) return;
      if (e.key === 'Tab') return self.closeMenus(true);
      if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key) &&
          !((menu.id === 'theme-menu' || menu === self.dom.ctxMenu) && ['ArrowLeft','ArrowRight'].includes(e.key))) return;
      const items = Array.from(menu.querySelectorAll('button:enabled')).filter(b => b.getClientRects().length);
      e.preventDefault();
      adjacentButton(items,document.activeElement,e.key)?.focus();
    });
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('#toolbar [aria-haspopup="menu"]:not([data-act])');
      if (trigger) { e.preventDefault(); self.toggleMenu(trigger.getAttribute('aria-controls'), !e.detail); return; }
      var theme = e.target.closest('#theme-menu [data-theme-value]');
      if (theme) {
        if (self.setTheme(theme.getAttribute('data-theme-value'))) {
          self.closeMenus(true);
          self.toast('主题：' + self.themeName(self.settings.theme));
        }
        return;
      }
      if (e.target.closest('#toolbar [data-act="theme"],#toolbar [data-act="export"],[popovertarget]')) return;
      if (e.target.closest('.dropdown [data-act]')) { self.closeMenus(); return; }
      if (!e.target.closest('.dropdown')) self.closeMenus();
    });
  };
  App.prototype.toggleMenu = function (id, focus) {
    var menu = byId(id);
    if (!menu || this._modalResolve) return;
    var isTheme = id === 'theme-menu';
    var opening = menu.classList.contains('hidden');
    this.closeMenus(isTheme && !opening);
    if (!opening) return;
    this.closeSettings();
    this.closeHelp();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    this.showMenu(menu,focus);
  };
  App.prototype.showMenu = function (menu,focus,context = null) {
    const trigger = context ? null : document.querySelector('#toolbar [aria-controls="' + menu.id + '"]');
    // A pointer-opened list of toolbar commands doesn't take focus. All
    // other menus remember the actual owner and give it back on dismissal.
    focus = focus || document.activeElement === trigger;
    const previous = focus || context ? this.chromeFocus() : null;
    this._menu = {menu,trigger,previous,context};
    if (trigger) { trigger.setAttribute('aria-expanded','true'); trigger.classList.add('menu-open'); }
    menu.classList.remove('hidden');
    menu.scrollTop = 0;
    this.positionMenu();
    if (context) (focus ? menu.querySelector('button') : menu).focus({preventScroll:true});
    else if (focus) (menu.querySelector('.active') || menu.querySelector('button'))?.focus();
  };
  App.prototype.closeMenus = function (restoreFocus) {
    if (this.dom.statsPopover?.matches(':popover-open')) this.dom.statsPopover.hidePopover();
    if (!this._menu) return;
    const {menu,trigger,previous} = this._menu, active = document.activeElement;
    this._menu = null;
    menu.classList.add('hidden');
    if (trigger) { trigger.setAttribute('aria-expanded', 'false'); trigger.classList.remove('menu-open'); }
    // Don't pull focus back from an edit, dialog or outside click.
    if (!menu.contains(active) && !(previous && (restoreFocus || active === document.body))) return;
    const target = previous || {el:trigger};
    if (target.el === trigger && !trigger?.getClientRects().length) target.el = byId('btn-tools');
    this.restoreChromeFocus(target);
  };
  App.prototype.positionMenu = function () {
    const {menu,context,trigger:opener} = this._menu;
    if (context) {
      const {x,y} = context;
      menu.style.left = Math.max(8,Math.min(x,global.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8,Math.min(y,global.innerHeight - menu.offsetHeight - 8)) + 'px';
      return;
    }
    const trigger = opener?.getClientRects().length ? opener : byId('btn-tools');
    const anchor = trigger.getClientRects().length ? trigger.getBoundingClientRect() : null;
    const margin = 10, gap = 10, width = menu.offsetWidth;
    const left = !anchor ? (global.innerWidth - width) / 2 :
      trigger.closest('.tb-view') ? anchor.right - width : anchor.left;
    var top = anchor ? Math.min(anchor.bottom + gap, global.innerHeight - margin) : margin;
    var below = global.innerHeight - top - margin;
    var above = anchor ? anchor.top - gap - margin : 0;
    var openAbove = menu.scrollHeight > below && above > below;
    menu.style.maxHeight = Math.max(0, Math.min(540, openAbove ? above : below)) + 'px';
    if (openAbove) top = anchor.top - gap - menu.offsetHeight;
    menu.style.left = Math.round(Math.max(margin, Math.min(left, global.innerWidth - width - margin))) + 'px';
    menu.style.top = Math.round(top) + 'px';
  };
  App.prototype.makeThemeOption = function (value, colors) {
    var name = this.themeName(value);
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'theme-option'; btn.setAttribute('data-theme-value', value); btn.title = name;
    btn.setAttribute('role', 'menuitemradio');
    btn.tabIndex = -1;
    var swatch = document.createElement('span'); swatch.className = 'theme-swatch'; swatch.textContent = 'Aa';
    swatch.setAttribute('aria-hidden', 'true');
    if (colors) {
      ['--bg', '--fg', '--accent', '--bg-image'].forEach(function (name) {
        var color = colors[name];
        if (color) swatch.style.setProperty(name, color);
      });
    } else {
      swatch.setAttribute('data-preview-theme', value);
    }
    var label = document.createElement('span'); label.className = 'theme-name'; label.textContent = name;
    btn.appendChild(swatch); btn.appendChild(label);
    return btn;
  };
  App.prototype.buildThemeMenu = function () {
    var menu = byId('theme-menu'), grid = byId('theme-grid'), tg = byId('typora-theme-grid');
    var focused = document.activeElement;
    var focusedImport = tg.contains(focused) ? focused.getAttribute('data-theme-value') : null;
    var focusedFallback = focused === grid.firstElementChild && !menu.querySelector('.active');
    var self = this;
    if (!grid.firstElementChild) {
      Object.keys(THEME_NAMES).forEach(function (name) { grid.appendChild(self.makeThemeOption(name)); });
    }
    var typora = this.typoraThemes || {};
    var keys = Object.keys(typora);
    tg.replaceChildren();
    keys.forEach(function (key) { tg.appendChild(self.makeThemeOption('typora:' + key, typora[key])); });
    byId('typora-theme-section').classList.toggle('hidden', !keys.length);
    this.syncThemeMenu();
    if (this.openMenu === 'theme-menu') {
      this.positionMenu();
      if (focusedImport || focusedFallback) {
        var restored = Array.from(tg.children).find(function (btn) { return btn.getAttribute('data-theme-value') === focusedImport; });
        (restored || menu.querySelector('.active') || grid.firstElementChild).focus();
      }
    }
  };
  App.prototype.syncThemeMenu = function () {
    var current = this.themeForDisplay();
    var options = byId('theme-menu').querySelectorAll('[data-theme-value]');
    for (var i = 0; i < options.length; i++) {
      var active = options[i].getAttribute('data-theme-value') === current;
      options[i].classList.toggle('active', active);
      options[i].setAttribute('aria-checked', String(active));
    }
    var label = byId('theme-current');
    if (label) label.textContent = this.themeName(current);
  };

  /* Data-driven keymap: [predicate, handler, noPreventDefault?]; first match wins. */

  if (typeof document !== 'undefined' && document.addEventListener && typeof App.boot === 'function') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', App.boot);
    else App.boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
