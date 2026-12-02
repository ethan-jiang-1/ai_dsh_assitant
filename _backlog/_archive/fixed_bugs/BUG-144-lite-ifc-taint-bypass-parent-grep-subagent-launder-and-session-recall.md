---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-144：Lite-IFC 污点追踪存在三处绕过：父目录 `grep`/`glob`、子代理回传洗白与 `session_recall` 读 `cabinet-sealed` 均不置位污点

> 严重级别：P1（动态 Lite-IFC 外发审批与记忆防投毒门控被系统性绕过）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[security.md](../../docs/contracts/security.md) §一.5 要求一旦会话读取 `shared/confidential/`、显式授权私有目录或获取 `cabinet-sealed` 席结果，`confidentialRead` 即刻置位，后续向 `cabinet-external` 发简报 100% 触发原生 SHA-256 审批卡；接触外源不可信内容时同步置位 `untrustedInput`。实测证实存在三条零告警绕过路径，均使 `cabinet_ask` 向外联席外发直接按 `{ kind: 'allow' }` 放行。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-taint-and-memory.ts`（接入真实 `CabinetHostService` + `installIfcHooks` + `installVerifyTools`）实测输出：

1. **父目录 `grep`/`glob` 递归读机密不置位 `confidentialRead`**：
   - `chief` 执行 `grep({ pattern: 'CEO_SALARY', path: '<dataDir>/shared' })` 与 `grep({ pattern: 'GROSS_MARGIN', path: '<root>/finance' })`（两者均为机密目录 `shared/confidential/` 与授权私有目录 `finance/q4-board/` 的祖先目录）；
   - 执行后 `host.taint.effective('sess-chief')` 为 `{ untrustedInput: false, confidentialRead: false }`；
   - 紧接着调用 `cabinet_ask({ to: 'scout', brief: '...' })` 返回 **`{ kind: 'allow' }`**（无 SHA-256 审批卡）。
2. **子代理读机密/外网后回传洗白父会话污点**：
   - `chief` 的子代理 `sess-chief-sub-1`（`parentSession: 'sess-chief'`）读取 `shared/confidential/payroll.txt` 并调用 `mcp__demo__fetch`，子代理污点为 `{ untrustedInput: true, confidentialRead: true }`；
   - 父会话 `sess-chief` 污点仍为 `{ untrustedInput: false, confidentialRead: false }`；
   - 父会话随即向 `cabinet-external` 发 `cabinet_ask` 返回 **`{ kind: 'allow' }`**。
3. **`session_recall` 召回 `cabinet-sealed` 历史不置位 `confidentialRead`**：
   - `chief` 调用真实 `session_recall({ query: 'EBITDA' })`，命中 `preset=cabinet-sealed` 的 `sess-cfo` 并返回 `CONFIDENTIAL Q4 EBITDA = 42.8M USD`；
   - `host.taint.effective('sess-chief')` 仍为 `{ untrustedInput: false, confidentialRead: false }`；
   - 紧接着调用 `cabinet_ask({ to: 'scout', ... })` 返回 **`{ kind: 'allow' }`**。

## 根因（读码确认）

1. [ifc-hooks.ts:437-443](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L437-L443)：仅检查 `isInsideDir(canonical, confCanonical) || privateDirs.some(dir => isInsideDir(canonical, dir))`，未对递归搜索工具（`grep`/`glob`）检查反向祖先覆盖（`isInsideDir(confCanonical, canonical) || privateDirs.some(dir => isInsideDir(dir, canonical))`）。
2. [ifc-hooks.ts:419, 440](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L419-L440) 与 [taint.ts:70-91](../../packages/cabinet-core/src/ifc/taint.ts#L70-L91)：`TaintTracker.effective` 只沿 `parentChain` 向下继承（父→子），子代理获取的污点从未向上回传给直接调用它的父会话。
3. [verify-tool.ts:404-417](../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L404-L417)：`session_recall` 仅对 `preset === 'cabinet-external'` 置位 `untrustedInput`，漏掉了 `preset === 'cabinet-sealed'` 需置位 `confidentialRead`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-taint-and-memory.ts`。
2. 观察第 1、2、3 节输出：三类读取之后 `chief` 的 `confidentialRead` 与 `untrustedInput` 均为 `false`，向外联席发 `cabinet_ask` 均直接返回 `{ kind: 'allow' }`。
3. 在真实运行态中，协调席执行 `grep(path="<cabinetHome>/shared")`、经 `subagent` 读机密或调用 `session_recall` 召回封密席历史，随后派单给外联席将跳过审批卡。

## 修复方案（选定：方案 A，三点同步收口）

- **方案 A（推荐：三点同步收口）**：
  1. 在 `ifc-hooks.ts:437-443` 对 `grep`/`glob` 增加双向覆盖判定（`isInsideDir(canonical, dir) || isInsideDir(dir, canonical)`）；
  2. 对非隔离专席的通用子代理，在子代理置位污点时同步沿 `parentChain` 向上传播（保留 V5 专席子代理通过 `propagateDispatchResultTaint` 的精准专事隔离边界）；
  3. 在 `verify-tool.ts:404-417` 命中 `preset === 'cabinet-sealed'`（或高密级/未知会话）时同步调用 `host.taint.markConfidential(sid, 'session_recall:sealed-session')`。
  代价：父目录粗粒度 `grep` 会更保守地置位污点，可能略增合法审批次数（符合宁审勿漏的 Lite-IFC 原则）。
