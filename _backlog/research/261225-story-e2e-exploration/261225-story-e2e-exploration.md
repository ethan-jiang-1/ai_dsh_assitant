---
topic: story-charter-e2e-exploration
intent: Story Charter 端到端探索 pilot 的设计、执行记录与下沉审计证据
---

# Story Charter 端到端探索 pilot

## 要回答的问题

1. 从合同 / 错误类别账本出发的 Story Charter，在隔离 e2e 世界里能不能找到 17 道门 + 八轮审计没抓到的产品缺陷？
2. 找到的缺陷最低能沉到哪一层？J1–J12 里哪些断言能下沉、哪些只能留在真浏览器？
3. 哪些做法值得固化成方法 / 规则（不新增门禁编号）？

## 基线数据（来自现有账本）

- 2026-12-25 Round-8：71 张卡，`source` = audit 36 / gate 24 / contract 11 / e2e 0 / runtime 0 / toolchain 0。
- 前七轮 343 张：`source: gate` 16 张全是门禁自身假绿，`source: e2e` 1 张（Agent 自建探针）。
- 错误类别 M1–M12：九类七轮全勤（M2 / M4 / M5 / M6 / M7 / M8 / M9 / M10 / M11）。
- 17 道门七轮产品缺陷发现率 0（见错误类别 note）。
- 四个 CDP 文件 4,531 行（`webui-frozen-journeys` 1,072、`frozen-journeys-core` 1,017、`webui-ux-walk` 1,512、`geometry-invariants` 930）。

## 方法（brief 的层 3，按本仓裁剪）

- 只读合同（`docs/contracts/*.md`）与错误类别账本写 Story Charter；不从实现源码反写预期。灰盒只决定先点哪，不决定对错。
- Charter 最小结构：前置状态、≥2 个互异跨步动作、前端可见预期、后端只读领域真态预期、≥1 个对抗变体、`derived_from_sut_code: false`。
- 在 `runtime/e2e/` 的隔离世界跑，不用用户 dev home。
- 撞见异常：先留证据（DOM / console / network / 磁盘 / 截图），再按 `report-bug` 建 `BUG-NNN` 卡（`source: e2e`）；修不修另说。
- 低频、不进阻塞 CI；先 pilot，不先造工具 / 门禁。
- 死线：两轮 pilot 没有新真 bug 或误报过半 → 停（记 rejected）。

## Story Charter（先写后跑）

（待填）

## 探索记录

（待填）

## 下沉审计

（待填）

## 结论

（待填）
