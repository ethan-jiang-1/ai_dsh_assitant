---
status: 排查中
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1071：eval-sdk「剥离根平面工具」的守卫只查 `id: '<tool>'` 字符串，`disabled: true → false` 仍绿

> 严重级别：P2（`tests/checks/eval-harness.test.ts:346-350` 声称 sdk eval 引擎剥离 `tool-bash` 等根平面编码工具，断言却只是 `adapterSrc.toContain("id: 'tool-bash'")`——把 `disabled: true` 改成 `false` 测试照绿）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜状态：排查中

## 抓法
读 `checks/eval/lib/harness-adapter.ts`，在内存里把这 10 个 `disabled: true` 全改成 `disabled: false`，再执行测试里的同一断言表达式 `adapterSrc.includes("id: '<tool>'")`；同时确认该 `it` 块里没有一处出现 `disabled` 字样。

## 现象与现场证据
```
mutated disabled:true count (baseline) = 31
mutated disabled:true count (after flipping the 10 named tools) = 21
assertion `toContain(id: tool)` still passes for all 10 after disabled:false: true
test block mentions `disabled`: false
```

## 根因（读码确认）
`tests/checks/eval-harness.test.ts:346-350` 的循环：

```ts
for (const id of ['tool-bash', ...]) {
  expect(adapterSrc, `eval-sdk.patch.json must disable root-plane "${id}"`).toContain(`id: '${id}'`)
}
```

`toContain` 只证明 id 字面量出现在源码里；不解析对象，不看 `disabled` 的值，也不验证该对象确实被用到 patch 上。被断言的补丁对象在 `checks/eval/lib/harness-adapter.ts:348-377`。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-eval-sdk-disabled-flag.ts`
2. 或手工：把 `harness-adapter.ts:348-377` 里任一 `disabled: true` 改成 `false`，再跑 `pnpm exec tsx checks/test/run.ts --lane checks eval-harness --quiet`，仍绿（本审计未改仓库，探针用内存字符串复算）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把 `eval-sdk.patch.json` 的构造抽成可导出的纯函数，测试 import 它后断言这 10 个 entry 的 `disabled === true`（以及 4 个被保留的 entry 不在 disabled 集）。代价：小。
- 方案 B：测试走真实 `buildSdkEvalPatch()` → 对每个 id 断言 `patch.find(p => p.id === id)?.disabled === true`；并额外断言没有任何 `disabled !== true` 的 `tool-bash` 副本。代价：小。
- 方案 C（最小）：把断言改成 `toMatch(new RegExp(\`\\{ id: '${id}', disabled: true \\}\`))`。代价：仍绑源码排版，但至少看住了 `disabled` 值。
