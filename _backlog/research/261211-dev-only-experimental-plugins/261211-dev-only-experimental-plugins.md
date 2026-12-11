---
topic: DSH 设置页两个「实验」条目（Developer tools / Computer use）的真身、以及本仓 dev-only 挂载与发布剥离的接法
intent: 给「开发态能用、发布不依赖」这个诉求一份可执行的落点：谁是谁、现有接缝在哪、缺口在哪、守卫怎么补
---

# DSH 原生实验插件：dev-only 挂载研究

## 0. 一句话

这两个「插件」不是第三方市场插件，是 DSH 自带的两个 **bundle**（`bundle.patch` 就是一段 cordis patch + 若干 `@deepseek-ai/dsh-*` 包）。本仓要在开发态用起来，**不需要装包**：把官方 patch 里那几行原样搬进 dev-only overlay 即可；发布物对它们零依赖这件事，应当由「核心 patch 不得出现实验包」的门禁来守，而不是靠自觉。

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

### 1.2 Computer use

| 项 | 值 |
|---|---|
| bundle 包名 | `@deepseek-ai/dsh-cua-bundle` |
| 平台门 | `package.json` → `dsh.bundle.platforms: ["darwin"]` |
| 设置页文案 | `locale/en.json` → `meta.title: "Computer use"`，description 与用户贴的逐字一致（含「Switch to PTC mode and grant Accessibility and Screen Recording permissions」） |
| bundle patch | 见下（3 行） |

```yaml
- insert:
    - id: cua-provider-registry
      name: '@deepseek-ai/dsh-computer-use'
    - id: cua
      name: '@deepseek-ai/dsh-experimental-cua-macos'
      disabled: !!js process.platform !== 'darwin'
      config:
        agentPreset: ptc
    - id: ui-cua
      name: '@deepseek-ai/dsh-cua'
```

要点（全部来自上面这 12 行，不猜测）：

- **双保险的 darwin 门**：bundle 级 `platforms: ["darwin"]` + 行级 `disabled: !!js process.platform !== 'darwin'`；
- **预设门**：`cua` 行 `config.agentPreset: ptc`。工具是否注册看 `composedPreset === agentPreset`，不是看 `@deepseek-ai/dsh-tool-executor-ptc` 有没有装上。本仓禁用了 `preset-ptc` 与 `ui-agent-preset`，官方三行原样贴上去工具不会挂到任何 agent。机制与两条可行路见 [第二份材料](261211-experimental-vs-homegrown.md)。
- **三件套**：provider registry（`dsh-computer-use`）+ macOS 实现（`dsh-experimental-cua-macos`）+ Web 客户端半边（`dsh-cua`，与 `ui-cua` 行 id 对应）。

### 1.3 vendor 侧源码位置（只读，仅供查符号）

- `vendor/dsh/packages/experimental/inspector-profile/`、`/inspector/`、`/session-inspector/`
- `vendor/dsh/packages/experimental/client-ui-stats/`（包名 `@deepseek-ai/dsh-experimental-client-ui-stats`）
- `vendor/dsh/packages/experimental/cua-bundle/`、`/cua/`、`/cua-macos/`
- `vendor/dsh/packages/computer-use/`（`dsh-computer-use`）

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
- 结论：今天「发布不依赖它们」是**结构事实**（没人往核心 patch 里加），但**不是机械守卫的事实**——上面六个实验包一个都不在清单里，谁把它们加进核心 patch，`pnpm verify` 不会响。

## 3. 缺口与建议落法

### 3.1 缺口一：CUA 一行都没挂

在 dev overlay 里按官方 patch 原样插三行（id 与官方一致，将来若 DSH 升级改了 id，替换成本最低）：

```yaml
- insert:
    - id: cua-provider-registry
      name: '@deepseek-ai/dsh-computer-use'
    - id: cua
      name: '@deepseek-ai/dsh-experimental-cua-macos'
      disabled: !!js process.platform !== 'darwin'
      config:
        agentPreset: ptc
    - id: ui-cua
      name: '@deepseek-ai/dsh-cua'
```

注意事项：

- 上面这三行是官方 patch 的原文，**不是**在本仓现行核心 patch 上能用的最小集。`agentPreset: ptc` 遇到已禁用的 `preset-ptc`，工具不会注册。要么同一份 overlay 里重新启用 `preset-ptc` 并给出选择入口，要么把 `agentPreset` 设成 `false`。详见第二份材料。
- `!!js` 表达式在 Gate 8 里是允许的（`NON_INTERPOLATED_METADATA_FIELDS` 只禁 `id`/`name`/`group`/`inject`/`intercept`/`isolate` 上的 `!!js`，`disabled` 属允许且会被 `new Script()` 语法校验）；
- 只挂 `cua` 不挂 `ui-cua`：工具来自 `cua-macos` → `installCua`，面板来自 `@deepseek-ai/dsh-cua` 的客户端面。缺面板不等于缺工具，反之亦然。
- Linux/CI 上必须靠 `disabled: !!js process.platform !== 'darwin'` 兜住；只写 bundle 级 `platforms` 对 overlay 行无效（overlay 绕过 bundle 清单）。

