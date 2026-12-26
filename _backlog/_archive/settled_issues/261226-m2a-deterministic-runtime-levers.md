---
status: 已结
opened: 2026-12-26
closed: 2026-12-26
---

# 收口：Wave 3（M2-A）零快照扰动运行态确定性杠杆

> 立卡：2026-12-26 ｜ 状态：已结（做现在 · 4 条运行态确定性杠杆全部落地、0 Rung 5 快照漂移，独立 fresh-context 4-shot 对抗审阅抓出的 6 项问题全数原地修绿） ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（fresh-context 4-shot `a1fac7b2`，抓出并修复 `cabinet_calc` 假绿测试与自引覆盖、无收据复核清零旧 `verificationReceiptSha256` 与 sync unwind 读活记录、`write`/`edit` 刷新同会话快照、`FRONTMATTER_BLOCK_RE` 空块吞正文与头横幅保留、`glob` 排除 `**/`·`.`·已带前缀模式、`recordSessionFileRead` 支持 `authorizedDirs`） ｜ 去向：none ｜ 可关闭：是

## 外部结果三要素

- **触发**：[M2 深度研究](../../research/261226-shape-data-and-evals/261226-02-agent-delegation-and-levers.md) 已识别 4 条零提示词/零 Rung 5 金样扰动的运行态确定性杠杆断链（B15 脏源指纹断链、`DispatchRecord` 缺宿主核验收据绑定、上游 `glob(path + '/')` 静默返空缺薄纠偏、交付状态缺 YAML frontmatter 领先解析）；Wave 1（M3）与 Wave 2（M1）均已归档。
- **用户/维护者得到**：① 会话内经原生 `read`/`write`/`edit`、`read_document` 与 `cabinet_calc` 读写的工作区及 `authorizedDirs` 本地文件自动维护有界 LRU 指纹缓存（随 `agent/disposed` 清理），`verify_deliverable` 自动合入工作区内且与 `citationsFromRecord` 本地引文求交（排除 `resolvedTarget` 自身，显式 `source_fingerprints` 优先）的指纹，彻底接通 B15 脏源核验；② `recordHostVerificationReceipt` 返回 `contentSha256` 经 `VerificationOutcomeEvent` 写入 `DispatchRecord.verificationReceiptSha256`（严格 64 位小写 hex 校验；失败或无收据复核自动清零防过期残留；sync unwind 读活记录防覆盖）；③ `ifc-hooks.ts` `tools/post-execute` 精准拦截 `glob` 非 `.` 子目录 `path` + 含 `/` 且非 `**/`、非 `path/` 前缀的空结果并附加中文恢复提示（不碰 `vendor/dsh`）；④ `deliverable-contract.ts` 领先解析 YAML frontmatter `status: draft | review | confirmed | superseded`（修复空 `---\n---\n` 吞正文并保留无 `status:` 头横幅与老中文块兼容）。
- **完成条件**：4 条杠杆全部通过永久域内不变量测试、0 Rung 5 提示词快照漂移、独立 fresh-context 4-shot 对抗审阅 6 项发现全修绿，本卡同变更归档。

## 已知与未决

- **历史 ADR 与否决边界核对**：严守硬规则 1（零碰 `vendor/dsh`）；严守硬规则 8（核心零新第三方包）；M2-B（`cabinet_ask` 参数扩展与 4 层分流散文去重）明确延后至带真 Key 的 `--mode live` 评测护航后再单开 PR。

## 验收标准

1. **自动脏源指纹（B15 接通）**：`read` / `read_document` / `cabinet_calc`（真 `readText`）读完源文件后若源文件外部变动，`verify_deliverable` 自动检出 `stale evidence source`；自引交付物修改与同会话 `write`/`edit` 刷新不误报；支持 `authorizedDirs` 与 `agent/disposed` 清理。
2. **核验收据绑定 `DispatchRecord`**：`verify_deliverable` 落盘算术收据时写入 64 位 hex `verificationReceiptSha256` 并通过 `loadDispatchRecords` 校验；无收据复核或失败清零旧值；sync unwind 保留活记录。
3. **`glob(path + '/')` 薄纠偏提示**：仅对真实根目录前缀不匹配的空结果注入提示，对 `**/`、`path: '.'`、已带 `path/` 前缀及有命中结果保持静默。
4. **交付状态 YAML frontmatter 领先解析**：`draft | review | confirmed | superseded` 优先于正文散文；空 frontmatter、无 `status:` 头横幅、非字符串 `status`、老中文块与 legacy `Status: active` 全部验证通过。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 4 条 M2-A 零快照确定性杠杆 + 永久域内不变量测试 + 独立 4-shot 对抗审阅（6 项发现全修） | 完成 | 独立 4-shot 对抗审阅 `a1fac7b2` 抓出并修复 6 项；`pnpm build`、`pnpm typecheck` 5/5、`pnpm lint` 0、`pnpm dup` 0、Gate 2 PASS、5 套 spec 107/107（含 Rung 5 `prompt-snapshots` 零漂移） |
