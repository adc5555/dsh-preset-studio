/**
 * 宿主半边的端到端自检（不打网络、不碰真实 profile）。
 *
 * 用假 ctx / 假 agentPresets 把端点跑一遍：新建 → 行开关/增删/排序 → 改人设
 * → 删除，断言补丁形状、`!!js` 行逐字节保留、删光后文件恢复原样。
 *
 * 跑法：node host-test.mjs
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { apply } from './index.js';

const TEMPLATE = [
  '- id: persona',
  "  name: '@deepseek-ai/dsh-persona'",
  '  config:',
  '    prefix: 旧人设',
  '- id: tool-bash',
  "  name: '@deepseek-ai/dsh-tool-bash'",
  "  disabled: !!js process.platform === 'win32'",
  '- id: tool-web',
  "  name: '@deepseek-ai/dsh-tool-web'",
  '',
].join('\n');

const profile = mkdtempSync(join(tmpdir(), 'preset-studio-'));
const patch = join(profile, 'cordis.patch.yml');
const ORIGINAL = '- id: im-qqbot\n  config:\n    preset: standard\n';
writeFileSync(patch, ORIGINAL);

const routes = new Map();
const presets = {
  async list() {
    return [
      { id: 'standard', name: 'standard' },
      { id: 'minimal', name: 'minimal' },
    ];
  },
  async readDocument() {
    return { content: TEMPLATE };
  },
};

const hostCtx = {
  get: (name) => (name === 'agentPresets' ? presets : undefined),
  effect: (fn) => {
    fn();
    return () => {};
  },
  webServer: {
    register: (route) => {
      routes.set(route.path, route.handler);
      return () => {};
    },
  },
};

apply({
  profileContext: { dir: profile },
  get: (name) => (name === 'connection' ? { requestRejection: () => undefined } : undefined),
  inject: (deps, callback) => callback(hostCtx),
});

function call(path, { method = 'GET', body } = {}) {
  const handler = routes.get(path);
  assert.ok(handler, `route not registered: ${path}`);
  const req = new EventEmitter();
  req.method = method;
  req.headers = { host: '127.0.0.1:26208', origin: 'http://127.0.0.1:26208' };
  const res = {
    statusCode: 0,
    writeHead(status) {
      this.statusCode = status;
      return this;
    },
    end(text) {
      this.body = text;
    },
  };
  const done = handler(req, res);
  if (body !== undefined) {
    queueMicrotask(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  }
  return Promise.resolve(done).then(() => new Promise((ok) => setTimeout(() => ok(res), 10)));
}

const state0 = JSON.parse((await call('/dsh-preset-studio/state')).body);
assert.equal(state0.ok, true);
assert.deepEqual(state0.created, []);
assert.ok(state0.pluginNames.includes('@deepseek-ai/dsh-tool-web'), '候选插件名来自模板');

// 1. 新建：整份模板被复制，条件行原样保留
const created = await call('/dsh-preset-studio/create', {
  method: 'POST',
  body: { id: 'chat', name: '闲聊', template: 'standard' },
});
assert.equal(created.statusCode, 200, created.body);
let text = readFileSync(patch, 'utf8');
assert.ok(text.startsWith(ORIGINAL.trimEnd()), '既有条目必须原样保留');
assert.ok(text.includes("  disabled: !!js process.platform === 'win32'"), '!!js 行必须逐字节保留');
assert.ok(text.includes('prefix: 旧人设'));

// 2. 行操作 + 改人设
const edited = await call('/dsh-preset-studio/edit', {
  method: 'POST',
  body: {
    presetId: 'chat',
    name: '闲聊 2',
    ops: [
      { op: 'toggle', index: 2, disabled: true },
      { op: 'add', name: '@deepseek-ai/dsh-tool-schedule' },
      { op: 'move', index: 2, dir: -1 },
    ],
    persona: { prefix: '你是耐心的助教。\n第二行。' },
  },
});
assert.equal(edited.statusCode, 200, edited.body);
text = readFileSync(patch, 'utf8');
assert.ok(text.includes('name: "闲聊 2"'));
assert.ok(text.includes("  disabled: !!js process.platform === 'win32'"), '编辑后条件行仍要原样');
assert.ok(text.includes('        disabled: true'), '普通行被禁用');
assert.ok(text.includes('dsh-tool-schedule'), '新行已加入');
assert.ok(text.includes('     你是耐心的助教。'), '人设按块标量写入');

// 3. 行操作越界被拒，文件不动
const before = readFileSync(patch, 'utf8');
const rejected = await call('/dsh-preset-studio/edit', {
  method: 'POST',
  body: { presetId: 'chat', ops: [{ op: 'toggle', index: 99, disabled: true }] },
});
assert.equal(rejected.statusCode, 400, rejected.body);
assert.equal(readFileSync(patch, 'utf8'), before);
const badName = await call('/dsh-preset-studio/edit', {
  method: 'POST',
  body: { presetId: 'chat', ops: [{ op: 'add', name: 'not a name' }] },
});
assert.equal(badName.statusCode, 400, badName.body);

// 4. 删光所有行 → plugins: []
await call('/dsh-preset-studio/edit', {
  method: 'POST',
  body: { presetId: 'chat', ops: [0, 1, 2, 3].map(() => ({ op: 'remove', index: 0 })) },
});
assert.ok(readFileSync(patch, 'utf8').includes('        plugins: []'));

// 5. 删除预设 → 补丁恢复原样
const deleted = await call('/dsh-preset-studio/delete', { method: 'POST', body: { id: 'chat' } });
assert.equal(deleted.statusCode, 200, deleted.body);
assert.equal(readFileSync(patch, 'utf8').trimEnd(), ORIGINAL.trimEnd());

rmSync(profile, { recursive: true, force: true });
console.log('host-test: ok');