### 3.2 缺口二：Developer tools 默认不可用（要 `--debug`）

两条路，按口味选一条：

- **保守（推荐）**：留在 `debug.overlay.yml`，把用法写进 `docs/guides/dev-loop.md` 与 `run-ops.md`；理由是 `captureFetch: true` 会抓网络载荷，默认开对性能与隐私都不友好。
- **默认可用**：把三行搬进 `profile-patch-dev.yml`（每次 `pnpm start` 都注入），`debug.overlay.yml` 只保留 `ui-trajectory` 与诊断增强。

两条路都不碰 profile 用户层——这是 `setup.sh` 文件头写死的纪律（「profile 用户层零写入」）。

### 3.3 缺口三：发布剥离缺一条正向断言

建议二选一（或都做）：

1. 把六个包追加进 `FORBIDDEN_CORE_PACKAGES`：`@deepseek-ai/dsh-experimental-inspector`、`@deepseek-ai/dsh-experimental-session-inspector`、`@deepseek-ai/dsh-experimental-client-ui-stats`、`@deepseek-ai/dsh-computer-use`、`@deepseek-ai/dsh-experimental-cua-macos`、`@deepseek-ai/dsh-cua`；
2. 前缀网只能当额外的网：`@deepseek-ai/dsh-computer-use` 与 `@deepseek-ai/dsh-cua` 没有 `-experimental-` 前缀，单靠前缀会漏掉 Computer use 的注册表和面板包。扫描面要盖住无头面，得把 `headless.patch.yml` 一并算进去（今天 denylist 只扫 `cordis.patch.yml`）。

同时给 `checks/release/` 的验包加一条：导出 tarball 的 patch 行集合里不含上述包（防止有人绕过 patch、改 manifest 的方式把它们带出去）。

## 4. 风险与负知识

- **接口不承诺稳定**：`@deepseek-ai/dsh-experimental-*` 是实验面，DSH 小版本内可以改名/改 Config。只进 overlay、不进核心 = 升级 DSH 时爆炸半径被隔离在一份 20 行 YAML 内。
- **`--patch` 相对路径按会话 cwd 解析**（本次实测）：在非仓根 cwd 下 `--patch tools/dev/overlays/debug.overlay.yml` 会被解析成 `<cabinet desk>/tools/dev/overlays/debug.overlay.yml` 而报 `ENOENT`。脚本里一律用绝对路径（`start.sh` 已用 `$repo_root`）。
- **CUA 的系统权限是外部前置**：macOS 辅助功能 + 屏幕录制要在系统设置里授予。这与核心 patch 里禁用的 `permission` / `ui-permission` 不是同一套：CUA 用自己的 `CuaPermissionStore`。工具会不会出现，取决于 `agentPreset` 门，不取决于这两行。在 `preset-ptc` 仍禁用时，用户也切不到 PTC。
- **别把它当「发布能力」**：如果哪天某个能力必须靠 CUA 才能演示，结论应该是「演示档用 dev overlay」，而不是「把 CUA 塞进发行 patch」。

## 5. 本次未验证 / 未做的事

- **Developer tools 三行已经在 Node 24 下跑过 `--dump-config` 并短暂启动**：默认 `node` 是 v22.23.5，不满足 `>=24.9`；把 PATH 指到 nvm 的 v24.23.0 后，绝对路径 `--patch` 能解析出 inspector 三行。同一次启动在打印 web 地址之前输出了 `dsh inspector: devtools://…`，宿主插件的 `apply` 已经跑过。浏览器里的侧栏面板没有点开确认。这三个包不在 `vendor/dsh/node_modules`；当前源码启动靠 `tsconfig.tsx.json` 的 paths。改从已构建的 `lib/` 启动后，同一份 overlay 会在加载阶段找不到它们。
- **CUA 三行跑过 `--dump-config`，没有写进任何 overlay**。官方三行能进组合配置，同时 `preset-ptc`、`permission`、`ui-plugin-manager` 仍是 `disabled: true`。「工具不会挂到席位」仍是 `installCua` 的源码结论：没有建会话去看工具列表。`agentPreset: false` 加绝对 `helperPath` 的一次短暂启动没有报加载错误，只证明包能起来。设置页那两块槽只由已禁用的 `ui-plugin-manager` 声明，`slots.inject` 会一直等，面板不出现；这一次也没有在浏览器里点开。
- **没有改任何 profile 文件**：本机 `~/.dsh` 未动。对 `runtime/harness-home` 只做了抛弃式启动与 `--dump-config`，没有改它的 patch。
- **没有建实施卡**：按 `_backlog/AGENTS.md` 铁律 2，卡片清单不自行开工；这三处落点（CUA 行、默认挂载、门禁断言）等点名后按 issue 卡推进。
