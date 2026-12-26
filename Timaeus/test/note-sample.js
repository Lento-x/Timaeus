'use strict';

// The two 赠予 files are intentionally distinct. No private metadata or Wiki
// syntax is needed to build the two-document, three-occurrence example.
function sample(gap = 0) {
  return {
    '00_收集/读书卡.md': '第一遍读，先记下[赠予的定义][gift]。\r\n\r\n重读时，再核对[赠予的条件][gift]。\r\n\r\n[gift]: ../10_概念/赠予.md "概念笔记"',
    '10_概念/赠予.md': '# 赠予\n\n## 原文\n\n### 核心论点\n\n第一处。\n\n' +
      '江边的长段落。\n\n'.repeat(gap) + '## 辨析\n\n### 核心论点\n\n第二处，讨论赠予与交换。\n\n[核对原典](./原典%20摘录.md)',
    '10_概念/原典 摘录.md': '赠予是原文中的一个词，并没有指向另一篇笔记。',
    '20_写作/论文/初稿.md': '这里的 [don](../../10_概念/赠予.md#核心论点-1) 不能直接理解为交换。\n\n关于用词，另见[译名讨论](../../30_译名/赠予.md)。',
    '30_译名/赠予.md': '翻译用词，不是概念笔记。'
  };
}
module.exports = sample;
