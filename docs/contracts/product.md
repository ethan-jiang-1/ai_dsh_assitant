# 产品契约与 Vendor Override 台账（V3）

## 一、产品初心（P1–P3 / V3 两层渐进显露）

面向企业管理者与独立高管的**桌面个人代理与隔离幕僚团**（运行在 DSH dedicated `assistant` custom profile 或任意 Web profile）：
- **P1 前台唯一主理人，后台专业幕僚室**：默认 Day-0 直达唯一置顶的声明式 `primary` 主理人（Layer 1 · 90% 日常），口语自然并守 **L0 轻对话（0 文件写入）/ L1 轻量办事 / L2 正式核验交付**三档节奏；后台隔离专席默认按需懒创建、不占左栏置顶位，可经顶栏 `幕僚室` 胶囊一键掀盖审阅与 1v1 直连（Layer 2 · 10% 高阶与核验）；
- **P2 非阻塞异步协作与物理安全可控**：前台低推理档 + 默认非阻塞 `cabinet_ask(wait: false)` 秒回不卡输入框，跨席真并行、同席 `followup` 严格 FIFO、干完自动回流；三档物理裁剪继续拆散“私密数据 + 不可信外部输入 + 外发/Shell 执行”致命三要素；
- **P3 严肃交付与活感知**：`<deskDir>/inbox/` 新落入文档自动在输入区上方浮出 1 行感知条一键拆解；算术与引用走断网 `cabinet_calc` + `verify_deliverable` 确定性核验，右栏 `SourceLinkedReader` 展示绿色机械复核表与原文行号高亮。

## 二、已拍定核心结构（Q1–Q3）

1. **Q1 分发包与纯核分层**：对外保留 `packages/dsh-smart-assistant/`（升 `0.2.0`），内部建 `packages/cabinet-core/`（`private: true`，零 `@deepseek-ai/*` 依赖），由 `tsdown` 自闭内联进 `lib/`。
2. **Q2 规矩硬守、席位声明式可配可复制**：运行时代码只认三档能力模板（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与席位声明字段，零示范席位 ID 硬编码；默认 4 席高管编成仅作 `seeds/default-showcase/` 首次幂等模板。
3. **Q3 缺省有货、路径与内容全可调的干净工作台**：默认 `<cabinetHome>/`（`<dshHome>/cabinet/`）与 `<deskDir>/`（`<cabinetHome>/desk/`），首次幂等种出起步文件且永不覆盖用户修改；运行中可借宿主 `ctx.uiWorkspace.pickDirectory()` 更换工作台并复用 6 步轮转无损迁走日程。

## 三、Vendor Override 覆盖台账（由 Gate 8 机械校核）

[`packages/dsh-smart-assistant/cordis.patch.yml`](../../packages/dsh-smart-assistant/cordis.patch.yml) 中每一条裸 `- id:` 对 DSH `base`/`web-app` 的行覆盖均在此登记，升级 `vendor/dsh` 时逐条复核：

| Vendor 行 ID | 覆盖动作 | 理由与退场条件 |
|---|---|---|
| `tool-working-directory` | `disabled: true` | 全局禁用动态 `cd`，防止外联/内密幕僚通过切换 cwd 绕过路径读围栏 |
| `preset-standard` | `disabled: true` | 默认隐藏编程预设，避免桌面业务用户误选；开发者可由 profile patch 恢复 |
| `preset-ptc` | `disabled: true` | 同上（编程预设默认禁用） |
| `preset-minimal` | `disabled: true` | 同上（极简裸预设默认禁用） |
| `preset-cordis` | `disabled: true` | 同上（插件开发预设默认禁用） |
| `session-query-sqlite` | `openAt: first-search` + `dshCachePath('cabinet', 'session-search.db')` | 翻开 base 出厂关闭的 FTS5 派生索引，供 `cabinet-general` 的受控 `session_recall` 使用 |
| `tool-skill` | `disabled: false` | 确保 headless/one-shot 组合同样发布 `<available_skills>` 目录 |
| `agent-preset-registry` | `default: cabinet-general` | 设为本包默认档；用户 Settings 的 `selectedDefault` 仍具更高优先级 |
| `locale` | `preference: zh` | 面向中文管理者的默认界面语言；用户可在 Settings 自由切换 |
| `ui-chat` | `transcriptView: standard`、`performanceUsage: compact` | V4 对话流减噪（去每轮 token 统计交互卡片与过细工具噪音，保留简洁底部状态，同时避免首次加载 `transcriptView` 缺省崩溃；用户仍可在设置里切回详细模式） |
| `ui-plugin-manager` | `disabled: true` | 面向高管桌面主视图隐藏左栏「插件」开发管理入口；命令行与 profile patch 仍可管理插件，设置内只读清单保留 |
| `ui-schedule` | `disabled: true` | 隐藏左栏「自动化任务」入口以保持初始页克制；Host `schedule` 服务与 `tool-schedule` 工具保持启用，主理人跨席巡检与用户排期不受影响 |
| `entry-customization` | `disabled: true` | 隐藏左栏「更多」与右栏起始页「更多工具」插件定制菜单（同步消除其对 `pluginNavigation` 的依赖） |
| `ui-sidebar-terminal` | `disabled: true` | 隐藏右栏起始页「新建终端」开发者入口，聚焦工作区文件与交付溯源阅读器；需要时可由 profile patch 恢复 |
| `ui-trajectory` | `disabled: true` | 隐藏面向开发者的「轨迹」原始 JSON/step 调试 Tab，释放会话顶部 `conversation.view` 给面向普通用户的伴随工作面；开发者可由 profile patch 恢复 |
| `ui-brand-official` | `disabled: true` | 释放单槽 `sidebar.brand.mark` / `sidebar.brand.name`，由本包统一呈现中文产品品牌「私人幕僚台」，消除「DSH 本地构建」测试版观感 |
| `ui-open-in-app` | `disabled: true` | 隐藏对话顶栏右侧面向 IDE/目录的「在应用中打开」开发者按钮，把右上角留给「← 回到私人助理」与活态幕僚状态胶囊 |

> **红线**：`ui-sidebar` **永不**加入覆盖禁用列表（由 Gate 3 硬守）。
