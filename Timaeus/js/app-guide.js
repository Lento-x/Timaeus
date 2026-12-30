/* The searchable writing guide, using the application's own command labels and keys. */
(function (global) {
  'use strict';
  const {MF} = global;
  const {App} = MF;
  const {byId} = App._internal;

  const formats = MF.commands.format;
  const headings = Array.from({length:6}, (_, i) => formats['h'+(i+1)]);
  const HELP_GROUPS = [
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
        { label: '打开偏好设置', keys: ['Ctrl', ','], note: '按 / 搜索设置。用 ↑ ↓ 浏览匹配项，按 Enter 将焦点移到选项。' },
        { label: '进入主菜单', keys: ['F10'], note: 'Windows 也可以按 Alt 加菜单字母，如 Alt+O 打开格式。方向键切换菜单，Esc 返回原处。' },
        { label: '进入或退出全屏', keys: ['F11'] },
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
        { ...MF.commands.blockSource, note:'在实时页面按 F2，或按住 Alt 单击正文，就地修改当前区块的完整 Markdown，包括表格对齐行、标题下划线、列表符号和代码围栏。再按 F2 或 Ctrl+Enter 确认，Esc 取消本次未提交的修改。' },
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
        { label: '修改淡色标记', code: '把光标移进格式', note: '靠近粗体、链接或脚注时会显示 Markdown 标记。单击文末脚注编号可编辑完整的 [^1]:。正文引用与文末定义分别修改。' },
        { label: '取消转义', code: '\\* · \\# · \\~ · \\=', note: '移到符号旁，删除淡色的 \\，这段文字会按 Markdown 重新解析。在符号后按 Backspace 则删除符号本身。' },
        { label: '调整标题和引用层级', code: '### 标题 · > 引用', note: '进入段落后，在行首增删 # 或 >。删掉前缀可以退回普通段落。' }
      ]
    },
    {
      cat: 'syntax', title: '常用格式与扩展语法',
      items: [
        { label: '行内格式', code: '** 或 __ · * 或 _ · ~~ 或 ~ · == · ` · <u>', note: '修改或删去淡色标记就能更改格式。按 Ctrl+Z 可恢复原标记和光标。' },
        { label: '超链接和引用式链接', code: '[轻舟](地址) · [轻舟][标签]', note: '可以就地修改链接文字、地址或引用标签。尖括号自动链接会显示 < >，直接写出的网址可按普通文字编辑。' },
        { label: '图片', code: '![描述](路径) · ![描述][标签]', note: '单击图片或把光标移到旁边，上方会显示源码。删除 ! 可转为链接。PNG、SVG 等图片的长 Base64 地址会折叠，按 F2 可编辑完整源码。引用式图片请展开文末定义，点「编辑完整源码」。' },
        { label: '脚注引用和定义', code: '[^1] · [^1]: 注文', note: '悬停或用 Tab 选中注号就能读。长注可点「展开阅读」或按空格，按 Esc 收起。要修改正文，Ctrl + 单击或 Enter 跳到定义，Alt + ← 回到原句。' },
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
      cat: 'tips', title: '本地笔记关联',
      items: [
        { label: '从一个现有文件夹开始', code: '偏好设置 → 笔记关联', note: '启用后选择笔记库文件夹。已有 Markdown 链接会自动收录。普通文字即使与文件同名，也会保持原样。关闭后停止追踪。' },
        { label: '引用一篇文章或其中一节', keys: ['Ctrl','K'], note: '选中文字，点「本地笔记」。按路径辨别同名文件，按 # 选择小节，Enter 插入。两篇都在当前库内时写相对路径，跨出库或尚未选库时写绝对地址。' },
        { label: '边写边找', code: '[[ · [[#', note: '选库后输入 [[ 查笔记。输入 [[# 查本篇小节。用 ↑ ↓ 选择，Enter 确认，Esc 保留所写字符。旧稿的双括号链接可用 Ctrl+K 逐处转换。' },
        { label: '编辑正文里的链接', code: '单击链接文字', note: '在实时模式下，把光标放入链接或紧挨它的两端，便能修改 Markdown 标记、地址和说明。引用式链接的共用地址在定义处修改。' },
        { label: '留在原处读另一篇笔记', code: '单击旁注 · Esc 收起', aliases: '笔记预览 章节 页边', note: '选库后，点页边带书本图标的篇名或小节名，滚动阅读。窗口窄时，旁注排在段后。也可用 Tab 选中正文链接，按空格预览。' },
        { label: '去原文，回到这一句', code: 'Ctrl + 单击 · Alt + ←', note: '按住 Ctrl 单击正文链接，或在预览中点「打开原文」。Alt+← 回到原句，Alt+→ 前进。右键单击大纲标题可复制本篇内链接。' },
        { label: '谁引用了这一节', code: '侧边栏 → 关联', aliases: '反链 反向链接 双向链接 出链 断链', note: '在「引用本文」按小节筛选，点摘句返回具体位置。「固定」在换稿后保留当前列表。「检查全库」会列出需要核对的链接。' }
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
        { label: '打开超链接或跳转到脚注定义', code: 'Ctrl + 单击', note: '悬停时预览注释，单击脚注序号可修改 [^6] 等标记。按住 Ctrl 单击可跳转到对应定义。' },
        { label: '截图自动落盘', code: 'Ctrl + V 粘贴剪贴板图片', note: '自动存入文档同目录的 .assets/ 并插入相对路径' },
        { label: '修改已渲染格式源码或公式', code: '光标移近文本 / 双击行内公式', note: '光标靠近自动浮现源码定界符；双击公式弹窗编辑' },
        { label: '展开或收起表格工具', code: '单击工具栏右端', note: '光标进入表格时，工具栏浮在表格上方。空间不足时会移到下方或视口边缘。点右端箭头临时收起，再点小表格图标展开。离开表格后自动隐藏。' },
        { label: '跨单元格设置格式', code: '拖选后使用工具栏或快捷键', note: '在表格中，加粗、斜体、高亮、删除线、下划线和行内代码只作用于各格内选中的文字。按 Ctrl+Z 一次撤销。' },
        { label: '在表格内移动和添行', code: 'Tab · Shift+Tab · Enter', note: '用 Tab 前进，Shift+Tab 后退。在表尾按 Tab 或 Enter 会新增一行。单元格右键菜单中也有表格操作。' },
        { label: '拖放打开或插图', code: '拖入多个 .md 文件或一张图片', note: '多个文档会分别打开。将 SVG、PNG 等图片拖入文稿时，优先插入光标处。尚未进入编辑时，直接拖到正文中的目标位置。' },
        { label: '多窗口同时阅读与编辑', code: 'Ctrl+O / 侧边栏 Ctrl+单击', note: '已打开文档时再打开其他文件自动新建窗口；文件树悬停按钮或中键也可新窗口打开' },
        { label: '查看文件位置和文稿统计', code: '底部路径或字数', note: '单击路径在资源管理器中定位文件。单击统计数字可查看行数、阅读时间和当前渲染情况。' }
      ]
    }
  ];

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
})(typeof window !== 'undefined' ? window : globalThis);
