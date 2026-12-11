---
topic: 给冷读这题的人：已锁决定、现行接缝、手册原句、请你别重开的事
intent: 让另一个 agent 不翻聊天记录也能审这题，并只对还没做的两件小事提建议
---

# 审阅上下文：开发者工具只在 `--debug`

先读这份，再读同目录另三份。另三份与这份的「已锁」冲突时，以这份为准，并在建议里点出冲突。这份不改代码。

你要做的事：对「还没做的两件小事」给可执行建议（改哪个文件、改成什么句子、门禁怎么扫），并指出这三份材料里仍然不准的句子。不要改仓库，不要立卡，不要重开下面列出的已锁事项。

## 1. 产品是什么

幕僚台是给管理者用的桌面代理，不是给人开发 DSH 插件的工作台。发行组合只用 DSH 正式发行闭包里的包，自己加上 `cabinet-host`、`cabinet-roster`，再加三档能力预设 `cabinet-general` / `cabinet-external` / `cabinet-sealed`。默认预设是 `cabinet-general`。正本：[`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 文件头，台账：[`docs/contracts/product.md`](../../../docs/contracts/product.md)。

钉在 `dsh-v0.2.2-rc.5`（[`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md)）。`vendor/dsh` 只读。上游自己的分法：**实验** = 能力还可以改、可以撤；**可选** = 要人显式打开；**官方** = 项目在插件页上维护它。三个词互不决定。出处：[`vendor/dsh/packages/experimental/README.md`](../../../vendor/dsh/packages/experimental/README.md)。

幕僚台把左栏「插件」和设置里的插件清单都关了。用户看不到原装 DSH 的「实验性插件」页。相关禁用行（都在核心 patch）：

| id | 行 | 台账里的理由 |
|---|---|---|
| `ui-plugin-manager` | [`cordis.patch.yml:336-337`](../../../packages/dsh-smart-assistant/cordis.patch.yml) | 藏左栏「插件」 |
| `ui-settings-plugins` | `:373-374` | 藏设置「内置插件」 |
| `ui-settings-plugin-inventory` | `:376-377` | 藏插件清单 |
| `ui-trajectory` | `:345-346` | 藏开发者轨迹；`--debug` 的 overlay 再把它设回 `disabled: false` |
| `ui-settings-session-log` | `:394-395` | 藏「上传 Session Log」 |
| `session-log-download` | `:397-398` | 拿掉 `/export` |
| `preset-ptc` 等四个编程预设 | `:285-295` | 避免桌面用户误选编程预设 |
| `ui-agent-preset` | `:361-362` | 藏预设下拉 |

命令行和 profile patch 仍然能管插件。台账写着：开发者可由 profile patch 恢复这些入口。

## 2. 已锁，不要重开

1. **只借用开发者工具这一档。** 同一插件页上其余可选组合（语音、自动审查、会话搜索、持久终端、LiveShare 等）没有单独点名之前，不进 dev overlay，也不进发行包。全表在 [我们到底要干什么](261211-what-we-are-doing.md) §4。
2. **开发者工具留在 `pnpm start -- --debug`，不默认打开。** `captureFetch: true` 会抓请求内容。把三行搬进每次启动都注入的 `profile-patch-dev.yml` 这条路已经否决。[真身与接缝](261211-dev-only-experimental-plugins.md) §3.1 曾经把它写成「按口味选」；那段已收口，不要再当成开放选项。
3. **不改 `vendor/dsh`，不改核心 patch 来「顺便」挂上检查器。** 检查器类实验包不进核心 patch，是 [2026-11-29 运行态留痕决定](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) 已经写明的。
4. **Computer Use 不在这题里。** 否决正本在 [`notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md`](../../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)。不要把它写回这个目录，也不要建议再评一次。
5. **这一轮不立实施卡。** 按 `_backlog/AGENTS.md`，卡片清单不自行开工。建议只写「若要落地，改哪里」，不要建 issue / bug 卡。
6. **不碰 profile 用户层。** `tools/dev/setup.sh` 把 dev overlay 写到 `$DSH_HOME/dev-overlay-<profile>.yml`，由 `--patch` 注入，不写进 profile 自己的 patch。

## 3. 开发者工具现在挂在哪

官方 bundle 是 `@deepseek-ai/dsh-experimental-inspector-profile`。它的 patch 插三行：

