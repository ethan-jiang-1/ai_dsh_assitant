# `tests/` — 全仓测试根（V2）

> 全部测试集中在仓库根目录，由 `checks/test/run.ts` 统一注入密封临时 `DSH_HOME`（`runtime/tmp/vitest/`）并按车道语法（`checks/test/lanes.ts`）驱动 Vitest。
> 详细车道与证据阶梯见 [`docs/testing.md`](../docs/testing.md)。

| 子目录 | 是什么 |
|---|---|
| `core/` | `packages/dsh-smart-assistant/src/core` 零 DSH 纯核单测与混沌测试（名册/轮转、文件脑、Lite-IFC、安全边界、校验门禁、产物阅读器） |
| `host/` | `packages/dsh-smart-assistant/src/host/` 真实 Cordis 宿主与认证路由集成测试（双防线硬拒、冻结快照、工具按档挂载、`cabinet_ask` 防死锁、6 步轮转与 `/api/cabinet.*`） |
| `client/` | `packages/dsh-smart-assistant/src/client/` 浏览器原生槽位组件（侧栏头像/悬停/轮转菜单、`Cabinet` 主面板、两阶段右栏 `SourceLinkedReader` 与安全 Markdown） |
| `composition/` | `dsh.bundle.patch` 拆层、包导出形态、宿主/客户端构建产物自闭合与裸 Node ESM 契约测试 |
| `live/` | 真模型冒烟（`advisor-smoke.live.e2e.ts`；默认随 `pnpm test` 运行，直读 DSH 原生 `.credentials.yaml` 或 `DEEPSEEK_API_KEY`，无凭据或 `ASSISTANT_SKIP_LIVE=1` 时显式自跳并打印 `SKIP`） |
| `fixtures/` | 金样（被 vitest 排除、不注册用例）：`prompt-snapshots/` 单轮五面 prompt / tool-schemas / initial-context / session-log；`scenarios/<name>/` 多轮旅程的 `snapshot.yml` + 父子 `session[.N].v4.jsonl`（同一文件既是 `dsh-llm-replay` 输入又是期望输出，归一化不动点），由 `host/scenario-transcript.spec.ts` 以 `DSH_SNAPSHOT=replay\|refresh` 驱动 |
| `checks/` | V2 16 条精兵门禁与 `bootstrap.mjs` / `publish-shape.ts` 策略负例夹具（`*.test.ts`） |
