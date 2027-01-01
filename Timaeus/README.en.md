# Timaeus v5.0.1

[简体中文](README.md) · English　|　[Download for Windows x64 and read the bilingual release notes](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.1)

Timaeus is a local Markdown reader and editor for Windows. Click a sentence to revise it on the page. Move the caret to a link to see exactly what you wrote, or click the title in the margin to read the linked passage. The margin stays out of the Markdown file.

The desktop interface is in Chinese. The guide gives the Chinese labels for key commands so you can find them on screen.

**Upgrading.** Save your work and quit the previous version. Extract the entire portable ZIP into a separate folder. Run `Timaeus.exe` and keep all neighboring files and subfolders in place. The editor, runtime, themes, KaTeX, and Mermaid are bundled. Local writing and reading work offline. Remote images and web links still need a connection. Press `Ctrl+Shift+L` if an old theme has reverted to the light theme.

[Note linking](#linking-local-notes) · [Editing on the page](#editing-on-the-page) · [Reading and navigation](#reading-and-navigation) · [Recovery](#recovering-unsaved-work) · [Export](#sharing-a-document) · [Shortcuts](#keyboard-shortcuts) · [Development](#running-from-source)

## Getting started

- **Read.** A short note without sections opens with the outline tucked away. In a book, only the nearby text and outline entries need to be rendered. After a footnote, search, or chapter jump, press `Alt+Left` to return.
- **Write.** Click to edit. Press `F2` to see the current block's exact source or `Ctrl+/` for the whole document. Selections that both views can represent precisely keep their direction.
- **Check changes.** Press `Ctrl+H` to search the source. A match inside a hidden URL, image, or formula highlights the object and shows a source excerpt. Use the excerpt to verify a replacement that crosses delimiters.
- **Paste.** If you move the caret, change the selection, or switch documents while a paste is pending, delayed content will leave the new position alone. If an image has already been written to disk, Timaeus reports its location.
- **Keep your spelling.** Editing text inside a list or quote preserves omitted continuation markers and existing indentation. Splitting paragraphs, starting a list item, or changing the nesting level adds the markers the new structure needs.

## Linking local notes

Note linking is off by default. Press `Ctrl+,` and open **偏好设置 → 笔记关联**. Select **启用笔记关联** and choose an existing folder with **选择文件夹**. You can use the current folder structure and existing Markdown links. Indexing tracks saved files and changes on disk. It leaves files untouched and adds no identifiers or index files to your notes. Plain text matching a title stays plain text.

1. **Preview a link.** Click the book title or section in the margin, scroll the linked note, then press `Esc`. With the keyboard, use `Tab` to reach a link and `Space` to preview it. Hovering does not open a reading pane. The preview uses saved text. It shows alternative text for images. Choose **打开原文** to edit the target or hold `Ctrl` and click the link in the body.
2. **Write a link.** In a saved manuscript, select a word and press `Ctrl+K`. Choose **本地笔记**, find the note by name or path, and use `#` to choose a section. The result is a complete Markdown link, such as `[gift](../concepts/gift.md#definition)`. You need no extra definition at the end. The same command works in source view. With a library selected, typing `[[` opens a picker. Press `Esc` to keep the characters as typed.
3. **Move a library.** For new links and targets changed in the link dialog, two files in the selected library use a path relative to the source file's directory. If either file is outside the library, or no library is selected, Timaeus writes an absolute file URL such as `file:///D:/Research/gift.md`. A section in the same file needs only `#definition`. Save an untitled source before linking to another file. When moving a library, copy the whole directory tree and select its new location. Absolute links can disclose local folder names and still refer to the original location.
4. **Find links back.** Open the **关联** sidebar to see passages that link here. Use **检查全库** to find missing targets or ambiguous sections after a move or rename. Timaeus leaves handwritten links alone during indexing, preview, and normal saves. A move of one file can break a relative link.

For a working example, copy `示例笔记库` from beside the executable, select the copy as your library, and open `40_旁注/等一场雨.md`. The links near the start have adjacent margin entries. Long titles wrap, and entries move below their paragraphs in a narrow window. For two sections called “谷雨”, open `40_旁注/两个谷雨.md` and look for the years in the heading paths. See also the [Chinese note-linking walkthrough](笔记关联.md).

## Editing on the page

### Inspect the Markdown

- **Live formatting.** Click the text to edit it. The heading level appears on hover or focus. At the end of the page, click blank space to start a final paragraph. Type a heading marker from `# ` through `###### `, `> `, `- `, `1. `, or `- [x] ` at the start of a line. A horizontal rule, triple backticks, `$$`, or `| Header |` followed by Enter can start the corresponding block.
- **Inline text.** Type `**bold**`, `*italic*`, `~~deleted~~`, `==marked==`, `` `code` ``, `$x$`, `[text](url)`, or `![alt](url)`. Complete syntax is typeset. Move the caret into it to edit the delimiters. Unmatched brackets stay as written.
- **Footnotes.** Press `Ctrl+Shift+F` to insert a reference. Click its marker to edit it. Hover to read the opening paragraph. Choose **展开阅读** to expand a long note. From the keyboard, select the marker with `Tab` and press `Space`. Press `Esc` to close. Hold `Ctrl` and click the marker or preview to visit the definition. Click the number at the definition, or press `Left` at the start of its text, to edit `[^1]:`, indentation, and spaces. Changing a definition leaves references elsewhere as written. Press `Alt+Left` to return.
- **Headings, links, and images.** Inspect the original opening and closing hashes, Setext underlines, angle brackets, URL, optional title, quote marks, and spaces in place.
- **Full image source.** Click an image and press `F2`, or hold `Alt` and click it, to edit the block's complete Markdown. The ellipsis in a long image address is for display only. For `![description][map]`, expand the `[map]:` definition and choose **编辑完整源码** to edit the entire Base64 payload.
- **One block at a time.** Press `F2`, hold `Alt` and click, or choose **编辑此区块源码** in the context menu. Check a code fence, table alignment row, list prefix, or other syntax with no ordinary text position. You can click a horizontal rule directly in single-click mode. Press `F2` or `Ctrl+Enter` again or click away to commit. Press `Esc` to cancel uncommitted block edits. Undo and redo remain available.
- **HTML comments.** A folded comment has a single, quiet marker. Click it or move the caret next to it to edit the complete `<!-- … -->`. Public text, rich text and rendered exports omit comments. The document and the Markdown clipboard format retain them, so review the source before sharing it.

### Writing HTML in Markdown

Press `F1` for **Markdown 写法** and **HTML 写法**, also available under **偏好设置 → Markdown 语法**. Click an example to select its source. Copy and paste it as Markdown with `Ctrl+Alt+V`, or press `F2` to edit a block directly.

- Inline text supports `sup`, `sub`, `em`, `strong`, `i`, `b`, `u`, `s`, `del`, `ins`, `mark`, `code`, `ruby` with `rt` and `rp`, and `br`. Put `<hr>` on its own line.
- Empty anchors such as `<a id="rain"></a>` and `<a name="rain"></a>` appear as small bookmarks. Link to one with `[Rain](#rain)` or `<a href="#rain">Rain</a>`. For another document, use a Markdown link such as `[Rain](./book.md#rain)`.
- Images accept `src`, `alt`, `title` and integer pixel dimensions from 1 to 16384, as in `<img src="./rain.svg" alt="Rain" width="360">`. Use `figure` and `figcaption` for captions.
- Use `dl`, `dt` and `dd` for definitions. Use `details` with `summary` for collapsible sections. Add `open` to start expanded. Reading a section leaves the file untouched. HTML exports follow the source, while print and PDF open the sections.
- Other tags and tags with unsupported attributes stay visible in muted source text. Markdown still works between ordinary inline tags. Raw HTML blocks retain their literal text. Document scripts and styles stay inert. Turn off **HTML 文稿标记** to see supported tags as source too.

### Selections and paragraphs

Press `Enter` to split headings and list items. An empty list item exits the list. Use `Ctrl+Z` to undo and `Ctrl+Shift+Z` or `Ctrl+Y` to redo.

- Drag across paragraphs starting in text, a link, or a footnote. A selection from bold inside a quoted list item into a later quoted paragraph works in either direction. After deleting, continue inside the surviving bold text. After Enter, continue in the new item. A Markdown paste leaves the caret at the end of the inserted material. Formatting an existing selection keeps its direction where possible.
- If joining text could create an unintended link, discard a task state, or damage a separate object, Timaeus warns you and keeps the original.
- In a selection spanning several chapters, both ends may scroll out of view. Delete, Enter, typing, and pasting still use the full range. An input method replaces the range only when you confirm the candidate. Cancelling preserves the selection. If you type one more character after replacement, undo removes that character first. The next undo restores the original text and selection.
- Fully covered tasks, tables, and code blocks are removed when you replace the range. Starting beyond a checkbox keeps the task. Pressing Enter within a task starts another task. A selection reaching a table edge differs from one inside a cell. Apply inline formatting to cell text and surrounding text separately. If a deletion would merge across an unsafe boundary, Timaeus explains why and leaves the draft intact.
- At the end of bold, a link label, or inline code, an endpoint inside the closing marker continues the formatting. Outside the marker, new text is plain. Typing after inline math continues outside the formula. Editing a label preserves the URL's original `./` prefix, angle brackets, spaces, and title syntax.
- In `> A|B`, where `|` marks the caret, Enter creates three lines containing `> A`, `>`, and `> B`. The caret precedes B. An empty quoted paragraph keeps its level and the space after the marker. Use `Shift+Enter` for a line break. Backspace at the start removes one quote level at a time. Delete at the end can join the next paragraph. Nested lists, code, and tables keep their own key behavior.
- Consecutive quoted lines use ordinary line spacing. A separate `>` between them preserves paragraph spacing. When Delete joins the next line into an empty quoted line, the caret stays before the joined text.

### Code, math, diagrams, and tables

- **Code.** The block editor offers line numbers, syntax highlighting, language completion, indentation on Enter, and one-click copying. You can edit the fence itself with `F2`.
- **Math and diagrams.** Double-click inline math to edit its LaTeX. Preview display math and Mermaid diagrams as you write. A failed render leaves the source editable. When available, the error points to a formula column or diagram line.
- **Table toolbar.** It floats above the table and leaves the text in place. Collapse it with the arrow and reopen it with the table icon. It disappears when you leave. In tight spaces it can appear below the table or near a window edge. Right-click or press `Shift+F10` for the same actions when the selection leaves too little room.
- **Cell editing.** Moving into bold text or a link keeps the column proportions. Long URLs and unconfirmed input wrap in the cell, which can increase row height. Column widths can settle again after confirmation. Use `Tab` and `Shift+Tab` to move between cells. A wide table scrolls to follow the selected cell. `Ctrl+Enter` inserts a row below. The toolbar and menu show the row, column, and deletion range. The header is row 1. During composition you can hide the toolbar. Confirm or cancel the candidate before changing rows and columns. `Ctrl+]` and `Ctrl+[` inside a cell leave an enclosing list's indentation alone. After deleting a table, continue writing at its former position.

### Copy, cut, and paste

`Ctrl+C` provides text and rich content when available. Copying within Timaeus preserves Markdown details such as comments, attributes, and entities. Choose **复制为纯文本** to copy plain text. `Ctrl+Shift+C` copies Markdown, using the current block if nothing is selected or the current line in source view. Press `Esc` to cancel preparation of a large copy. Cutting waits for the copy to succeed.

`Ctrl+V` inserts or replaces the visible text. Pasting a URL over selected words replaces those words. Use `Ctrl+K` to make them a link. Press `Ctrl+Alt+V` to paste as Markdown or `Ctrl+Shift+V` to paste plain text. Preferences include automatic spacing between Western words. Pasted screenshots for a saved file go into its `.assets/` folder with relative Markdown links. Timaeus strips extraneous styles from web content and flattens pasted formatting inside table cells where necessary.

## Reading and navigation

**Documents and windows.** Open several Markdown files in separate windows. When a document is already open, another file opened via `Ctrl+O`, drag and drop, a double-click, or the menu opens in a new window. Select several files in the picker. In the sidebar, use `Ctrl`-click, middle-click, or the button shown on hover to open another window. Opening the same file again brings its window forward. Each window asks about unsaved work independently.

**Page and menus.** Body text starts at 16 px with a maximum width of 740 px. Saved preferences take precedence. Adjust the maximum width independently. The title bar, menus, and manuscript share a color scheme. Press `F10` to enter the menu, navigate with the arrow keys, and press `Esc` to leave. `F11` toggles full screen. To use the system title bar, start a new process with `Timaeus.exe --system-frame`.

**Themes and preferences.** Press `Ctrl+Shift+L` to view 14 themes. The sample “轻舟” uses each theme's font, text color, and paper color. Click a sample or use the arrows and Enter. The desktop app stores preferences in its own `settings.json`. An unrecognized theme falls back to the light theme without discarding other valid settings. Press `Ctrl+,` to open Preferences, `/` to search, Up or Down to select a result, and Enter to go to that control.

**Toolbar.** Wide windows show all commands by default. In a narrow window, **更多** reveals additional commands while frequent actions stay put. To use that layout at any width, enable **精简工具栏** in **偏好设置 → 阅读与排版**. The **工具栏** switch on the status bar hides or restores the whole bar.

**Formatting a selection.** The floating bar uses space near the selection, often at the end of a short line. In a dense passage it may briefly cover nearby text. Tap `Shift` to dismiss it and keep the selection. With the main toolbar visible, press `F6` in either editing view to enter it. Use the arrows to choose a command and Down to open a menu. Press `Esc` to back out one level or `F6` to return to the draft. Try selecting “轻舟” from right to left, pressing `Ctrl+B`, and typing “中”. The source becomes `**中**`. Undo once to select the bold “轻舟” again, then once more to recover the original text and selection direction.

**Home and status bar.** Browse recent files and the file tree with arrows, Home, End, and Enter. Middle-click opens another window. **隐藏最近打开** hides the recent list on the home page and File menu while keeping local history. The status bar shows the file, save state, and reading position. Click the file name, progress, or word count for the path, opening time, save records, reading time, and block count. Click the path there to locate the file. In a narrow window, the file name remains available.

**Return to a sentence.** After following an outline entry, footnote, or internal link, press `Alt+Left` or use the back arrow on the status bar. After a search, press `Esc` to stay on the result and `Alt+Left` to return to where the search began. If the draft is unchanged you can resume the earlier selection. After an edit, Timaeus restores the reading position without reapplying an old selection over new text. Reopening a file uses its source line and offset. External edits and reflow can shift that position.

**Keyboard reading.** Press `Ctrl+Shift+1` to filter the outline and Down to enter results. Move with Up and Down, jump to the first or last item with Home and End, use Left and Right to collapse or expand, Enter to jump, and `Esc` to return. With the page focused, `Tab` starts from controls on the current page. Enter follows links and footnotes. Space toggles a task. Press `F1` for help and `Esc` to return to your previous edit.

**Outline and file tree.** When the content area exceeds 900 px, a document with sections opens with its outline visible. Use `Ctrl+\` for a document with no heading or just an opening title. Wide windows retain an open file tree. Drag its right edge to resize, or double-click the edge to reset it to 264 px. Click a heading to position the caret at the start of the heading text, past the markup in source view. Narrow windows close the sidebar after a jump. Arrows beside headings fold subheadings. The top button collapses all expanded branches, or expands them when all are closed. Filtering temporarily reveals matches in folded branches. The Files tab lists Markdown files and sizes in the current folder and subfolders. Press `Ctrl+Shift+O` to choose a folder.

**Focus and typewriter modes.** `F8` dims paragraphs outside the current edit. `F9` keeps the active line near the vertical center of the viewport. Hide the main toolbar and use the selection bar or context menu if you prefer an uncluttered page.

### Moving between the page and the source

Press `Ctrl+/` to switch views. While reading, Timaeus tries to preserve the line in front of you, even when the caret has scrolled away. While writing, a selection with an exact representation in both views keeps its direction. If it covers only delimiters, an address, or several disjoint ranges, the live view locates the block and explains the limitation so you don't replace adjacent text by accident.

In source view the complete Markdown appears in a single editor with line numbers and a line and column indicator. Select, delete, paste, and undo across headings, blank lines, quotations, or code fences. Pausing or saving still lets you undo deletions, composition, and line breaks step by step. Undo restores the selection and direction. Redo restores the position after the change. After returning to the page, use Page Up and Page Down to continue reading.

### Find and replace

Press `Ctrl+F` to search and `Ctrl+H` to replace. Timaeus searches source text by block and locates the matching line in long code blocks. Options include case sensitivity, whole words, capture groups, and replacement of one or all matches.

Regular expressions use JavaScript Unicode mode. For example, `桥(.)` captures “𠮷” in “桥𠮷岸”. A single code point can be part of a larger character cluster. Unnecessary escapes such as `\#` may be invalid. Use `#` directly. Zero-length matches are ignored.

In the replacement box, Enter replaces the current match. `Ctrl+Enter` shows the total, line numbers, and source excerpts including URLs and code. For more than three matches, it samples the first, middle, and last. Confirm before replacing all. During preparation of a large replacement, press `Esc` to cancel. One `Ctrl+Z` undoes the completed batch.

## Large documents

1. **Viewport.** The page and outline mount nearby elements, with exceptions for active editing and focus. A backward selection across offscreen content uses two logical endpoints.
2. **Paged indexes.** Block identities, line counts, and heights are kept in pages. Insertions and deletions update affected pages and the page directory. Outline filtering and folding still cover the full manuscript.
3. **Source lines.** Live view reads unchanged blocks by line offset. Source view also keeps a CodeMirror document and renders nearby lines. Changes reach the document model after roughly 900 ms of inactivity, on save, or when switching views. If a line exceeds 16,000 characters on load, source view turns off wrapping to handle long lines such as embedded images.
4. **Cancellation.** Opening a long document, preparing source view, copying a large range, and replacing all matches run in batches. Press `Esc` during preparation to cancel. The current draft stays available while a new one is prepared. Very long single lines, moving large passages, and final commits may still pause briefly.
5. **Saving.** Contiguous unchanged source blocks are sliced together. After undo or merge operations, the text must still match the original range before reuse. Snapshots larger than 4,194,304 UTF-16 code units cross the process boundary in chunks. File writing starts after the full snapshot arrives. Later edits remain in the window for the next save.

## Save As with images

Use `![Ferry](images/ferry.svg)` for an SVG file. To keep the image in the Markdown file itself, put the full address starting with `data:image/svg+xml;base64,` in the image destination or its reference definition. Timaeus displays embedded SVG as an image and blocks navigation to the same data URL from ordinary links. Other readers may restrict embedded images.

On desktop, dropping or pasting an SVG file preserves its bytes and inserts a relative path under `.assets/`, just as for PNG. The image goes at the active caret. If you have just opened a document, drop the image into the target paragraph.

When you save to another folder, Timaeus finds pasted images referenced by the Markdown in that save. Inline and reference-style images both work. With **HTML 文稿标记** enabled, Timaeus also checks supported `<img>` tags. Identical pictures need one copy. Code examples, unused definitions, ordinary links, HTML shown only as source, and remote pictures do not trigger a copy. An image pasted during Save As goes with the next save that includes it.

Handwritten relative paths keep their spelling. For example, `![Gauge](figures/gauge.png)` will read from `figures` in the new location. Move self-managed pictures with the manuscript or edit the paths. If saving stops midway, pictures already copied remain available. Supply missing files and retry.

## Recovering unsaved work

Pressing `Ctrl+S` preserves the caret or backward selection in text, a table, code, or a formula. You can keep writing. If the status says **仍有新修改**, press `Ctrl+S` again to save the next edits. Cancelling Save As, a failed write, or exporting a copy leaves unsaved changes marked as such.

If the disk file has changed, select **比较** first. The first screen shows the first difference. **核对全文** presents two read-only source views that scroll independently, with pages for long drafts. These are the snapshot you tried to save and the file read at comparison time. Press `Esc` to go back. Cancel is the default. To keep both versions, choose **另存副本** and a new location.

**Crash recovery (崩溃恢复) is off by default.** Turn it on separately in Preferences. Timaeus then attempts a local plain-text backup after about **5 seconds without editing** or **10 seconds from the first change in the current batch**, whichever comes first. With no new edits, it does not rewrite the same draft on a timer. You can keep the current paragraph open. Unconfirmed input method candidates stay out of the backup. Composition, busy disks, and failed writes can delay a backup, so the latest edits may be missing after a crash.

Each draft is limited to **8 MiB of text measured in UTF-8**. The recovery folder allows **64 MiB in total**, including metadata and escaping. If a limit is exceeded, Timaeus keeps the last complete backup and displays a warning on the status bar. Shorten the manuscript or use **管理恢复草稿** to remove older drafts you no longer need. Save long manuscripts and important changes explicitly with `Ctrl+S`.

After an unexpected exit, open **恢复草稿** on the home page or **管理恢复草稿** in Preferences. Recover a copy, save it to a new location, then compare it with the original. Saving all current changes or explicitly discarding them retires the active copy. Turning recovery off stops updates. You can delete historical drafts manually. **Autosave (自动保存)** independently writes back to named files and pauses on conflicts.

## Encoding and line endings

The desktop app supports UTF-8 with or without a BOM and UTF-16 LE or BE with a BOM. Saving preserves the original encoding and existing line endings. The editor keeps leading spaces, whitespace around line breaks, and heading markers separate from visible content. Indentation after a line break remains attached to its line when you insert a paragraph.

If decoding fails, you can only save a separate UTF-8 copy. Replacement characters visible in the preview will be written to that copy. Keep the original. Timaeus refuses to open or overwrite a file as Markdown when it encounters NUL characters. Some unmarked encodings can also form valid UTF-8. If the result looks garbled, use a tool that lets you specify the original encoding and save a separate copy.

If you type U+FEFF as the very first character, an extra BOM is written so the character survives reopening.

## External changes during a save

On Windows, Timaeus writes to a temporary file in the destination directory first. If another program creates a new target before Timaeus can, the app reports a conflict. For an existing file, it checks file identity and content digests. It checks the previous copy again before cleaning it up.

Once the new file is in place, Timaeus reopens it for verification with other programs limited to reading until cleanup finishes. A brief interval remains between replacement and reopening. Other programs can also change the file after the handle is released.

If another program swaps a file during replacement, or the previous copy cannot be verified, autosave pauses and the draft stays in the window. Check the indicated `.timaeus-previous-*.bak` in the same folder and the original path. That path may already contain the new text or may be temporarily absent. Save the text in the window to a fresh location before comparing versions.

A full disk, a read-only file, or a busy destination can pause autosave. Check the message at the bottom of the window. Keep the window open, free space or release the file, and retry with `Ctrl+S`. Alternatively, use `Ctrl+Shift+S` to choose a writable location. A successful manual save resumes autosave if enabled.

## Moving to another directory

Save As preserves relative addresses as written. The current window immediately resolves pictures and links from the new directory. Referenced pictures Timaeus pasted into `.assets/` travel with the manuscript. A different picture with the same name stops the operation. Keep the relative layout of your own pictures, attachments, and linked documents when moving a book. To include a space, write `[Appendix](<Appendix A.md>)`. Encode literal hash and percent signs in paths as `%23` and `%25`.

## Sharing a document

HTML, PDF, and print use the confirmed draft at the time you issue the command. Later edits stay in the window. For math, HTML embeds the bundled KaTeX styles and fonts. The browser fallback must be able to read those resources from the same origin. Mermaid diagrams become static images. Failed diagrams retain their source and produce a warning. A note with several reference points gets numbered return links.

If you export HTML elsewhere on the same drive, ordinary relative links and image addresses are rebased to the HTML directory. Keep the assets and their relative layout when moving the page. Across drives, links that cannot remain relative may become plain text. Images and other resources may need absolute local paths. Timaeus warns you before writing. Existing absolute addresses depend on their original location. Remote content still requires a connection.

PDF keeps resolvable jumps within the page and web links. Local file links are shown as text. PDF and print wait for pictures and fonts. Check the output after a timeout or resource warning. Printing omits folded front matter.

The desktop app reports missing pictures, failed math or diagrams, and certain unclosed HTML tags before export. Cancel is the default. HTML export checks locatable local and embedded pictures individually. If the check cannot finish in five seconds, you see a warning. It skips downloads from the web and shared folders during this check. If you proceed, unfinished ordinary HTML tags remain visible as source. An unfinished HTML comment is omitted from `<!--` through the end of its paragraph or HTML block. Your manuscript is unchanged. After export, use the bottom of the export menu to locate the last output for that document.

Export cannot overwrite an open Timaeus document. If the target changes after selection, Timaeus stops and asks you to check it or choose a different name.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New document / new window | `Ctrl+N` / `Ctrl+Shift+N` |
| Open files / open folder | `Ctrl+O` / `Ctrl+Shift+O` |
| Save / Save As / close window / print | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+W` / `Ctrl+P` |
| Preferences / help | `Ctrl+,` / `F1` or `Ctrl+?` |
| Undo / redo | `Ctrl+Z` / `Ctrl+Shift+Z` or `Ctrl+Y` |
| Find / replace | `Ctrl+F` / `Ctrl+H` |
| Copy Markdown / paste plain text / paste Markdown | `Ctrl+Shift+C` / `Ctrl+Shift+V` / `Ctrl+Alt+V` |
| Headings 1 through 6 | `Ctrl+1` through `Ctrl+6` |
| Table / code block / display math / blockquote | `Ctrl+T` / `Ctrl+Shift+K` / `Ctrl+Shift+M` / `Ctrl+Shift+Q` |
| Bulleted / numbered list | `Ctrl+Shift+]` / `Ctrl+Shift+[` |
| Bold / italic / underline | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| Inline code / strikethrough / highlight | `` Ctrl+Shift+` `` / `Alt+Shift+5` / `Ctrl+Shift+H` |
| Link / footnote reference / image | `Ctrl+K` / `Ctrl+Shift+F` / `Ctrl+Shift+I` |
| Block source / document source | `F2` / `Ctrl+/` |
| Sidebar / outline / files | `Ctrl+\` / `Ctrl+Shift+1` / `Ctrl+Shift+2` |
| Focus / typewriter / themes | `F8` / `F9` / `Ctrl+Shift+L` |
| Zoom / zoom in / zoom out / reset zoom | Ctrl+mouse wheel / `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |

## Running from source

In the repository root, run the following commands. The launcher handles the `ELECTRON_RUN_AS_NODE` variable sometimes set by IDE terminals.

```bash
cd Timaeus
npm install
npm start
```

Run the remaining commands from the application directory.

| Command | Purpose |
| --- | --- |
| `npm test` | Check the core, note links, document model, file persistence, platform adapters, window closing, document switches, image selections, recovery, and packaging. |
| `npm run bench:replace` | Compare ordinary word replacements and structural changes. Check the resulting text, undo, and redo. |
| `npm run bench:edit` | Measure edits in 5 MiB and 20 MiB documents in Electron. The default zoom is 62.5%. Set `TIMAEUS_BENCH_ZOOM=100` for 100%. |
| `npm run bench` | Generate 1, 5, 10, and 20 MB documents. Measure tokenization, round-trip serialization, and editing one block. |
| `npm run smoke:markup` | Check the writing guides, HTML, images, relative paths, and HTML/PDF export in a hidden Electron window with a temporary profile. |
| `npm run smoke` | Run end-to-end Electron tests and capture screenshots under `test/shots/`. Set `TIMAEUS_SMOKE_SHOTS` to a separate directory to preserve earlier screenshots. |
| `npm run pack` | Build the Windows portable directory at `release/Timaeus-win32-x64/`. Use `npm run pack -- --out release/trial` for a separate build. |
| `node test/verify-bundle.js HEAD release/trial/Timaeus-win32-x64` | Compare the packaged sources with a Git commit and fingerprint the whole directory. Append the extracted application directory and ZIP path to compare both trees and record the ZIP digest. |
| `node test/verify-packaged.js --exe release/trial/Timaeus-win32-x64/Timaeus.exe` | Test the executable with a temporary profile and document copies. Set `TIMAEUS_PACK_SHOT` for a separate screenshot destination. |

## Maintaining editing and rendering

See the [Markdown editor design principles in Chinese](优秀%20Markdown%20编辑器的设计原则.md). Before changing syntax behavior, identify the layer that owns the source and the caret. A list item in a quote follows list rules. A quoted paragraph inside a list item follows quoting rules first. Code, tables, and math retain their own input behavior.

Script names without a directory are relative to `js/`.

| Area | Entry points and invariants |
| --- | --- |
| Quotes, lists, and footnote bodies | `render.js` and `editor-format.js` use `containers.js` for prefixes and text ranges. A standalone `>` can separate paragraphs. A marker with a trailing space, `> `, can hold the caret. |
| Inline styles | `formats` and `byTag` in `inline.js` define default delimiters and tags. `format-inline.js`, `editor-markers.js`, and `serializer.js` handle commands, visible markers, and serialization. Preserve non-default spellings already present. |
| Structural changes | `editor-structure.js` plans splits and joins. `transact` in `editor-transaction.js` shares `writeEditPlan` with draft commits. Recheck block, selection, and version before writing. End the session only after success. If positioning fails, restore the display without a second commit. |
| Keys and input methods | `commands.js` defines names and shortcuts shared by menus, toolbar, and help. `editor-events.js` tracks composition and pointer events. `editor-keys.js` sends key events and cancellable `beforeinput` events to the same command. Confirmed candidates and direct typing use `editor-range.js`. `editor-context.js` tracks selection and container state. `editor-quote.js` handles quote prefixes and separators. |
| Replacing a selection | `editor-range.js` orders the two source positions while tracking direction separately. Only endpoints require a view mapping. Check paragraphs, inline semantics, and positions before passing a candidate to `transact`. Across blocks, handle fully selected blocks too. Share inline rules with `format-inline.js` and list prefixes with `source-format.js`. |
| Object boundaries | `containers.textMap` records half-open source ranges `[from, to)` for text and objects. `sourceRange` distinguishes untouched, fully covered, and partly selected objects in order. Treat task state and text independently. Tables preserve original lines, alignment markers, and empty cells. Bookmarks at checkboxes or table edges retain object type, ordinal, and side. |
| Delimiters and source input | `editor-delimiters.js` handles movement and rewrites inside markers. `editor-input.js` handles input and local parsing. `editor-html.js` handles HTML and comments. |
| Caret and selection | `edit-content.js` translates DOM and visible character positions. Enter images and math only from their edges. `editor-caret.js` moves the caret. `editor-selection.js` stores cross-block ranges, draws mounted portions, and handles whole blocks and image replacement. `editor-events.js` uses Chromium's `EditContext` for pending composition over a cross-block selection. |
| View changes and undo | `editor-positions.js` translates both endpoints between live and source views. `containers.textMap` tracks source spans for text and cells. `inlinePositions` distinguishes the inside and outside of markup. Build mappings only for endpoint blocks during conversion. History positions retain no DOM nodes. |
| Copy and paste | `editor-clipboard.js` produces text, HTML, and Markdown for copy and cut. `editor-paste.js` handles sanitizing, pasting into containers, and saving images. Serialize partial endpoint blocks and use the original source for complete blocks. |
| Syntax and special objects | `block-syntax.js` handles headings, fences, source line endings, and join checks. `editor-source.js` handles raw blocks and link definitions. `editor-footnotes.js` handles markers. `editor-widgets.js` handles tables, code, and math. |
| Source view | `source-pane.js` records replacements and selection endpoints by CodeMirror input group. Draft backup and commit share range calculations. Commit pending operations before handing undo and redo to the model. Update only corresponding lines when source fragments agree. |
| Drafts and history | `editVersion()` in `editor-transaction.js` identifies document, block, session, and draft. Check `isCurrentEdit()` before applying delayed work. `editor-history.js` stores logical selections and caret positions. Plain text records replaced ranges relative to the initial draft. Common rich edits with unchanged structure share nodes and attributes. Math stores source for rendering. Raw HTML and some complex structures use snapshots. |
| Windows and tools | `electron/window-frame.js` and `app-window-bar.js` integrate the window. `app-menus.js`, `app-toolbar.js`, and `app-panels.js` manage menus, command state, and focus. `app-settings.js` provides themes and preferences. `css/themes.css` defines the page styles. |
| Reading footnotes | `app-tips.js` controls timing and placement. `app-notes.js` reads definitions from source and typesets a read-only view. Very long notes appear in sections. Oversized content offers a route to the original. |
| Outline | `outline.js` tracks block identity, visible rows, folding, and focus. `app-chrome.js` switches sidebars, filters, and jumps. |
| Commit and save | `app-document.js` refreshes content, restores view positions, and notifies windows after the model accepts an edit. `app-save.js` owns each window's save queue, snapshots, autosave, and dirty state. `app-recovery.js` handles recovery copies separately. |
| Export and print | `app-export.js` gives `renderDocument` a fixed snapshot and supplies footnote returns and diagrams. `math-sheet.js` embeds local fonts as needed. `electron/export.js` checks resources and destinations, then uses the per-target write queue in `electron/document-store.js` to verify and publish. |
| Read-only queries | `document-view.js` exposes common query operations to search and editing. Each source line index has its own read-only view cache. After switching files, queries target the new document. Older blocks remain readable only. |
| Large document indexes | `height-map.js` provides block identity and paged prefix sums. Line counts and viewport heights share paging logic. Insertions and deletions rebuild affected pages and the directory. Rollback restores adjacent separators too. |

Use the appropriate cross-module interface such as `MF.blockSyntax`, `MF.editContent`, or `MF.inline`. When changing entry scripts, check `index.html`, Node loading paths, and `test/test-pack.js`. For keyboard changes, check source, undo, redo, and the next input position in `test/paragraph-keys.js`. The development and packaged apps share these cases.

### Running focused desktop tests

In PowerShell, set one switch for a focused run. Clear it before the full suite. For example, the toolbar checks run as follows.

```powershell
$env:TIMAEUS_SMOKE_TOOLBAR = '1'
try {
    npm.cmd run smoke
} finally {
    Remove-Item Env:TIMAEUS_SMOKE_TOOLBAR
}
```

| Environment variable set to `1` | Checks |
| --- | --- |
| `TIMAEUS_SMOKE_TOOLBAR` | Toolbar and menu focus, formatting, and continued typing. |
| `TIMAEUS_SMOKE_TABLE` | `test/table-overlay.js` samples the same cell frame by frame while clicking, collapsing, and leaving the table. It checks composition, confirmation, and undo after a column deletion attempt. |
| `TIMAEUS_SMOKE_COMPOSITION` | Input behavior once composition has started. Check the first keystroke with a real input method separately. |
| `TIMAEUS_SMOKE_INK` | Text, themes, and export in `test/reading-ink.js`. The standalone app uses these checks too. |
| `TIMAEUS_SMOKE_TIPS` | Short and long footnotes and the trip to the definition and back. |
| `TIMAEUS_SMOKE_FRAME` | Window menus. |
| `TIMAEUS_SMOKE_PANELS` | Preferences search and panel focus. |
| `TIMAEUS_SMOKE_READING` | `test/reading.js` covers short notes, the file tree, paging through a book, switching light and dark themes, long footnotes in narrow windows, continued writing, and undo. |
| `TIMAEUS_SMOKE_INTEROP` | `test/resource-paths.js` and `test/export.js` check continued work during Save As and export, moving a web page, missing pictures, and invalid diagrams in temporary folders. |
| `TIMAEUS_SMOKE_RANGE` | `test/selection-flow.js` checks multi-paragraph dragging, replacement, undo, source, focus, direction, the next “中”, and reopening a saved test file. |
| `TIMAEUS_SMOKE_CROSS` | `test/cross-range.js` covers dragging across chapters, Shift-click across screens, offscreen endpoints, composition cancellation, view changes, refused writes, and continued typing. An optional `TIMAEUS_SMOKE_BOOK` runs byte comparisons across the middle third of a long copy after saving and reopening. |
| `TIMAEUS_SMOKE_OBJECTS` | `test/object-range.js` compares source, direction, typing, history, and source-view coordinates around checkboxes, table edges, cells, and footnotes. |
| `TIMAEUS_SMOKE_INLINE` | `test/inline-range.js` checks continued writing and replay at the edges of bold, links, notes, code, math, and nested delimiters. It checks link spelling after offscreen edits, reopening, and copying. |
| `TIMAEUS_SMOKE_SOURCE` | `test/source-history.js` and `test/mode-positions.js` exercise source view and outline navigation. Set `TIMAEUS_SMOKE_BOOK` to a local UTF-8 book to insert a quote in a temporary copy and check composition, save, backward selection, further typing, reopening, and paging. |
| `TIMAEUS_SMOKE_UIA` | On a visible Windows desktop, match the current process's window and temporary document title. Use UI Automation to find “轻舟”, move to the second match, replace it, and undo. This covers exposed names, positions, and actions. A real screen reader needs a separate check. |

**First-keystroke verification.** Open a new temporary document containing “一叶轻舟过江南。”. In reading view, drag left to select “轻舟”. Immediately use Microsoft Pinyin to type `zhong` and confirm “中”. Expect “一叶中过江南。”. Undo should restore the right-to-left selection. Repeat from the original, this time pressing `Ctrl+/` after selecting. Check the first letter during composition, then confirm, save, and reopen. Try confirmation before practicing cancellation, since the second attempt may behave differently.

In a new window, open a test file with `> - 江心的**轻舟**靠岸。`. On the first click, place the caret between “轻” and “舟”. Type `zhong` with Microsoft Pinyin, choose “中”, and add “文”. The saved source should be `> - 江心的**轻中文舟**靠岸。`. Check for missing initial letters or stray spaces. Replace the bold span with `[轻舟](./江.md "记")` and click the right half of “舟”. Both new characters should remain inside the brackets. The URL and title should retain their spelling.

**Accessibility.** The Windows build enables [Chromium's native UI Automation provider](https://chromium.googlesource.com/chromium/src/+/main/docs/accessibility/browser/uiautomation.md) with the current Electron runtime. Accessibility can still activate on demand. To investigate issues with older assistive tools, quit the app, compare with `Timaeus.exe --disable-features=UiaProvider`, then restart normally. Recheck accessibility and input methods after upgrading Electron before deciding whether the launch option is still needed.

**Large documents.** Run `npm run check:middle` to compare the complete text and indexes, then `npm run check:reachability` for viewport positioning. `npm run bench:edit` measures model work, viewport updates, two frames, and full serialization at different positions. Set `TIMAEUS_BENCH_ZOOM=100` to compare at normal zoom. The default lookup walks read-only blocks in order to exercise the cache. Set `TIMAEUS_BENCH_LOOKUP=source` to locate the same paragraph by source line. Keep the same `lookup` value, `walk` or `source`, across comparable runs.

## License

MIT
