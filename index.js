/**
 * dsh-preset-studio —— 宿主半边。
 *
 * 数据模型是「行片段」：创建时把模板的插件清单按顶层 `- ` 切成文本行，之后
 * 界面只做四件事——开关某行、排序、增删行、改写人设。未改动的行逐字节保留
 * （`!!js` 表达式、引号、注释都不动），所以这里不需要 YAML 解析或序列化。
 *
 * 落盘只有一处：profile 的 `cordis.patch.yml` 里我们自己维护的标记区块。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeBlock } from './block.js';
import { describePlugin } from './catalog.js';
import {
  isPluginName,
  isRowId,
  readPersona,
  renderPluginRow,
  rowMeta,
  rowsToYaml,
  setPersona,
  splitRows,
  toggleRow,
} from './model.js';

const BASE = '/dsh-preset-studio';
/** 空白模板：不复制任何插件行。 */
const EMPTY_TEMPLATE = '__empty';
/** 内置 preset id：撞车会被注册表判重复，先挡在入口。 */
const RESERVED = new Set(['standard', 'minimal', 'ptc', 'cordis']);
const ID_RE = /^[a-z][a-z0-9-]{1,30}$/;
const MAX_BODY = 256 * 1024;

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** 只接受同源写操作：面板是自己人，别的网页不该能改 profile。 */
function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * 宿主自己的请求准入关（登录态 + 受信来源）。`webServer` 的 exact 路由不经过
 * 页面的准入检查，少了这一步，局域网里任何人都能改写 profile。
 */
function admission(ctx) {
  const connection = ctx.get('connection');
  const gate = connection?.requestRejection;
  if (typeof gate !== 'function') return undefined;
  return (req) => {
    try {
      return gate.call(connection, req);
    } catch {
      return 403;
    }
  };
}

function refuse(res, status) {
  sendJson(res, status, {
    ok: false,
    error:
      status === 401
        ? '需要先登录 DSH：重新打开启动时打印的网址。'
        : '这个请求来自不受信任的来源，已拒绝。',
  });
}

/**
 * profile 目录的取法：Desktop 宿主不把 `DSH_PROFILE_DIR` 放进自己的进程环境
 * （只给子进程加），所以以 `ctx.profileContext.dir` 为准，环境变量只作 CLI 兜底。
 */
function profileDir(ctx) {
  for (const candidate of [ctx?.profileContext?.dir, process.env.DSH_PROFILE_DIR]) {
    if (candidate && existsSync(join(candidate, 'cordis.patch.yml'))) return candidate;
  }
  return undefined;
}

function stateFile(dir) {
  return join(dir, '.dsh-preset-studio', 'presets.json');
}

/** 读状态；顺手把早期版本存下的 `pluginsYaml` 升级成 `rows`。 */
function readState(dir) {
  try {
    const parsed = JSON.parse(readFileSync(stateFile(dir), 'utf8'));
    if (!Array.isArray(parsed.created)) return [];
    return parsed.created
      .filter((item) => item && typeof item.id === 'string')
      .map((item) => ({
        id: item.id,
        name: item.name ?? item.id,
        ...(item.description ? { description: item.description } : {}),
        template: item.template ?? 'custom',
        order: item.order ?? 100,
        rows: Array.isArray(item.rows)
          ? item.rows.map(String)
          : typeof item.pluginsYaml === 'string'
            ? splitRows(item.pluginsYaml)
            : [],
      }));
  } catch {
    return [];
  }
}

function writeState(dir, created) {
  mkdirSync(join(dir, '.dsh-preset-studio'), { recursive: true });
  const file = stateFile(dir);
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temp, JSON.stringify({ created }, null, 2) + '\n');
  renameSync(temp, file);
}

/** 原子重写 patch：管理区块重新生成，文件其余部分逐字节保留。 */
function writePatch(dir, created) {
  const file = join(dir, 'cordis.patch.yml');
  const original = existsSync(file) ? readFileSync(file, 'utf8') : '[]\n';
  const next = mergeBlock(
    original,
    created.map((preset) => ({ ...preset, pluginsYaml: rowsToYaml(preset.rows) })),
  );
  const temp = `${file}.tmp-preset-studio-${process.pid}-${Date.now()}`;
  writeFileSync(temp, next);
  renameSync(temp, file);
}

