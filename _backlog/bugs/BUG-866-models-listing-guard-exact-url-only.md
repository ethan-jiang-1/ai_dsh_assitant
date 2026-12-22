---
status: 排查中
severity: P2
opened: 2026-12-22
source: gate
---

# BUG-866：`installOfficialListingGuard` 只按字面 URL 相等拦截：`/models?limit=10`、`/models/`、`http://…/models` 都放行

> 严重级别：P2（非 live 车道的官方 `/models` 生产网络绊线可被 query/尾斜杠/http 拼写绕过）｜发现：2026-12-22（Round-5 门禁元验证）｜状态：排查中

## 抓法

Round-5 门禁元验证：在 Vitest 里加载真实 `checks/test/preload.ts` 的 `installOfficialListingGuard`（`isLiveRun: () => false`），用假 fetch 计数器测四种 URL 拼写。

```
ASSISTANT_VITEST_RUN_DIR=/Users/bowhead/ai_dsh_assitant/runtime/tmp/scratch/round5/gates/vitest-home node_modules/.bin/vitest run --config runtime/tmp/scratch/round5/gates/vitest.listing.config.ts --reporter=verbose
```

## 现象与现场证据

```
PROBE https://api.deepseek.com/models -> blocked
PROBE https://api.deepseek.com/models?limit=10 -> forwarded=1 NOT_BLOCKED
PROBE https://api.deepseek.com/models/ -> forwarded=1 NOT_BLOCKED
PROBE http://api.deepseek.com/models -> forwarded=1 NOT_BLOCKED
```

- 源码：`checks/test/preload.ts:67` `if (url === OFFICIAL_MODEL_LISTING_URL && !isLive())`，`:29` 常量是字面 `https://api.deepseek.com/models`；`url` 是 `fetch` 的原始 `input`/`input.href`，未做 URL 归一化。
- 合同：`docs/testing.md:12`「`checks/test/preload.ts` 统一清理宿主机代理环境变量并阻断非 `live` 车道误触官方 `/models`」；`preload.ts:5` docblock 同句。

## 根因（读码确认）

按字符串全等而不是按 URL 的 hostname+pathname 判等，query/尾斜杠/scheme 变体直接绕过；`Request`/`URL` 对象的 href 也未必等于常量。

## 复现

1. 非 live suite 调 `fetch('https://api.deepseek.com/models?limit=10')`（或尾斜杠、http）。
2. `url === OFFICIAL_MODEL_LISTING_URL` 为 false → 原 fetch 被调用。
3. 生产 `/models` listing 从单测发出网络请求，绊线没响。

## 修复方案（候选，未选定）

- 方案 A：`new URL(url)`，比 `hostname === 'api.deepseek.com'` 且 pathname 归一 `/models`（允许尾斜杠），忽略 query/protocol（或限 https）。代价：镜像 host 不拦。
- 方案 B：正则 `/^https?:\/\/api\.deepseek\.com\/models(?:\/|\?|#|$)/`。代价：userinfo/编码/大小写拼写不如 URL parser 稳。
- 方案 C：任何 `Request`/`URL`/字符串形态先取 URL 再比 hostname+pathname。代价：略宽，但这是测试绊线不是安全边界。
