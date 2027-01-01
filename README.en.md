# Timaeus v5.1.0

[简体中文](README.md) · English　|　[Download for Windows x64](https://github.com/Lento-x/Timaeus/releases/tag/v5.1.0) · [Release notes](CHANGELOG.md#english) · [User guide](Timaeus/README.en.md)

[Timaeus](Timaeus/README.en.md), formerly MarkFlow, is a local Markdown reader and editor for Windows. Open a note and start reading. In a long manuscript, follow a footnote, explore the outline, or search for a phrase, then return to the sentence you left. Click the text to edit it in place or press `Ctrl+/` to see the full Markdown source.

![Timaeus showing a Chinese manuscript with the outline at left, footnotes, comments, tasks, and a table](规划/界面二/实拍/raw-w6-home.jpg)

## Reading and writing

- **Read offline.** Timaeus includes 14 themes, KaTeX, and Mermaid. It renders the parts of the manuscript and outline near the viewport. Hover over a footnote to read it, hold `Ctrl` and click to edit its definition, then press `Alt+Left` to return.
- **Connect existing notes.** Choose a folder under Preferences → Note linking (偏好设置 → 笔记关联). Click a title or section in the margin to preview the linked passage. Press `Esc` to return. Click the link in the text to edit its Markdown. Indexing leaves the files untouched. Ordinary words never become links automatically.
- **Check the exact source.** Click a footnote number at the end of the document to edit `[^1]:`. Press `F2` to work on the source of one block while the surrounding text stays typeset. Press it again to return.
- **Edit in place.** Move the caret into formatted text to edit its delimiters. Select text for quick formatting. The table toolbar floats above the table, and the main toolbar adapts to the available width.
- **Check a replacement.** Searching for a hidden URL highlights the link and shows the matching source. If you change your selection while a paste is pending, the delayed paste leaves the new selection alone.
- **Work across documents.** Use multiple windows, a file tree, focus and typewriter modes, screenshot paste, a preview of bulk replacements, and HTML or PDF export with the current theme.

## What changed in v5.1.0

- **Navigate a long manuscript.** Follow `[Back to Rain](#rain)` to `<a id="rain"></a>`. A small bookmark shows the target. Hold `Ctrl` and click to jump, then press `Alt+Left` to return. Search and links can reveal passages inside collapsed sections.
- **Edit the text in context.** Use ruby annotations, revisions, captions, definition lists and collapsible notes. Click a comment marker to edit its full source. Unsupported tags and attributes remain visible in muted text. Scripts and custom styles stay inactive.
- **Look up syntax.** Press `F1` to search the Markdown and HTML guides and copy examples. Use `F2` to edit the source of one block.

## Images and SVG

- **Read SVG illustrations in place.** Point to a file with `![Ferry](images/ferry.svg)`, or use a complete address beginning with `data:image/svg+xml;base64,` in an inline image or a reference definition.
- **Edit the full source.** Click an image and press `F2`, or hold `Alt` and click it. For a reference image, expand its definition and choose **编辑完整源码**. The ellipsis in a long address appears only on screen.
- **Drop or paste an SVG file.** In a saved manuscript, Timaeus copies the original file to the adjacent `.assets/` folder and inserts a relative path. To use a file where it is, type its path directly.

## Notes, writing and saving

- **Move a library together.** New links between notes in the same library use paths relative to the current file. Links outside the library use absolute file URLs. Reading, indexing, and ordinary saves preserve existing link spelling.
- **Pick up where you left off.** Margin previews can open the intended occurrence of a repeated heading. Selections across paragraphs, input method composition, undo, and redo now keep closer track of the original text and caret.
- **See what reached disk.** Keep typing while a save is in progress. The status bar distinguishes saves from recovery copies. Compare your draft with a file changed by another program. Crash recovery is off by default. When enabled, it attempts a backup after about 5 seconds of inactivity or 10 seconds of continuous writing, whichever comes first. The limits are 8 MiB of text per draft and 64 MiB for the recovery folder. Press `Ctrl+S` to save important changes.

## Download and upgrade

Download the Windows x64 ZIP and its matching `.sha256` file from [Timaeus v5.1.0](https://github.com/Lento-x/Timaeus/releases/tag/v5.1.0). Save open documents and quit the previous version. Extract the entire archive to a new folder and run `Timaeus.exe`. Keep the adjacent files and subfolders together. You do not need Node.js to run the portable app.

The interface and sample notes are in Chinese. To try note linking, copy `示例笔记库` from beside the executable into your documents folder. Enable note linking in Preferences, choose the copy, and open `40_旁注/等一场雨.md`. Click the title in the margin next to “嘱咐” to read the linked passage. Then click the footnote number at the end of the page to inspect its Markdown.

Themes are bundled. If an old theme name is unavailable, Timaeus uses a light theme. Press `Ctrl+Shift+L` to choose another.

## Run from source

```bash
cd Timaeus
npm install     # Install Electron, KaTeX, Mermaid, and other dependencies
npm start       # Launch the desktop app
npm test        # Check the core, document model, files, recovery, windows, and packaging
npm run bench   # Generate and measure 1, 5, 10, and 20 MB documents
npm run smoke   # Run end-to-end checks in Electron and capture screenshots
npm run smoke:markup  # Test writing guides, markup and export in a hidden window
npm run pack    # Build the Windows portable app in release/Timaeus-win32-x64/
```

## Repository layout

| Path | Contents |
| --- | --- |
| [`Timaeus/`](Timaeus/README.en.md) | Application source, [user guide and shortcuts](Timaeus/README.en.md) |
| `Timaeus/js/` | Markdown lexer, editor, viewport rendering, and serialization |
| `Timaeus/electron/` | Main process, IPC handlers, and preload scripts |
| `Timaeus/assets/` and `Timaeus/css/` | Icons, application styles, and themes |
| `Timaeus/test/` | Core and desktop tests, benchmarks, and screenshots in `shots/` |
| `Timaeus/samples/` | Sample documents |

Dependencies in `node_modules/` and build outputs in `release/` are excluded from Git by the root [.gitignore](.gitignore).

## License

MIT
