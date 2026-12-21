---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-818：`loadDispatchRecords` 不校验可选字段形状：`steps: "not-an-array"` 返回 ok，随后 append/客户端 `.filter` 抛 TypeError

> 严重级别：P2（手改/损坏/旧版 dispatches.json 只要通过 8 个必填字段校验，steps 非数组也会当合法记录加载；下一次 appendDispatchStep 抛 `(record.steps ?? []).map is not a function`，客户端 steps.filter 同样崩溃）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

畸形输入：写 dispatches.json 一条 running 记录但 `steps: "not-an-array"`，load 后调 appendDispatchStep。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-dispatch-shape.ts
```

## 现象与现场证据

```
load kind = ok len=1
append threw: (record.steps ?? []).map is not a function
load2 kind = ok
```

- `core/roster/dispatches.ts:33-44` 的 isDispatchRecord 只查 8 个必填字段；`:46-57` 的 loadDispatchRecords；`:21-29` 的 appendDispatchStep 直接 `.map`。
- `client/conversation/session-views.tsx:360-362` 的 `d.steps.map` 也假设是数组。
- 相反证据：validator 存在（拒绝畸形是设计目标），但没有可选字段形状的用例。

## 根因（读码确认）

- 只校验必填字段类型；可选字段 `steps` 等未验形状，消费点都假设是数组。

## 复现

1. 写 dispatches.json：一条 status=running 的记录，`steps:"not-an-array"`。
2. `loadDispatchRecords(dir)` → `kind === 'ok'`。
3. `appendDispatchStep(loaded.value[0],'x','running')` → TypeError。
4. 或 `steps:[{label:123}]` 加载 → 客户端 `steps.filter(...)` 得 undefined.status。

## 修复方案（候选，未选定）

- 方案 A：isDispatchRecord 递归校验 steps 是数组且每项 `{label:string,status:string,at:string}`，可选字段逐一类型检查（代价：略繁琐）。
- 方案 B：加载时规范化（非数组 steps → []，非法元素丢弃）并给 warning（代价：静默修复需日志）。
- 方案 C：appendDispatchStep/客户端防御性 Array.isArray（代价：只修崩溃点，其他消费点仍需补）。
