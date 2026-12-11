---
topic: DSH 设置页「开发者工具」的真身，以及本仓 dev-only 挂载与发布剥离的接法
intent: 给「开发态能用、发布不依赖」这个诉求一份可执行的落点：谁是谁、现有接缝在哪、缺口在哪、守卫怎么补
---

# DSH 原生实验插件：dev-only 挂载研究

> 目标与取舍先看 [我们到底要干什么](261211-what-we-are-doing.md)。这份从包名写起：开发者工具三行已经在 `--debug`。

## 0. 一句话

开发者工具是 DSH 自带的一个 **bundle**（一段 cordis patch 加上三个 `@deepseek-ai/dsh-experimental-*` 包）。开发态要借用它不用另装包，官方那三行已经放进 dev-only overlay。发行物不带它，要靠核心 patch 的禁止名单来守；今天那份名单还没写这三个包。

## 1. 真身定位（证据：本机安装的 DSH `0.2.2-rc.5`）

安装根：`/Users/bowhead/.nvm/versions/node/v24.23.0/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/`

### 1.1 Developer tools

| 项 | 值 |
|---|---|
| bundle 包名 | `@deepseek-ai/dsh-experimental-inspector-profile` |
| 设置页文案 | `locale/en.json` → `meta.title: "Developer tools"`，`meta.description` 与用户贴的文案逐字一致 |
| bundle patch | `cordis.patch.yml` 仅 `insert` 三行（见下） |

```yaml
- insert:
    - id: experimental-inspector
      name: '@deepseek-ai/dsh-experimental-inspector'
      disabled: false
      config:
        captureFetch: true
    - id: session-inspector
      name: '@deepseek-ai/dsh-experimental-session-inspector'
    - id: client-ui-stats
      name: '@deepseek-ai/dsh-experimental-client-ui-stats'
```

三个包各自的身份（读各自 README 的 `description` 字段）：

- `dsh-experimental-inspector`：Host 与浏览器 Client Cordis 运行时的 Chrome DevTools 检查面（Console/Sources/Network/Elements + 不依赖 CDP 的查询 API）→ 对应文案里的「debug the DSH backend in Chrome DevTools」；
- `dsh-experimental-session-inspector`：虚拟化 Session log 表（原始事件流 + Chat 分组/节点表）→ 文案里的 Session log；
- `dsh-experimental-client-ui-stats`：逐 turn / 逐 step 的上下文体积、首 token 延迟、模型时长 vs 工具时长、缓存命中、输出速度 → 文案里的 Statistics tab。

### 1.2 vendor 侧源码位置（只读，仅供查符号）

- `vendor/dsh/packages/experimental/inspector-profile/`、`/inspector/`、`/session-inspector/`
- `vendor/dsh/packages/experimental/client-ui-stats/`（包名 `@deepseek-ai/dsh-experimental-client-ui-stats`）

> 纪律提醒：vendor 只读。上面这些路径只用于**查事实**，任何改动都发生在 `tools/dev/overlays/` 与本包 patch 里。

## 2. 本仓现有接缝（好消息：一半已经做好了）

### 2.1 已有的 dev-only overlay 通道

| 文件 | 谁在注入 | 现在装了什么 |
|---|---|---|
| `tools/dev/overlays/profile-patch-dev.yml` | `tools/dev/setup.sh` 把它与 `packages/dsh-smart-assistant/headless.patch.yml` 合成为 `$DSH_HOME/dev-overlay-<profile>.yml`，由 `tools/dev/dsh.ts` 以 `--patch` 注入 | `@dsh-dev/tab-diag`（浏览器 Toast/alert/console 黑匣子 + `[dev:<port>]` 标记） |
| `tools/dev/overlays/debug.overlay.yml` | 仅在 `pnpm start -- --debug` 时由 `tools/dev/start.sh:55` 以 `--patch` 注入 | `ui-trajectory` 解禁、`cabinet-host` 诊断命令、**`experimental-inspector`（captureFetch）、`session-inspector`、`client-ui-stats`** |

也就是说：**Developer tools 的三个包已经躺在 dev overlay 里了**，只是默认不挂（要 `--debug`）。这条接缝的设计目标写在文件头注释里：「NEVER included in core `cordis.patch.yml`」——正是本诉求要的形状。