/** 一条行级操作；返回新的 rows，出错抛 Error（由调用方转 400）。 */
function applyRowOp(rows, op) {
  const at = Number(op?.index);
  switch (op?.op) {
    case 'toggle': {
      if (!Number.isInteger(at) || !rows[at]) throw new Error(`行序号无效：${op?.index}`);
      const next = rows.slice();
      next[at] = toggleRow(next[at], op.disabled === true);
      return next;
    }
    case 'move': {
      if (!Number.isInteger(at) || !rows[at]) throw new Error(`行序号无效：${op?.index}`);
      const target = at + (op.dir === -1 ? -1 : 1);
      if (target < 0 || target >= rows.length) return rows;
      const next = rows.slice();
      const [moved] = next.splice(at, 1);
      next.splice(target, 0, moved);
      return next;
    }
    case 'remove': {
      if (!Number.isInteger(at) || !rows[at]) throw new Error(`行序号无效：${op?.index}`);
      const next = rows.slice();
      next.splice(at, 1);
      return next;
    }
    case 'add': {
      const name = String(op?.name ?? '').trim();
      const id = String(op?.id ?? '').trim() || String(name).split('/').pop().replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
      if (!isPluginName(name)) throw new Error(`插件名不合法：${name}`);
      if (!isRowId(id)) throw new Error(`行 id 不合法：${id}`);
      return [...rows, renderPluginRow({ name, id })];
    }
    default:
      throw new Error(`未知操作：${op?.op}`);
  }
}

