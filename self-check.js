/**
 * 纯函数自检：补丁区块的缩进契约 + 行模型的粘性。
 * 跑法：node self-check.js
 */
import assert from 'node:assert/strict';
import { MARK_END, MARK_START, indentBlock, mergeBlock, renderBlock, stripBlock } from './block.js';
import {
  isPluginName,
  isRowId,
  readPersona,
  renderPersonaRow,
  renderPluginRow,
  rowMeta,
  rowsToYaml,
  setPersona,
  splitRows,
  toggleRow,
} from './model.js';

// ── 区块渲染 ─────────────────────────────────────────────
const sample = {
  id: 'chat',
  name: '闲聊 "引号"',
  description: '',
  order: 100,
  pluginsYaml: '- id: persona\n  name: \'@deepseek-ai/dsh-persona\'\n  config:\n    prefix: |-\n      line one\n      line two\n',
};

assert.equal(renderBlock([]), '');

const block = renderBlock([sample]);
const lines = block.split('\n');
assert.equal(lines[0], MARK_START);
assert.equal(lines[1], '- insert:');
assert.equal(lines[2], '    - id: preset-studio-chat');
assert.equal(lines[3], "      name: '@deepseek-ai/dsh-agent-preset'");
assert.equal(lines[5], '        id: chat');
assert.equal(lines[6], '        name: "闲聊 \\"引号\\""');
assert.ok(!lines.some((line) => line.startsWith('description:')), '空描述不写进 YAML');
assert.equal(lines[7], '        order: 100');
assert.equal(lines[8], '        plugins:');
assert.equal(lines[9], "          - id: persona");
assert.equal(lines[13], '                line one');

const fromEmpty = mergeBlock('[]\n', [sample]);
assert.ok(fromEmpty.includes('- insert:') && !fromEmpty.includes('[]'));

const existing = '- id: im-qqbot\n  config:\n    preset: "standard"\n';
const merged = mergeBlock(existing, [sample]);
assert.ok(merged.startsWith(existing.trimEnd()), '既有条目必须原样保留');
assert.equal(mergeBlock(merged, [sample]), merged, '重复合并不得叠加区块');
const cleared = mergeBlock(merged, []);
assert.ok(!cleared.includes(MARK_START));
assert.equal(cleared.trimEnd(), existing.trimEnd());
assert.equal(indentBlock('a\n\nb\n', 2), '  a\n\n  b');

const blank = renderBlock([{ id: 'blank', name: '空白', order: 100, pluginsYaml: '' }]);
assert.ok(blank.includes('        plugins: []'), '空模板落成合法的空清单');

// ── 行模型：切分/拼回要逐字节保留 !!js 与块标量 ──────────
const templateYaml = [
  '- id: tool-bash',
  "  name: '@deepseek-ai/dsh-tool-bash'",
  "  disabled: !!js process.platform === 'win32'",
  '- id: tool-pwsh',
  "  name: '@deepseek-ai/dsh-tool-pwsh'",
  "  disabled: !!js process.platform !== 'win32'",
  '  config:',
  '    timeoutMs: 300000',
  '    description: |-',
  '      line a',
  '      line b',
  '',
].join('\n');

const rows = splitRows(templateYaml);
assert.equal(rows.length, 2);
assert.equal(rowsToYaml(rows), templateYaml);
assert.deepEqual(splitRows(''), []);
assert.deepEqual(splitRows('   \n'), []);

const bash = rowMeta(rows[0]);
assert.equal(bash.id, 'tool-bash');
assert.equal(bash.name, '@deepseek-ai/dsh-tool-bash');
assert.equal(bash.conditional, true, '!!js 行必须被识别为条件行');
assert.equal(bash.disabled, null);
const pwsh = rowMeta(rows[1]);
assert.equal(pwsh.conditional, true);
assert.equal(pwsh.name, '@deepseek-ai/dsh-tool-pwsh');

// 条件行不许被开关改动（原文一个字节都不变）
assert.equal(toggleRow(rows[0], true), rows[0]);

// 普通行：加 disabled / 改 disabled
const plain = "- id: tool-web\n  name: '@deepseek-ai/dsh-tool-web'\n";
assert.equal(toggleRow(plain, true), `${plain.trimEnd()}\n  disabled: true\n`);
assert.equal(toggleRow(toggleRow(plain, true), false), `${plain.trimEnd()}\n  disabled: false\n`);

// ── 人设读写 ─────────────────────────────────────────────
const standardPersona = [
  '- id: persona',
  "  name: '@deepseek-ai/dsh-persona'",
  '  config:',
  '    prefix: You are a coding agent powered by the {{model}} model.',
  '',
].join('\n');
const read = readPersona([standardPersona]);
assert.equal(read.prefix, 'You are a coding agent powered by the {{model}} model.');

const minimalPersona = [
  '- id: persona',
  "  name: '@deepseek-ai/dsh-persona'",
  '  config:',
  '    prefix: You are a helpful software engineer assistant.',
  '    complete: true',
  '    includeRuntimeContext: false',
  '',
].join('\n');
const readMinimal = readPersona([minimalPersona]);
assert.equal(readMinimal.complete, true);
assert.equal(readMinimal.includeRuntimeContext, false);

const blockPersona = [
  '- id: persona',
  "  name: '@deepseek-ai/dsh-persona'",
  '  config:',
  '    prefix: |-',
  '      第一行',
  '',
  '      第三行',
  '',
].join('\n');
assert.equal(readPersona([blockPersona]).prefix, '第一行\n\n第三行');

// 渲染：多行文本进块标量，空行保持空
const rendered = renderPersonaRow({ prefix: '第一行\n\n第三行' });
assert.ok(rendered.includes('    prefix: |-'));
assert.ok(rendered.includes('      第一行'));
const reread = readPersona([rendered]);
assert.equal(reread.prefix, '第一行\n\n第三行');

// 写人设：没有就插到最前，有的就原地替换并保留其余开关
const withPersona = setPersona([...splitRows(templateYaml)], { prefix: '新的人设' });
assert.equal(rowMeta(withPersona[0]).name, '@deepseek-ai/dsh-persona');
assert.equal(readPersona(withPersona).prefix, '新的人设');

const replaced = setPersona([minimalPersona], { prefix: '改了', complete: true, includeRuntimeContext: false });
assert.equal(replaced.length, 1);
assert.equal(readPersona(replaced).complete, true, '重写人设不应丢掉 complete');

// 新行渲染与形状校验
assert.equal(renderPluginRow({ name: '@deepseek-ai/dsh-tool-web', id: 'tool-web' }), "- id: tool-web\n  name: '@deepseek-ai/dsh-tool-web'\n");
assert.ok(isPluginName('@deepseek-ai/dsh-tool-web'));
assert.ok(!isPluginName('not a name'));
assert.ok(isRowId('tool-web'));
assert.ok(!isRowId('Tool Web'));

console.log('self-check: ok');