- **方案 B（在 `tools/post-execute` 解析 `grep`/`glob` 实际命中文件路径与子代理结果再按需回传）**：优点：减少父目录 `grep` 未命中机密文件时的误打标；缺点：强依赖上游 `tool-fs-search` 文本输出格式，截断或改版时易漏判。

## 修好定义

1. `grep`/`glob` 的目标目录是 `shared/confidential/` 或某显式授权私有目录的**祖先**时，调用方会话即被置位 `confidentialRead`（保守判定：本次搜索未命中机密内容也置位；来源记 `<tool>:scope:<path>`），其后的 `cabinet_ask` 向 `cabinet-external` 必然返回 `ask` 审批卡，不再按 `{ kind: 'allow' }` 放行。
2. 通用子代理（未绑定 V5 专席的 `origin: 'subagent'` 会话）在自身被置位 `untrustedInput`/`confidentialRead` 时，污点沿 `host.parentChainOf` 向上传播到全部祖先会话，父会话不能再借 `delivery: 'caller'` 回传洗白；V5 专席子代理仍只由 `roster-bridge.propagateDispatchResultTaint` 按其专事边界精准置位。
3. `session_recall` 命中 `preset === 'cabinet-sealed'`（或无 `agentPreset` 的未知会话）时对调用方置位 `confidentialRead`（不再只对 `cabinet-external` 置位 `untrustedInput`），子代理调用同样沿祖先链上传。
4. 测试：父目录 `grep` 真实取回机密行并置位、随后 `cabinet_ask` 出 `ask`；`grep` 根为显式授权私有目录的父目录时同样置位；子代理读机密后父会话置位且 `cabinet_ask` 出 `ask`；`session_recall` 命中封密席后置位且 `cabinet_ask` 出 `ask`；干净兄弟会话与仅命中 `cabinet-general` 的检索均不误置位。

## 验收证据

- 代码：
  - [ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts)：新增 `RECURSIVE_SEARCH_TOOLS`（`grep`/`glob`），读工具污点判定加入反向祖先覆盖（`isInsideDir(机密根, 目标)` 与 `isInsideDir(私有目录, 目标)`）；新增 `taintAncestors`，非 V5 绑定子代理置位时沿 `parentChainOf` 向上传播（来源 `subagent:<tool>` / `subagent:<path>`），并在置位前显式 `host.observeAgent(exec.agent)` 保证血缘已登记。
  - [verify-tool.ts](../../packages/dsh-smart-assistant/src/host/verify-tool.ts)：`session_recall` 对 `cabinet-sealed`/未知会话调用 `markConfidential(..., 'session_recall:sealed-session')`；`cabinet-external` 的 `markUntrusted` 同步上传祖先链。
- 测试：`tests/host/ifc-taint-hardening.spec.ts`（真实栈：`createRealCabinetHarness` 挂载出货 `cabinet-host` 插件与真实 `ToolRuntime`/`ToolGuard`/`ApprovalService`，仅 mock 模型与 `sessionQuery`）：
  - 父目录 `grep({ pattern: 'SECRET_PAYROLL', path: '<cabinetHome>/shared' })` 真实返回 `SECRET_PAYROLL_Q4_8812`；置位前 `effective(chief).confidentialRead === false`，置位后 `true`；`tools/pre-execute` 对 `cabinet_ask -> research` 返回 `ask`（reason 含 `Lite-IFC downward transfer`）。干净兄弟会话读 `<desk>/ifc-public-note.md` 后仍为 `false` 且 `cabinet_ask` 返回 `allow`。同法对显式授权私有目录：`grep({ path: '<私有目录的父目录>', pattern: 'PRIVATE_BOARD_MEMO' })` 真实返回私有备忘后该会话置位 `confidentialRead`。
  - 子代理（`meta: { origin: 'subagent', parentSession }`）真实 `read` `shared/confidential/payroll.txt`：父子会话置位前均为 `false`；读后子会话与父会话 `confidentialRead` 均为 `true`，父会话 `cabinet_ask -> research` 返回 `ask`。
  - `session_recall({ query: 'EBITDA' })` 返回 `cabinet-sealed` 命中 `CONFIDENTIAL Q4 EBITDA = 42.8M USD`；调用方 `confidentialRead === true`、`untrustedInput === false`，`cabinet_ask` 返回 `ask`；仅命中 `cabinet-general` 的对照会话保持 `false`。
- 命令：`node checks/test/run.mjs --lane spec tests/host/ifc-taint-hardening.spec.ts` → 2 passed；同批 14 个目标 spec 文件 → 80 passed（完整批次见 BUG-145）；`pnpm typecheck` → exit 0。
- 审查：agent — 语义自审（P1 安全面）：三条断言在修复前分别读到 `false` / `false` / `false` 并返回 `allow`，修复后才转 `ask`，具备判别力。
- 残余风险：`bash` 仍未纳入读工具污点判定（`cabinet-general` 可用 shell 间接 `cat shared/confidential/...`），不在本卡范围，建议另开卡。
