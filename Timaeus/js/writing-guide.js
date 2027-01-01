/* Examples are literal Markdown. Only self-contained, passive specimens
 * marked for demonstration are rendered, with no document or library state. */
(function (global) {
  'use strict';
  const MF = global.MF ||= {};
  const item = (label,example,note,preview=false,aliases='') => ({label,example,note,preview,aliases});
  const section = (cat,title,...items) => ({cat,title,items});

  MF.writingGuide = [
    section('syntax','在蒂迈欧里写 Markdown',
      item('直接写正文','把 * 留在纸上',
        '在实时页面输入符号时，蒂迈欧会保留你键入的文字，必要时在源码中补上反斜线。选中文字后按 Ctrl+B 可以加粗。',false,'实时语法 所见即所得 富文本 转义'),
      item('照着示例写源码','这里有一段**着重的话**。',
        '按 F2 或 Alt+单击，直接写当前区块的源码。再按 F2 或 Ctrl+Enter 确认。Ctrl+/ 切换全文源码。选中示例可复制，回到文稿按 Ctrl+Alt+V 作为 Markdown 粘贴。',true,'源文 快捷键'),
      item('修改已经排好的文字','*斜体*、**粗体**、\x60行内代码\x60',
        '把光标移到文字里面或紧挨它的两端，淡色标记会出现。改动符号即可改变格式。Ctrl+Z 撤销，Ctrl+Shift+C 连同标记复制。',true,'修改淡色标记 强调 加粗'),
      item('需要保留符号时','\\*字面星号\\* 与 &amp;，还有 \x60<u>\x60',
        '反斜线可转义标点。行内代码保留原样，适合讨论标记本身。光标靠近转义字符或字符实体，可以看到实际写法。',true,'取消转义 实体 HTML')
    ),
    section('syntax','把句子写成篇章',
      item('标题与段落','# 等一场雨\n\n## 旧书与雨\n\n河上起了雾。\n\n书页慢慢卷起。',
        '行首写一至六个 #，后面留一个空格。标题进入大纲。用空行分段，标题和正文之间也可留一行。'),
      item('同一段内换行','风从河上来。\\\n雨在天亮时落下。',
        '在行末写一个反斜线，或以两个空格结束这一行。实时模式下可用 Shift+Enter。',false,'硬换行 软换行'),
      item('引用和嵌套引用','> 信里只有一句话。\n>\n> > 明日有雨。',
        '每行开头写 >，段间保留一行单独的 >。多写一层表示其中还有一段引用。',false,'引文'),
      item('无序和有序列表','- 纸页\n  - 扉页\n  - 目录\n\n1. 校对\n2. 装订',
        '列表标记后留一个空格。子项对齐上层的正文。实时模式下，非首项用 Tab 缩进，用 Shift+Tab 退一级。'),
      item('分隔线','上篇\n\n---\n\n下篇',
        '单独一行写三个短横线，前后留空行。紧贴上一行文字的短横线可能把它变成二级标题。',false,'水平线 分割线'),
      item('整段代码','~~~js\nconst rain = true\n~~~',
        '用至少三个波浪号或反引号围起。第一行可写语言名。围栏里的星号、链接和 HTML 保留为代码。',false,'代码块 围栏 高亮')
    ),
    section('syntax','链接、图片与笔记',
      item('链接和自动链接','[书目](https://example.org/books "书目")\n<https://example.org> · <me@example.org>',
        '方括号里是正文，圆括号里写地址和可选说明。Ctrl+单击访问，普通单击仍能编辑。尖括号里的完整网址和邮箱属于 Markdown。',false,'超链接 URL 邮件'),
      item('共用一个地址','[第一处][书]，又见[第二处][书]。\n\n[书]: ./书目.md',
        '只有选用这种引用式写法才需要另列定义。定义单独成行，可以放在文末。改一处地址，两处链接都随之改变。',false,'引用式链接 参考链接'),
      item('链接到笔记和章节','[见雨季](../随笔/旧书.md#雨季)\n[回到开头](#等一场雨)',
        '选好笔记库，用 Ctrl+K 选择本地笔记和小节。两篇都在库内时写相对路径，跨库写绝对地址。正文单击编辑，旁注单击预览。Alt+← 返回。',false,'反链 跳转 本地笔记 旁注'),
      item('图片与完整源码','![窗边的雨](./图/雨.svg "六月")\n\n![另一幅][景]\n\n[景]: ./图/河岸.png',
        '拖入图片也可插图。单击图片看写法，长 Base64 地址会收起。用 F2 查看完整源码。引用式图片要在定义处修改地址。',false,'插图 矢量图 PNG JPG JPEG SVG Base64')
    ),
    section('syntax','可以单独开关的扩展',
      item('脚注的两端','衣角还留着雨水。[^岸]\n\n[^岸]: 初稿写作「潮气」。',
        '文中注号和定义的标识要一致。单击注号或文末编号可分别修改。悬停读脚注，Ctrl+单击去定义。',false,'注释 注文'),
      item('删除线与高亮','~~旧稿~~ 改成 ==定稿==',
        '删除线和高亮各有开关。在偏好设置的「Markdown 语法」页选择需要的扩展。',true,'GFM'),
      item('任务列表','- [x] 核对引文\n- [ ] 补记页码',
        '方括号里写一个空格或 x。勾选任务会改动源码。',false,'复选框 GFM'),
      item('表格与对齐','| 篇名 | 页码 |\n| :--- | ---: |\n| 旧书 | 12 |',
        '第二行分隔表头和正文。冒号放在左边、右边或两边，分别左对齐、右对齐或居中。Ctrl+T 可插入表格。',false,'GFM 跨单元格'),
      item('公式与图表','半径为 $r$。\n\n$$\nA = \\pi r^2\n$$\n\n~~~mermaid\nflowchart LR\n  A --> B\n~~~',
        '单个美元符号围起行内公式，独立的双美元符号围起公式块。流程图用标明 mermaid 的代码围栏。',false,'KaTeX LaTeX 数学 Mermaid'),
      item('文稿开头的元数据','---\ntitle: 等一场雨\nauthor: 林\n---\n\n正文',
        '在文稿第一行开始。打开 Front matter 后，这段 YAML 可以收起。以上扩展在其他阅读器里的显示取决于对方支持的语法。',false,'YAML 前置元数据')
    ),
    section('html','在 Markdown 中写 HTML',
      item('从一行文字开始','水是 H<sub>2</sub>O，面积记作 m<sup>2</sup>。',
        '按 F2 或 Alt+单击编辑当前区块，Ctrl+/ 编辑全文。照示例写入源码。回到实时页面，光标靠近排好的文字即可修改标签。',true,'上下标 源文 源码'),
      item('看懂淡色文字','这是一句<span style="color:red">普通的**正文**</span>。',
        '偏好设置里的「HTML 文稿标记」只呈现本页列明的写法。其他标签和额外属性保留为淡色文字。行内标签之间的 Markdown 仍可排版。',true,'边界 原始 HTML style class'),
      item('单纯展示一段写法','\x60<mark>雨</mark>\x60 或 \\<br>',
        '行内代码、代码围栏和已转义的尖括号不会启动 HTML 排版。要查看所有标记，也可以关闭「HTML 文稿标记」。',true,'转义 示例')
    ),
    section('html','行内排版',
      item('强调和字形','<em>着重</em>与<strong>重要</strong>\n<i>斜体</i>与<b>粗体</b>',
        'em 和 strong 表达强调和重要程度。只指定字形时可用 i 和 b。正文也可以直接写 Markdown 的星号。',true,'加粗'),
      item('下划线与标记','<u>题名</u> 和 <mark>关键字</mark>',
        'Ctrl+U 可以给选中文字加下划线。mark 用当前主题的高亮色。',true,'高亮 Ctrl+U'),
      item('旧文和修订','<s>旧说</s>　<del>听见</del><ins>听到</ins>',
        's 表示内容已不再适用。del 和 ins 标出删除和增补的文字，两种写法都保留在文稿里。',true,'删除线 插入 修订'),
      item('给字注音','<ruby>行<rt>háng</rt></ruby>\n<ruby>行<rp>（</rp><rt>xíng</rt><rp>）</rp></ruby>',
        'rt 写读音，紧跟要注音的字。rp 可写给不显示注音排版的阅读器使用的括号。把光标放到文字旁，括号和标签就能编辑。',true,'拼音 假名 注音符号'),
      item('行内代码','用 <code>**原样**</code> 标出写法。',
        'code 里的星号和方括号按字面显示。写多行代码可以用 Markdown 代码围栏。',true,'等宽'),
      item('换行和分隔线','雨落在河上。<br>灯映在窗前。\n\n<hr>',
        'br 在同一段中换行，也可写成 <br />。hr 单独占一行。两者都无需结束标签。',false,'换行符 水平线')
    ),
    section('html','定位与校记',
      item('给某个位置命名','[回到雨季](#rain)\n\n<a id="rain"></a>\n\n## 雨季',
        '空锚点显示为小书签，不占大纲。名称区分大小写，不含空格。也识别旧式 <a name="rain"></a>。同名时定位到第一处并提示。',false,'锚点 定位 id name 书签'),
      item('使用这个位置','<a href="#rain">回到雨季</a>\n[另一本书](./旧书.md#rain)',
        'HTML 链接只接受 # 开头的本文位置。Ctrl+单击跳转，Alt+← 返回。其他文件、网页和邮件请用普通 Markdown 链接。',false,'内部链接 页内跳转 章节'),
      item('留一条 HTML 注释','桥边还有一盏灯。<!-- 核对初版 -->',
        '按 Ctrl+Alt+/ 插入注释。单击小气泡或把光标移近，能编辑文字和两端的符号。复制正文和导出页面会省去注释。直接复制注释、复制 Markdown 或分享原文件时仍会带上。',false,'校记 批注 隐私 备注')
    ),
    section('html','图片与独立区块',
      item('控制图片大小','<img src="./图/纸页.svg" alt="旧书扉页" width="360">',
        'src 指定图片，alt 写描述。可选 title、width 和 height。宽高以像素为单位，写 1 到 16384 的整数。沿用 Markdown 图片的路径与 Base64 支持，SVG 作为图片读取。',false,'尺寸 缩放 矢量图 插图'),
      item('图和图题','<figure>\n\n![河岸](./图/河岸.png)\n\n<figcaption>图一　清晨的河岸</figcaption>\n</figure>',
        '图题可省略。若有 figcaption，只写一个，放在内容开头或末尾。图与图题放在一起。单击内容或用 F2 查看整个区块的源码。',false,'图注 图说'),
      item('术语和解释','<dl>\n<dt>扉页</dt>\n<dd>书名所在的一页。</dd>\n</dl>',
        'dt 写词条，dd 写解释。可以接着列更多词条，一项也可有多条解释。',true,'定义列表 名词解释'),
      item('可以展开的补记','<details>\n<summary>关于这一段</summary>\n\n第一稿写的是**微雨**。\n\n</details>',
        '单击标题或选中后按空格试一试。summary 放在最前。正文可分段、写 Markdown，也可嵌套折叠。省略 summary 时使用默认标题。写 <details open> 可让它默认展开。阅读时的开合不写回文件，打印时展开。',true,'折叠 收起 展开')
    ),
    section('html','只显示源码的内容',
      item('保留原来写下的边界','<div class="notice">\n  **保留星号**\n</div>',
        '独立的原始 HTML 区块保留缩进和换行。区块里的链接、图片和格式示例都按源码显示。用空行将它和下一段正文隔开。',false,'表格 table div p h1 kbd var samp 结构'),
      item('网页功能不在文稿里运行','<button>试读</button>\n<svg>…</svg>',
        '样式、脚本、表单、嵌入页面、音视频、行内 SVG 和 MathML 等都保留为文字。带事件、样式或其他未列明属性的标签也按源码显示。',false,'script style onload onclick iframe audio video object input form math 安全'),
      item('标记不完整时','<details>\n<summary>补记</summary>',
        '配对有误时先检查结束标签。按 F2 逐字修正，随时可切到全文源码查看前后段。没有写完的注释请先补齐 -->，再导出。',false,'未闭合 解析 错误')
    )
  ];
})(typeof window !== 'undefined' ? window : globalThis);
