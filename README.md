# 预设工作室（@local/dsh-preset-studio）

左侧工具区顶部多一个「新建预设」入口。整个流程都在界面里完成，**不需要看或写 YAML**：

1. 选模板（现有预设 / 空白），填 id、名称、描述 → 创建；
2. 点「编辑」：
   - **人设**：一个文本框，直接写这个预设的 persona 前缀；
   - **插件开关**：每行一个勾选框，条件行（`!!js` 控制的）显示为「条件行」不可改；
   - **每行带一句作用说明**（来自 `catalog.js` 的速查表，未知模块给“工具：xxx”式粗标签）；
   - **排序 / 删除**：每行的 ↑ ↓ 删除；
   - **添加插件**：填模块名（带已安装插件名候选），行 id 可留空自动生成；
3. 点保存：改动攒成一组操作一次性提交，宿主写进 profile 的 `cordis.patch.yml`，
   配置重载后就在「设置 → Agent 预设」和 QQ 的 `/preset` 列表里。

## 结构

| 文件 | 职责 |
|---|---|
| `index.js` | 宿主半边：state / create / edit / delete 四个同源端点，写 patch + 自己的状态文件 |
| `model.js` | 纯函数：插件清单按行切分、行元信息、开关、人设读写 |
| `catalog.js` | 插件名 → 一句中文说明（随 /state 下发，界面只显示） |
| `block.js` | 纯函数：补丁管理区块的渲染、摘除、合并（不解析别人的 YAML） |
| `client.js` | 浏览器半边：`sidebar.panellist` 一行 + `main` 页面（内部滚动区） |
| `self-check.js` | `node self-check.js`：区块契约 + 行模型 |
| `host-test.mjs` | `node host-test.mjs`：假 ctx 跑四个端点的端到端自检 |
| `catalog-check.mjs` | `node catalog-check.mjs`：说明表的回退规则 |

## 设计取舍

- **不做 YAML 反序列化再序列化**：清单按顶层 `- ` 切成文本行，未改动的行逐字节
  拼回去。否则 `disabled: !!js process.platform === 'win32'` 这类条件会被 yaml 库
  解析成普通字符串，回写就变成永远禁用 —— 语义悄悄坏掉。
- **行操作先攒后写**：界面上的开关/增删/排序只记在本地，点保存才提交一次，
  避免每点一下勾选就重载一次整棵插件树。
- **只动自己那一段**：profile patch 里其它条目（注释、`!!js`、别人的配置）只做
  整块摘除/追加，不重排。
- **端点过宿主准入关**（`connection.requestRejection`）：`webServer` 的 exact 路由
  不经过页面登录检查，少了这步局域网里任何人都能改 profile。

## 安装

在 DSH 的 Plugins 页面（或 `plugin_manager` 的 `install_bundle`）里填下列任一 spec：

```
github:adc5555/dsh-preset-studio#v0.1.0     # 钉版本（推荐）
github:adc5555/dsh-preset-studio            # 跟默认分支
git+https://github.com/adc5555/dsh-preset-studio.git
link:C:/path/to/dsh-preset-studio            # 本地开发
```

装完让配置重载（HMR 有时直接生效，不生效就重启 dsh），再刷新页面，左侧工具区
出现「新建预设」。

> **改名要一起改三处**：`package.json` 的 `name`、`client.js` 里
> `__ModuleLoader__.load({ id })` 的 id（必须等于包名）、profile 的依赖与
> `dsh.profile.bundles` 里那一行。少改一处，浏览器模块就挂不上。

## 已知边界

- 只能编辑「本插件创建」的预设；内置四个（standard/ptc/minimal/cordis）只读，
  要改就复制一份再改。
- 只能改人设与行的开关/顺序，**不能改行内的 config**（例如 `tool-web` 的
  `fetch: true`）。真有这个需求再单独加表单。
- 每次保存都会重写补丁并触发宿主配置重载。
- 写入后依赖宿主 HMR 重载配置；没生效就重启一次 dsh。
- 界面文案目前只有中文。
