---
topic: 开发期启动标签页故障定位工具链改造方案与架构边界权衡
intent: 给出遵守 vendor/dsh 只读、双 home、Gate 7b 行数预算与零重包的四项可落地改进方案
---

# 开发期故障快速定位改进方案与取舍

## 设计红线（本仓既定约束，不可越线）

1. **`vendor/dsh` 绝对只读**：所有手段只能落在 `tools/dev/`、`probes/`、本包 `packages/dsh-smart-assistant/src/` 或组合配置，绝不改 `vendor/dsh/`。
2. **开发观测不污染发布包（[2026-11-29 Observability Note](../../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)）**：实验/深潜能力优先走 `tools/dev/`、`probes/` 或条件启用的 dev 通道；生产客户端代码须严守 Gate 7b 逻辑 TS `<= 3,000` 行上限（当前已逼近预算需格外克制，大块诊断能力应放 `host` / `probes` / `tools`，而非塞进 `src/client/`）。
3. **不建独立于 DSH 的重型平台或第二事实源**：不另起独立后台进程/数据库；复用现有 `runtime/state/start/`、`cabinet-host.log`、`probes/diagnose/` 与原生会话事件。
4. **面对浏览器的真实安全边界**：Agent 不应假设能直接 CDP 接管用户日常手工打开的浏览器标签页；正确接缝是**服务端锁/进程/日志总览 + 插件客户端（及开发态 DOM 观测）轻量向宿主上报最近事件**。

---

## 四项核心改进方案（按收益/复杂度排序）

### 方案 1（P0 · 止血根因）：修复 `tools/dev/instance.mjs` + `start.sh` 沙箱失明与幽灵实例清理

- **解决什么**：彻底消灭「`pnpm start` 在沙箱内看不见活着的老进程，导致双进程争抢 `runtime/harness-home` `session.lock`」这一自造事故。
- **具体做法**：
  1. **`instance.mjs` `pidAlive` 脱敏降级而不误判为死**：
     - 先用 `process.kill(pid, 0)`；
     - 再尝试 `ps -p <pid> -o command=`；
     - **关键修复**：若 `ps` 因沙箱权限（`EPERM` / `Operation not permitted`）失败而非 `ESRCH`，**不要直接 `return false`**，改走两步等价校验：
       a) 若有 `entry.url`，带超时发轻量 HTTP `GET`（如 `/api/cabinet.state` 或根路径 HEAD）确认端口仍在响应且属于当前实例；
       b) 或使用 `lsof -p <pid>`（实测在当前沙箱可用）校验其打开了 `runtime/harness-home` / `dsh` 二进制或 `node` 进程路径。
     - 保持 `BUG-266` 防 PID 复用守卫：`ps` 可用时仍强验命令行；`ps` 被 `EPERM` 拦截时才回退到 HTTP/打开目录句柄校验（两者结合比单看 `ps` 更稳，绝不误杀无关 PID）。
  2. **`start.sh` 启动前加「home 锁争抢兜底扫描」**：
     - 即使 `instance-dev-*.json` 被覆盖或丢失，在启动新 `dsh` 前用 `lsof` 扫一遍 `runtime/harness-home/sessions/` 下是否已有活进程占着 `session.lock`（仅限当前 repo 的 `runtime/harness-home`，严格遵守双 home 铁律）。若有且不是要复用的实例，自动清理或明确报错阻断，绝不盲目叠起第二个同 home 实例。
  3. **清理测试账本残留**：修复 `tests/checks/dev-instance-cli.test.mjs` 的 `finally`，测试结束时同步删掉临时创建的 `instance-dev-*.json`（当前 `runtime/state/start/` 已积累约 50 个废文件）。
- **收益 / 代价**：极小改动（~40–60 行），零客户端体积增量，直接根除「双进程锁死会话」类高频事故。

---

### 方案 2（P0 · 1 秒看清活态现场）：新增 `pnpm diagnose --live`（活态实例 + 锁 + 日志一键全景探针）

