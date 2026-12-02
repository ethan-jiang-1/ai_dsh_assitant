---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-144：Lite-IFC 污点追踪存在三处绕过：父目录 `grep`/`glob`、子代理回传洗白与 `session_recall` 读 `cabinet-sealed` 均不置位污点

> 严重级别：P1（动态 Lite-IFC 外发审批与记忆防投毒门控被系统性绕过）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A（推荐：三点同步收口）**：
  1. 在 `ifc-hooks.ts:437-443` 对 `grep`/`glob` 增加双向覆盖判定（`isInsideDir(canonical, dir) || isInsideDir(dir, canonical)`）；
  2. 对非隔离专席的通用子代理，在子代理置位污点时同步沿 `parentChain` 向上传播（保留 V5 专席子代理通过 `propagateDispatchResultTaint` 的精准专事隔离边界）；
  3. 在 `verify-tool.ts:404-417` 命中 `preset === 'cabinet-sealed'`（或高密级/未知会话）时同步调用 `host.taint.markConfidential(sid, 'session_recall:sealed-session')`。
  代价：父目录粗粒度 `grep` 会更保守地置位污点，可能略增合法审批次数（符合宁审勿漏的 Lite-IFC 原则）。
- **方案 B（在 `tools/post-execute` 解析 `grep`/`glob` 实际命中文件路径与子代理结果再按需回传）**：优点：减少父目录 `grep` 未命中机密文件时的误打标；缺点：强依赖上游 `tool-fs-search` 文本输出格式，截断或改版时易漏判。
