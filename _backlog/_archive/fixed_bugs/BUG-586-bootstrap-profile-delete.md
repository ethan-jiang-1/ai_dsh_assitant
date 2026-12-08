---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-586：bootstrap 为修复损坏/移动 manifest 直接 rm -rf 整个 profile，连同用户 cordis.patch.yml 与 config

> 严重级别：P1（安装/升级数据丢失：用户手改 patch 被无备份删除）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- bootstrap.mjs:609-621 inspectProfileManifest corrupt 或 missing-tarball → rmSync(profileDir,{recursive:true,force:true})。
- 目录内是 profiles/<name>/cordis.patch.yml（文档化的手改面）。

## 根因（读码确认）

修复动作把 profile 当缓存，而不是用户配置。

## 复现

1. 在 profile cordis.patch.yml 加自定义行。
2. 截断 package.json 或移动 home。
3. 启动；整个 profile 被删，patch 丢失。

## 修复方案（选定）

先原子 quarantine 用户 patch/config 到带时间戳的 sibling，再只重建依赖部分；输出路径。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