- **解决什么**：当用户说「你刚启的那个 Tab 报错了，看看发生了什么」，Agent 不再需要手动拼 10 条 `lsof` / `ls` / `zstd` / `cat` 命令，**一条命令在 1 秒内出全貌**。
- **具体做法**（扩展现有 `probes/diagnose/diagnose-probe.mjs` 或 `tools/dev/status.mjs` 供 `pnpm diagnose --live [--json]` 调用，严格只读）：
  1. **活实例账本与真实进程对照**：读取 `runtime/state/start/instance-*.json`，并与 `lsof` 实际打开 `runtime/harness-home` 的监听进程交叉比对——**立刻标红「账本之外的幽灵进程」**（如本次 PID `85389` on `:56997` vs 账本 `8869` on `:65532`）。
  2. **实时 `session.lock` 持有映射表**：扫描 `runtime/harness-home/sessions/**/session.lock`，用 `lsof` 查出每把锁当前被哪个 PID / fd 持有，并自动反查 `cabinet.yaml`（哪个席位 `chief`/`secretary`…）与 `matters.json`（哪个专事标题）以及 `projcache` 里的会话标题与最后修改时间。
     - 本次事故下，这条命令第一行就会直接打印：`⚠️ CONFLICT RISK: session-05ca59d4 (chief · 私人主理人) locked by pid 85389 (:56997, NOT current instance 8869 on :65532)`！
  3. **活态 HTTP 探测**：对当前实例 URL 发一次只读 `GET /api/cabinet.state` 与最近日志/状态检查，确认前端路由与宿主机通信是否健康。
  4. **时间窗三源日志汇总**：自动把最近 N 分钟内变更的 `session.*.jsonl.zstd`、`runtime/state/start/server.log` 尾部、`runtime/harness-home/logs/cabinet-host.log` 尾部按时间顺序拼在一起。
- **收益 / 代价**：全部写在 `probes/diagnose/`（零影响生产包与 Gate 7b），复用现有 `diagnose-core.mjs` 的 `readManifestLite`、`sanitizeMatters` 与 `.zstd` 解码器，开发成本低、复用度极高。

---

### 方案 3（P1 · 看清「浏览器 Tab 里发生了什么」）：轻量 Dev Client 黑匣子（前端异常 + Toast + API 失败回传宿主）

- **解决什么**：填补最大的一块盲区——**后端没报错/没落盘，但用户在浏览器里确实看到了弹窗/红字/页面异常**（包括插件 Toast、HTTP `/api/cabinet.*` 非 2xx、JS 未捕获错误，甚至 DSH 原生弹窗如 `error.sessionInUse`）。
- **设计要点（必须极薄、不碰 `vendor/dsh`、不涨 Gate 7b 预算）**：
  1. **采集面（Client 侧，尽量 ~30–50 行，或独立注入在 dev/可选模块）**：
     - 拦截插件自己的三类信号：`showCabinetToast`（tone 为 `warning`/`err` 时）、`CabinetApiError`（`/api/cabinet.*` 失败）、以及 `window.addEventListener('error' | 'unhandledrejection')`。
     - **关于 DSH 原生 Toast（如本次 `InputBar.tsx` 弹的 `error.sessionInUse`）**：因为不能改 `vendor/dsh`，又希望在「原生报错弹窗出现」时宿主也知道，可在客户端挂一个极轻的 `MutationObserver`（仅观察 `role="alert"` / `[data-sonner-toast]` / 含原生 toast 类名或文本变化且仅在 dev/诊断开启时上报），把最近弹窗文案、当前 `location.pathname` / `sessionId`、时间戳上报出来！
     - 上报节流与脱敏：仅在错误/警告发生时用 `navigator.sendBeacon` 或 `fetch('/api/cabinet.client-event', { keepalive: true })` 异步发给宿主，失败静默忽略，绝不干扰正常交互。
  2. **接收与落盘面（Host 侧）**：
     - Host 新增有界内存环（如最近 50 条）+ 写入 `<DSH_HOME>/logs/cabinet-client.log`（或带前缀记入 `<DSH_HOME>/logs/cabinet-host.log`，走现有 `redactLogText` 与 256 KiB 轮转，Gate 9/10/11 全合规）。
     - 也可把「在途 DSH 核心 Logger 级别」稍微放宽（**仅 dev 模式或显式开关**）：在 `observability.ts` 里区分「产品日志（`cabinet:*`）」与「dev 排障镜像（同时记录核心 `error` 级 `session-controller` / `typert` / `agent` 日志到单独有界 dev 日志）」，解决 `app-boot` 释放后 DSH 核心异常无处可查的问题。
  3. **消费面**：`pnpm diagnose --live` 和 `/cabinet-diagnostics logs` 自动把最近客户端弹窗/报错和服务端日志按时间轴拼在一起。
