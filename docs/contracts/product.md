# 产品契约与 Vendor Override 台账（V2）

## 一、产品初心（P1–P3 / O1–O6）

面向企业管理者与独立高管的**桌面个人幕僚团**（运行在 DSH dedicated `assistant` custom profile 或任意 Web profile）：
- **P1 长期共事**：1 席 = 1 原生 DSH 根会话，保留原生侧栏、未读蓝点、待审批橙点与定时时钟；
- **P2 安全可控**：物理拆散“私密数据 + 不可信外部输入 + 外发/Shell 执行”致命三要素；
- **P3 严肃交付**：算术与引用走确定性核验，原文行号可溯源，结论与假设严格分离。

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
| `ui-chat` | `transcriptView: detailed` | 避免上游无存档首次加载时 `transcriptView` 缺省崩溃；待上游发布版确认兜底后复核退场 |

> **红线**：`ui-sidebar` **永不**加入覆盖禁用列表（由 Gate 3 硬守）。