### 2.2 发布侧现状

- `packages/dsh-smart-assistant/cordis.patch.yml`（随包唯一正本）里**没有**任何实验包；三档能力预设只用 DSH base/web-app 闭包内的包。
- `checks/gates/composition.ts:73` 的 `FORBIDDEN_CORE_PACKAGES` 是**硬编码清单**（`dsh-tool-session-query`、`dsh-browser-use`、`dsh-directory-picker`、`dsh-office-kit` 等 8 项），命中即 `cordis.patch.yml: must not hardcode non-closure or host-managed package`。
- 结论：今天「发布不依赖检查器」是**结构事实**（没人往核心 patch 里加），但**不是机械守卫的事实**——上面三个包一个都不在清单里，谁把它们加进核心 patch，`pnpm verify` 不会响。

## 3. 缺口与建议落法

### 3.1 缺口一已经收口：留在 `--debug`，不默认打开

曾经有两条路：留在 `debug.overlay.yml`，或把三行搬进 `profile-patch-dev.yml` 让每次 `pnpm start` 都挂。第二条已经否决。`captureFetch: true` 会抓请求内容，不进每次启动。正本在 [我们到底要干什么](261211-what-we-are-doing.md) §5。还没做的是把 `pnpm start -- --debug` 写进手册，不是再选一次。

两条路都不碰 profile 用户层——这是 `setup.sh` 文件头写死的纪律（「profile 用户层零写入」）。否决的那条同样遵守这条纪律，只是不采用。

### 3.2 缺口二：发布剥离缺一条正向断言

建议二选一（或都做）：

1. 把检查器三件追加进 `FORBIDDEN_CORE_PACKAGES`：`@deepseek-ai/dsh-experimental-inspector`、`@deepseek-ai/dsh-experimental-session-inspector`、`@deepseek-ai/dsh-experimental-client-ui-stats`。
2. 扫描面包上 headless patch。今天 denylist 只扫 `cordis.patch.yml`。

目标页把上面 1 和 2 收成还没做的两件小事。另外想过给 `checks/release/` 的验包加一条：导出 tarball 的 patch 行集合里不含上述包。这一条还没收进目标，不要当成待办。现有 `checks/release/release-smoke.ts` 核对的是发行物里的 headless patch 有没有禁用该禁用的行，不扫检查器包名。

## 4. 风险与负知识

- **接口不承诺稳定**：`@deepseek-ai/dsh-experimental-*` 是实验面，DSH 小版本内可以改名/改 Config。只进 overlay、不进核心 = 升级 DSH 时爆炸半径被隔离在一份 20 行 YAML 内。
- **`--patch` 相对路径按会话 cwd 解析**（本次实测）：在非仓根 cwd 下 `--patch tools/dev/overlays/debug.overlay.yml` 会被解析成 `<cabinet desk>/tools/dev/overlays/debug.overlay.yml` 而报 `ENOENT`。脚本里一律用绝对路径（`start.sh` 已用 `$repo_root`）。

## 5. 本次未验证 / 未做的事

- **Developer tools 三行已经在 Node 24 下跑过 `--dump-config` 并短暂启动**：默认 `node` 是 v22.23.5，不满足 `>=24.9`；把 PATH 指到 nvm 的 v24.23.0 后，绝对路径 `--patch` 能解析出 inspector 三行。同一次启动在打印 web 地址之前输出了 `dsh inspector: devtools://…`，宿主插件的 `apply` 已经跑过。浏览器里的侧栏面板没有点开确认。这三个包不在 `vendor/dsh/node_modules`；当前源码启动靠 `tsconfig.tsx.json` 的 paths。改从已构建的 `lib/` 启动后，同一份 overlay 会在加载阶段找不到它们。
- **没有改任何 profile 文件**：本机 `~/.dsh` 未动。对 `runtime/harness-home` 只做了抛弃式启动与 `--dump-config`，没有改它的 patch。
- **没有建实施卡**：按 `_backlog/AGENTS.md` 铁律 2，卡片清单不自行开工；剩下两处落点（手册里的启动命令、门禁断言）等点名后按 issue 卡推进。