- **取舍与 Gate 7b 提醒**：
  - `src/client/` 逻辑代码受 Gate 7b `<= 3,000` 行硬预算约束，所以客户端上报桥必须极度精简（或顺便做客户端精简拆包），并且绝对不做全量点击流录像（只报错误、警告 Toast、失败请求与路由/会话切换锚点）。

---

### 方案 4（P1/P2 · 消除「看错 Tab / 联调上下文丢失」）：`pnpm start` 体验与开发态观测增强

- **解决什么**：降低人类在多个浏览器标签页之间切换时的认知负担，并让 `debug.overlay.yml` 的能力真正「可被 Agent 读取」。
- **可选点（可按需单选）**：
  1. **Dev 模式在 `document.title` 或微弱角标体现端口/Home 标识**（仅当 `dshHome` 是隔离 dev home 时，或由 dev overlay 注入）：一眼分清 `:56997` 旧 Tab vs `:65532` 新 Tab。
  2. **浏览器 `pnpm start` 默认带或不带 `debug.overlay.yml`**：目前 `debug.overlay.yml` 只有手工加 `-- --patch tools/dev/overlays/debug.overlay.yml` 才启用；可以考虑提供 `pnpm start:debug` 或在环境变量开关下默认开启，同时配合 `/api/cabinet.client-event` 让信息不仅留在 `Cmd+Shift+.` 里，也能被终端里的 Agent 读到。
  3. **补充一份「如果已知道具体 URL，一键抓当前 Tab 渲染照」说明**：`pnpm shots <url>`（`probes/cdp/webui-shots.mjs`）其实已经存在，但它新开的是无痕/临时 Chrome Profile，看不到用户已经点击进入的那个本地内存态——这一点要在工具文档里写透，避免团队误以为 CDP `shots` 能代替客户端黑匣子。

---

## 三、推荐落地顺序（ROI 最高路径）

| 阶段 | 做什么 | 预计体量 | 立即解决的痛点 |
|---|---|---|---|
| **第 1 步（立即可修）** | 方案 1（修 `instance.mjs` `EPERM` 降级 + `start.sh` 锁清理 + 清 test ledger） | ~60 行脚本 + 单测 | 消除「每次 Agent 跑 `pnpm start` 就漏杀旧进程、必撞 `session.lock`」的当前真 Bug |
| **第 2 步（最高复利）** | 方案 2（`pnpm diagnose --live [--json]`） | ~150–250 行（纯 `probes/diagnose/`） | Agent 1 条命令 1 秒拿全「活进程 + 端口 + `session.lock` 归属 + 最近会话/宿主日志」 |
| **第 3 步（补齐前端黑盒）** | 方案 3（极薄 Client 错误/Toast 黑匣子 → Host 环形日志，接入 `--live`） | Host ~60 行 + Client ~35 行 | 人类看到任何弹窗/白屏/请求失败切回来说一声，Agent 直接读到准确时间、Toast 原文、错误码与会话 ID |
| **第 4 步（按需增强）** | 方案 4（dev 端口标识 / `pnpm start:debug`） | ~20–30 行 | 减少多 Tab 混淆 |

> 结论：当前工具链并非空白——`diagnose-core`、`cabinet-host.log`、`webui-shots`、`debug.overlay.yml` 都已经在了，**但它们把「离线事后复盘」和「开发者自测」照顾得很好，却独缺「人正在用刚启动的活 Tab、出了没落盘的瞬间故障（锁冲突 / 前端弹窗）时，Agent 一键透视活态现场」这最后一段闭环。** 优先把第 1–3 步接上，今后这种双 Tab 协作排障基本可以做到一条命令秒定位。
