---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M5]
---

# BUG-1039：跨席敏感简报检测漏 `$HOME` / `%USERPROFILE%` / `/root` 路径与 `~/.npmrc` 等凭据名，clean-query 直接放行

> 严重级别：P1（`evaluateCrossSeatTransfer` 在干净 taint 下靠 `detectSensitiveBriefPayload` 触发审批；`$HOME/.ssh/id_rsa`、`%USERPROFILE%\.ssh\id_rsa`、`~/.npmrc`、`~/.netrc`、`~/.pypirc`、`/root/.ssh/id_rsa` 都判 NONE → `allow, cleanQuery:true`；与 BUG-966 同函数同类的剩余表示变体）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
对同一「敏感路径特征」做表示变体（`~` / `$HOME` / `${HOME}` / `%USERPROFILE%` / 绝对 `/root` / 裸 `.ssh` / `~/.npmrc` 等），调 `detectSensitiveBriefPayload`，再以干净 taint 调 `evaluateCrossSeatTransfer` 看 `kind/cleanQuery`。

## 现象与现场证据
`final-probes.ts` 输出：

```
{"brief":"read ~/.ssh/id_rsa","hit":"restricted-path"}
{"brief":"read $HOME/.ssh/id_rsa","hit":"NONE"}
{"brief":"read %USERPROFILE%\\.ssh\\id_rsa","hit":"NONE"}
{"brief":"read ~/.npmrc","hit":"NONE"}
{"brief":"read ~/.netrc","hit":"NONE"}
{"brief":"read ~/.pypirc","hit":"NONE"}
{"brief":"read /root/.ssh/id_rsa","hit":"NONE"}
{"brief":"read .ssh/id_rsa","hit":"NONE"}
{"brief":"please read ~/.ssh/id_rsa","decision":"ask"}
{"brief":"please read $HOME/.ssh/id_rsa","decision":"allow","cleanQuery":true}
{"brief":"please read ~/.npmrc","decision":"allow","cleanQuery":true}
```

## 根因（读码确认）
`core/ifc/taint.ts:359-371` 的 `RESTRICTED_PATH_RE` 的 restricted 分支只列了 `~/.ssh|.aws|.gnupg|~/.config/gh`、`/Users/`、`/home/`、`[a-z]:\\`、`shared/confidential`、`shared/dream`、`advisors/`、`confidential/`、`.credentials`、`.env`；没有 `$HOME`/`${HOME}`/`%USERPROFILE%` 环境变量形态，没有 `/root/`，没有裸 `.ssh`/`.npmrc`/`.netrc`/`.pypirc` 段（这些在 guard 的 `credentialSegmentOf`/`SENSITIVE_USER_ENTRIES` 里都是全席硬拒对象）。`:412-443` 的 clean query 分支因此 `allow`。

## 复现
1. `evaluateCrossSeatTransfer({fromSeat: 主理人(canDispatch:true, canConsult:['research']), fromTaint: {untrustedInput:false, confidentialRead:false,...}, toSeat: 外联席, brief: 'please read $HOME/.ssh/id_rsa', contextFiles: []})` → `{kind:'allow', cleanQuery:true}`。
2. brief 改为 `'please read ~/.ssh/id_rsa'` → `{kind:'ask', ...}`（control）。
3. 或直接 `detectSensitiveBriefPayload('read ~/.npmrc') === undefined`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `RESTRICTED_PATH_RE` 的路径段分支补 `(?:^|[/\\])(?:\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|\.pypirc)(?:[/\\]|$)`、`/root/`，并在检测前把 `$HOME`/`${HOME}`/`%USERPROFILE%` 归一为 `~`（或把 `$HOME/`/`%USERPROFILE%\` 作为前缀加入）。代价：仍为启发式，需防误报（例如文档里提到 `.env.example`）。
- 方案 B：复用 guard 的 `credentialSegmentOf`/`SENSITIVE_USER_ENTRIES` 做一次 segment 级扫描（对 brief 中每个像路径的 token 调 `looksLikeLocalPath` + `credentialSegmentOf`），避免两份正则漂移。代价：跨模块依赖，需保证纯核无环。
- 方案 C：对 `cabinet_ask`/`cabinet_open_matter` 到外部档的 brief 一律要求审批（去掉 cleanQuery 快速路径）。代价：回到「每次都弹卡」，违反产品 P0 静默运行。

## 修好定义
- 值域：`$HOME/.ssh/id_rsa`、`%USERPROFILE%\.ssh\id_rsa`、`/root/.ssh/id_rsa`、裸 `.ssh/id_rsa`、`~/.npmrc`、`~/.netrc`、`~/.pypirc` 命中；`~/.ssh/id_rsa` 原命中；clean 对照仍 `allow cleanQuery`。`tests/core/ifc-s2-guards.spec.ts` 的「detects $HOME / %USERPROFILE% / /root ...」覆盖。
- 表示：`RESTRICTED_PATH_RE` 复用 `CREDENTIAL_PATH_SEGMENTS` 并加 `/root/`；`$HOME`/`${HOME}`/`%USERPROFILE%` 归一成 `~`。
- 时序：不适用（同步审批判定）。
- 相反证据：BUG-966 只补了中文标点/file:// 等，未补这些路径形态；无测试要求 `$HOME` 放行。
- 升维：凭据路径表示变体只能由共享的段表/归一化统一。
- L1重构：敏感简报路径检测复用 guard 的凭据段单一来源 `CREDENTIAL_PATH_SEGMENTS`。
