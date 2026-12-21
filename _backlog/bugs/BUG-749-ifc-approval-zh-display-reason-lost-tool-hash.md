---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-749：中文化把审批卡的 tool 名与载荷 sha256 删了：用户看不到在批准哪个工具、哪份载荷

> 严重级别：P1（`ifc-hooks.ts:367-375` 的 displayReason.zh 删除了 `${targetLabel}` 与 `[confidentialRead · sha256:${shortHash}]`，而 ApprovalPanel 只渲染 displayReason（en 仍有、reason 仍有））｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

## 抓法

合同定向探索 + 读码：对比 c90f68b 对 `host/ifc-hooks.ts` 的 diff 与 `vendor/dsh/packages/client/ui-approval/src/client/ApprovalPanel.tsx:11` 的渲染路径（`displayReason === undefined ? approval.reason : resolveReason(displayReason)`）；现有测试只断言 `asks[0].reason`，不断言 displayReason.zh。

## 现象与现场证据

- c90f68b 的 diff（`host/ifc-hooks.ts:367-375`）：
  ```
  - zh: `涉密外联审批：席位 "${seat.displayName}" 已读取机密资料（confidentialRead），现申请执行外联工具 ${targetLabel} [sha256:${shortHash}]，…`
  + zh: `涉密外联审批：幕僚「${seat.displayName}」已读取机密资料，现申请执行外联工具，请核对参数不含机密后选择允许一次或拒绝。`
  ```
  英文分支仍是 `… asks to run ${targetLabel} [sha256:${shortHash}]`；`reason` 也仍带 `Lite-IFC confidentialRead gate [confidentialRead · sha256:${shortHash}] … ${targetLabel}`。
- ApprovalPanel：`const reason = approval.displayReason === undefined ? approval.reason : props.resolveReason(approval.displayReason)` → 有 displayReason 时 `reason` 被丢弃，标题只显示上面那段中文；`conversation.approval.detail` 无人注册（grep `approval.detail` 仅 vendor 定义）。
- 现有测试 `tests/host/ifc-taint-hardening.spec.ts:1079` 只断言 `asks[0]?.reason` 含 hash，所以全绿。
- 影响：中文用户批准「机密外联」时看不到工具名（mcp__crm__export_deal 等）也看不到 payload 的 sha256，无法核对批准对象。

## 根因（读码确认）

- `docs/contracts/security.md:29` 明写：调用无外链 URL 的已授权伴生 `mcp__*` 或 `MCP_RESOURCE_TOOLS` 必经「带载荷 SHA-256 哈希的原生审批（`[confidentialRead · sha256:...]`）」；`product.md:6` 要求「有意、中文可懂、可审计」。
- 本地化把安全凭据（tool 名 + hash）当成英文噪音删掉了，en 分支却没删——这不是翻译，而是删信息。

## 复现

1. 读 `host/ifc-hooks.ts:358-376` 与 `vendor/dsh/packages/client/ui-approval/src/client/ApprovalPanel.tsx:11`。
2. 构造 `confidentialRead` 会话调用 `mcp__crm__export_deal` → 抓 approval/request 的 `displayReason.zh`，可见无 tool 名、无 hash；`displayReason.en` 与 `reason` 仍有。
3. 把 `displayReason.zh` 作为 ApprovalPanel 的 title 渲染，可见卡片文字不含 `mcp__crm__export_deal` 与 12 位 hash。

## 修复方案（候选，未选定）

- 方案 A：zh 文案恢复 `${targetLabel}` 与 `sha256:${shortHash}`（可保留中文叙述，仅把英文 tool 名/hash 当代码标识放回），（代价：最小）。
- 方案 B：在客户端为本包注册 `conversation.approval.detail` 渲染器，把 tool 名+hash+参数摘要展示在卡片详情区（代价：要新增槽位 UI）。
- 方案 C：把 reason 的 `[confidentialRead · sha256:…]` 摘要原样附在 zh 文案末尾（代价：保留英文协议串）。
