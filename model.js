/**
 * 插件清单的文本模型 —— 全部是纯函数。
 *
 * 关键决定：**不做 YAML 反序列化再序列化**。清单按顶层 "- " 切成行片段，
 * 每行原文（含 `!!js` 表达式、引号、块标量、行内注释）逐字节保留；界面只改
 * 需要改的那几行（开关、人设），其余原样拼回去。这样就不需要 YAML 库，
 * 也不会把 `disabled: !!js ...` 悄悄变成字符串。
 */

const TOP_ITEM = /^-(\s|$)/;

/** 按顶层 `- ` 切分成行片段；片段自带结尾换行。 */
export function splitRows(text) {
  const rows = [];
  let current = null;
  for (const line of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (TOP_ITEM.test(line)) {
      if (current !== null && current.trim() !== '') rows.push(current);
      current = line + '\n';
    } else if (current !== null) {
      current += line + '\n';
    } else if (line.trim() !== '') {
      // 不是列表（比如把整段文档粘进来）：留成一行，让注册表报错去。
      current = line + '\n';
    }
  }
  if (current !== null && current.trim() !== '') rows.push(current);
  return rows.map((row) => row.replace(/\s+$/, '') + '\n');
}

/** 片段拼回清单文本；空清单返回空串（渲染成 `plugins: []`）。 */
export function rowsToYaml(rows) {
  return (Array.isArray(rows) ? rows : []).filter((row) => String(row).trim() !== '').join('');
}

/** 行内某个键所在行的缩进；找不到返回 undefined。 */
function keyIndent(raw, key) {
  const match = new RegExp(`^(\\s+)${key}:`, 'm').exec(raw);
  return match ? match[1] : undefined;
}

/** 标量去引号（只处理我们自己会写出的单/双引号形态）。 */
function unquote(value) {
  const text = String(value ?? '').trim();
  if (text.length >= 2 && ((text[0] === "'" && text.at(-1) === "'") || (text[0] === '"' && text.at(-1) === '"'))) {
    return text.slice(1, -1);
  }
  return text;
}

/** 一行的元信息：id、模块名、是否条件行（`!!js`）、是否已禁用。 */
export function rowMeta(raw) {
  const text = String(raw ?? '');
  const idMatch = /^- id:\s*(['"]?)([^\s'"]+)\1/m.exec(text);
  const indent = keyIndent(text, 'name');
  const nameMatch = indent ? new RegExp(`^${indent}name:\\s*(.*)$`, 'm').exec(text) : null;
  const conditional = /^\s+disabled:\s*!!js/m.test(text);
  const disabled = conditional ? null : /^\s+disabled:\s*true\s*$/m.test(text);
  return {
    id: idMatch ? idMatch[2] : null,
    name: nameMatch ? unquote(nameMatch[1]) : null,
    disabled,
    conditional,
  };
}

/** 改一行的 disabled：已有则改值，没有则在 name 行后插入；条件行拒绝。 */
export function toggleRow(raw, disabled) {
  const text = String(raw ?? '');
  const meta = rowMeta(text);
  if (meta.conditional) return text;
  const line = /^(\s+)disabled:\s*.*$/m.exec(text);
  if (line) return text.replace(line[0], `${line[1]}disabled: ${disabled ? 'true' : 'false'}`);
  if (!disabled) return text;
  const indent = keyIndent(text, 'name') ?? '  ';
  return text.replace(/^(\s+name:\s*.*)$/m, `$1\n${indent}disabled: true`);
}

/** 读人设行（`@deepseek-ai/dsh-persona`）：prefix 文本与两个开关。 */
export function readPersona(rows) {
  const index = rows.findIndex((row) => rowMeta(row).name === '@deepseek-ai/dsh-persona');
  if (index < 0) return null;
  const raw = rows[index];
  const fields = { index, prefix: '', complete: undefined, includeRuntimeContext: undefined };
  const lines = raw.split('\n');

  const prefixLine = lines.findIndex((line) => /^\s+prefix:\s*/.test(line));
  if (prefixLine >= 0) {
    const line = lines[prefixLine];
    const value = line.slice(line.indexOf('prefix:') + 'prefix:'.length).trim();
    if (/^[|>][+-]?$/.test(value)) {
      const body = [];
      for (let i = prefixLine + 1; i < lines.length; i++) {
        const next = lines[i];
        if (next.trim() === '') {
          body.push('');
          continue;
        }
        const indent = /^\s*/.exec(next)[0].length;
        if (indent <= /^\s*/.exec(line)[0].length) break;
        body.push(next);
      }
      const base = Math.min(...body.filter((entry) => entry !== '').map((entry) => /^\s*/.exec(entry)[0].length), Infinity);
      fields.prefix = body.map((entry) => (entry === '' ? '' : entry.slice(Number.isFinite(base) ? base : 0))).join('\n').trimEnd();
    } else {
      fields.prefix = unquote(value);
    }
  }
  for (const [key, name] of [
    ['complete', 'complete'],
    ['includeRuntimeContext', 'includeRuntimeContext'],
  ]) {
    const match = new RegExp(`^\\s+${key}:\\s*(true|false)\\s*$`, 'm').exec(raw);
    if (match) fields[name] = match[1] === 'true';
  }
  return fields;
}

/** 渲染人设行：只有标量字段，手工输出即可，不必过 YAML 库。 */
export function renderPersonaRow({ id = 'persona', prefix, complete, includeRuntimeContext }) {
  const text = String(prefix ?? '').replace(/\r\n/g, '\n').trim();
  const lines = [`- id: ${id}`, "  name: '@deepseek-ai/dsh-persona'"];
  const hasConfig = text !== '' || complete !== undefined || includeRuntimeContext !== undefined;
  if (hasConfig) {
    lines.push('  config:');
    if (text !== '') {
      lines.push('    prefix: |-');
      for (const line of text.split('\n')) lines.push(line === '' ? '' : `      ${line}`);
    }
    if (complete !== undefined) lines.push(`    complete: ${complete}`);
    if (includeRuntimeContext !== undefined) lines.push(`    includeRuntimeContext: ${includeRuntimeContext}`);
  }
  return lines.join('\n') + '\n';
}

/** 渲染一条普通插件行（只写 id/name，config 留空由用户后续在补丁里补——本插件不碰）。 */
export function renderPluginRow({ name, id }) {
  const lines = [`- id: ${id}`, `  name: '${name}'`];
  return lines.join('\n') + '\n';
}

/** 写人设：有则替换，没有则插到最前面。 */
export function setPersona(rows, fields) {
  const persona = readPersona(rows);
  const row = renderPersonaRow({ ...fields, id: persona ? rowMeta(rows[persona.index]).id ?? 'persona' : 'persona' });
  if (!persona) return [row, ...rows];
  const next = rows.slice();
  next[persona.index] = row;
  return next;
}

/** 允许的模块名/行 id 形状。 */
export function isPluginName(name) {
  return /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(String(name ?? ''));
}

export function isRowId(id) {
  return /^[a-z][a-z0-9-]*$/i.test(String(id ?? ''));
}