| id | 包 | 做什么 |
|---|---|---|
| `experimental-inspector` | `@deepseek-ai/dsh-experimental-inspector` | 宿主把 Chrome DevTools 挂在 `/inspector/devtools`。`captureFetch` 默认就是 `true` |
| `session-inspector` | `@deepseek-ai/dsh-experimental-session-inspector` | 右侧栏的会话原始记录。不依赖被禁用的 `session-log-download` / `ui-settings-session-log`。它不等于恢复 `/export` |
| `client-ui-stats` | `@deepseek-ai/dsh-experimental-client-ui-stats` | 逐 turn / 逐 step 的上下文体积、首 token 延迟、缓存命中。挂在 `conversation.view`，id `stats`，order 40。与 `ui-trajectory` 并列，不是包含 |

真身在 `vendor/dsh/packages/experimental/inspector-profile/`、`inspector/`、`session-inspector/`、`client-ui-stats/`。`client-ui-stats` 不在 `packages/client/ui-stats`。

本仓已经把这三行放进 [`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml)（全文 31 行）。同一份还把 `ui-trajectory` 设回启用，并打开 `cabinet-host.config.diagnosticsCommand`。文件头仍写着旧用法：

```yaml
#   pnpm dsh --profile dev --patch tools/dev/overlays/debug.overlay.yml --port 0
#   pnpm start --fresh -- --patch tools/dev/overlays/debug.overlay.yml
```

脚本现在不走这句。[`tools/dev/start.sh:55`](../../../tools/dev/start.sh) 把 `pnpm start -- --debug` 映成这份 overlay 的**绝对路径** `--patch`。`--fresh` 只是强制新起实例，和这份 overlay 无关。相对路径 `--patch` 按会话 cwd 解析；在非仓根 cwd 下会 `ENOENT`。

每次 `pnpm start` 都会挂的是另一份：[`tools/dev/overlays/profile-patch-dev.yml`](../../../tools/dev/overlays/profile-patch-dev.yml) 里的 `@dsh-dev/tab-diag`（浏览器 Toast / alert / console 黑匣子，标题 `[dev:<port>]`）。检查器不在这份里。

排障四档（目标页把前三档叫「三档」，离线复盘是第四档）：

| 档 | 什么时候在 |
|---|---|
| `@dsh-dev/tab-diag` | 每次 `pnpm start` |
| `/cabinet-diagnostics`；`diagnosticsCommand` 默认关 | 产品里就有命令；开关只在 `--debug` overlay |
| 开发者工具三行 + `ui-trajectory` | 只有 `pnpm start -- --debug` |
| `pnpm diagnose` | 不挂任何插件；[`probes/diagnose/`](../../../probes/diagnose) |

`tools/dev/dev-probe-core.ts` 在 inspector 已挂载时，走 WebSocket `DSHInspector.getCordisTree`（`/inspector/devtools/cdp`）。没挂时返回 `{ ok: false, mounted: false }`。自研探针消费原生面，不重做一份。

## 4. 发行侧今天的事实，和门禁没守住的那一截

`packages/dsh-smart-assistant/` 下的 `cordis.patch.yml` 与 `headless.patch.yml` 都**没有** `experimental-inspector`、`session-inspector`、`client-ui-stats` 这三个包名。「发行不带检查器」是结构事实，不是机械守卫。

Gate 8 的禁止名单在 [`checks/gates/composition.ts:73-82`](../../../checks/gates/composition.ts)，正文是这八个，不含检查器：

- `@deepseek-ai/dsh-tool-session-query`
- `@deepseek-ai/dsh-browser-use`
- `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`
- `@deepseek-ai/dsh-experimental-voice-input-bundle`
- `@deepseek-ai/dsh-directory-picker`
- `@deepseek-ai/dsh-directory-picker-auto`
- `@deepseek-ai/dsh-office-kit`
- `@deepseek-ai/dsh-skill-office`

循环只对核心 `cordis.patch.yml` 的原文做 `includes`（同文件 `:180-184`）。`headlessText` 会被解析（`:198-200`），用来确认 `cabinet-roster` 被禁用、以及和发行物里的 headless patch 不漂移，**不进这个 denylist**。子串 `includes` 会误伤注释：名字出现在注释里也算命中。现有八个名字就是这么扫的。

[2026-11-29 决定](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) 第 20 行写「核心 patch 保持零实验包（门禁 8 机械守卫）」。同一份第 30 行改口了：门禁守的是另一组名字，还不包含检查器三件。**信第 30 行，不要信第 20 行。** 那份决定的 Dev 观测段落也没点名 `client-ui-stats`；以 overlay 文件为准，三行都在。

`checks/release/release-smoke.ts` 会装上发行物里的 `headless.patch.yml`，核对它是否禁用了该禁用的行。它不扫检查器包名。[真身与接缝](261211-dev-only-experimental-plugins.md) §3.2 还写了一条额外想法：给验包加一条「tarball 的 patch 行不含这三个包」。目标页没有把这条收进「还没做的两件」。它是否该留，请你判断。

## 5. 手册现在写错的原句

这些是落地时会碰到的正文，不是还要再调查一遍才能改的东西。

[`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md) 第二节：