export function apply(ctx) {
  ctx.inject(
    ['webServer'],
    (hostCtx) => {
      const admit = admission(ctx);
      const presetsService = () => hostCtx.get('agentPresets');
      const resolveTargets = () => {
        const dir = profileDir(ctx);
        const presets = presetsService();
        if (!dir) return { error: '找不到 profile 目录（ctx.profileContext.dir 与 DSH_PROFILE_DIR 都不可用）' };
        if (!presets) return { error: '宿主没有 agentPresets 服务' };
        return { dir, presets };
      };
      const save = (dir, created) => {
        writeState(dir, created);
        writePatch(dir, created);
      };

      hostCtx.effect(() => {
        const disposers = [
          hostCtx.webServer.register({
            kind: 'exact',
            path: `${BASE}/state`,
            handler: (req, res) => {
              const refusal = admit?.(req);
              if (refusal !== undefined) return refuse(res, refusal);
              if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
              const target = resolveTargets();
              if (target.error) return sendJson(res, 503, { ok: false, error: target.error });
              Promise.resolve(target.presets.list())
                .then((templates) => {
                  const live = new Map(templates.map((row) => [row.id, row]));
                  const created = readState(target.dir);
                  const names = new Set();
                  for (const preset of created) for (const row of preset.rows) if (rowMeta(row).name) names.add(rowMeta(row).name);
                  return Promise.all(
                    templates.map(async (row) => {
                      if (row.broken || typeof target.presets.readDocument !== 'function') return;
                      try {
                        const document = await target.presets.readDocument(row.id);
                        for (const line of splitRows(document.content)) {
                          const meta = rowMeta(line);
                          if (meta.name) names.add(meta.name);
                        }
                      } catch {
                        /* 读不到文档就少几个候选，不影响主流程 */
                      }
                    }),
                  ).then(() =>
                    sendJson(res, 200, {
                      ok: true,
                      templates: templates.map((row) => ({
                        id: row.id,
                        name: row.name ?? row.id,
                        description: row.description ?? '',
                        broken: row.broken ?? null,
                      })),
                      created: created.map((preset) => ({
                        id: preset.id,
                        name: preset.name,
                        description: preset.description ?? '',
                        template: preset.template,
                        registered: live.has(preset.id),
                        broken: live.get(preset.id)?.broken ?? null,
                        rows: preset.rows.map((row, index) => {
                          const meta = rowMeta(row);
                          return { index, ...meta, hint: describePlugin(meta.name) };
                        }),
                        persona: readPersona(preset.rows),
                      })),
                      pluginNames: [...names].sort(),
                    }),
                  );
                })
                .catch((error) => sendJson(res, 500, { ok: false, error: String(error?.message ?? error) }));
            },
          }),
          hostCtx.webServer.register({
            kind: 'exact',
            path: `${BASE}/create`,
            handler: async (req, res) => {
              const refusal = admit?.(req);
              if (refusal !== undefined) return refuse(res, refusal);
              if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
              if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: '仅接受同源请求' });
              const target = resolveTargets();
              if (target.error) return sendJson(res, 503, { ok: false, error: target.error });
              try {
                const body = await readJson(req);
                const id = String(body?.id ?? '').trim();
                const name = String(body?.name ?? '').trim();
                const description = String(body?.description ?? '').trim();
                const template = String(body?.template ?? '').trim();
                if (!ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 只能是小写字母开头、后接小写字母/数字/连字符，长度 2–31' });
                if (RESERVED.has(id)) return sendJson(res, 400, { ok: false, error: `id 与内置预设重名：${id}` });
                if (name.length === 0 || name.length > 40) return sendJson(res, 400, { ok: false, error: '名称必填，且不超过 40 字' });
                if (description.length > 200) return sendJson(res, 400, { ok: false, error: '描述不超过 200 字' });
                const created = readState(target.dir);
                const templates = await target.presets.list();
                const taken = new Set([...templates.map((row) => row.id), ...created.map((row) => row.id)]);
                if (taken.has(id)) return sendJson(res, 400, { ok: false, error: `预设已存在：${id}` });

                let rows = [];
                if (template !== EMPTY_TEMPLATE) {
                  const templateRow = templates.find((row) => row.id === template);
                  if (!templateRow) return sendJson(res, 400, { ok: false, error: `未知模板：${template}` });
                  if (templateRow.broken) return sendJson(res, 400, { ok: false, error: `模板不可用：${templateRow.broken}` });
                  rows = splitRows((await target.presets.readDocument(template)).content);
                }
                const record = {
                  id,
                  name,
                  ...(description ? { description } : {}),
                  template,
                  order: 100,
                  rows,
                };
                const next = [...created, record];
                save(target.dir, next);
                return sendJson(res, 200, {
                  ok: true,
                  created: record,
                  hint: '已写入 profile patch；配置重载后出现在「设置 → Agent 预设」和 QQ 的 /preset 列表里。',
                });
              } catch (error) {
                return sendJson(res, 500, { ok: false, error: String(error?.message ?? error) });
              }
            },
          }),
          hostCtx.webServer.register({
            kind: 'exact',
            path: `${BASE}/edit`,
            handler: async (req, res) => {
              const refusal = admit?.(req);
              if (refusal !== undefined) return refuse(res, refusal);
              if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
              if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: '仅接受同源请求' });
              const target = resolveTargets();
              if (target.error) return sendJson(res, 503, { ok: false, error: target.error });
              try {
                const body = await readJson(req);
                const presetId = String(body?.presetId ?? '').trim();
                const created = readState(target.dir);
                const index = created.findIndex((row) => row.id === presetId);
                if (index < 0) return sendJson(res, 404, { ok: false, error: `没有由本插件创建的预设：${presetId}` });
                const current = created[index];

                let name = current.name;
                if (body?.name !== undefined) {
                  name = String(body.name).trim();
                  if (name.length === 0 || name.length > 40) return sendJson(res, 400, { ok: false, error: '名称必填，且不超过 40 字' });
                }
                let description = current.description ?? '';
                if (body?.description !== undefined) {
                  description = String(body.description).trim();
                  if (description.length > 200) return sendJson(res, 400, { ok: false, error: '描述不超过 200 字' });
                }

                let rows = current.rows.slice();
                for (const op of Array.isArray(body?.ops) ? body.ops : []) {
                  try {
                    rows = applyRowOp(rows, op);
                  } catch (error) {
                    return sendJson(res, 400, { ok: false, error: String(error?.message ?? error) });
                  }
                }
                if (body?.persona && typeof body.persona === 'object') {
                  const prefix = String(body.persona.prefix ?? '');
                  const complete = body.persona.complete === undefined ? undefined : body.persona.complete === true;
                  const includeRuntimeContext =
                    body.persona.includeRuntimeContext === undefined
                      ? undefined
                      : body.persona.includeRuntimeContext === true;
                  rows = setPersona(rows, { prefix, complete, includeRuntimeContext });
                }

                const next = created.slice();
                next[index] = { ...current, name, ...(description ? { description } : {}), rows };
                if (!description) delete next[index].description;
                save(target.dir, next);
                return sendJson(res, 200, { ok: true, updated: presetId, hint: '已保存。配置重载后按新清单挂载。' });
              } catch (error) {
                return sendJson(res, 500, { ok: false, error: String(error?.message ?? error) });
              }
            },
          }),
          hostCtx.webServer.register({
            kind: 'exact',
            path: `${BASE}/delete`,
            handler: async (req, res) => {
              const refusal = admit?.(req);
              if (refusal !== undefined) return refuse(res, refusal);
              if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
              if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: '仅接受同源请求' });
              const target = resolveTargets();
              if (target.error) return sendJson(res, 503, { ok: false, error: target.error });
              try {
                const body = await readJson(req);
                const id = String(body?.id ?? '').trim();
                const created = readState(target.dir);
                const next = created.filter((row) => row.id !== id);
                if (next.length === created.length) return sendJson(res, 404, { ok: false, error: `没有由本插件创建的预设：${id}` });
                save(target.dir, next);
                return sendJson(res, 200, { ok: true, deleted: id });
              } catch (error) {
                return sendJson(res, 500, { ok: false, error: String(error?.message ?? error) });
              }
            },
          }),
        ];
        return () => {
          for (const dispose of disposers) if (typeof dispose === 'function') dispose();
        };
      }, 'preset-studio: http routes');
    },
    'preset-studio: http routes',
  );
}
