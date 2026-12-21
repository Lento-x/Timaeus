/*!
 * Timaeus - UI chrome, sidebar, settings, export, dialogs & menus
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

  var EXPORT_CSS = 'body{font-family:var(--prose-font);font-size:var(--font-size);line-height:var(--line-height);color:var(--fg);background-color:var(--bg);background-image:var(--bg-image);max-width:var(--line-width);margin:40px auto;padding:0 24px}body>*:first-child{margin-top:0}p{margin:0 0 1em}h1,h2,h3,h4,h5,h6{font-family:var(--heading-font);line-height:1.34;margin:1.7em 0 .6em}h1,h2{border-bottom:var(--heading-rule)}h1{font-size:var(--h1-size);padding-bottom:.28em;margin:calc(2.65 * var(--font-size)) 0 calc(1.1 * var(--font-size))}h2{font-size:var(--h2-size);padding-bottom:.22em;margin:calc(2.2 * var(--font-size)) 0 calc(1 * var(--font-size))}h3{font-size:var(--h3-size);margin:calc(1.85 * var(--font-size)) 0 calc(.8 * var(--font-size))}h4{font-size:var(--h4-size);margin:calc(1.65 * var(--font-size)) 0 calc(.72 * var(--font-size))}h5,h6{margin:calc(1.5 * var(--font-size)) 0 calc(.65 * var(--font-size))}h5{font-size:var(--h5-size)}h6{font-size:var(--h6-size);color:var(--muted)}h1+h2,h1+h3,h2+h3,h3+h4{margin-top:calc(1.15 * var(--font-size))}ul,ol{margin:1em 0 1.15em;padding-left:1.7em}li{margin:.36em 0}.mf-tight .mf-li{margin:.24em 0}.mf-tight .mf-li>.mf-p{margin:0}.mf-li>*:first-child{margin-top:0}.mf-li>*:last-child{margin-bottom:0}.mf-li-task{list-style:none;margin-left:-1.4em}.mf-li-task>p:first-of-type{display:inline;margin:0}code{font-family:var(--mono-font);background:var(--code-bg);border:1px solid var(--border);padding:.1em .38em;border-radius:5px;font-size:.88em}pre{background:var(--code-bg);border:1px solid var(--border);border-radius:var(--code-radius);padding:13px 15px;overflow:auto;margin:1.25em 0}pre code{background:none;border:none;padding:0}blockquote{border-left:var(--quote-border-w) solid color-mix(in srgb,var(--muted) 34%,transparent);margin:1.25em 0 1.25em .75em;padding:.22em 0 .22em 1.05em;color:inherit}blockquote>*:first-child{margin-top:0}blockquote>*:last-child{margin-bottom:0}blockquote>p{margin:.55em 0}table{border-collapse:collapse;width:100%;margin:1.25em 0}th,td{border:var(--table-border-w) solid var(--border);padding:7px 13px;min-width:3em;height:calc(1lh + 14px + var(--table-border-w))}thead tr{background:var(--table-head-bg,color-mix(in srgb,var(--fg) 7.5%,transparent))}th{background:transparent;font-weight:650}tbody tr:nth-child(odd){background:transparent}tbody tr:nth-child(even){background:var(--table-stripe,color-mix(in srgb,var(--fg) 5.5%,transparent))}img{max-width:100%}hr{border:none;border-top:2px solid var(--border);margin:1.85em 0}a{color:var(--accent);text-decoration:var(--link-underline)}mark{background:var(--mark)}.mf-code-bar,.mf-table-tools{display:none}.mf-hash{display:none}.mf-task{margin-right:.5em}.mf-fnref{font-size:.75em;line-height:0}.mf-fnref a{text-decoration:none}.mf-fnref a::before{content:"["}.mf-fnref a::after{content:"]"}.t-k{color:var(--tok-k);font-weight:600}.t-s{color:var(--tok-s)}.t-c{color:var(--tok-c);font-style:italic}.t-n{color:var(--tok-n)}.t-f{color:var(--tok-f)}.t-t{color:var(--tok-t)}.t-b{color:var(--tok-b)}.t-a{color:var(--tok-a)}.t-v{color:var(--tok-v)}.t-d{color:var(--tok-d)}.t-h{color:var(--tok-h);font-weight:600}.mf-frontmatter pre{white-space:pre-wrap}.mf-math-raw{font-family:var(--mono-font);text-align:left}@media print{body{margin:0;max-width:none}pre,blockquote,table{break-inside:avoid}}';

  var HELP_GROUPS = [
    {
      cat: 'shortcuts', title: '文件与工作区',
      items: [
        { label: '新建文档', keys: ['Ctrl', 'N'] },
        { label: '新建独立窗口（同时编辑多个文档）', keys: ['Ctrl', 'Shift', 'N'] },
        { label: '在已打开的多个窗口间切换', keys: ['Ctrl', 'F6'], altKeys: ['Ctrl', 'Shift', 'F6'] },
        { label: '打开本地文件（支持多选并在新窗口同时打开）', keys: ['Ctrl', 'O'] },
        { label: '打开文件夹工作区', keys: ['Ctrl', 'Shift', 'O'] },
        { label: '保存当前文档', keys: ['Ctrl', 'S'] },
        { label: '另存为', keys: ['Ctrl', 'Shift', 'S'] },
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
        { label: '撤销（含跨块拆分/合并/全篇替换）', keys: ['Ctrl', 'Z'] },
        { label: '重做', keys: ['Ctrl', 'Shift', 'Z'], altKeys: ['Ctrl', 'Y'], note: '实时模式和源码模式均可使用这两组快捷键' },
        { label: '查找文本（大小写 Alt+C · 全字 Alt+W · 正则 Alt+R）', keys: ['Ctrl', 'F'] },
        { label: '查找并替换（Enter 替换单处 · Ctrl+Enter 全部替换）', keys: ['Ctrl', 'H'] },
        { label: '跳至下一处 / 上一处匹配', keys: ['F3'], altKeys: ['Shift', 'F3'] },
        { label: '返回跳转前的位置', keys: ['Alt', '←'], note: '从大纲、脚注、文内链接或查找返回。按 Esc 关闭查找会停在当前结果。同一次查找只需返回一次。' },
        { label: '复制选区为 Markdown 源码', keys: ['Ctrl', 'Shift', 'C'] },
        { label: '粘贴为纯文本', keys: ['Ctrl', 'Shift', 'V'] },
        { label: '作为 Markdown 粘贴（按源码解析渲染）', keys: ['Ctrl', 'Alt', 'V'] },
        { label: '段落内硬换行（不新建段落）', keys: ['Shift', 'Enter'] },
        { label: '完成代码块/公式块编辑并续写新段', keys: ['Ctrl', 'Enter'] }
      ]
    },
    {
      cat: 'shortcuts', title: '段落与块级结构',
      items: [
        { label: '普通段落（取消当前标题样式）', keys: ['Ctrl', 'Shift', '0'] },
        { label: '一级至六级标题（再按退回正文）', keys: ['Ctrl', '1…6'] },
        { label: '无序列表', keys: ['Ctrl', 'Shift', ']'] },
        { label: '有序列表', keys: ['Ctrl', 'Shift', '['] },
        { label: '任务列表 / 切换待办复选框', keys: ['Ctrl', 'Shift', 'X'] },
        { label: '列表增加缩进 / 嵌套子列表（一级 → 二级 → 三级…）', keys: ['Tab'], altKeys: ['Ctrl', ']'], note: '亦可使用顶部工具栏缩进按钮、「正文/列表」菜单或列表项右键菜单' },
        { label: '列表减少缩进 / 提升列表层级', keys: ['Shift', 'Tab'], altKeys: ['Ctrl', '['], note: '顶层列表项执行减少缩进时，将取消列表格式退回正文' },
        { label: '引用块（再按取消引用）', keys: ['Ctrl', 'Shift', 'Q'] },
        { label: '插入 / 转换表格', keys: ['Ctrl', 'T'] },
        { label: '插入代码块', keys: ['Ctrl', 'Shift', 'K'] },
        { label: '插入数学公式块（$$）', keys: ['Ctrl', 'Shift', 'M'] },
        { label: '插入水平分隔线（---）', keys: ['Ctrl', 'Shift', '-'] },
        { label: '插入 HTML 注释（<!-- -->）', keys: ['Ctrl', 'Alt', '/'] },
        { label: '插入 Mermaid 图表 / 脚注定义 / 前置元数据 (YAML)', code: '顶部「插入」菜单', note: '也可通过系统菜单栏「段落」快速插入上述扩展块级语法' }
      ]
    },
    {
      cat: 'shortcuts', title: '行内格式与多媒体',
      items: [
        { label: '加粗', keys: ['Ctrl', 'B'] },
        { label: '斜体', keys: ['Ctrl', 'I'] },
        { label: '下划线', keys: ['Ctrl', 'U'] },
        { label: '行内代码', keys: ['Ctrl', 'Shift', '`'] },
        { label: '删除线', keys: ['Alt', 'Shift', '5'] },
        { label: '高亮标记', keys: ['Ctrl', 'Shift', 'H'] },
        { label: '行内数学公式（$...$）', keys: ['Ctrl', 'Shift', 'E'], note: '选中文本直接转为公式，未选中则弹窗输入 LaTeX；双击已有公式可编辑' },
        { label: '插入或编辑超链接', keys: ['Ctrl', 'K'] },
        { label: '插入脚注引用（光标触及时展开 [^ 和 ] 界定符）', keys: ['Ctrl', 'Shift', 'F'] },
        { label: '插入图片地址', keys: ['Ctrl', 'Shift', 'I'] }
      ]
    },
    {
      cat: 'shortcuts', title: '视图、主题与阅读模式',
      items: [
        { label: '切换实时模式 / 源码模式', keys: ['Ctrl', '/'], note: '源码模式支持跨段选取、删除和粘贴。用 Ctrl+A 全选源码，用 Ctrl+/ 返回实时模式。' },
        { label: '显示 / 隐藏侧边栏', keys: ['Ctrl', '\\'], note: '宽度超过 900 像素时，有章节的文稿会自动展开大纲。无标题或只有开篇标题时可手动展开。' },
        { label: '在大纲中筛选和跳转', keys: ['Ctrl', 'Shift', '1'], note: '输入标题中的文字，按 ↓ 进入结果，按 Enter 跳转。Esc 回到原处。' },
        { label: '侧边栏：切换至「文件」树视图', keys: ['Ctrl', 'Shift', '2'] },
        { label: '专注模式（弱化非当前段落）', keys: ['F8'] },
        { label: '打字机模式（光标保持纵向居中）', keys: ['F9'] },
        { label: '选择外观主题面板', keys: ['Ctrl', 'Shift', 'L'] },
        { label: '放大 / 缩小 / 重置正文字号', keys: ['Ctrl', '+ / - / 0'], note: '亦支持按住 Ctrl 滚动鼠标滚轮缩放' },
        { label: '跳至文档顶部 / 底部', keys: ['Ctrl', 'Home / End'] }
      ]
    },
    {
      cat: 'syntax', title: '双层编辑原则（富文本直写 vs 淡色源码界定符）',
      items: [
        { label: '第一层：正文所见即所得直写（像 Word 一样）', code: '浓黑文字 = 字面内容', note: '在富文本正文中直接键入 *、_、~、==、#、>、-、[^1] 等符号时，始终作为可见字符保留并自动补全源码转义 \\，绝不会暗中吞并配对或误触发格式。' },
        { label: '第二层：淡色源码界定符编辑', code: '光标触及即浮现淡色界定符', note: '光标接触任何带隐藏 Markdown 语法的元素时，界定符以淡色显现且可直接点击或方向键进入修改。只有编辑淡色界定符（或使用工具栏/快捷键/源码模式）才会改变 Markdown 语法结构。' },
        { label: '转义符 \\ 的就地显现与取消', code: '\\* · \\# · \\~ · \\=', note: '光标触及已转义的符号时，前方浮现淡色 \\。在符号后按 Backspace 直接删去字符本身；进入淡色 \\ 并删除它，即可解除转义并按源码重新解析。' },
        { label: '标题与引用前缀就地编辑', code: '### 标题 · > 引用', note: '光标进入标题或引用段落时，行首浮现淡色 ### 或 > ；增删 # 或 > 即可实时调整层级或退回普通段落。' }
      ]
    },
    {
      cat: 'syntax', title: '光标触及时可编辑的淡色界定符范围',
      items: [
        { label: '行内配对格式（保留原源码符号）', code: '** / __ · * / _ · ~~ / ~ · == · ` · <u>', note: '修改或删减淡色界定符可即时转换或解除格式，按 Ctrl+Z 可精确还原界定符与光标。' },
        { label: '超链接、引用链接与自动链接', code: '[文本](URL) · [文本][标签] · <URL>', note: '尖括号自动链接忠实显示 < >；裸露网址无隐藏界定符，直接按文本修改；引用链接支持就地修改标签与风格。' },
        { label: '图片与脚注引用', code: '![描述](路径) · ![描述][标签] · [^1]', note: '点击或光标触及图片时上方浮现淡色源码条（超长内嵌 Base64 自动折叠保护），删除 ! 可转为链接。' },
        { label: '表格、多级列表、代码块、公式与扩展语法', code: '专属交互组件 + 工具栏/快捷键', note: '无序/有序/任务列表支持多级嵌套（Tab/Ctrl+] 缩进、Shift+Tab/Ctrl+[ 升级）；表格支持跨单元格拖选加格式与吸顶工具条；代码块、Mermaid 流程图、KaTeX 行内/块级公式、HTML 注释、脚注定义与 YAML 前置元数据均可由工具栏和快捷键直接创建与编辑。' },
        { label: '中英文括号选区包裹（纯字面文本）', code: '选中文字后按 【 ( 「 《 “ [', note: '仅包裹可见括号字符，不会暗中套用 Markdown 样式。' }
      ]
    },
    {
      cat: 'tips', title: '侧边栏与大纲',
      items: [
        { label: '调整侧边栏宽度', code: '拖动右边缘', note: '软件会记住调整后的宽度。双击分界线恢复默认宽度。' },
        { label: '跳转到标题并定位光标', code: '单击标题文字', note: '光标移到标题文字开头，源码模式会跳过行首的 # 和空格。窄窗口会自动收起侧边栏。' },
        { label: '用键盘浏览大纲', code: '↑ ↓ · Home / End · ← →', note: '上下移动，Home 和 End 到首末项。左右收起或展开分支，按 Enter 跳转。' },
        { label: '阅读时访问链接和任务', code: 'Tab · Enter · 空格', note: '从本页起用 Tab 选择，Enter 打开链接或脚注，空格勾选任务。' },
        { label: '展开或收起子标题', code: '单击左侧三角形', note: '收起上级标题后，下级标题各自的折叠状态会保留。' },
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
      cat: 'tips', title: '高效写作交互与鼠标技巧',
      items: [
        { label: '打开超链接或跳转到脚注定义', code: 'Ctrl + 单击链接 / [序号]', note: '普通单击或光标移近脚注 [6] 自动展开 [^6] 界定符并可修改；按住 Ctrl + 单击跳转到对应脚注定义' },
        { label: '截图自动落盘', code: 'Ctrl + V 粘贴剪贴板图片', note: '自动存入文档同目录的 .assets/ 并插入相对路径' },
        { label: '修改已渲染格式源码或公式', code: '光标移近文本 / 双击行内公式', note: '光标靠近自动浮现源码定界符；双击公式弹窗编辑' },
        { label: '跨单元格设置格式', code: '拖选后使用工具栏或快捷键', note: '加粗、斜体、高亮、删除线、下划线和行内代码只作用于各格内选中的文字。按 Ctrl+Z 一次撤销。' },
        { label: '表格快捷导航与扩行', code: 'Tab / Shift+Tab / Enter / 右键菜单', note: '表尾按 Tab 或 Enter 自动新增一行；长表格滚动时顶部工具条自动吸顶悬浮，单元格右键同样提供全部表格操作' },
        { label: '拖放打开或插图', code: '拖入多个 .md 文件或图片', note: '拖入多个文档自动在多窗口同时打开；编辑中拖入图片直接插入正文' },
        { label: '多窗口同时阅读与编辑', code: 'Ctrl+O / 侧边栏 Ctrl+单击', note: '已打开文档时再打开其他文件自动新建窗口；文件树悬停按钮或中键也可新窗口打开' },
        { label: '定位磁盘文件与查看性能统计', code: '点击底部路径 / 点击底部词数', note: '点击路径在资源管理器定位；点击词数查看行数与存活 DOM 节点' }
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
  App.prototype.refreshView = function () {
    if (!this.commitActiveEdit()) return false;
    if (this.editor) this.editor.clearDocSelection(false);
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
    return true;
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

  App.prototype.setMode = function (m) {
    if (this.mode === m) return;
    if (m === 'source' && !this.blocks.length) {
      return this.newFile().then(ok => { if (ok && this.blocks.length) this.setMode(m); });
    }
    const source = m === 'source';
    const position = source ? this.editor.livePosition() : this.sourcePane.livePosition();
    const anchor = this.editor.isEditing() ? this.editor.editing : this.virt.visibleRange().first;
    if (!this.commitActiveEdit()) return;
    this.editor.clearDocSelection(false);
    this.hideFloatingBar();
    this.mode = m;
    document.body.classList.toggle('source-mode', source);
    this.dom.stMode.textContent = source ? '源码' : '实时';
    if (source) {
      this.sourcePane ||= new MF.SourcePane(this);
      this.sourcePane.load(this.doc.sourceLineOf(Math.max(0,anchor))-1,true,this.editor.sourcePosition(position));
      this.updateFormatButtons({});
    } else {
      this.sourcePane.hide();
      // Source receipts have already updated the hidden live view. Keep
      // measured heights and mounted blocks when returning to the page.
      this.virt.render(true);
      this.focusReader();
      if (this.blocks.length) this.editor.restoreSourcePosition(position);
    }
    this.updateChrome();
    this.updateStatus();
    this.updateScrollStatus();
    if (this.finder?.isOpen()) this.finder.paintHighlights();
  };
  App.prototype.toggleSource = function () {
    this.closeSettings();
    this.closeHelp();
    this.setMode(this.mode === 'live' ? 'source' : 'live');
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
    if (this.sourcePane?.active) this.sourcePane.cm.refresh();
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
  App.prototype.toggleTheme = function (trigger) { this.toggleMenu('theme-menu', true, trigger); };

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
      tabs[i].focus({preventScroll:true});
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
    window.addEventListener('resize', () => resize(preferred));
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
    if (d.filesList) {
      d.filesList.addEventListener('click', function (e) {
        var newWinBtn = e.target.closest('[data-open-new-win]');
        if (newWinBtn) {
          e.stopPropagation();
          self.newWindow(newWinBtn.getAttribute('data-open-new-win'));
          return;
        }
        var btn = e.target.closest('[data-file-path]');
        if (!btn) return;
        var p = btn.getAttribute('data-file-path');
        if (e.ctrlKey || e.metaKey || e.shiftKey) self.newWindow(p);
        else self.openPath(p);
      });
      d.filesList.addEventListener('auxclick', function (e) {
        if (e.button !== 1) return;
        var btn = e.target.closest('[data-file-path]');
        if (btn) { e.preventDefault(); self.newWindow(btn.getAttribute('data-file-path')); }
      });
    }
  };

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
    if (global.innerWidth <= 900 && !this.dom.outline.classList.contains('hidden')) this.toggleOutline();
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
        '<div class="file-row' + (isCurrent ? ' active' : '') + '">' +
          '<button type="button" class="file-item' + (isCurrent ? ' active' : '') + '" data-file-path="' + MF.escapeHtml(f.path) + '" title="' + MF.escapeHtml(f.rel + ' · ' + formatBytes(f.size) + '（Ctrl+点击或中键在新窗口打开）') + '">' +
            '<svg class="ic file-ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<span class="file-label">' + MF.escapeHtml(f.rel) + '</span>' +
            '<span class="file-size' + (large ? ' large' : '') + '">' + formatBytes(f.size) + '</span>' +
          '</button>' +
          '<button type="button" class="file-newwin" data-open-new-win="' + MF.escapeHtml(f.path) + '" title="在新窗口中打开" aria-label="在新窗口中打开 ' + MF.escapeHtml(f.name) + '">↗</button>' +
        '</div>'
      );
    }
    if (this.folderData.partial) h.push('<div class="ol-empty">部分目录或文件读取失败</div>');
    if (this.folderData.truncated) h.push('<div class="ol-empty">已达到扫描深度或文件数量上限</div>');
    d.filesList.innerHTML = h.join('');
  };

  App.prototype.buildOutline = function (out = MF.outline.headings(this.doc)) {
    clearTimeout(this._olT);
    this._folded = new Set(out.filter(o => o.branch && this._folded?.has(o.id)).map(o => o.id));
    this.outline = out;
    this.renderOutline();
  };

  App.prototype.renderOutline = function (keepScroll) {
    const el = this.dom.outlineList, fold = byId('outline-fold');
    this._outlineView ??= new MF.outline.OutlineList(el);
    const branches = this.outline.filter(o => o.branch);
    const collapse = branches.some(o => !this._folded.has(o.id));
    fold.disabled = !branches.length;
    fold.title = collapse ? '全部收起' : '全部展开';
    fold.setAttribute('aria-label',fold.title);
    fold.querySelector('path').setAttribute('d',collapse ? 'm7 4 5 5 5-5M7 20l5-5 5 5' : 'm7 9 5-5 5 5M7 15l5 5 5-5');
    this._outlineView.reset(this.outline,this.outlineQuery,this._folded);
    if (this.virt && this.blocks.length) this.updateOutlineActive(this.sourcePane?.firstBlock() ?? this.virt.visibleRange().first, keepScroll);
  };

  Object.defineProperty(App.prototype,'_activeOutlineBtn',{get() { return this._outlineView?.current || null; }});
  App.prototype.updateOutlineActive = function (first, keepScroll) {
    if (!this.outline.length || !this._outlineView) return;
    if (this.dom.outline && (this.dom.outline.classList.contains('hidden') || this.sidebarTab !== 'outline')) return;
    var lo = 0, hi = this.outline.length - 1, current = null;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (this.outline[mid].idx <= first) { current = this.outline[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    this._outlineView.select(current,keepScroll);
  };
  App.prototype.scheduleOutline = function () { var self = this; clearTimeout(this._olT); this._olT = setTimeout(function () { self.buildOutline(); }, 400); };


  /* ---------------- counts / status / stats popover ---------------- */
  App.prototype.scheduleCounts = function () { var self = this; clearTimeout(this._cntT); this._cntT = setTimeout(function () { self.computeCounts(); }, 300); };
  App.prototype.computeCounts = function () {
    var blocks = this.doc.blocks, li = this.li;
    var docId = this._docId, revision = this._revision, epoch = this.doc.partitionEpoch, token = ++this._countsToken;
    var chars = 0, n = blocks.length, i;
    for (i = 0; i < n; i++) if (!blocks[i].empty) chars += MF.blockCharLen(li, blocks[i]);
    this.doc.publishCounts(revision, epoch, chars);
    var self = this, idx = 0, words = 0;
    (function step() {
      if (self._countsToken !== token || self._docId !== docId || self._revision !== revision || self.doc.partitionEpoch !== epoch) return;
      var end = Math.min(n, idx + 5000);
      for (; idx < end; idx++) {
        var b = blocks[idx];
        if (b && b.type !== 'blank' && !b.empty && !(b.type === 'refdef' && b.isDataImg)) {
          words += MF.countWords(MF.blockText(li, b));
        }
      }
      if (idx < n) setTimeout(step, 0);
      else if (self.doc.publishCounts(revision, epoch, chars, words)) self.updateStatus();
    })();
  };

  App.prototype.updateStatus = function (full) {
    var d = this.dom;
    var readMin = this._wordCount ? Math.max(1, Math.round(this._wordCount / 300)) : 0;
    const label = this.fileName + (this.dirty ? ' •' : '');
    if (d.stFile.textContent !== label) d.stFile.textContent = label;
    var visiblePath = PF.isElectron && this.filePath || '';
    d.stPath.textContent = visiblePath;
    d.stPath.title = visiblePath ? (visiblePath + '（点击在文件夹中显示）') : '';
    if (this.sourcePane?.active) this.sourcePane.updatePosition();
    else d.stBlocks.textContent = this.blocks.length.toLocaleString() + ' 块';
    d.stChars.textContent = (this._charCount || 0).toLocaleString() + ' 字符';
    d.stWords.textContent = (this._wordCount || 0).toLocaleString() + ' 词';
    d.stRead.textContent = readMin + ' 分钟';
    d.dirtyDot.classList.toggle('on', this.dirty);
    if (d.statsPopover && !d.statsPopover.classList.contains('hidden')) this.syncStatsPopover();
    if (full) this.computeCounts();
  };

  App.prototype.syncStatsPopover = function () {
    var readMin = this._wordCount ? Math.max(1, Math.round(this._wordCount / 300)) : 0;
    byId('pop-read').textContent = '约 ' + readMin + ' 分钟';
    byId('pop-words').textContent = (this._wordCount || 0).toLocaleString() + ' 词';
    byId('pop-chars').textContent = (this._charCount || 0).toLocaleString();
    var lineCount = this.blocks.length ? this.doc.totalSourceLines() : 0;
    byId('pop-lines').textContent = lineCount.toLocaleString();
    byId('pop-blocks').textContent = this.blocks.length.toLocaleString();
    byId('pop-open').textContent = Math.round(this._lastOpenMs) + ' ms';
    byId('pop-dom').textContent = (this.virt ? this.virt.domNodes() : 0) + ' 个区块节点';
  };

  App.prototype.toggleStatsPopover = function () {
    var pop = this.dom.statsPopover;
    if (!pop) return;
    var open = pop.classList.contains('hidden');
    this.closeMenus();
    pop.classList.toggle('hidden', !open);
    if (open) this.syncStatsPopover();
  };

  App.prototype.updateScrollStatus = function () {
    this.dom.stScroll.textContent = Math.round((this.sourcePane?.active ? this.sourcePane.progress() : this.virt.progress()) * 100) + '%';
    if (this.dom.statsPopover && !this.dom.statsPopover.classList.contains('hidden')) {
      byId('pop-dom').textContent = (this.virt ? this.virt.domNodes() : 0) + ' 个区块节点';
    }
  };
  App.prototype.updateTitle = function () { PF.setTitle((this.dirty ? '• ' : '') + this.fileName + ' — Timaeus'); this.syncWindowMeta(); this.updateChrome(); };

  App.prototype.updateFormatButtons = function (context) {
    this.formatContext = context || {};
    var inSource = this.mode === 'source';
    // Native disabled buttons swallow clicks. Route attempts to the editor for guidance.
    const opts = this.renderOpts();
    const blocked = !!this.editor.formatReason('codeblock',this.formatContext,opts);
    for (const btn of document.querySelectorAll('button[data-act="codeblock"]')) {
      if (blocked === (btn.getAttribute('aria-disabled') === 'true')) continue;
      btn.setAttribute('aria-disabled', String(blocked));
      if (blocked && btn.title) {
        btn.dataset.enabledTitle = btn.title;
        btn.removeAttribute('title');
      } else if (!blocked && btn.dataset.enabledTitle) {
        btn.title = btn.dataset.enabledTitle;
        delete btn.dataset.enabledTitle;
      }
    }
    var canIndent = inSource || (!!this.formatContext.canIndent && !this.editor.formatReason('indent',this.formatContext,opts));
    var canOutdent = inSource || (!!this.formatContext.canOutdent && !this.editor.formatReason('outdent',this.formatContext,opts));
    var indentBtns = document.querySelectorAll('#toolbar button[data-act="indent"], #block-menu button[data-act="indent"]');
    for (var ii = 0; ii < indentBtns.length; ii++) indentBtns[ii].setAttribute('aria-disabled', String(!canIndent));
    var outdentBtns = document.querySelectorAll('#toolbar button[data-act="outdent"], #block-menu button[data-act="outdent"]');
    for (var io = 0; io < outdentBtns.length; io++) outdentBtns[io].setAttribute('aria-disabled', String(!canOutdent));

    var buttons = document.querySelectorAll('#toolbar [data-act], #float-bar [data-act], #block-menu [data-act]');
    for (var i = 0; i < buttons.length; i++) {
      var act = buttons[i].getAttribute('data-act');
      if (!/^(paragraph|bold|italic|underline|strike|code|link|footnote|mark|mathinline|comment|h[1-6]|list|olist|tasklist|quote|table|codeblock|image|hr|mathblock)$/.test(act)) continue;
      var active = !!this.formatContext[act];
      const disabled = !!this.editor.formatReason(act,this.formatContext,opts);
      if (disabled !== (buttons[i].getAttribute('aria-disabled')==='true')) {
        buttons[i].setAttribute('aria-disabled',String(disabled));
      }
      buttons[i].classList.toggle('active', active);
      if (buttons[i].hasAttribute('aria-pressed')) {
        buttons[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
    var blockLabel = '正文';
    var blockKeys = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
    for (var j = 0; j < blockKeys.length; j++) if (this.formatContext[blockKeys[j]]) blockLabel = blockKeys[j].toUpperCase();
    var listKind = this.formatContext.innerListKind ||
      (this.formatContext.tasklist ? 'tasklist' : (this.formatContext.list ? 'list' : (this.formatContext.olist ? 'olist' : '')));
    var listDepth = this.formatContext.listDepth || 0;
    if (listKind) {
      if (listDepth > 1) {
        blockLabel = (listKind === 'tasklist' ? '任务' : (listKind === 'olist' ? '有序' : '无序')) + ' · ' + listDepth + '级';
      } else {
        blockLabel = listKind === 'tasklist' ? '任务列表' : (listKind === 'olist' ? '有序列表' : '无序列表');
      }
    } else if (this.formatContext.quote) blockLabel = '引用';
    else if (this.formatContext.codeblock) blockLabel = '代码块';
    var blockBtn = byId('btn-block-format');
    if (blockBtn) {
      byId('block-format-label').textContent = blockLabel;
      blockBtn.classList.toggle('active', blockLabel !== '正文');
    }
    var insertBtn = byId('btn-insert');
    if (insertBtn) insertBtn.classList.toggle('active', !!(this.formatContext.table || this.formatContext.mathblock || this.formatContext.mathinline || this.formatContext.image));
  };

  App.prototype.updateFloatingBar = function (sel, view) {
    var bar = this.dom.floatBar;
    if (!bar) return;
    if (!sel || sel.isCollapsed || !view || this.mode === 'source' ||
        (this.editor && this.editor.mouseSelecting)) {
      bar.classList.add('hidden');
      return;
    }
    var ancNode = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (ancNode && ancNode.closest && ancNode.closest('.mf-fnref')) {
      bar.classList.add('hidden');
      return;
    }
    var range = sel.getRangeAt(0);
    if (!range.toString().trim()) {
      bar.classList.add('hidden');
      return;
    }
    var rect = range.getBoundingClientRect();
    var wrapRect = byId('editor-wrap').getBoundingClientRect();
    if (!rect.width && !rect.height) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    var barW = bar.offsetWidth || 290;
    var left = Math.max(12, Math.min(wrapRect.width - barW - 12, (rect.left - wrapRect.left) + rect.width / 2 - barW / 2));
    var top = rect.top - wrapRect.top - 44;
    if (top < 8) top = rect.bottom - wrapRect.top + 8;
    if (this.editor && this.editor.selectionIndex() === -2) {
      // Keep Shift+click targets in the preceding and following paragraphs clear.
      left = rect.right - wrapRect.left + 12;
      top = Math.max(8, rect.top - wrapRect.top);
      if (left + barW + 12 > wrapRect.width || top + bar.offsetHeight > wrapRect.height) {
        bar.classList.add('hidden');
        return;
      }
    }
    bar.style.left = Math.round(left) + 'px';
    bar.style.top = Math.round(top) + 'px';
  };
  App.prototype.hideFloatingBar = function () {
    if (this.dom.floatBar) this.dom.floatBar.classList.add('hidden');
  };

  App.prototype.updateChrome = function () {
    var d = this.dom;
    if (!d.btnUndo) return;
    var editing = this.editor && this.editor.isEditing();
    d.btnUndo.disabled = editing ? !this.editor.canUndo() : !this.doc.canUndo();
    d.btnRedo.disabled = editing ? !this.editor.canRedo() : !this.doc.canRedo();
    if (this.sourcePane?.active && this.sourcePane.pending) {
      d.btnUndo.disabled = false;
      d.btnRedo.disabled = true;
    }
    d.btnSave.disabled = !!this._savePromise;
    d.btnSave.title = this._savePromise ? '正在保存…' : (this.dirty ? '保存未保存的修改 (Ctrl+S)' : '保存 (Ctrl+S)');
    d.btnSave.setAttribute('aria-label', this.dirty ? '保存（有未保存修改）' : '保存');
    var sidebarOpen = !d.outline.classList.contains('hidden');
    var states = [
      [d.btnSource, this.mode === 'source'],
      [d.btnFind, !d.findbar.classList.contains('hidden')],
      [d.btnReplace, !d.findbar.classList.contains('hidden') && d.replaceRow && !d.replaceRow.classList.contains('hidden')],
      [d.btnOutline, sidebarOpen],
      [d.btnSettings, !d.settings.classList.contains('hidden')],
      [byId('st-btn-sidebar'), sidebarOpen],
      [byId('st-btn-source'), this.mode === 'source'],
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
    d.btnSource.title = (this.mode === 'source' ? '返回实时模式' : '查看源码') + ' (Ctrl+/)';
    var themeLabel = '主题：' + this.themeName(this.themeForDisplay());
    d.btnTheme.setAttribute('aria-label', themeLabel);
    d.btnTheme.title = themeLabel + ' · 点击选择 (Ctrl+Shift+L)';
    if (this.openMenu === 'theme-menu') this.positionThemeMenu();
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
  App.prototype.runFind = function (q, opts) { if (this.finder) this.finder.runFind(q, opts); };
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
      if (e.target.closest('#findbar,#welcome')) return;
      e.preventDefault();
      self.closeMenus();
      var targetEl = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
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
            if (self.dom.ctxTblDim) {
              self.dom.ctxTblDim.textContent = tbl.rows.length + ' × ' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0);
            }
            var align = cell.style.textAlign || (tbl.rows[0].cells[cell.cellIndex] && tbl.rows[0].cells[cell.cellIndex].style.textAlign) || '';
            var chips = menu.querySelectorAll('.ctx-tbl-chip[data-ctx-tbl]');
            for (var c = 0; c < chips.length; c++) {
              var act = chips[c].getAttribute('data-ctx-tbl');
              var active = (act === 'alignLeft' && align === 'left') || (act === 'alignCenter' && align === 'center') || (act === 'alignRight' && align === 'right');
              chips[c].classList.toggle('active', active);
              chips[c].setAttribute('aria-pressed', active ? 'true' : 'false');
            }
          }
        }
      }
      self._ctxTable = ctxTable;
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
      self._ctxList = ctxList;
      if (self.dom.ctxListSection) self.dom.ctxListSection.classList.toggle('hidden', !ctxList);
      if (self.dom.ctxTableSection) self.dom.ctxTableSection.classList.toggle('hidden', !ctxTable);
      if (self.dom.ctxBlockSection) self.dom.ctxBlockSection.classList.toggle('hidden', !!ctxTable);

      menu.classList.remove('hidden');
      var mw = menu.offsetWidth || 238, mh = menu.offsetHeight || 340;
      var x = Math.min(e.clientX, global.innerWidth - mw - 8);
      var y = Math.min(e.clientY, global.innerHeight - mh - 8);
      menu.style.left = Math.max(8, x) + 'px';
      menu.style.top = Math.max(8, y) + 'px';
    });
    document.addEventListener('mousedown', function (e) {
      if (!menu.classList.contains('hidden') && !e.target.closest('#ctx-menu')) {
        menu.classList.add('hidden');
        self._ctxTable = null;
        self._ctxList = null;
      }
      if (self.dom.statsPopover && !self.dom.statsPopover.classList.contains('hidden') && !e.target.closest('#stats-popover,#st-stats-btn')) {
        self.dom.statsPopover.classList.add('hidden');
      }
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

  App.prototype.runTableAction = function (tblAct) {
    if (!tblAct || !this.editor) return false;
    var ctx = this._ctxTable;
    this._ctxTable = null;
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

  App.prototype.copySelectionAsMarkdown = function () {
    if (this.sourcePane?.active) {
      const cm = this.sourcePane.cm;
      return navigator.clipboard.writeText(cm.getSelection() || cm.getLine(cm.getCursor().line));
    }
    var bounds = this.editor.activeDocSelectionBounds();
    if (bounds) {
      if (this.editor.copyDocSelectionDirect(false, true)) {
        this.toast('已复制为 Markdown');
        return true;
      }
      if (!navigator.clipboard || !navigator.clipboard.writeText) return false;
      var self = this;
      return navigator.clipboard.writeText(this.editor.extractDocSelectionPayload(bounds, true).markdown)
        .then(function () { self.toast('已复制为 Markdown'); return true; });
    }
    var sel = global.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      if (this.editor.lastIndex >= 0 && this.blocks[this.editor.lastIndex]) {
        var bRaw = MF.blockText(this.li, this.blocks[this.editor.lastIndex]);
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(bRaw);
        this.toast('已复制当前段落 Markdown');
      }
      return true;
    }
    var range = sel.getRangeAt(0);
    const md = this.editor.markdownFromSelectionRange(range,{...this.renderOpts(),hadNewline:false});
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md);
    this.toast('已复制为 Markdown');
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
    if (seed) this.saveSettings(true);
  };
  App.prototype.mirrorSettings = function () {
    try { localStorage.setItem('markflow.settings', JSON.stringify(this.settings)); } catch (e) {}
  };
  App.prototype.saveSettings = function (seed) {
    clearTimeout(this._settingsTimer);
    this._settingsTimer = null;
    this.mirrorSettings();
    if (!PF.isElectron) return;
    var keys = Object.keys(DEFAULTS).filter(function (key) {
      var pending = this._settingsPending.get(key);
      return this.settings[key] !== (pending ? pending.value : this._settingsBaseline[key]);
    }, this);
    if (!keys.length && !seed) return this._settingsWrite;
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
        if (ok && requestId === this._settingsRequest) this._settingsWrite = null;
        if (ok) this.syncDesktopSettings(receipt);
        else this.toast('偏好设置尚未写入磁盘，请检查配置目录权限后重试。', 'error');
        return !!ok;
      });
  };
  App.prototype.hasPendingSettings = function () {
    return !!(this._settingsTimer || this._settingsWrite);
  };
  App.prototype.flushSettings = async function () {
    if (!PF.isElectron || !this._settingsPending) return true;
    if (this._settingsTimer || !this._settingsPending.size) this.saveSettings();
    var timer;
    try {
      return await Promise.race([
        Promise.resolve(this._settingsWrite).then(ok => ok !== false),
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
    if (syntaxChanged && !this.commitActiveEdit()) return;
    changed.forEach(function (k) { this.settings[k] = settings[k]; }, this);
    for (var key of changed) previous[key] = settings[key];
    this.mirrorSettings();
    this.applySettings();
    if (changed.includes('theme')) this.applyTheme(this.settings.theme);
    if (changed.includes('recovery')) this.scheduleRecovery?.();
    if (changed.includes('autoSave')) this.scheduleAutoSave();
    this.syncSettingsUI();
    if (syntaxChanged) this.refreshView();
    else this.refreshSettingsView(changed.includes('theme'));
  };
  App.prototype.refreshSettingsView = function (theme = true) {
    // The live page is styled by CSS. Only Mermaid bakes colours into its SVG.
    if (theme) this.virt.forEachMounted((el,i) => {
      const b = this.doc.getBlock(i);
      if (i !== this.editor.editing && b?.type === 'code' && b.lang === 'mermaid') this.renderMermaid(el,b,i);
    });
    this.virt.invalidateAll();
  };
  App.prototype.applySettings = function () {
    var r = document.documentElement.style;
    r.setProperty('--font-size', this.settings.fontSize + 'px');
    r.setProperty('--line-width', this.settings.lineWidth + 'px');
    if (this.sourcePane?.active) this.sourcePane.cm.refresh();
    document.body.classList.toggle('focus-mode', !!this.settings.focusMode);
    document.body.classList.toggle('typewriter-mode', !!this.settings.typewriter);
    if (this.dom.toolbar) this.dom.toolbar.classList.toggle('hidden', this.settings.showToolbar === false);
    if (this.openMenu === 'theme-menu') this.positionThemeMenu();
  };
  App.prototype.syncSettingsUI = function () {
    byId('set-font').value = this.settings.fontSize; byId('fs-val').textContent = this.settings.fontSize + 'px';
    byId('set-width').value = this.settings.lineWidth; byId('lw-val').textContent = this.settings.lineWidth + 'px';
    var s = this.settings;
    this.dom.settings.querySelectorAll('input[name="click-mode"]').forEach(function (radio) { radio.checked = radio.value === s.clickMode; });
    if (byId('set-recovery')) byId('set-recovery').checked = !!s.recovery;
    if (byId('set-autosave')) byId('set-autosave').checked = !!s.autoSave;
    if (byId('set-smart-paste-spaces')) byId('set-smart-paste-spaces').checked = s.smartPasteSpaces !== false;
    if (byId('set-focus')) byId('set-focus').checked = !!s.focusMode;
    if (byId('set-typewriter')) byId('set-typewriter').checked = !!s.typewriter;
    if (byId('set-toolbar')) byId('set-toolbar').checked = s.showToolbar !== false;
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
      tab.focus({ preventScroll: true });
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
    function bindSlider(id, label, key) {
      var input = byId(id);
      input.addEventListener('input', function () {
        self.settings[key] = +this.value;
        byId(label).textContent = this.value + 'px';
        self.applySettings();
        self.virt.invalidateAll();
        clearTimeout(self._settingsTimer);
        self._settingsTimer = setTimeout(() => self.saveSettings(), 180);
      });
      input.addEventListener('change', () => self.saveSettings());
    }
    bindSlider('set-font', 'fs-val', 'fontSize');
    bindSlider('set-width', 'lw-val', 'lineWidth');
    layer.querySelectorAll('input[name="click-mode"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!this.checked) return;
        self.settings.clickMode = this.value;
        self.saveSettings();
      });
    });
    if (byId('set-autosave')) byId('set-autosave').addEventListener('change', function () { self.settings.autoSave = this.checked; self.saveSettings(); self.scheduleAutoSave(); });
    if (byId('set-smart-paste-spaces')) byId('set-smart-paste-spaces').addEventListener('change', function () { self.settings.smartPasteSpaces = this.checked; self.saveSettings(); });
    byId('set-focus').addEventListener('change', function () { if (this.checked !== self.settings.focusMode) self.toggleFocusMode(); });
    byId('set-typewriter').addEventListener('change', function () { if (this.checked !== self.settings.typewriter) self.toggleTypewriter(); });
    byId('set-toolbar').addEventListener('change', function () { if (this.checked !== self.settings.showToolbar) self.toggleToolbar(); });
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
    this._settingsPrevious = this.chromeFocus();
    this.dom.settings.classList.remove('hidden');
    byId('app').inert = true;
    this.syncSettingsUI();
    this.dom.settings.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true });
  };
  // An input's select() can replace Chromium's selection in the underlying
  // contenteditable. Reuse the history coordinates only on the same live draft.
  App.prototype.chromeFocus = function (el = document.activeElement) {
    const caret = this.editor.rich && el === this.editor.activeView() && this.editor.captureRichCaret(el);
    return {el,caret};
  };
  App.prototype.restoreChromeFocus = function (previous) {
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
    if (!this.commitActiveEdit()) return false;
    this.settings = Object.assign({}, DEFAULTS);
    this.saveSettings();
    this.scheduleAutoSave();
    this.applyTheme(this.settings.theme);
    this.applySettings();
    this.syncSettingsUI();
    this.refreshView();
    this.toast('已恢复默认设置');
    return true;
  };
  App.prototype.setExtensions = function (map) {
    // Commit with the old grammar before either the model or renderer changes.
    if (!this.commitActiveEdit()) { this.syncSettingsUI(); return false; }
    Object.assign(this.settings, map);
    this.saveSettings();
    this.syncSettingsUI();
    return this.refreshView();
  };

  /* ---------------- export / print ---------------- */
  App.prototype.buildExportHtml = function () {
    if (!this.commitActiveEdit()) return null;
    var body = MF.renderDocument(this.li, this.doc.blocks, Object.assign(this.renderOpts(), { forExport: true }));
    var computed = getComputedStyle(document.documentElement);
    var names = ['--prose-font', '--heading-font', '--mono-font', '--font-size', '--line-height', '--line-width', '--bg', '--bg-image', '--fg', '--muted', '--accent', '--border', '--code-bg', '--code-bar', '--quote', '--quote-border-w', '--heading-rule', '--h1-size', '--h2-size', '--h3-size', '--h4-size', '--h5-size', '--h6-size', '--mark', '--link-underline', '--table-border-w', '--code-radius', '--tok-k', '--tok-s', '--tok-c', '--tok-n', '--tok-f', '--tok-t', '--tok-b', '--tok-a', '--tok-v', '--tok-d', '--tok-h'];
    var vars = names.map(function (name) { return name + ':' + computed.getPropertyValue(name).trim(); }).join(';');
    var katex = body.indexOf('class="katex') < 0 ? '' : (PF.isElectron ? '<!-- MARKFLOW_KATEX -->' : '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">');
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + MF.escapeHtml(this.fileName) + '</title>' + katex +
      '<style>:root{' + vars + '}</style><style>' + EXPORT_CSS + '</style></head><body class="markdown-body">' + body + '</body></html>';
  };
  App.prototype.exportHtml = async function () {
    if (!this.blocks.length) { this.toast('没有可导出的内容'); return false; }
    var name = this.fileName.replace(/\.[^.]+$/, '') + '.html', html = this.buildExportHtml(); if (html === null) return false;
    var r = await PF.export(name, html, [{ name: 'HTML', extensions: ['html'] }]);
    if (r && r.error) { this.toast('导出失败：' + r.error, 'error'); return false; }
    if (r) { this.toast('已导出 ' + (r.name || name)); return true; }
    return false;
  };
  App.prototype.exportPdf = async function () {
    if (!this.blocks.length) { this.toast('没有可导出的内容'); return false; }
    var name = this.fileName.replace(/\.[^.]+$/, '') + '.pdf', html = this.buildExportHtml(); if (html === null) return false;
    var r = await PF.pdf(html, this.fileName, name);
    if (r && r.error) { this.toast('导出失败：' + r.error, 'error'); return false; }
    if (r) { this.toast('已导出 ' + (r.name || name)); return true; }
    return false;
  };
  App.prototype.print = async function () {
    if (!this.blocks.length) { this.toast('没有可打印的内容'); return false; }
    var html = this.buildExportHtml(); if (html === null) return false;
    var r = await PF.print(html, this.fileName);
    if (r && r.error) { this.toast('打印失败：' + r.error, 'error'); return false; }
    return !!(r && r.printed);
  };

  /* ---------------- dialogs / chrome ---------------- */
  App.prototype.bindDialog = function () {
    var self = this, layer = byId('modal');
    layer.addEventListener('mousedown', function (e) { if (e.target === layer) self.closeDialog('cancel'); });
    layer.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); self.closeDialog('cancel'); return; }
      if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && self._modalDefault) { e.preventDefault(); self.closeDialog(self._modalDefault); return; }
      if (e.key === 'Tab') {
        var focusables = Array.prototype.filter.call(
          byId('modal').querySelectorAll('input:not(.hidden), button'),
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
    byId('modal-detail').textContent = opts.detail || '';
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
  App.prototype.showLoading = function (text, p) {
    this.dom.loadText.textContent = text; this.setLoadProgress(p || 0); this.dom.loading.classList.remove('hidden');
  };
  App.prototype.setLoadProgress = function (p) {
    var value = Math.round(Math.max(0, Math.min(1, p || 0)) * 100);
    this.dom.loadBar.style.width = value + '%'; byId('load-progress').setAttribute('aria-valuenow', String(value));
  };
  App.prototype.hideLoading = function () { this.dom.loading.classList.add('hidden'); };
  App.prototype.toast = function (msg, type) {
    var t = this.dom.toast; t.textContent = msg; t.classList.toggle('error', type === 'error'); t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.classList.remove('hidden'); t.classList.add('show');
    clearTimeout(this._toastT); this._toastT = setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.classList.add('hidden'); }, 220); }, type === 'error' ? 4800 : 2400);
  };
  App.prototype.refreshRecent = async function () {
    if (!PF.isElectron) { this.dom.recentWrap.classList.add('hidden'); return; }
    var docId = this._docId, filePath = this.filePath, request = ++this._recentRequest;
    var r = await PF.recent();
    if (docId !== this._docId || filePath !== this.filePath || request !== this._recentRequest) return;
    if (!r || !r.length) { this.dom.recentWrap.classList.add('hidden'); return; }
    this.dom.recentWrap.classList.remove('hidden');
    var h = [];
    for (var i = 0; i < r.length; i++) {
      var ep = MF.escapeHtml(r[i].path);
      var en = MF.escapeHtml(r[i].name);
      h.push(
        '<li data-path="' + ep + '">' +
          '<button type="button" class="recent-item" title="' + ep + '（Ctrl+点击或中键在新窗口打开）">' +
            '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-doc"/></svg>' +
            '<span class="recent-name">' + en + '</span>' +
            '<span class="rpath">' + ep + '</span>' +
          '</button>' +
          '<button type="button" class="recent-newwin" data-recent-newwin="' + ep + '" title="在新窗口中打开" aria-label="在新窗口中打开 ' + en + '">↗</button>' +
        '</li>'
      );
    }
    this.dom.recentList.innerHTML = h.join('');
  };
  App.prototype.revealInFolder = async function () {
    if (!this.filePath) { this.toast('请先将文档保存到本地磁盘'); return false; }
    if (!PF.revealInFolder) return false;
    var r = await PF.revealInFolder(this.filePath);
    if (r && r.error) { this.toast(r.error, 'error'); return false; }
    return true;
  };
  App.prototype.bindHelp = function () {
    var self = this, layer = this.dom.helpModal;
    if (!layer) return;
    tabKeys(layer.querySelector('[role=tablist]'));
    for (const tab of layer.querySelectorAll('[role=tab]')) {
      tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
      tab.setAttribute('aria-controls','help-body');
    }
    layer.addEventListener('mousedown', function (e) { if (e.target === layer) self.closeHelp(); });
    layer.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-help-cat]');
      if (tab) {
        self.helpCat = tab.getAttribute('data-help-cat') || 'all';
        var tabs = layer.querySelectorAll('.help-tab');
        for (var i = 0; i < tabs.length; i++) {
          var on = tabs[i] === tab;
          tabs[i].tabIndex = on ? 0 : -1;
          tabs[i].classList.toggle('active', on);
          tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
        }
        self.renderHelp();
      }
    });
    layer.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'Tab') cycleModalFocus(layer,e);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); self.closeHelp(); }
    });
    if (this.dom.helpFilter) {
      this.dom.helpFilter.addEventListener('input', function () {
        self.helpQuery = this.value.trim().toLowerCase();
        self.renderHelp();
      });
    }
  };
  App.prototype.renderHelp = function () {
    var body = this.dom.helpBody;
    if (!body) return;
    var cat = this.helpCat || 'all';
    var q = this.helpQuery || '';
    function fmtKeys(arr) {
      return arr.map(function (k) { return '<kbd>' + MF.escapeHtml(k) + '</kbd>'; }).join('+');
    }
    var groupsHtml = [];
    for (var g = 0; g < HELP_GROUPS.length; g++) {
      var grp = HELP_GROUPS[g];
      if (cat !== 'all' && grp.cat !== cat) continue;
      var rows = [];
      for (var i = 0; i < grp.items.length; i++) {
        var it = grp.items[i];
        var hay = (grp.title + ' ' + it.label + ' ' + (it.note || '') + ' ' + (it.code || '') + ' ' + (it.keys ? it.keys.join('+') : '') + ' ' + (it.altKeys ? it.altKeys.join('+') : '')).toLowerCase();
        if (q && hay.indexOf(q) < 0) continue;
        var right = '';
        if (it.keys) {
          right = '<span class="help-key">' + fmtKeys(it.keys) + (it.altKeys ? ' / ' + fmtKeys(it.altKeys) : '') + '</span>';
        } else if (it.code) {
          right = '<code class="help-code">' + MF.escapeHtml(it.code) + '</code>';
        }
        rows.push(
          '<div class="help-row">' +
            '<div class="help-label">' + MF.escapeHtml(it.label) + (it.note ? '<span class="help-note">' + MF.escapeHtml(it.note) + '</span>' : '') + '</div>' +
            right +
          '</div>'
        );
      }
      if (rows.length) {
        groupsHtml.push('<section class="help-group"><h3 class="help-group-title">' + MF.escapeHtml(grp.title) + '</h3>' + rows.join('') + '</section>');
      }
    }
    body.innerHTML = groupsHtml.length
      ? '<div class="help-grid">' + groupsHtml.join('') + '</div>'
      : '<div class="help-empty">未找到与“' + MF.escapeHtml(this.dom.helpFilter ? this.dom.helpFilter.value : q) + '”匹配的操作或快捷键</div>';
  };
  App.prototype.openHelp = function () {
    var layer = this.dom.helpModal;
    if (!layer) return false;
    this.closeMenus();
    this.closeSettings();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    this._helpPrevious = this.chromeFocus();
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

  App.prototype.about = async function () { var info = await PF.info(); this.toast('Timaeus v' + (info.version || '3.5.0') + ' · ' + (info.electron ? 'Electron ' + info.electron : info.platform) + ' · 无文件大小上限'); };
  App.prototype.aboutLarge = function () { this.toast('虚拟化渲染：仅渲染可视区块（约40个节点）；Fenwick 树增量管理高度；编辑只重排当前区块。'); };


  App.prototype.bindToolbar = function () {
    var self = this;
    document.addEventListener('mousedown', function (e) {
      if (e.target.closest('#toolbar button, #float-bar button, #ctx-menu button, #table-tools-float button')) e.preventDefault();
    });
    document.addEventListener('click', function (e) { var btn = e.target.closest('[data-act]'); if (btn && !btn.disabled) self.dispatch(btn.getAttribute('data-act')); });

    var tb = this.dom.toolbar;
    if (tb && !('focusGroup' in HTMLElement.prototype)) {
      var directButtons = function () {
        return Array.prototype.filter.call(tb.querySelectorAll('button'), function (b) {
          return !b.closest('.dropdown');
        });
      };
      var syncTabStops = function (active) {
        var all = directButtons();
        var picked = active && !active.disabled && all.indexOf(active) >= 0 ? active : null;
        if (!picked) picked = all.find(function (b) { return !b.disabled; }) || all[0];
        for (var i = 0; i < all.length; i++) all[i].tabIndex = all[i] === picked ? 0 : -1;
      };
      syncTabStops();
      tb.addEventListener('focusin', function (e) {
        var b = e.target && e.target.closest && e.target.closest('button');
        if (b && !b.closest('.dropdown')) syncTabStops(b);
      });
      tb.addEventListener('keydown', function (e) {
        if (e.target && e.target.closest && e.target.closest('.dropdown')) return;
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        var items = directButtons().filter(function (b) { return !b.disabled && b.offsetParent !== null; });
        var cur = items.indexOf(document.activeElement);
        if (cur < 0 || !items.length) return;
        e.preventDefault();
        var rtl = getComputedStyle(tb).direction === 'rtl';
        var dir = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : (e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0);
        var next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (cur + dir + items.length) % items.length;
        syncTabStops(items[next]);
        items[next].focus();
      });
    }
  };

  App.prototype.bindMenus = function () {
    var self = this;
    global.addEventListener('resize', function () {
      if (self.openMenu === 'theme-menu') self.positionThemeMenu();
    });
    global.addEventListener('keydown', function (e) {
      // The editor may still own an active draft when the theme menu opens.
      if (self.openMenu === 'theme-menu' && e.key === 'Escape' && !e.isComposing) {
        e.preventDefault(); e.stopPropagation(); self.closeMenus(true);
      }
    }, true);
    document.addEventListener('keydown', function (e) {
      if (self._modalResolve) return;
      if (e.target === self.dom.btnTheme && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); self.toggleTheme(self.dom.btnTheme); return;
      }
      var trigger = e.target.closest && e.target.closest('[data-menu]');
      if (trigger && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); self.toggleMenu(trigger.getAttribute('data-menu'), true); return;
      }
      var menu = e.target.closest && e.target.closest('.dropdown'); if (!menu) return;
      var items = Array.prototype.filter.call(menu.querySelectorAll('button:not(:disabled)'), function (b) {
        return menu.id === 'theme-menu' ? b.getClientRects().length : b.offsetParent !== null;
      });
      var pos = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        if (!items.length) return;
        var next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (pos + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); self.closeMenus(true);
      } else if (e.key === 'Tab') {
        self.closeMenus(true);
      }
    });
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-menu]');
      if (trigger) { e.preventDefault(); self.toggleMenu(trigger.getAttribute('data-menu')); return; }
      var theme = e.target.closest('#theme-menu [data-theme-value]');
      if (theme) {
        if (self.setTheme(theme.getAttribute('data-theme-value'))) {
          self.closeMenus(true);
          self.toast('主题：' + self.themeName(self.settings.theme));
        }
        return;
      }
      if (e.target.closest('#toolbar [data-act="theme"],#toolbar [data-act="export"]')) return;
      if (e.target.closest('.dropdown [data-act]')) { self.closeMenus(); return; }
      if (!e.target.closest('.dropdown')) self.closeMenus();
    });
  };
  App.prototype.toggleMenu = function (id, focus, opener) {
    var menu = byId(id);
    if (!menu || this._modalResolve) return;
    var isTheme = id === 'theme-menu';
    var opening = menu.classList.contains('hidden');
    this.closeMenus(isTheme && !opening);
    if (!opening) return;
    this.closeSettings();
    this.closeHelp();
    if (!this.dom.findbar.classList.contains('hidden')) this.closeFind();
    if (isTheme) this._themePrevious = this.chromeFocus(opener === this.dom.btnTheme ? opener : document.activeElement);
    menu.classList.remove('hidden');
    var items = menu.querySelectorAll('button');
    if (!isTheme) {
      for (var i = 0; i < items.length; i++) items[i].setAttribute('role', 'menuitem');
    }
    this.openMenu = id;
    var trigger = document.querySelector('[data-menu="' + id + '"],#toolbar [data-act="' + (id === 'theme-menu' ? 'theme' : 'export') + '"]');
    if (trigger) { trigger.setAttribute('aria-expanded', 'true'); trigger.classList.add('menu-open'); }
    if (isTheme) this.positionThemeMenu();
    if (focus) { var selected = menu.querySelector('.active') || items[0]; if (selected) selected.focus(); }
  };
  App.prototype.closeMenus = function (restoreFocus) {
    var active = document.activeElement, oldId = this.openMenu;
    var menus = document.querySelectorAll('.dropdown');
    for (var i = 0; i < menus.length; i++) menus[i].classList.add('hidden');
    if (this.dom.ctxMenu) this.dom.ctxMenu.classList.add('hidden');
    var triggers = document.querySelectorAll('[data-menu],#toolbar [data-act="theme"],#toolbar [data-act="export"]');
    for (var j = 0; j < triggers.length; j++) { triggers[j].setAttribute('aria-expanded', 'false'); triggers[j].classList.remove('menu-open'); }
    this.openMenu = null;
    if (oldId === 'theme-menu') {
      var previous = this._themePrevious;
      this._themePrevious = null;
      if (restoreFocus || byId(oldId).contains(active) || active === document.body) this.restoreChromeFocus(previous);
      return;
    }
    if ((restoreFocus || (active && active.closest && active.closest('.dropdown'))) && oldId) {
      var trigger = document.querySelector('[data-menu="' + oldId + '"],#toolbar [data-act="' + (oldId === 'theme-menu' ? 'theme' : 'export') + '"]');
      if (trigger) trigger.focus({ preventScroll: true });
    }
  };
  App.prototype.positionThemeMenu = function () {
    var menu = byId('theme-menu'), trigger = this.dom.btnTheme;
    var anchor = trigger.getClientRects().length ? trigger.getBoundingClientRect() : null;
    var margin = 10, gap = 7, width = menu.offsetWidth;
    var left = anchor ? anchor.right - width : (global.innerWidth - width) / 2;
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
      this.positionThemeMenu();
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
