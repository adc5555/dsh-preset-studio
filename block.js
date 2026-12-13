/**
 * 补丁区块的纯渲染层 —— 不碰文件，便于自检固定 YAML 形状。
 *
 * 为什么不用 YAML 库：声明里的 `plugins` 本来就是注册表吐出来的 YAML 文本
 * （`agentPresets.readDocument()` 的 content），整体加固定缩进后仍是合法
 * YAML；而 profile patch 里别的条目（含 `!!js` 表达式和注释）一律不解析、
 * 只做「整块删除再整块追加」，所以不需要序列化器。
 */

export const MARK_START = '# >>> dsh-preset-studio 自动生成，手改会被覆盖';
export const MARK_END = '# <<< dsh-preset-studio';

/** 每行加统一缩进；空行保持为空，否则 YAML 块标量会多出尾随空格。 */
export function indentBlock(text, spaces) {
  const pad = ' '.repeat(spaces);
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\s+$/, '')
    .split('\n')
    .map((line) => (line.length === 0 ? '' : pad + line))
    .join('\n');
}

/**
 * 渲染管理区块；没有预设时返回空串（调用方据此连标记一起删掉）。
 *
 * 缩进契约（改这里必须同步 self-check.js）：
 *   `- insert:` 顶格，行 4 空格，`config:` 下 8 空格，`plugins:` 项 10 空格。
 */
export function renderBlock(presets) {
  if (!Array.isArray(presets) || presets.length === 0) return '';
  const rows = presets.map((preset) => {
    const lines = [
      `    - id: preset-studio-${preset.id}`,
      "      name: '@deepseek-ai/dsh-agent-preset'",
      '      config:',
      `        id: ${preset.id}`,
      `        name: ${JSON.stringify(preset.name)}`,
    ];
    if (preset.description) lines.push(`        description: ${JSON.stringify(preset.description)}`);
    lines.push(`        order: ${preset.order ?? 100}`);
    // 空白模板：声明一个合法的空清单（`plugins: []`），不是漏写。
    const plugins = String(preset.pluginsYaml ?? '').trim();
    if (plugins.length === 0) lines.push('        plugins: []');
    else lines.push('        plugins:', indentBlock(plugins, 10));
    return lines.join('\n');
  });
  return [MARK_START, '- insert:', ...rows, MARK_END].join('\n') + '\n';
}

/** 删除已有管理区块（标记行起，含标记行），保留文件其余内容原样。 */
export function stripBlock(text) {
  const out = [];
  let inside = false;
  for (const line of String(text ?? '').split('\n')) {
    if (!inside && line.trim() === MARK_START.trim()) {
      inside = true;
      continue;
    }
    if (inside) {
      if (line.trim() === MARK_END.trim()) inside = false;
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * 把区块接回补丁文件。
 *
 * `[]` 是「空补丁列表」的合法写法，但后面再接 `- insert:` 就不合法了，
 * 所以空文档视为空串。
 */
export function mergeBlock(original, presets) {
  const stripped = stripBlock(original).replace(/[ \t]+$/gm, '').replace(/\s+$/, '');
  const base = stripped === '[]' ? '' : stripped;
  const block = renderBlock(presets);
  if (!block) return (base ? base + '\n' : '');
  return (base ? base + '\n' : '') + block;
}
