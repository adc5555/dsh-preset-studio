import assert from 'node:assert/strict';
import { describePlugin } from './catalog.js';

// 表里有的给准确说明
assert.equal(describePlugin('@deepseek-ai/dsh-persona'), '人设：给模型的开场设定（system prompt 前缀）');
assert.ok(describePlugin('@deepseek-ai/dsh-tool-web').includes('联网'));
assert.ok(describePlugin('cordis:group').includes('分组'));

// 表里没有但形状可猜：给一个粗标签，不返回空
assert.equal(describePlugin('@deepseek-ai/dsh-tool-unknown-thing'), '工具：unknown-thing');

// 完全认不出来就空着
assert.equal(describePlugin(''), undefined);
assert.equal(describePlugin('random-module'), undefined);

console.log('catalog-check: ok');
