# Timaeus v5.1.0

[简体中文](#简体中文) · [English](#english)　|　[Windows x64](https://github.com/Lento-x/Timaeus/releases/tag/v5.1.0) · [使用指南](https://github.com/Lento-x/Timaeus/blob/v5.1.0/Timaeus/README.md) · [User guide](https://github.com/Lento-x/Timaeus/blob/v5.1.0/Timaeus/README.en.md)

## 简体中文

**v5.1.0 为 Markdown 文稿补上了页内定位、可折叠的补记和两份写作指南。** 打开含有 HTML 标记的旧稿就能阅读，原文件无需转换。

### 阅读与校订

- **从目录回到原文。** `[回到雨季](#rain)` 可以跳到 `<a id="rain"></a>`。同样支持旧式 `name` 锚点和指向本文的 `<a href="#rain">雨季</a>`。按住 `Ctrl` 单击跳转，按 `Alt+←` 返回。跨文件链接仍用普通 Markdown。
- **折叠补记。** 在 `<details>` 中用 `<summary>` 写标题，下面可以写多段 Markdown。查找和跳转能展开目标所在的层级。阅读时开合不改原稿。导出的网页按源码中的 `open` 决定初始状态，PDF 与打印会展开正文。
- **核对注释。** `Ctrl+Alt+/` 可插入 HTML 注释。收起时只留一个小气泡。单击或将光标移近，就能编辑注释和两端的符号。复制排好的正文和导出页面会省去注释。原文件、直接复制的注释文字和用于无损粘贴的 Markdown 仍包含这些内容。

### 标记与源码

- 支持上下标、强调、下划线、修订、注音、行内代码、换行和分隔线，也支持定义列表、图片与图题。`<img>` 可以指定整数像素宽高，沿用 Markdown 图片的路径和 Base64 支持。
- **从旧版升级时请留意**　未列入支持范围的标签或属性以淡色源码显示。独立的原始 HTML 区块保留缩进和换行。文稿中的脚本、事件属性和自定义样式不运行。原来的 HTML 相关选项收敛为「HTML 文稿标记」，关闭后可以直接看到标记。
- 按 `F1` 查看 **Markdown 写法** 和 **HTML 写法**，或从「偏好设置 → Markdown 语法」进入。示例可复制。按 `F2` 编辑当前区块的源码，按 `Ctrl+/` 切换全文源码。

**升级**　保存文稿并退出旧版。下载 `Timaeus-win32-x64-v5.1.0.zip`，可用同名 `.sha256` 文件核对。完整解压到新目录，保留相邻文件和子目录，运行 `Timaeus.exe`。如果曾在示例笔记库里写作，请先另存自己的稿件。此 Windows x64 便携版未签名。

## English

**Timaeus v5.1.0 adds in-document navigation, collapsible notes and two writing guides.** Open an existing Markdown document with HTML markup directly. No conversion is required.

### Reading and editing

- **Follow an anchor and return.** `[Back to Rain](#rain)` can jump to `<a id="rain"></a>`. Legacy `name` anchors and local links such as `<a href="#rain">Rain</a>` also work. Hold `Ctrl` and click to follow the link. Press `Alt+Left` to return. Use Markdown links for other files.
- **Fold a note.** Give a `<details>` section a `<summary>` and write Markdown paragraphs inside. Search and navigation can reveal nested matches. Opening or closing a section leaves the file untouched. HTML export follows the original `open` attribute. PDF and print expand the text.
- **Review comments.** Press `Ctrl+Alt+/` to insert an HTML comment. Click its small marker or move the caret next to it to edit the text and both delimiters. Copies of rendered prose and rendered exports omit comments. The original file, explicitly copied comment text and the Markdown clipboard format retain them.

### Markup and source

- Use superscripts, subscripts, emphasis, underlining, revisions, ruby annotations, inline code, line breaks, horizontal rules, definition lists, figures and captions. An `<img>` can specify integer pixel dimensions and uses the same paths and Base64 image support as Markdown images.
- **When upgrading**, expect unsupported tags and attributes to appear as muted source. Raw HTML blocks preserve indentation and line breaks. Document scripts, event handlers and custom styles stay inactive. Turn off **HTML 文稿标记** to view the supported tags as source as well.
- Press `F1` for **Markdown 写法** and **HTML 写法**, or open them from **偏好设置 → Markdown 语法**. The examples are selectable. Press `F2` to edit one block or `Ctrl+/` to switch to the full source.

**Upgrade**　Save your documents and quit the previous version. Download `Timaeus-win32-x64-v5.1.0.zip` and optionally verify it with the matching `.sha256` file. Extract the entire archive to a new folder and run `Timaeus.exe` with its neighboring files and subfolders in place. Keep a separate copy of your own notes from the sample library. This Windows x64 portable build is unsigned. The interface, built-in guides and sample notes are in Chinese.

---

# Timaeus v5.0.1

[简体中文](#简体中文-1) · [English](#english-1)　|　[Windows x64](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.1) · [使用指南](https://github.com/Lento-x/Timaeus/blob/v5.0.1/Timaeus/README.md) · [User guide](https://github.com/Lento-x/Timaeus/blob/v5.0.1/Timaeus/README.en.md)

## 简体中文

**v5.0.1 补全了 SVG 矢量图的显示与编辑。** 插图可以随文稿保存在一个 Markdown 文件里，也可以单独存放。两种写法都沿用 Markdown 的图片语法。

### 插入和阅读

- **引用文件。** 写下 `![渡口](插图/渡口.svg)` 就能使用现有文件。修复了拖入或粘贴 SVG 文件时扩展名处理错误的问题。在已保存的文稿中，蒂迈欧把原图原样保存到文稿旁的 `.assets/` 目录，并写入相对路径。已放置光标时，图片插在光标处。刚打开文稿时，可以直接拖到目标段落。
- **把图片嵌入文稿。** 图片地址可以是以 `data:image/svg+xml;base64,` 开头的完整数据。既可以直接写在 `![渡口](...)` 的圆括号里，也可以在正文写 `![渡口][图一]`，把地址放在 `[图一]:` 后面。已有文稿无需转换。其他阅读器可能限制内嵌图片的显示。

### 在富文本中核对源码

- 点行内图片后按 `F2`，或按住 `Alt` 单击图片，即可编辑所在区块的完整源码。引用式图片可展开对应定义，点「编辑完整源码」。折叠长地址时显示的省略号不会写进文稿。
- 修改引用定义时，预览会随新地址更新。地址不完整时会清除旧图。跨段粘贴内嵌图片后，提示中不再显示整串编码。
- 蒂迈欧通过图片元素显示 Base64 SVG，不把 SVG 标记插进正文。把图片改成普通链接后，同一数据地址不能用于跳转。

**升级**　先保存文稿并退出旧版。下载 `Timaeus-win32-x64-v5.0.1.zip`，可用同名 `.sha256` 文件核对。完整解压到新目录，保留相邻文件和子目录，运行 `Timaeus.exe`。如在旧版示例笔记库里写过文章，请保留自己的副本。此 Windows x64 便携版未签名。

## English

**Timaeus v5.0.1 adds support for embedded SVG illustrations and fixes SVG file insertion.** Keep an illustration inside a single Markdown file or store it alongside the manuscript. Both options use standard Markdown image syntax.

### Insert and read SVG images

- **Link to a file.** Use `![Ferry](images/ferry.svg)` to reference an existing file. Dropping or pasting an SVG file now gives it the correct extension. In a saved manuscript, Timaeus copies the original bytes to the adjacent `.assets/` folder and inserts a relative path. The image goes at the active caret. If you just opened the document, drop the image into the intended paragraph.
- **Embed an illustration.** Use a complete data URL beginning with `data:image/svg+xml;base64,` inside the parentheses of `![Ferry](...)`. For a reference image, write `![Ferry][fig1]` and put the address after `[fig1]:`. Existing documents need no conversion. Other readers may restrict embedded images.

### Inspect the source in the live editor

- Click an inline image and press `F2`, or hold `Alt` and click it, to edit the entire block. For a reference image, expand its definition and choose **编辑完整源码** (Edit full source). The ellipsis in a folded address is never saved to the document.
- The preview follows edits to the reference definition and clears the old picture while the address is incomplete. Pasting an embedded image across paragraphs now keeps the Base64 payload out of the notification.
- Timaeus displays Base64 SVG through an image element and keeps SVG markup out of the document body. If you turn the image into a regular link, the same data URL cannot be opened through that link.

**Upgrade**　Save your work and quit the old version. Download `Timaeus-win32-x64-v5.0.1.zip` and optionally verify it against the matching `.sha256` file. Extract the entire archive into a new directory and run `Timaeus.exe` with its neighboring files and folders in place. Keep your own copy of any notes you wrote in the old sample library. This unsigned portable build is for Windows x64. The interface and sample notes are in Chinese.

---

# Timaeus v5.0.0

[简体中文](#简体中文-2) · [English](#english-2)　|　[Windows x64](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.0) · [使用指南](https://github.com/Lento-x/Timaeus/blob/v5.0.0/Timaeus/README.md) · [User guide](https://github.com/Lento-x/Timaeus/blob/v5.0.0/Timaeus/README.en.md)

## 简体中文

从 v4.1.0 到 v5.0.0，蒂迈欧把改进集中在几件写长文时常遇到的事上。把整座笔记库搬到另一块盘，读完一条脚注回到原句，或者按下保存后继续写下一行，都应当留得住原稿和你刚才的位置。

### 笔记库搬家，链接跟着走

在 `手记/初稿.md` 里用 `Ctrl+K` 指向同一笔记库中的 `概念/赠予.md`，可以得到 `[赠予](../概念/赠予.md#辨析)`。保留目录结构，复制整库后在偏好设置里选中新目录，这条链接就指向新库中的文章。

- 新建链接或在链接对话框里更换目标时，两篇都在库内就写相对路径。来源或目标在库外，或尚未选库时，写绝对文件地址。本篇小节只写锚点。扫描、阅读和普通保存都保留手写地址。单独移动一篇仍可能使链接失效。
- 点正文改 Markdown，点页边篇名预览。重名小节会定位到选中的那一处。预览里的公式和换行读起来更自然，长注分段显示，收起的注释和图片编码不再因截断而意外露出。

### 改一个字，保留周围的写法

- 在加粗、链接、脚注、图片、表格和引用旁改字时，更好地保留原来的定界符、空白、转义和换行。长篇源码切换和密集格式段落的撤销减少了重复处理。
- 跨段选择、反向选择、切换源码、撤销和重做会更准确地保留下一笔的位置。调换章节、查找或跳读后，`Alt+←` 能沿原文寻找刚才读到的句子。
- 按下保存后可以继续写。若磁盘上只写入了较早的一版，底栏会提示仍有新修改。切换文稿、关闭窗口和另存时，程序会再次检查是否有新输入、外部改动或目标被占用。

### 保存、恢复和交稿

- **崩溃恢复默认关闭。** 开启后，停笔约 **5 秒**，或从本轮第一笔修改起约 **10 秒**，先到哪个就尝试备份一次。没有新修改就不重复写入。备份仅收录已确认的文字，以明文存放在本机。自动保存原文件仍由另一项设置控制。
- 单份恢复稿的正文上限仍为 **8 MiB**，按 UTF-8 计。恢复目录共 **64 MiB**，含文件信息和转义。组字、磁盘忙或写入失败可能推迟备份。重要修改请按 `Ctrl+S`。恢复稿作为独立副本打开。长稿增量恢复仍在规划中。
- 另存和恢复时更严格地核对随稿图片的来源，避免混入同名图片。导出 HTML 后，多次引用同一条脚注的返回箭头分别指向对应原句。导出前会提示缺图、公式和图表等问题。

**升级**　保存文稿并退出旧版。下载 `Timaeus-win32-x64-v5.0.0.zip`，可用同名 `.sha256` 文件核对。将整个压缩包解压到新目录，保留相邻文件和子目录，运行 `Timaeus.exe`。这是未签名的 Windows x64 便携版。程序与示例笔记库使用中文，使用指南已有中英两版。

## English

v5.0.0 focuses on everyday work with long manuscripts. Move a library to another drive, follow a footnote and come back, or start a new sentence while the previous one is being saved. This release improves how Timaeus keeps track of the source text and your place in it.

### Links that travel with a library

From `drafts/essay.md`, use `Ctrl+K` to link to `concepts/gift.md` in the same library. The result can be `[gift](../concepts/gift.md#definition)`. Copy the whole folder tree and select the new library in Preferences. The link now opens the copy in the new location.

- When creating a link or changing its target in the link dialog, Timaeus writes a relative path if both files are in the selected library. If either is outside, or no library is selected, it writes an absolute file URL. A heading in the current file needs only a fragment. Indexing, reading, and ordinary saves preserve handwritten addresses. Moving a single file can still break a link.
- Click the link in the text to edit its Markdown, or click the title in the margin to preview the target. Previews now land on the selected occurrence of a repeated heading. Formulas and line breaks read more naturally. Long notes appear in sections, with safeguards against exposing hidden comments or image data at a cutoff.

### Edit a word and keep the surrounding Markdown

- Edits next to emphasis, links, footnotes, images, tables, and quotes better preserve delimiters, whitespace, escapes, and line endings. Switching into the source of a long manuscript and undoing changes in densely formatted text require less repeated work.
- Selections across paragraphs, backward selections, view changes, undo, and redo keep closer track of where the next character will go. After reorganizing chapters, searching, or following a link, `Alt+Left` uses the source text to find the sentence you left.
- Keep typing after you press Save. If the file on disk represents an earlier version, the status bar flags the newer edits. When switching documents, closing a window, or using Save As, Timaeus rechecks for new input, external changes, and a destination taken by another writer.

### Saving, recovery, and export

- **Crash recovery is off by default.** When enabled, Timaeus attempts a backup after about **5 seconds of inactivity** or **10 seconds from the first change in a batch**, whichever comes first. It waits for a new edit before scheduling another copy. Only confirmed text is backed up, in plain text on this computer. Autosave of the original file remains a separate setting.
- The limit is **8 MiB of UTF-8 text per draft** and **64 MiB for the recovery folder**, including metadata and escaping. Input composition, disk activity, and write failures can delay a backup. Press `Ctrl+S` to save important changes. Recovery opens a separate copy. Incremental recovery for larger manuscripts is still a proposal.
- Save As and recovery check where pasted images came from to prevent substitutions by same-named files. In HTML exports, each return link for a repeated footnote leads to its own sentence. The export dialog warns about issues such as missing images, math errors, and diagram failures.

**Upgrading**　Save your work and quit the old version. Download `Timaeus-win32-x64-v5.0.0.zip` and optionally verify it against the matching `.sha256` file. Extract the entire archive into a new directory. Keep all neighboring files and subfolders together, then run `Timaeus.exe`. This portable Windows x64 build is unsigned. The interface and sample notes are in Chinese. The user guide is available in both Chinese and English.
