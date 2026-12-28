# Timaeus v5.0.0

简体中文 · [English](README.en.md)　|　[下载 Windows x64 版](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.0) · [更新说明](CHANGELOG.md) · [使用指南](Timaeus/README.md)

[Timaeus](Timaeus/)（原 MarkFlow）是 Windows 上的本地 Markdown 阅读器和编辑器。打开短文就能读，读长书时可以从脚注、大纲或查找结果回到原句。需要改稿时，在正文中直接编辑，或用 `Ctrl+/` 切换到连续源码。

![在 Timaeus 中阅读《灯下校船期》，左侧为大纲，正文含脚注、批注、任务和表格](规划/界面二/实拍/raw-w6-home.jpg)

## Timaeus 一览

- **本地阅读**　自带 14 种主题、KaTeX 和 Mermaid。正文与长大纲只渲染视口附近的内容。停在注号上可就地读脚注，按住 `Ctrl` 单击可去原文修改，`Alt+←` 返回原句。
- **[本地笔记关联](Timaeus/笔记关联.md)**　在「偏好设置 → 笔记关联」选择已有文件夹。单击页边的篇名或小节就能读原文，按 `Esc` 回到这一句。单击正文里的链接仍可直接修改 Markdown。建库不改文稿，普通词语不会自动产生关联。
- **原位核对源码**　单击文末的 `[1]` 可直接改 `[^1]:`。按 `F2` 展开当前区块的完整源码，改完再按一次，周围的文章保持排版。
- **随手改稿**　单击正文就能写。光标进入格式时可直接改标记，表格工具栏浮在上方。工具栏随窗口宽度收纳，选中文字也能就地改格式。
- **核对原稿**　查找隐藏的链接地址时，正文会标出相应的对象，查找栏下方显示待替换的原稿片段。等待读取粘贴内容时换了选区，迟到的内容不会覆盖新选择。
- **写作辅助**　多窗口、大纲与文件树、专注和打字机模式、截图粘贴、批量替换预览，以及随主题导出 HTML 和 PDF。

## v5.0.0 的变化

- **把笔记库一起搬走。** 新建笔记链接时，若两篇都在当前库内，就从本篇所在目录写相对地址。库外目标使用绝对文件地址。阅读、建库、普通保存都保留已有链接的原写法。
- **读完再接着写。** 旁注预览能定位到选定的同名小节。改稿时，跨段选区、输入法组字、撤销和重做会保留更多有关原文与光标位置的信息。
- **分清哪一笔已经保存。** 写入时可以继续输入。底栏区分原件保存和崩溃恢复，遇到外部修改可先比较两份原稿。崩溃恢复默认关闭，开启后停笔约 5 秒或连写约 10 秒会尝试备份，以先到者为准。每份正文上限 8 MiB，目录共 64 MiB。重要修改请按 `Ctrl+S` 保存。

## 下载

前往 [Timaeus v5.0.0](https://github.com/Lento-x/Timaeus/releases/tag/v5.0.0) 下载 Windows x64 便携版压缩包和同名 `.sha256` 校验文件。升级前请保存文稿并退出旧版。完整解压到独立目录，运行其中的 `Timaeus.exe`，请保留相邻文件和子目录。无需安装 Node.js。

想先试读，可以把程序旁的 `示例笔记库` 复制到自己的文稿目录。在偏好设置中启用笔记关联，选择复制后的文件夹，再打开 `40_旁注/等一场雨.md`。试着单击「嘱咐」旁的篇名，读完后回到页末点一下脚注编号。

主题已随应用内置。若旧主题名称未被识别，应用会使用浅色主题，可按 `Ctrl+Shift+L` 重新选择。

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
| `Timaeus/assets/`、`Timaeus/css/` | 应用图标、界面样式与内置主题 |
| `Timaeus/test/` | 核心测试、冒烟测试、大文件基准与自动化截图（`shots/`） |
| `Timaeus/samples/` | 演示文档 |

依赖目录 `node_modules/` 与打包产物 `release/` 不入库，见根目录 [.gitignore](.gitignore)。

## 许可

MIT
