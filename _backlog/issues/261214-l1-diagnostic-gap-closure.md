---
status: 待落地
opened: 2026-12-14
---

# 收口卡：L1 接手体检三黄项归零（Node 24 冷启动自愈 · 四底线真绿证据 · `_dist` 溯源门禁）

> 立卡：2026-12-14 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否

**问题与期望结果：** 一次 L1 只读接手体检（12 维，`full` 覆盖，`HEAD=522c857`）给出 `33/36`、开发就绪 `A`，但留了三个 2 分黄项：①第 5 维——入口文档第 0 步是 `nvm use`，而 agent 的非交互 shell 里 `nvm` 不存在（`command -v nvm` 空），预检报错的补救命令本身跑不通；②第 10 维——四条底线（静态门禁 / 真 Loader / 真行为 / tarball 装干净 profile）各有独立资产，但没有任何"当日绿"证据；③第 7 维——被跟踪的 `_dist/安装手册.md` 记着一个 16 提交前、**dirty 树**上的构建，且 `pnpm check`/`pnpm verify`/`pnpm check:ci` 都不校核它。本卡目标：三项全部收口，12 维回到全绿。

**当前情况：** 三个缺口均已定位到具体文件与行，且都可在不改产品运行面（`src/core`、`src/host`、`src/client`、patch、preset）的前提下修掉：缺口 ①在 `tools/dev/env.sh:27-45` 与 `package.json` 的 `preinstall`；缺口 ②是证据债，不需要代码；缺口 ③在 `checks/gates/commit-safety.ts`（Gate 11 的家）+ `tools/release/export-dist.ts:96-97,255-264`。

**未决问题：** 无阻塞项。唯一取舍是"提交身份该不该进机械门禁"——`checks/release/dist-freshness.ts:1-11` 已否决"以提交身份判 tarball 新鲜"（提交不改字节），本卡不推翻它，只新增一条它管不到的不变量：**被跟踪手册的落款提交必须是 HEAD 祖先，且 `packages/dsh-smart-assistant/` 自该提交起零改动**（等价于"跟踪输入的字节未变"，但零 tarball 也能在干净 clone / CI 里判）。

**下一步：** 按 `## 切片台账` 逐片推进；每片单独落提交锚点；四底线证据贴回本卡后转 `已结` 并归档。

## 外部结果三要素

- **触发条件**：任一全新 clone（含无法加载 `nvm` 的非交互 shell）按入口文档开工；或任一维护者在干净树上跑 `pnpm check` / `pnpm e2e` / `pnpm release-smoke` / `pnpm upgrade-smoke`；或有人准备把 `_dist/` 目录当作发布物交出去。
- **用户得到什么**：①Node 低于下界时不再需要先猜出 Node 24 的绝对路径——启动链自己挑到 Node 24，挑不到才拒绝并给一条**可原样执行**的命令；②"这仓今天是绿的"有一份可粘贴的当日证据，而不是每人重跑一遍；③`_dist/安装手册.md` 一旦与 `packages/dsh-smart-assistant/` 的跟踪内容脱节（或记录的是 dirty 构建），`pnpm verify` 立刻红并点名该文件，发布物不会再悄悄落后。
- **完成条件**：`## 验收标准` 全绿 + 三个切片各带真证据 + `pnpm check` 在 HEAD 全绿。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/README.md` 三步找法，扫 `notes/rejected/`、`_backlog/triggers.md`。相关现行决定：①**glob 语义绕行**（`triggers.md` 第 3 行）明确"本仓绕行不补丁：`workspace-discovery` 技能 + persona 探测诚实条款"——故本卡**不**去把"探测诚实"代码化（体检第 1 维的观察项就地维持）；②**门禁串行执行**（`triggers.md` 末行）维持同步串行、不拆并发池——本卡新增的校核是纯函数 + 2 次 `git` 调用，不触碰该裁决；③`dist-freshness.ts` 已声明"提交身份不是门禁"——本卡不推翻，见 `## 未决问题`。
- 第 5 维缺口属"环境邻近"：`~/.nvm/nvm.sh` 实际存在（148 KB），缺的只是非交互 shell 里没人 source 它。故修法是自愈而非换工具链。

## 方案与取舍