- 第一档第 27 行仍写：「打开原生 **Settings → Plugins → Plugin Inventory** 核对实际挂载行与三档预设」。这个入口在产品里是禁用的（上表 `ui-settings-plugin-inventory`）。
- 第二档第 29–32 行仍写旧命令 `pnpm start -- --fresh --patch tools/dev/overlays/debug.overlay.yml`，并只点名了 `ui-trajectory`、`experimental-inspector`、`session-inspector`。没写 `client-ui-stats`，也没写 `pnpm start -- --debug`。
- 同一段还写「按 `Cmd/Ctrl+Shift+.` 打开内嵌 NodeJS Inspector」。这次研究**没有**在浏览器里点开过面板，不要把这句快捷键当成已核对的事实。

[`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md) 里搜不到 `--debug`、`debug.overlay`、`inspector`。题名页把它列为消费者（dev 装配说明的待补章节），章节还没写。[`tools/dev/README.md`](../../../tools/dev/README.md) 第 10 行已经写对：`start.sh` 的 `--debug` 挂载 `overlays/debug.overlay.yml`。

## 6. 这次核对过什么，没核对过什么

核对过：

- 本机默认 `node` 是 v22.23.5，不满足 `>=24.9`。把 PATH 指到 nvm 的 v24.23.0 后，绝对路径 `--patch` 能被 `--dump-config` 解析出 inspector 三行。
- 同一次短暂启动，在打印 web 地址之前输出了 `dsh inspector: devtools://…`（[`inspector/src/host/plugin.ts:169`](../../../vendor/dsh/packages/experimental/inspector/src/host/plugin.ts)）。宿主 `apply` 已经跑过。
- 这三个包不在 `vendor/dsh/node_modules`。当前源码启动靠 `tsx` 读 `tsconfig.tsx.json` 的 paths。从已构建的 `lib/` 启动不会设这条映射，同一份 overlay 会在加载阶段找不到它们。profile 的 `package.json` 只依赖 `dsh-smart-assistant`，实验包不进 profile 自己的 `node_modules`。
- 本机已装 CLI 的版本字符串也是 `0.2.2-rc.5`。没有拿它和钉住的 git SHA 做字节对照。

没核对过：

- 浏览器侧栏、Statistics 、Session Inspector、快捷键都没有点开。
- 没有改 overlay、门禁、核心 patch、`vendor/dsh`、任何 profile。对 `runtime/harness-home` 只做了抛弃式启动与 `--dump-config`。

## 7. 请你回答的问题

只回答这些。每条建议写：改哪个文件、改成什么、为什么、不该动哪里。

1. 排障手册怎么改。`run-ops.md` 第二档换成 `pnpm start -- --debug` 之后，Plugin Inventory 那句、没写上的 `client-ui-stats`、未核对的快捷键，是一并改掉还是另立一件。`dev-loop.md` 该写什么，才不与 `run-ops.md` 和 `tools/dev/README.md` 各写一遍。`debug.overlay.yml` 文件头的旧用法算不算这次手册改动的一部分。
2. 门禁怎么补。是把三个包名追加进 `FORBIDDEN_CORE_PACKAGES`，再让同一个 `includes` 也扫 `headlessText`，还是改成解析后的行。注释里出现包名算不算误伤，要不要顺手改掉现有八个名字的扫法。只扫核心 patch、不扫 dev overlay，这个边界对不对。
3. `checks/release/` 的 tarball 断言要不要留。若留，它补上的是门禁扫不到的哪一条路；若不留，材料 §3.2 那句该怎么改，才不会让下一个人当成待办。
4. 三份材料里还有哪句和上面的文件行号对不上。只报你实际打开过、对不上的那些。
