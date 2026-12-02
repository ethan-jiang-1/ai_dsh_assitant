---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-143：`checkHardGuardSync` 放行 `cabinet-external` 读写 `shared/` 控制面文件及直写自身 `SOUL.md`/`MEMORY.md`

> 严重级别：P1（控制面与记忆防投毒边界缺口）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) §一.2 与 §一.6 规定直接接触不可信公网输入的 `cabinet-external` 须受严格读写围栏隔离，不得静默改写长期记忆或操纵控制面。实测表明 `checkHardGuardSync` 对 `cabinet-external` 放行 `write`/`edit` `shared/routines.json`、`shared/matters.json`、`shared/memory-proposals.json`、自身 `SOUL.md` 与 `MEMORY.md`（以及读取可能含内密专事摘要的 `shared/matters.json`）；且对全部席位均未硬拒底层文件工具直写 `cabinet.yaml`、`dispatches.json`、`audit/ifc-approvals.jsonl` 与 `advisors/*/SOUL.md`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts`（第 5 节）实测 `cabinet-external` 席位调用 `checkHardGuardSync`：

- `ext write shared/routines.json: ALLOWED (BYPASS!)`（写入的例程 prompt 可由宿主投影到主理人席以用户信任级执行）
- `ext write shared/matters.json: ALLOWED (BYPASS!)` / `ext read shared/matters.json: ALLOWED`（可读取或篡改跨席专事台账与摘要）
- `ext write shared/memory-proposals.json: ALLOWED (BYPASS!)`（可伪造 `origin: 'user-explicit', untrustedContext: false` 绕过 `remember_preference` 防注入过滤）
- `ext write own SOUL.md: ALLOWED (BYPASS!)`（网页提示注入可直接持久化改写本席系统提示）
- `ext write own MEMORY.md: ALLOWED (BYPASS!)`（外联席可绕过 `memory-proposals.json` 轻确认队列持久化写入记忆）

## 根因（读码确认）

1. [guard.ts:190-195](../../packages/cabinet-core/src/ifc/guard.ts#L190-L195)：外联档正向白名单 `allowedExternal` 直接放行整个 `join(dataDirCanonical, 'shared')`（仅排除了 `confidential/`）和整个 `ownAdvisorCanonical`，既未区分读/写，也未排除宿主机器拥有状态文件（`*.json`）与人设文件（`SOUL.md`）。
2. [guard.ts:206-216](../../packages/cabinet-core/src/ifc/guard.ts#L206-L216)（5d 节）：仅硬拒 `USER.md` 与 `shared/MEMORY.md` 的 `write`/`edit`，漏掉了所有其他宿主控制面文件（`cabinet.yaml`、`dispatches.json`、`audit/**`、`shared/*.json`、`advisors/*/SOUL.md`）以及外联档/污点会话直写 `advisors/*/MEMORY.md`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts`。
2. 观察第 5 节输出：外联席对 `shared/routines.json`、`shared/matters.json`、`shared/memory-proposals.json`、自身 `SOUL.md` 与 `MEMORY.md` 的写入全部返回 `undefined`（放行）。
3. 在运行态中，外联席调用 `write({ file_path: '<cabinetHome>/shared/routines.json', ... })` 或改写自身 `SOUL.md` 时，双防线均不拦截。

## 修复方案（选定）

- **方案 A（推荐：控制面只读 + 外联档最小权限收紧）**：在 `checkHardGuardSync` 第 5d 节对**全部席位**硬拒 `write`/`edit` 任何宿主机器拥有文件与人设文件（`cabinet.yaml`、`dispatches.json`、`audit/**`、`shared/*.json`、`advisors/*/SOUL.md`）；对外联档（及 `untrustedInput` 污点会话）进一步硬拒直写 `advisors/*/MEMORY.md`，并将外联档对 `shared/` 的可读白名单收窄为仅 `shared/MEMORY.md`（禁止读取 `shared/matters.json` 等含内密摘要的状态文件）。代价：需核查单测与技能说明，确认无合法流程要求模型用 `write` 直改 `SOUL.md` 或 `shared/*.json`。
- **方案 B（`<dataDir>` 全局只读，仅放行 `deskDir` 与干净会话本席 `topics/`/`MEMORY.md`）**：统一以白名单方式限制模型文件写入范围，避免未来新增控制面 JSON 文件再次漏配。代价：需明确协调席/内密席对本席 `MEMORY.md` 写入是否保持开放或迁至专用工具。

## 修好定义

1. 外联档：读仍可达共享非机密笔记，写只允许干净工作台与显式 read-write 授权目录。
2. 所有档位：`cabinet.yaml`、`dispatches.json`、`audit/**`、`shared/*.json`、`advisors/*/{SOUL,MEMORY}.md` 的文件工具写入一律硬拒并给出三段式理由。
3. 测试：外联写 `shared/routines.json` / 自身 `SOUL.md` / `cabinet.yaml` 被拒；写交付目录放行；`shared/MEMORY.md` 仍按原规则硬拒。

## 验收证据

- 代码：外联档白名单按读/写分权（写只到工作台与 read-write 授权）；新增宿主控制面禁写集（`cabinet.yaml`、`dispatches.json`、`audit/**`、`shared/*.json`、`advisors/*/{SOUL,MEMORY}.md`），三处分支统一三段式拒绝。
- 单测：`tests/core/ifc-and-calc.spec.ts` 断言外联写 `shared/routines.json`、自身 `SOUL.md`、`cabinet.yaml` 均被拒，读 `shared/routines.json` 放行，写交付目录放行，`shared/MEMORY.md` 仍拒。