| 缺口 | 方案 | 为什么不是别的 |
|---|---|---|
| ① Node 24 冷启动 | 新增 `tools/dev/node-env.sh`：低于下界时先 `source $NVM_DIR/nvm.sh` + `nvm use <major>`，失败则把 `$NVM_DIR/versions/node/v<major>*/bin` 里最高的一个前插 PATH，再复核；仍不达标才拒绝。`env.sh`、`start.sh` 各自 `source` 它（`prepare.sh`/`setup.sh` 经 `env.sh` 自动继承）。`preinstall` 保持硬拒，但文案换成可原样执行的命令 | 不放松 Gate 6 与 `engines.node`（旧 Node 上的结论不具代表性）；不把 Node 24 路径写死（跨机器）；不在 `preinstall` 里改 PATH（子进程改不到父进程） |
| ② 四底线证据 | 在 HEAD 顺序跑 `pnpm check`、`pnpm e2e`、`pnpm release-smoke`、`pnpm upgrade-smoke`，把命令 + 关键计数贴进本卡 `## 切片台账` | 不新建"证据门禁"：真跑证据的价值在于当次，机械化会退化成"某天曾经绿"的装饰 |
| ③ `_dist` 溯源 | `checks/gates/commit-safety.ts` 新增纯函数 `releaseManualProvenanceProblems`，Gate 11 接线；判据 = 手册在 git 中则落款提交必须是 HEAD 祖先 + `git diff --quiet <sha>..HEAD -- packages/dsh-smart-assistant` + `构建工作树: clean`；随后在干净树上重跑 `pnpm export-dist` | 不做字节级校核（`dist-freshness` 已做，且干净 clone 无 tarball 可校）；不做"提交 == HEAD"（docs-only 提交不该红，手册 `:19` 的原意保留，只是从散文变成机械判据） |

## 切片台账

| 切片 | 状态 | 关键证据与跨对话交接备忘 |
|---|---|---|
| **S1：Node 24 冷启动自愈** | 待推进 | 落点：`tools/dev/node-env.sh`（新）、`tools/dev/env.sh`、`tools/dev/start.sh`、`package.json`(`preinstall`)、`tests/checks/node-env.test.ts`（新）、`README.md:14`、`AGENTS.md:53`。验收：`bash -c 'PATH=<假 node22>'` 下 `source tools/dev/env.sh` 后 `node -v` ≥ 24.9；找不到 v24 时退出码非零且打印可执行命令。 |
| **S2：`_dist` 溯源门禁 + 干净树重导出** | 待推进 | 落点：`checks/gates/commit-safety.ts`、`checks/verify/run.ts`（Gate 11 接线）、`tests/checks/v2-gates.test.ts`、`docs/policy.md` Gate 11 行、`checks/gates/README.md`、重跑 `pnpm export-dist` 刷新 `_dist/安装手册.md`。验收：把落款改回 `4482899` 后 `pnpm verify` 红并点名；`构建工作树: clean`。 |
| **S3：四底线当日绿证据** | 待推进 | 命令与计数贴回本卡。验收：四条命令任一非零即本片未完成。 |

## 验收标准

1. 在 `command -v nvm` 为空的 shell 里，`pnpm start` 不需要任何手工前置即走到 preflight；`bash tools/dev/prepare.sh` 同样自愈；拿不到 Node 24 时退出码非零且 stderr 给出一条**原样执行可成功**的命令。
2. `pnpm install` 在 Node 22 上仍硬拒（不静默降级），报错文案里那条命令在非交互 shell 中可原样执行。
3. `node-env.sh` 有正/负两个用例：假 Node 22 被拒、假 Node 24 被采纳（`tests/checks/node-env.test.ts`）。
4. `_dist/安装手册.md` 的落款提交是 HEAD 祖先，`git diff --quiet <sha>..HEAD -- packages/dsh-smart-assistant` 为空，`构建工作树: clean`。
5. 故意把落款改成旧提交（如 `4482899`）后 `pnpm verify` 必红并点名 `_dist/安装手册.md`；改回后绿。
6. `pnpm check` 在 HEAD 全绿（含 `typecheck`/`lint`/`dup`/`test`/`verify` 17 项）。
7. `pnpm e2e` 12 条冻结旅程全绿；`pnpm release-smoke`、`pnpm upgrade-smoke` 全绿。
8. 三片各落一个提交锚点，只 `git add` 本次改动路径。
