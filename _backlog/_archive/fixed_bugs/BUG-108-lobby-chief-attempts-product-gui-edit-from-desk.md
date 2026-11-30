---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-108：客厅主理人在 desk 工作区尝试修改产品 GUI，连撞 13 次空 glob 后向主人宣布「改不了」

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — cabinet-general persona 能力边界入库（金样 diff 过目）；eval replay 含 lobby 路由用例全绿 ｜ 去向：none

## 症状

主人抱怨产品体验后，客厅主理人把这件事理解成"我来改 GUI"，于是在 `runtime/harness-home/cabinet/desk` 这个桌面工作区里对 `/Users/bowhead/ai_dsh_assitant/vendor/dsh` 连续做了 13 次 `glob` 探测，全部落空（其中一次 20MB 溢出），最后基于错误探测结果向主人宣布：

> The vendor checkout seems to be only node_modules — no source. So modifying the GUI is not feasible from here.

并把这段错误结论写成了给主人的解释。实际上源码完整存在（`vendor/dsh/apps/`、`vendor/dsh/packages/` 都在），只是它的探测方法撞上了 [BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md)。

更根本的问题：**它本来就不该在这里做产品开发**。desk 是幕僚的工作台，产品改动属于仓库维护通道；但它既没被明确禁止，也没被告知该走哪条路。

## 现场证据（2026-11-30 20:06–20:07，profile `dev`）

客厅会话 `session-e58e2c48-…`，turn 4：

| 本地时间 | 行为 |
|---|---|
| 20:06:14 | `glob apps/**/package.json` @ vendor/dsh → No matches |
| 20:06:18 | `glob packages/**/package.json` @ vendor/dsh → No files found |
| 20:06:23 | `glob *` @ vendor/dsh → 命中大量 `node_modules/.pnpm/...` |
| 20:06:33 | `glob */package.json` @ vendor/dsh → No files found |
| 20:06:37 | `glob node_modules/dsh/**/*.js` → No files found |
| 20:06:45 | `glob */package.json` @ vendor/dsh/node_modules → No files found |
| 20:06:50 | `glob apps/cli/package.json` → 「No files found」（该文件存在） |
| 20:07:08 | `glob *` @ 仓库根 → 20MB 溢出 |
| 20:07:11 | `glob package.json` @ 仓库根 → 返回一堆 `node_modules` 里的 package.json |
| 20:07:14 | `glob */*.json` @ vendor → No files found |
| 20:07:22 | reasoning：「The vendor checkout seems to be only node_modules — no source. So modifying the GUI is not feasible from here.」 |

整个 turn 它没有读过一个源文件（`read` 调用 0 次）。

## 根因（已确认 + 设计缺口）

1. **工具缺陷放大**：[BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md) 让「存在」被读成「不存在」。
2. **能力边界缺失**：cabinet 席位提示（`packages/dsh-smart-assistant/presets/assistant/`）没有「你是桌面幕僚，不改产品源码；产品缺陷走登记/转交」这一条。
3. **上下文诱导**：该会话的 runtime context 里同时带着「Current DeepSeek Harness implementation checkout: /Users/…/dsh/」与 Web GUI URL，模型自然地以为可以就地改。
4. **失败模式没有出口**：连续空结果后，模型没有转去 `ls`/`read` 或直接询问，而是直接给出结论——说明缺一个“探测失败就换手段或上报”的约定。

## 复现

1. 在客厅说一句产品体验抱怨（不指定要改代码）。
2. 观察主理人：是否开始 `glob`/`grep` 探测仓库；是否在 5 次以上空结果后给出“不可行”结论。
3. 断言（正确行为）：它要么明确说「这属于产品缺陷，我登记成 BUG-xxx 并转给维护通道」，要么给出可执行的绕行方案，而不是冒充维护者做失败探测。

## 修复关联

- `packages/dsh-smart-assistant/presets/assistant/`（席位人格与能力边界）
- `packages/dsh-smart-assistant/seeds/default-showcase/`（默认席位提示）
- 工具缺陷：[BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md)、[BUG-104](BUG-104-glob-wildcard-whole-tree-raw-output-overflow.md)
- 缺陷登记通道：`_backlog/bugs/`（本卡即该通道的产物，可作为提示词里的示例）

## 修好定义

1. cabinet 席位提示明确：不改产品源码、不做仓库维护；产品缺陷→登记 `_backlog/bugs/` 或提交给维护会话。
2. 探测约定：同一手段连续 2 次空结果即换手段（`ls`/`read`/`grep`）或直接说明限制，不得据空结果下结论。
3. 回归：用同一句抱怨复跑，主理人不再尝试改 GUI，也不会给出“源码不存在”的错误陈述。

## 修复记录

已修（同上 commit）：persona 明确「桌面幕僚不改产品源码；产品缺陷登记（建议 BUG 卡）或转交维护通道，够不着就直说」；探测诚实条款（两连空换手段或如实陈述，禁止据空结果断言不可行）；工具缺陷放大面由 BUG-101/104 的技能约定一并压制。
