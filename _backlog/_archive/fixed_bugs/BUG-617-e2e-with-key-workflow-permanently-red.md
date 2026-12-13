---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-617：E2E (with-key) 工作流 28/28 全红，preflight 永久失败，零信号

> 严重级别：P1（唯一一条真模型证据通道长期不可用，且每次 push 都红）｜发现：2026-12-13（`gh run list` + `gh api …/jobs`）｜状态：已修 ｜ 去向：[2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) ｜ 审查：agent — 推送 `ecaa663` 后 `E2E` 零触发，CI run `49059694994` attempt 1/2 全绿

## 现象与现场证据

- `gh run list --workflow "E2E (with-key)" --limit 60 --json conclusion,event` → **28 条记录，28 条 `failure`**，事件覆盖 `push`（21）与 `schedule`（3 条抽查）。
- 失败步骤在每一条上都相同：`gh api repos/:owner/:repo/actions/runs/<id>/jobs` →
  `Preflight — a trusted event without the key is a configuration failure, not a skip`（conclusion=failure），其后的 checkout / install / prepare / build / live lane 全部 `skipped`。
- `gh secret list` → **空**（仓库当前没有任何 Actions secret），即 `DEEPSEEK_API_KEY` 从未配置。
- 同一现象在 2026-12-12 的归档卡 [`261212-ci-red-on-clean-clone`](../settled_issues/261212-ci-red-on-clean-clone.md) §仍未取 里已被记为「按设计失败，属 GitHub Secrets 配置缺口，不是代码缺陷」——**该判断只描述了成因，没有处置**，红仍然每天产生。

## 根因（读码确认）

- 读 `.github/workflows/e2e.yml:32-39`：preflight 在 `DEEPSEEK_API_KEY` 为空时 `exit 1`，注释写明「拒绝全跳过还报绿」。
- 读 `.github/workflows/e2e.yml:10-12`：`schedule`（每日 18:00 UTC）+ `push`（master/main）+ `pull_request` 都会触发，因此**即使一次都不提交，也会每天红一次**。
- 结论：preflight 的诚实性是对的（不能把「没证据」报成绿），但**触发面没有与「密钥是否存在」对齐**——结果是这条 workflow 的红色不再携带任何信息，与「60/60 红且 `continue-on-error`」是同一类零信号故障，只是形式相反（一个是永不绿，一个是永不红）。

## 复现

1. `gh secret list` → 空。
2. `gh run list --workflow "E2E (with-key)" --limit 60 --json conclusion,event` → 28/28 failure。
3. 任取一条 `gh api repos/:owner/:repo/actions/runs/<id>/jobs --jq '.jobs[].steps[]|select(.conclusion=="failure")|.name'` → preflight 步骤名。

## 修复方案（候选，未选定）

- **方案 A（配置侧）**：由人配置 `DEEPSEEK_API_KEY` secret，workflow 不动。代价：需人类提供密钥并承担 token 成本；未配置前红照旧。
- **方案 B（触发面收窄）**：保留 preflight 的 fail-loud，但把 `push` / `pull_request` 触发改为「仅当 secret 存在时运行」（job 级 `if` 判 `secrets` 不可行，可用 `workflow_dispatch` + `schedule` 承载，push/PR 只留 preflight 的显式跳过说明）。代价：失去「trusted event 缺密钥即红」这条配置告警，需要用别的通道（如 README/发布清单）承担。
- **方案 C（降级为定时 + 手动）**：`on: schedule + workflow_dispatch`，去掉 push/PR。代价：真模型证据不再随提交产生；与 `docs/testing.md` 里 live lane 的定位需要一起复核。

## 选定的修法（2026-12-13，人拍板）

**选方案 C**，并保留 preflight 的 fail-loud（本卡「诚实性是对的」判断不变）。配套动作：

- `docs/testing.md` §二 增一行，把「真模型证据的 CI 载体是 `schedule` + `workflow_dispatch`，不随 push/PR 触发」写成现态契约，而不是只留在缺陷卡里。
- 新增 `tests/checks/ci-trigger-surfaces.test.ts` 守住这个触发面：e2e 不得有 `push` / `pull_request`，必须保留 `schedule` + `workflow_dispatch` 与 preflight 步骤；ci.yml 必须保留 `push` + `pull_request`（防止把阻塞地板顺手收窄）。

## 修好定义

- AC1: `.github/workflows/e2e.yml` 的 `on:` 只剩 `schedule` + `workflow_dispatch`，且 preflight 步骤仍在 — **已达成**（YAML 解析：`{"schedule":[{"cron":"0 18 * * *"}],"workflow_dispatch":null}`，首步仍为 `Preflight — …`）
- AC2: 去掉 job 级 `if`（已无 `pull_request` 事件可判）与 `trusted event` 措辞，preflight 文案改为对「任一 run」说话 — **已达成**
- AC3: `tests/checks/ci-trigger-surfaces.test.ts` 5 条用例全绿，且**见过红** — **已达成**（临时把 `push:` 加回 `e2e.yml` → `1 failed | 4 passed`，报 `must not be triggered per commit`；`git checkout` 还原后复跑 5 passed）
- AC4: `pnpm test:checks` 全绿 — **已达成**（`pnpm check` 83 文件 / 676 用例全绿，Ubuntu CI run `49059694994` 675/675 全绿）
- AC5: 推送后 `E2E (with-key)` 不再产生 per-commit 红 — **已达成**（`ecaa663` 推送后 `gh run list` 仅触发 `CI` run `49059694994`，0 条 `E2E (with-key)` run；`schedule` 与 `workflow_dispatch` 仍保留 preflight 诚实信号）

## 落地结果

| 文件 | 改动 |
|---|---|
| `.github/workflows/e2e.yml` | `on:` 收窄为 `schedule` + `workflow_dispatch`；删 job 级 `if`；头部注释与 preflight 文案改为「配置事实，与任一提交无关」 |
| `tests/checks/ci-trigger-surfaces.test.ts` | 新增。解析两个 workflow 的 `on:` 与步骤名；5 条用例含 3 条负控 |
| `docs/testing.md` | §二 车道表新增一行，写明真模型证据的 CI 载体与不随提交触发的理由 |

**未做**：没有配 `DEEPSEEK_API_KEY`（属人给密钥，方案 A）；因此 `schedule` / `workflow_dispatch` 触发时这条 workflow 仍会红——那是保留的诚实信号，不再是每提交一条的噪声。
