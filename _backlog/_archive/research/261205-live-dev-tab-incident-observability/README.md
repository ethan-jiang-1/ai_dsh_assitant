---
status: 已定性
opened: 2026-12-05
---

# 开发期启动标签页故障瞬间定位与活态可观测性调研

> 状态：已定性 ｜ 立题：2026-12-05 ｜ 定性：2026-12-05
> 问题：同机并行开发 4 个 DSH 插件时，开发者在日常宿主（左 Tab）与各插件自启的 dev Web（右 Tab）之间高频切换协作；当用户在刚启动的运行态插件 Tab 内操作出错（如「当前会话已被占用」弹窗、前端异常或卡死）并切回对话询问时，两端的约定与工具链缺口导致 Agent 无法立刻定位「哪个实例、哪个上下文、哪个对话现场、发生了什么」。如何**先建立跨 4 个并行插件仓通用的「开发对话 ↔ 运行态插件」约定与定位工具**，再回头验证并彻底收口当前这起 `session.lock` 故障现场？
> 历史消费者：[261205-generic-dev-tab-incident-probe.md](../../settled_issues/261205-generic-dev-tab-incident-probe.md) · [261205-dev-single-instance-and-lock-contention-mechanism.md](../../settled_issues/261205-dev-single-instance-and-lock-contention-mechanism.md)
> 产出的卡：[261205-generic-dev-tab-incident-probe.md](../../settled_issues/261205-generic-dev-tab-incident-probe.md) · [261205-dev-single-instance-and-lock-contention-mechanism.md](../../settled_issues/261205-dev-single-instance-and-lock-contention-mechanism.md)
> 归档：2026-12-05
> 结论：经进程锁（`lsof`）、会话日志（`.zstd`）与源码取证，本次「当前会话已被占用」事故由**`tools/dev/instance.mjs` 在受限沙箱调 `/bin/ps` 报 `EPERM` 假阴性 → `tools/dev/start.sh` 未清理同 home 幽灵进程 `85389`（`:56997`）并叠起 `8869`（`:65532`）→ `session/writer-held` 在写盘前拒写且前端 `InputBar.tsx` Toast 不落盘**导致；而现有工具链仅覆盖离线多席复盘（`pnpm diagnose`）与新开无头 Chrome 探针（`probes/cdp/`），缺失「活态进程/锁全景 + 浏览器故障黑匣子 + 跨 4 个并行插件仓的工作区实例约定」。结论采取**工具先行、两卡分治**：① 先立通用工具卡（工作区实例发现契约 + dev-only 黑匣子侧挂 + 零业务耦合 `dev-tab-probe` CLI），② 再立本仓缺陷/机制修复卡（修 `instance.mjs`/`start.sh` 沙箱判活与同 home 持锁幽灵清理、测清 test ledger 残留、评估适配层锁可见性及上游反馈）。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261205-incident-forensics-and-tooling-gaps.md](261205-incident-forensics-and-tooling-gaps.md) | 2026-12-05「当前会话已被占用」真实事故现场完整还原 + 现有工具能力盘点 + 5 处系统性盲区 | 2026-12-05 |
| [261205-observability-and-dev-loop-proposals.md](261205-observability-and-dev-loop-proposals.md) | 面向本仓的具体修复与四档增强方案（`instance.mjs` 沙箱修复、`--live`、客户端黑匣子、Tab 标识） | 2026-12-05 |
| [261205-cross-plugin-dev-bridge-convention.md](261205-cross-plugin-dev-bridge-convention.md) | **跨 4 个并行开发插件的通用约定与「先造工具、再回现场」蓝图**（实例发现契约 + 通用 dev-only 黑匣子侧挂 + 跨仓 `dev-tab-probe` 工具与 Skill） | 2026-12-05 |
