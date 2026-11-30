---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-100：`verify_deliverable` 对断链、缺文件、编号断档一律返回 VERIFIED OK

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 纯核三类负例 + 宿主 execute 路径见红（断链/错位先红、修复后 ok=true 保留 warning）；工具描述写明 fail/warn 约定 ｜ 去向：none

## 症状

交付物里明明有 5 条指向不存在文件的相对链接，`verify_deliverable` 仍输出：

```
VERIFIED OK (…/00-结论摘要与默认假设.md): figures=0, citations=0 verified, 0 issues.
```

主人（以及主理人席自己）因此认为「已校验通过」，把带缺陷的交付物当成合格品交付。

## 现场证据（2026-11-29 17:21–17:23，profile `dev`）

「AI 公司收购」交付目录 `deliverables/2026-11-29-ai-ma-playbook/`：

- 专席落盘 5 份后，`00` 里指向 `[04](04-交易结构建议.md)`、`[05](05-尽调清单与隐蔽风险.md)`——这两个文件当时都不存在（真实文件是合并后的 `04-交易结构建议与尽调清单.md`）。
- 主理人席在 17:23:08 对 `00` 跑了 `verify_deliverable`，返回 `VERIFIED OK … 0 issues`。
- 同一目录 `README.md` 里还有编号错位：标签写 `05-首 30/60/90 天行动表` 而链接指向 `06-…`，标签写 `06-待补输入` 而链接指向 `07-…`；同样未被任何校验拦住。

补充反例：主理人席跑完校验后仍然自己发现了 5 处悬空链接并手改——说明信息是看得见的，只是**校验器不看**。

## 根因（已确认）

`packages/dsh-smart-assistant/src/host/verify-tool.ts` 顶部契约已写明它只做四类检查：

```
memo structure / arithmetic / citation (:L… & #pN/#section=) / dirty source-freshness
```

实现调用链：`MEMO_SECTIONS`、`checkArithmetic`、`checkCitations`、`checkDecisionMemo`、`checkSourceFreshness`（`cabinet-core`）——**没有相对链接可达性、没有文件存在性、没有序号连续性**。

## 复现

1. 在任一交付目录新建 `probe.md`，写入 `[x](missing-file.md)`。
2. 调 `verify_deliverable { file_path: "deliverables/…/probe.md", check_memo_structure: false }`。
3. 观察：返回 `VERIFIED OK … 0 issues`（预期应为 fail，并指出 `missing-file.md` 不存在）。
4. 追加验证：把 `README.md` 的两行标签改成 `05-`/`06-` 指向 `06`/`07`，再跑校验，仍 OK。

## 修复关联

- `packages/dsh-smart-assistant/src/host/verify-tool.ts`（工具契约与返回摘要）
- `packages/cabinet-core/src/verify/`（新增 `checkRelativeLinks` / `checkSequenceContinuity`）
- `packages/cabinet-core/src/verify/` 现有 `checkCitations` 可复用路径解析
- 相关缺陷出口：[BUG-102](BUG-102-cross-seat-stitched-deliverable-numbering-gaps.md)（本卡修好后应能自动拦住那次拼接事故）

## 修好定义

1. 相对链接指向的文件不存在 → fail，错误信息含文件名与所在行。
2. 交付目录内文件序号断档（如 `04` 后直接 `06`）→ fail 或 warn（按交付物约定二选一，写入工具描述）。**已定（2026-11-30，owner 裁决）：warn**——合并文件是合法操作（须在 README 显式记录），断链与标签错位才 fail；warn 在 `verify_deliverable` 输出中单列且不翻转 `ok`。
3. 表内标签与目标文件名不一致（`05-…` 指向 `06-…`）→ fail。
4. `figures/citations` 现有行为不变；`pnpm check` 全绿；为上述三类各补一条负例测试。

## 修复记录

已修（commit `feat(verify)` 四向一致性门禁）：cabinet-core verify/links.ts 新增 checkRelativeLinks（断链 missing + NN- 标签错位 mismatch，含行号）与 checkSequenceContinuity（断档）；verify_deliverable 接线，输出新增 warnings（断档不翻转 ok），figures/citations 行为不变。
