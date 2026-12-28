# Timaeus v5.0.0

[简体中文](#简体中文) · [English](#english)　|　[Windows x64](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.0) · [使用指南](https://github.com/Lento-x/Timaeus/blob/v5.0.0/Timaeus/README.md) · [User guide](https://github.com/Lento-x/Timaeus/blob/v5.0.0/Timaeus/README.en.md)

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
