# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**。当场修掉的不建卡；建卡表示这次决定不修。五道门、收口与 `去向` 规则归 [`../AGENTS.md`](../AGENTS.md)。

新建 `BUG-<编号>-<slug>.md` 并在下方「活跃清单」加一行（优先 `pnpm backlog:open-bug`）。**同机制成组修、成组收**（见 [`bug-to-fix`](../methods/bug-to-fix.md) §2）。

**下一个缺陷号**：已分配到 BUG-1121，Next BUG ID = 1122。日常报 bug 直接读取并自增此行（勿改 `_backlog/_archive/ledger.json`）；Gate 15 自动校核本目录、归档池与冷水位线 `watermark.maxPrunedBugId` 的最大号加一。编号为十进制整数、无位数上限（999 后进 BUG-1000）。

## 来源分类

frontmatter `source` 为机器可读主要来源；`## 抓法` 写具体复现/发现手段。

| `source` | 来源 | 定义 |
|---|---|---|
| runtime | 运行态报障 | 用户或运行中的页面/服务直接暴露 |
| e2e | 端到端测试 | 隔离 harness + 真实浏览器/探针/CDP 暴露 |
| contract | 合同定向探索 | 对照合同/源码针对边界输入实跑调用 |
| audit | 读码审计 | 静态确认合同声明与源码不一致 |
| toolchain | 工具链自测 | harness、build-dist、打包等工具隔离自测 |
| gate | 既有门禁 | 被既有 `test`/`verify`/`probe` 拦住 |

## 活跃清单

| 卡 | 严重级 | 来源 | 状态 | 一句话 |
|---|---|---|---|---|
| [BUG-1121](BUG-1121-heading-facts-evidence-collision.md) | P2 | audit | 排查中 | 事实与依据 同时是 memo Facts 与证据节：计算步骤被当引用判 missing-local-file |

## 模板

```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
source: contract
classes: [M4, M8]
---

# BUG-<编号>：<一句话标题>

> 严重级别：P2（…）｜发现：YYYY-MM-DD（证据来源）｜状态：排查中

## 抓法
## 最早可拦截层
<!-- `source: e2e` 必填：core spec / host / client happy-dom / in-process boot / 只能 E2E -->
- 层：…

## 现象与现场证据
## 根因（读码确认 / 假设）
## 复现
## 修复方案（候选，未选定）
## 修好定义
<!-- 翻 `修复就绪` 时必填：五轴每轴给测试 id 或「不适用 + 理由」；M7/M9 不得豁免「时序」 -->
- 值域：…
- 表示：…
- 时序：…
- 相反证据：…
- 升维：…
```

## frontmatter

- `status`：活跃 `排查中` / `修复就绪` / `修复落地` / `等人拍板`；出口 `已修` / `待修`（Gate 15 禁滞留）。
- `severity`：闭集 `P0` / `P1` / `P2`（严禁自造 `P3`）。
- `opened`：`YYYY-MM-DD`。
- `source`：闭集 `runtime` / `e2e` / `contract` / `audit` / `toolchain` / `gate`。
- `classes`：错误类别 `[M4, M8]`（见 [错误类别注册表](../ledgers/mistake-classes.md)，`pnpm mistake:classes` 校验；归不进写 `[未归类]`）。同类第 3 次出现即熔断。

## 修复通道与授权

- **`修复就绪` 自带修复授权**（P1/P2 修复型）；**例外**：P0，或触及根 [`AGENTS.md`](../../AGENTS.md) / 入口链 / 门禁与验收合同 / [`docs/`](../../docs/AGENTS.md) 合同 / 包公开行为 / 已记录 notes → 翻 `等人拍板`。
- **五轴 `## 修好定义`**：`修复就绪`/`修复落地` 须非空，含值域、表示、时序、相反证据、升维（`M7`/`M9` 不得豁免时序）；`pnpm backlog:close-bug` 机械拦截。
- **根因纪律**：假设转确认须有证据，被证伪假设保留不擦；验证随他项走（riding 依赖）须在 `## 修好定义` 点名。
- **审查与去向**：默认 `去向：none`（见 [Note 收件去向默认 none 与 owner 优先](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 与 [`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md)）；`审查：` 与写入时机见 [`../AGENTS.md`](../AGENTS.md) 与 [`notes/AGENTS.md`](../../notes/AGENTS.md)。

## 状态怎么翻

| From | 守卫 | To | 谁 |
|---|---|---|---|
| （开卡） | 确认是缺陷、这次不修 | 排查中 | agent |
| 排查中 | 根因已证 + 修法已选 + 五轴 `## 修好定义`；P1/P2 | 修复就绪 | agent（即票即授权） |
| 排查中 | 同样就绪，但 P0 或触及例外面 | 等人拍板 | agent |
| 排查中 | 查明但决定不修 / 延后 | 待修（归档） | agent |
| 排查中 | 查明**不是缺陷**（首行须写明与证伪证据） | 待修（归档） | agent |
| 修复就绪 | 修复落进树 | 修复落地 | agent |
| 修复就绪 / 修复落地 | 根因或路径被证伪 | 排查中（撤回留卡） | agent |
| 修复落地 | `## 修好定义` 满足 + 证据 + `审查：` + `去向` | 已修（归档） | agent |
| 任意活跃值 | 下一步是本人选择 | 等人拍板 | agent（🔒 仅本人可判时） |
| 任意活跃值 | 本人叫停、无结论 | 待修（归档） | 仅本人 |
| 等人拍板 | 本人明确答复 | 回等待前状态，或出口 | 仅本人 |
| 已修 | 永不重开（复发＝引用旧卡开新卡） | — | — |

优先用 `pnpm backlog:close-bug -- BUG-NNN --date YYYY-MM-DD` 归档进 [`fixed_bugs`](../_archive/fixed_bugs/README.md)；查明未修/挂起进 [`suspended_bugs`](../_archive/suspended_bugs/README.md)（豁免 GC）。共享规则见 [`../README.md`](../README.md#卡的生命周期)。
