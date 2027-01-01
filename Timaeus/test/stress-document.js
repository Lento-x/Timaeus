'use strict';

// The unit is ASCII, so every complete repetition has the same byte and character length.
const BT = String.fromCharCode(96), F = BT + BT + BT;
const unit = ['## Section heading', '', 'A paragraph of **prose** with a [link](https://e.com), some ' + BT + 'inline code' + BT + ' and a trailing clause that keeps the line a plausible length.', '',
  '- first bullet item', '- second bullet item', '  - a nested item', '', F + 'js', 'const total = items.reduce((n, x) => n + x.value, 0);', F, '',
  '| column a | column b |', '|---|---|', '| value | value |', '', '> A quoted note spanning one line.', ''].join('\n');

module.exports = function stressDocument(mebibytes) {
  return unit.repeat(Math.ceil(mebibytes * 1024 * 1024 / unit.length));
};
