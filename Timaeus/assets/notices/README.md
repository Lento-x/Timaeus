# 随附组件说明

本目录补充原发行包中的声明。可独立打开这些文件。日常读写和交稿无需访问下列上游仓库。

| 组件 | 本地文件 | 对应来源 |
| --- | --- | --- |
| character-entities 2.0.2 | [字符表及 MIT 声明](../../js/character-entities.js) | 来自锁文件指定的同版字符表。给名称补上开头的 `&` 和末尾的 `;`，供正文与索引共同读取。 |
| Mermaid 10.9.8 | [MIT](mermaid.txt) | [mermaid-js/mermaid](https://github.com/mermaid-js/mermaid/blob/49c1a1c7d1faa995b07cc7224543bd0d9a7a9e70/LICENSE) |
| Mermaid 内嵌的 DOMPurify 3.4.2 | [许可正文](dompurify.txt) | [cure53/DOMPurify](https://github.com/cure53/DOMPurify/blob/6f67fd396a7b8c64294343999fe607ca1f5299c0/LICENSE) |
| Mermaid 内嵌的 js-yaml 4.1.0 | [MIT](js-yaml.txt) | [nodeca/js-yaml](https://github.com/nodeca/js-yaml/blob/2cef47bebf60da141b78b085f3dea3b5733dcc12/LICENSE) |
| micromark 3.2.0 和同仓的 micromark-core-commonmark、micromark-factory-*、micromark-util-* | [MIT](micromark.txt) | [micromark/micromark](https://github.com/micromark/micromark/blob/94b7679646bc0221899bba034f52f4abb3700f81/license) |
| KaTeX 0.16.47 及随附字体 | [软件许可和 12 组保留字族名](katex.css) | 软件的原件在应用目录 `node_modules/katex/LICENSE`。字体声明取自同版字形，附 [SIL OFL 1.1 正文](https://openfontlicense.org/open-font-license-official-text/) |

Windows 原生模块 `@koromix/koffi-win32-x64` 3.5.0 配套 Koffi 3.5.0 使用，主包许可在应用目录 `node_modules/koffi/LICENSE.txt`。各组件在原有文件内的署名一并保留。Electron 的许可与 Chromium 组件说明在程序所在目录。此表只列补充说明涉及的组件。
