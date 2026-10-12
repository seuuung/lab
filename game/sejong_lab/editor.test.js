'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const start = app.indexOf('  function htmlEscape(s) {');
const end = app.indexOf('  function updateCursor() {', start);
assert.ok(start > 0 && end > start);
const completionStart = app.indexOf('  const completions=');
const completionEnd = app.indexOf('  function togglePython(', completionStart);
assert.ok(completionStart > end && completionEnd > completionStart);

const source = { value: '', scrollTop: 0, scrollLeft: 0, scrollHeight: 300, clientHeight: 300 };
const highlight = { innerHTML: '', scrollTop: 0, scrollLeft: 0 };
const gutter = { textContent: '', scrollTop: 0 };
const count = { textContent: '' };
const classes = new Set(['hidden']);
const completion = { innerHTML: '', classList: { add: name => classes.add(name), remove: name => classes.delete(name) } };
const context = { source, highlight, gutter, updateCursor() {}, $: selector => selector === '#completion' ? completion : count };
vm.runInNewContext(app.slice(start, end) + '\n' + app.slice(completionStart, completionEnd) + '\nthis.editor={renderEditor,updateCompletion};', context);

source.value = Array.from({ length: 80 }, (_, i) => `출력(${i})`).join('\n');
source.scrollHeight = 2200;
source.scrollTop = 1800;
context.editor.renderEditor();
assert.equal(count.textContent, '80줄');
assert.equal(gutter.textContent.split('\n').length, 80);

source.value = '출력(1)';
source.scrollHeight = 300;
context.editor.renderEditor();
assert.equal(count.textContent, '1줄');
assert.equal(gutter.textContent, '1');
assert.equal(highlight.innerHTML.replace(/<[^>]+>/g, ''), '출력(1)');
assert.equal(source.scrollTop, 0);
assert.equal(gutter.scrollTop, 0);

source.value = '출력(1)\n';
context.editor.renderEditor();
assert.equal(count.textContent, '2줄');
assert.equal(gutter.textContent, '1\n2');
assert.ok(highlight.innerHTML.endsWith('\u200b'));

source.value = '위치 = 10\n출력(위치)\n문장 = "위치" # 위치';
context.editor.renderEditor();
assert.equal((highlight.innerHTML.match(/class="tok-variable">위치/g) || []).length, 2);
assert.match(highlight.innerHTML, /class="tok-string">&quot;위치&quot;/);
assert.match(highlight.innerHTML, /class="tok-comment"># 위치/);
source.value += '\n위';
source.selectionStart = source.selectionEnd = source.value.length;
context.editor.renderEditor();
context.editor.updateCompletion();
assert.match(completion.innerHTML, /data-completion="위치"/);
assert.equal(classes.has('hidden'), false);

source.value = '출력(위치)\n# 위치 = 10\n위';
source.selectionStart = source.selectionEnd = source.value.length;
context.editor.renderEditor();
context.editor.updateCompletion();
assert.doesNotMatch(highlight.innerHTML, /class="tok-variable">위치/);
assert.equal(classes.has('hidden'), true);

source.value = '함수 이동(거리):\n    위치 = 거리\n반복 항목 각각 [1, 2]:\n    출력(항목)';
context.editor.renderEditor();
assert.match(highlight.innerHTML, /class="tok-user-fn">이동/);
assert.match(highlight.innerHTML, /class="tok-variable">거리/);
assert.match(highlight.innerHTML, /class="tok-variable">항목/);

source.value = 'speed = 1\n"spe';
source.selectionStart = source.selectionEnd = source.value.length;
context.editor.renderEditor();
context.editor.updateCompletion();
assert.equal(classes.has('hidden'), true);
console.log('편집기 줄 번호·변수 색인·자동완성 동작 통과');
