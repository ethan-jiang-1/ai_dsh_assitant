---
status: 排查中
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1013：Gate 1 / Gate 9 / Gate 10 存在反引号动态导入、裸 `'/tmp'`、别名 `env` 与 `.endsWith()` 后缀白名单绕过

> 严重级别：P1（RE-31 Ch.07 反博弈：违反硬规则 5/9/10 的 6 种常见写法均获全绿 `[]`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Static Gate）｜状态：排查中

## 抓法
格式/别名/后缀绕过矩阵实跑（`architecture-boundary.ts:40`、`safety-isolation.ts:24,34,41-50,74-78`）。

## 现象与现场证据
- 以下 6 项探针全部返回 `[]`：
  - Gate 9：`import { env } from 'node:process'; console.log(env.DSH_HOME)`、`process.env['DSH_' + 'HOME']`、伪路径 `tools/evil/tools/dev/dsh.ts` 读 `process.env.DSH_HOME`。
  - Gate 10：`writeFileSync(join('/tmp', 'leak'), 'x')`（无尾斜杠）、伪路径 `tools/evil/tools/dev/tmp.ts` 写 `'/tmp/leak'`。
  - Gate 1：``const m = await import(`@deepseek-ai/cordis`)``（反引号模板串）。

## 根因（读码确认）
正则漏覆盖反引号与无尾斜杠 `'/tmp'`，未识别 `node:process` 的 `env` 命名导入，且白名单使用 `.endsWith(allowed)` 而非仓库相对路径精确相等。

## 复现
1. 将上述 6 行样本分别喂给 `dshHomeInheritanceProblems`、`scratchPathProblems` 与 `corePurityAndSeatHardcodingProblems`。
2. 全部返回 `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：白名单统一改为精确路径相等 `normalized === allowed`，并迁移 Gate 1/9/10 至 Gate 7/12 已有的 TS AST helper。（代价：覆盖导入别名与模板字符串，维护成本低。）
- 方案 B：最小正则收紧（精确路径 + 反引号 + 裸 `'/tmp'`）。（代价：diff 最小，但动态拼接仍漏。）
