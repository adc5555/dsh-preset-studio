/**
 * 插件作用速查表 —— 纯数据，宿主在 /state 里随行下发，界面只负责显示。
 *
 * 为什么不现读包描述：预设行里的模块大多来自 dsh 安装（打包在 app.asar 里），
 * 插件这一侧既解析不到它们的 package.json，也不该为了一句说明去依赖解析。
 * 名字不在表里时界面显示空，不影响任何行为。
 */
const BY_NAME = {
  '@deepseek-ai/dsh-persona': '人设：给模型的开场设定（system prompt 前缀）',
  '@deepseek-ai/dsh-agent-instructions': '项目指令：把 AGENTS.md 之类文件注入上下文',
  '@deepseek-ai/dsh-time-context': '时间上下文：告诉模型现在几点',
  '@deepseek-ai/dsh-tool-bash': '执行 bash 命令（非 Windows 时启用）',
  '@deepseek-ai/dsh-tool-pwsh': '执行 PowerShell 命令（Windows 时启用）',
  '@deepseek-ai/dsh-tool-fs': '文件读写与编辑',
  '@deepseek-ai/dsh-tool-fs-search': '按内容/文件名搜索文件系统',
  '@deepseek-ai/dsh-tool-jobs': '后台任务：启动、查看、结束长命令',
  '@deepseek-ai/dsh-tool-schedule': '定时提醒与周期任务',
  '@deepseek-ai/dsh-skill-filesystem': '技能：从目录加载 SKILL.md',
  '@deepseek-ai/dsh-tool-skill': '技能：按需调用已加载的技能',
  '@deepseek-ai/dsh-command-goal': '/goal 命令：设定长期目标',
  '@deepseek-ai/dsh-tool-goal': '长期目标：跨回合跟踪任务进度',
  '@deepseek-ai/dsh-plan-mode': '计划模式：先出方案经你批准再动手',
  '@deepseek-ai/dsh-compaction-basic': '自动压缩长对话，省 token',
  '@deepseek-ai/dsh-command-compact': '/compact 命令：手动压缩对话',
  '@deepseek-ai/dsh-compaction-tool-result-pruner': '裁剪过长的工具输出',
  '@deepseek-ai/dsh-tool-subagent-control': '子任务：列出与管理派生的 agent',
  '@deepseek-ai/dsh-tool-subagent-control/list-agents': '子任务：列出正在跑的 agent',
  '@deepseek-ai/dsh-tool-subagent': '派生子 agent 去做独立的小任务',
  '@deepseek-ai/dsh-workflow-ptc': '工作流引擎：脚本化批量派发子任务',
  '@deepseek-ai/dsh-tool-workflow': '工作流：运行编排脚本',
  '@deepseek-ai/dsh-tool-ask-user': '向你提问并等待选择',
  '@deepseek-ai/dsh-tool-todo': '任务清单：记录多步进度',
  '@deepseek-ai/dsh-tool-web': '联网：搜索与抓取网页',
  '@deepseek-ai/dsh-tool-present': '把生成的文件作为交付物展示',
  '@deepseek-ai/dsh-plugin-manager/tools': '插件管理工具（装/卸/开关插件）',
  '@deepseek-ai/dsh-plugin-market/tools': '插件市场工具（逛/搜/装插件）',
  '@deepseek-ai/dsh-terminal': '持久终端：保留 shell 会话状态',
  '@deepseek-ai/dsh-terminal-bash': '持久终端：bash / PowerShell 载体',
  '@deepseek-ai/dsh-tool-bash-persistent': '持久 shell 里执行 bash 命令',
  '@deepseek-ai/dsh-tool-pwsh-persistent': '持久 shell 里执行 PowerShell 命令',
  '@local/dsh-preset-studio': '本插件：预设的新建与编辑界面',
  '@tencent-connect/dsh-qqbot': 'QQ 机器人接入',
  'cordis:group': '分组：把一组插件装在一起',
  dshmarket: '插件市场页面',
};

const BY_SUFFIX = {
  'dsh-persona': '人设',
  'dsh-tool-fs': '文件读写',
  'dsh-tool-fs-search': '文件搜索',
  'dsh-tool-web': '联网搜索与抓取',
  'dsh-tool-pwsh': '执行 PowerShell',
  'dsh-tool-bash': '执行 shell 命令',
  'dsh-tool-todo': '任务清单',
  'dsh-tool-ask-user': '向用户提问',
};

/** 查一句说明；表里没有就按名字给个粗标签，纯未知返回 undefined。 */
export function describePlugin(name) {
  const text = String(name ?? '').trim();
  if (text === '') return undefined;
  if (BY_NAME[text]) return BY_NAME[text];
  const suffix = text.split('/').pop();
  if (BY_SUFFIX[suffix]) return BY_SUFFIX[suffix];
  if (suffix.startsWith('dsh-tool-')) return '工具：' + suffix.slice('dsh-tool-'.length);
  if (suffix.startsWith('dsh-')) return '插件：' + suffix.slice('dsh-'.length);
  return undefined;
}
