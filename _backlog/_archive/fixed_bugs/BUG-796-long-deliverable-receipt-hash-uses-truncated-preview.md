---
status: 已修
severity: P2
opened: 2026-12-21
source: e2e
---

# BUG-796：>262,144 字符的交付物：回执按全文 SHA 签发、列表按截断预览比对 → host-recomputed 回执永不匹配

> 严重级别：P2（verify_deliverable 返回 ok 且回执已落盘，但 listDeliverableBundles 的 verified 仍为 false，SourceLinkedReader 不显示「已机械复核」；256 KB 以上的长报告稳定复现）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

e2e：真实 harness 里构造 280,021 字符 README，verify_deliverable 后读 listDeliverableBundles / readDeliverableFile。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe9.ts
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe9b.ts
```

## 现象与现场证据

```
markdown length 280021
isError false value {"ok":true,...,"issues":[]}
receipt via full text: true
readDeliverableFile truncated true 262173
receipt via readDeliverableFile: false
bundle primary length 262173
receipt via bundle.primaryContent: false
listed [{"dir":"deliverables/bigdoc","verified":false}]
```

- `core/verify/reader.ts:31,50-53,123,146,183-184`：`MAX_READ_CHARS=262144`，truncateText 追加哨兵。
- `host/host-fs-gateway.ts:297-316`：`readMatchingHostVerificationReceipt` 用 readVerifiedFile 的截断文本比 SHA，不等就 `return undefined`。
- `host/verify-tool.ts:1194-1199`：回执 `contentSha256` 是全文 markdown。
- 相反证据：`round1-s4-verify-receipt.spec.ts` 只用 ~30 字符小文档。

## 根因（读码确认）

- 同一份内容存在「全文」与「截断预览 + 哨兵」两种表示；回执写入用全文，匹配读取用预览 → SHA 永不相等。`assessSeatVerification` 的 documentText 也是截断预览。

## 复现

1. 构造 280,021 字符 README（如 `'数据行 1,500 万元。\n'.repeat(20000) + '尾行 END_MARKER\n'`），verify_deliverable 返回 ok。
2. `readDeliverableFile` → `truncated true, 262173`；`readMatchingHostVerificationReceipt` 用该文本 → undefined。
3. `listDeliverableBundles` → `verified:false`；缩到 ≤262,144 字符即恢复 `verified:true`。

## 修复方案（候选，未选定）

- 方案 A：回执匹配的回调改用未截断全文（加大小上限），展示仍用截断预览（代价：需注意大文件内存）。
- 方案 B：回执存可按前缀校验的 chunk 哈希（代价：结构/兼容变更）。
- 另：`assessSeatVerification` 也应使用未截断 documentText（否则尾部数字 not-in-document）。

## 修好定义

- 值域：≤262,144 字符交付物行为不变（小文档回执照旧命中）；>262,144 字符（280,021）全文 SHA 的回执在 `listDeliverableBundles` / `parseDeliverableVerification` 仍判 `host-recomputed`；`readDeliverableFile` / `readDeliverableBundle` 的展示仍按 262,144 截断并带哨兵。见 `it('BUG-796: a >262,144-char deliverable still lists as host-recomputed after the host receipt is signed')`。
- 表示：同一文档的「全文」与「截断预览」不再混用：回执 SHA 用未截断全文核对，预览保持截断；截断文本本身仍不匹配全文 SHA。见同一条 it 的 `truncated === true` 与 `readMatchingHostVerificationReceipt(..., truncatedText) === undefined` 断言。
- 时序：回执签发 → 正文任意编辑使全文 SHA 改变 → 回执失效；重新 verify 后再次命中；`verification.json` 里只在截断窗口之后的数字也不得因预览截断被判 not-in-document。见 `it('BUG-796: a seat-written verification whose figure sits past the preview cap is still host-recomputed')` 与同条 it 的编辑失效断言。
- 相反证据：`tests/host/round1-s4-verify-receipt.spec.ts`（小文档回执）、`tests/core/verify-reader.spec.ts` 的 262,144 截断、`tests/core/document-reader-limits.spec.ts` 的预算哨兵、`tests/host/cabinet-routes.spec.ts` 的 BUG-116/135 信任降级断言必须继续绿（不得用放宽 SHA 比对或取消截断换绿）。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/reader.ts` 新增 `readDeliverableFileExact`（不截断全文，仅供 host 完整性校验）；`packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts` 回执 SHA 回调改用 `readDeliverableFileExact`，`listDeliverableBundles` / `handleDeliverable` 传给 `parseDeliverableVerification` 的 `documentText` 改为未截断全文（展示仍用 262,144 截断预览）。
- 回归：`tests/host/round4-r4-verify-receipts.spec.ts` 的 `it('BUG-796: a >262,144-char deliverable still lists as host-recomputed after the host receipt is signed')`、`it('BUG-796: a seat-written verification whose figure sits past the preview cap is still host-recomputed')`。修前：`verified:false` / `seat-declared` 红 → 修后绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/host/cabinet-routes.spec.ts` 23 passed、`host-fs-gateway` 等 5 文件 31 passed、`tests/core` 51 文件 348 passed。
