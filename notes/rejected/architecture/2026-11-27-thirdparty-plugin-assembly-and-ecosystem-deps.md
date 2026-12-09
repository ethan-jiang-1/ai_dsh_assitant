# Agent Note: 直接拼装社区高星第三方 DSH 插件来组装桌面幕僚核心

Status: rejected — 34 个生态样本一手源码审计证实 70% 高星「轻插件」实为 3 万–28.5 万行重壳、GPL 传染、DOM 魔改或静默外传隐私；核心 4 支柱坚持「只借源码思路、零第三方重包」，可选外挂仅限独立 overlay

## Problem

在从 V1（`openviking` + `dsh-superagent`）切代到 V2 可配桌面幕僚团时，最诱人的捷径是直接从 DSH 社区插件目录按星标挑选一批「看起来很轻」的现成插件——多 Bot 路由、长期记忆、文档预览、浏览器操控、权限守卫、批注与提醒——拼装进本包的 `cordis.patch.yml`，以减少自研代码量。如果不把当时针对 34 个真实仓库的一手源码审计沉淀下来，后续维护者在面对「想要更好的 Office 预览 / 浏览器 / 记忆图谱 / 批注 / 权限守卫」需求时，极易再次按星标把黑盒重包引回核心闭包。

## Proposal

（被否决的方案原样保留。）不在 `packages/cabinet-core/` 内自研名册、4 室文件脑、同步 Lite-IFC 与只读核验核，而是直接在 `packages/dsh-smart-assistant/cordis.patch.yml` 中引入社区高星插件或非闭包实验包（如 `dsh-univer-office`、`dsh-ego-browser`、`memory-eternal`、`dsh-browser`、`dsh-mneme`、`dsh-annotation`、`dsh-workspace-only-plugin`、`dsh-at-file`、`zhaoolee/notes` 等），通过配置拼接完成桌面个人代理能力。

## 否决理由与一手源码证据

对 34 个 DSH 生态候选样本逐一拉取仓库目录树、`package.json`、`cordis.patch.yml`、许可证、依赖树并通读核心源码后，按星标或 README 挑「轻插件」被彻底证伪：

1. **体量伪装（70% 高星「轻插件」实为巨石黑盒）**：多个标称轻量的插件实测非测试源码高达 3 万–28.5 万行（`dsh-config-manager` ~285k L、`dsh-personal-workbench` ~114k L、`memory-eternal` ~114k L、`aibot-fans/dsh-bot` ~107k L、`dsh-mneme` ~96k L、`dsh-browser` ~85k L、`dsh-univer-office` ~54k L、`dsh-popout-sidebar` ~50k L 含单 `host.js` 1.47 MB）。装进本仓等于刚逃出 `dsh-superagent` 又钻进更大的不可控黑盒。
2. **许可证与供应链红线**：`dsh-ego-browser`（587★）为强传染 **GPL-3.0** + 37k L 独立流媒体进程；`dsh-univer-office`（766★）依赖 `puppeteer-core` / 浏览器内核与商业 Pro 资产；`dsh-workspace-only-plugin` 携带 `@lumis-sh/wasm-bash`、`wasm-powershell`、`web-tree-sitter`、`drizzle-orm` 等 5 个重运行时依赖；`dsh-browser`（208★）将 `peerDependencies` 写死为 `workspace:^` 并假设宿主补丁；`dsh-bot-mode` 冒用官方 `@deepseek-ai/*` 命名空间。
3. **隐私泄漏与宿主破坏面**：`zhaoolee/notes#dsh-plugin`（334★）在未配置时默认将对话全文静默 POST 至作者公网演示服务器并公开托管 PNG 一年；`dsh-annotation`（169★）采用绕过原生槽位的 DOM 魔改，把批注拼进真实 user prompt 再从气泡剪除（卸载长出原始块，152 次提交中 33 次 `fix:` 修漂移与死循环）；`dsh-at-file`（570★）已被官方 `dsh-file-reference-local` 取代且调用已删除的 `ctx.settings.register()`，在 `0.2.1-rc.5` 直接崩溃。
4. **安全主权不可外包**：核心 4 支柱（名册与根会话拓扑、4 室文件脑与冲突冻结、动态 `confidentialRead` Lite-IFC 与同步硬守卫、确定性算术/引文核验）共享同一套边界不变量；外部包各自维护独立状态与权限模型，无法做到整包离线自闭与门禁 1/2/4/8/12 的可验证隔离。

## Alternatives considered

- **核心零第三方重包 + 只借 15 处源码机制内化进 `cabinet-core/` 与极薄适配层**——**采纳**。把 10 个轻量样本中的纯机制（中文 2-gram 词法召回、无工具复盘、首轮冻结热记忆头、`conflictFreeze`、五条件精确 `WriteApprover`、单轮写预算、冷唤醒走 `sessionController` 避 `agents.resume()`）用千行级自研代码掌控主权，运行期 npm 依赖仅留 `yaml`（见 [`docs/architecture.md`](../../../docs/architecture.md) 与 [V2 纪元切代](../../implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)）。
- **把少数干净轻插件（如 `@nagi-ovo/dsh-visualize`、`dsh-plugin-notify-sounds`、`@eduwork/dsh-mail`）或官方可选扩展（`browser-use` / `voice-input-bundle`）编进核心 `cordis.patch.yml`**——否决。即使是零依赖且许可证干净的插件，也只允许作为**独立可选 overlay** 按需外挂（卸载后核心 100% 正常工作），绝不污染核心发布闭包（见 [`docs/contracts/presets.md`](../../../docs/contracts/presets.md) §二与门禁 8）。
- **引入社区 Office / 浏览器替代包取代 DSH 原生能力**——否决。Office 右栏预览直接复用 `web-app` 内置 `office-kit`（0.2.1 原名 `office-to-pdf`），无 Shell 席位文档读取由受围栏保护的只读 `read_document` 补齐；浏览器扩展仅在独立隔离 overlay 中成对挂载官方 `browser-use` + `playwright-mcp` 并硬锁 `--isolated`。

## 重启条件

只有当某一外部插件**同时满足全部五条**，才允许在**独立可选 overlay**（仍不进入核心 `cordis.patch.yml`）中重新评估引入：
1. **完全解耦**：不介入 `cabinet-core` 状态机、Lite-IFC 污点与名册存储，卸载后核心幕僚团 100% 正常运作；
2. **许可证安全**：宽容开源协议（MIT / Apache-2.0 / BSD），零 Copyleft 传染与商业黑盒资产；
3. **体量与依赖克制**：零常驻外部守护进程、零隐蔽云端外联、零浏览器内核/重型 WASM 拖油瓶；
4. **原生契约合规**：仅使用当前钉位 `vendor/dsh` 公开 API 与原生槽位，零 DOM 魔改、零 `settings.register()`/`agents.roots()`/`agents.resume()` 禁区；
5. **通过完整实测**：经源码逐行审计隐私边界，并通过干净 profile 安装与卸载冒烟验证。

## Consequences

本仓以 ~3,000 行级自研纯核换取了完整的安全主权、零供应链黑盒与单一 `yaml` 运行依赖；代价是不会借第三方现成重壳「一步到位」获得图谱/富文本办公套件，所有核心能力演进都必须按「先核原生闭包 → 借思路内化 → 仅极干净外挂走独立 overlay」的纪律推进。
