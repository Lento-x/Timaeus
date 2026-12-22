# Timaeus v3.6.0

[Timaeus](Timaeus/)（原 MarkFlow）是 Windows 上的本地 Markdown 阅读器和编辑器。打开短文就能读，读长书时可以从脚注、大纲或查找结果回到原句。需要改稿时，在正文中直接编辑，或用 `Ctrl+/` 切换到连续源码。

![Timaeus 浅色主题演示](Timaeus/test/shots/01-demo-light.png)

## Timaeus 一览

- **纯本地、离线、无云端**：内置 Electron 运行时、KaTeX 数学引擎与 Mermaid 图表渲染器，开箱即用。
- **长文阅读与编辑**　正文与长大纲只渲染视口附近的内容。v3.6.0 改善了改标题、编辑长段、切换文稿和批量替换的表现。可用 `Alt+←` 返回跳转前的位置。
- **实时语法转换**：行首输入 `# `、`- [ ] `、`> ` 或闭合 `**粗体**`、`$公式$`、`| 表格 |` 等定界符的瞬间即原位渲染；代码块、公式、Mermaid 图表与表格均带专用交互式编辑组件。
- **写作辅助**：多窗口同时打开多个文档、大纲 / 文件树双标签侧边栏、专注模式、打字机模式、源码模式、查找替换、主题化 HTML/PDF 导出、截图粘贴自动落盘。

## 下载

前往 [Timaeus v3.6.0](https://github.com/Lento-x/Timaeus/releases/tag/v3.6.0) 下载 Windows x64 便携版压缩包和同名 `.sha256` 校验文件。升级前请保存文稿并退出旧版。完整解压到独立目录，运行其中的 `Timaeus.exe`，请保留相邻文件和子目录。无需安装 Node.js。

## 从源码运行

```bash
cd Timaeus
npm install     # 安装依赖（Electron、KaTeX、Mermaid 等）
npm start       # 启动桌面应用
npm test        # 核心引擎、文档模型、文件保存与恢复、窗口生命周期和打包测试
npm run bench   # 生成 1/5/10/20MB 基准文档并测量性能
npm run smoke   # 真实 Electron 窗口端到端验证 + 界面截图
npm run pack    # 打包 Windows 便携版到 release/Timaeus-win32-x64/
```

## 仓库结构

| 路径 | 说明 |
|---|---|
| [`Timaeus/`](Timaeus/) | Timaeus 项目根目录，功能详情与快捷键见 [Timaeus/README.md](Timaeus/README.md) |
| `Timaeus/js/` | 核心引擎：词法分析（lexer）、编辑器（editor）、虚拟化（virtualizer）、序列化（serializer）等 |
| `Timaeus/electron/` | Electron 主进程、IPC handlers 与 preload |
| `Timaeus/assets/` | 应用图标与 Typora 风格主题 CSS |
| `Timaeus/test/` | 核心测试、冒烟测试、大文件基准与自动化截图（`shots/`） |
| `Timaeus/samples/` | 演示文档 |

依赖目录 `node_modules/` 与打包产物 `release/` 不入库，见根目录 [.gitignore](.gitignore)。

## 许可

MIT
