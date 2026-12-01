---
status: 排查中
severity: P2
opened: 2026-12-01
---

# BUG-130：空白专席首屏呈 4 格残缺网格、残留「探索未至之境 预览版」与双重句号，刚懒启的专席左栏显示「新会话」

> 严重级别：P2（视觉秩序与首屏认知级）｜发现：2026-12-01（端到端点击「调研与情报官 1v1 直连」截图实测）｜状态：排查中

从「我的幕僚」首次点开一个未对话过的专席（如调研与情报官），用户看到的不是干净的专席接待页，而是一堆折行错乱的芯片、DSH 开发版大字标语「探索未至之境 预览版」、塞进 3 列网格导致第 4 张孤卡掉行的布局、文案里的双句号，以及左栏里一个光秃秃的「新会话」。

## 现象与现场证据

1. 实机截图 `runtime/tmp/ux-e2e-walk/17-specialist-research-blank.png`（点击 `dsha-seat-open-research` 后）：
   - 正中央大字标题为原生开发态标语 **`探索未至之境 [预览版]`**，而非该专席身份；
   - 顶部选项行折成四层零碎条带：`高管幕僚台 v · 情报外联档 v` → `研 调研与情报官 ...` + `← 返回私人主理人` → 独立换行孤立按钮 `我的幕僚 · 3 专席` → 独立换行 `🌐 外联情报隔离区...`；
   - 下方 3 列网格 `.dsha-hero-cards` 塞入 **4 个子项**（1 个长段落介绍盒 + 3 张开场卡），导致第 4 张卡 `SOURCES · CHECK（核对我手头这些说法）` 孤零零掉在第二行左角；
   - 介绍正文出现明显排版瑕疵：**`...证据包交付。。现在空白...`**（双句号）；
   - 左侧工作区列表顶部新出现一条无图标、无席位名的裸行 **`新会话`**（用户回看左栏分不清这到底是调研官还是临时新会话）。

## 根因（读码确认）

1. [sidebar-slots.ts:244-258](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L244-L258) 将 `dsha-specialist-intro`（说明块）作为子项直接塞进了 3 列 `.dsha-hero-cards`（`grid-template-columns: repeat(3, minmax(0, 1fr))`）中，与 3 张 `specialistStarters` 构成 4 格溢出；
2. [sidebar-slots.ts:248](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L248) 模板直接写 ``${seat.roleSummary}。现在空白``，而示范席位 `roleSummary` 末尾已含句号 `。`，拼出 `。。`；
3. [sidebar-slots.ts:240](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L240) 的 `dsha-hero-row` 把很长的 `chip` 与 `backBtn`、`cabBtn` 放在同一 flex-wrap 行，导致 `我的幕僚 · 3 专席` 必然被挤到第二行孤立显示；
4. 刚经 `openSeatDirect` 懒启的空白会话在 `ui-workspace` 中先呈现默认占位标题「新会话」，直到首轮消息或同步完成后才更新为席位名。

## 复现

1. `pnpm start` 打开浏览器，进入左栏「我的幕僚」；
2. 点击任意处于「按需唤醒」状态的专席（如「调研与情报官」）的「1v1 直连」按钮；
3. 观察页面顶部标语、芯片换行、下方 3+1 残缺卡片网格、双句号正文与左栏刚冒出的「新会话」。

## 修复方案（候选，未选定）

- **方案 A（将专席介绍独立置顶为通栏条 + 3 卡单行齐平 + 修双句号 + 精简顶行）**：把 `dsha-specialist-intro` 移出 `.dsha-hero-cards` 改为全宽横条（或 `grid-column: 1 / -1`），让 3 张开场卡在 3 列网格里严丝合缝排成一行；拼接 `roleSummary` 前先 `.replace(/[。.]+$/u, '')`；把过长的 `chip` 与 `我的幕僚` 按钮对齐收口，并在 `ensureSeatSession` 创建空白专席时即写好会话标题。代价：改动面涉及 `sidebar-slots.ts` 与 `roster-bridge.ts`（懒启命名），需补客户端快照测试。
- **方案 B（仅修网格跨列与双句号）**：只给 `dsha-specialist-intro` 加 `grid-column: 1 / -1` 并去重句号。代价：左栏「新会话」裸行、`我的幕僚` 孤岛换行与「探索未至之境 预览版」依然残留。
