---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-838：`/cabinet-diagnostics` 的 DEEPSEEK_BASE_URL 只脱敏 `token=`：api_key / access_token / key 查询参数明文进会话转录

> 严重级别：P2（debug overlay 的 /cabinet-diagnostics 输出进入会话（可能进模型上下文与导出 ZIP）；DEEPSEEK_BASE_URL 用 `?api_key=`/`?access_token=` 会原样打印）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

表示轴：`diagnostics-command.ts:53` 的 SENSITIVE_DIAG_PARAM_RE 只有 token=；同文件 redactLogText 已有更宽规则。用四种 query 参数跑探针。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-diagnostics-baseurl-redaction.ts
```

## 现象与现场证据

```
token=        leaked=false
api_key=      leaked=true :: DEEPSEEK_BASE_URL=dotenv(https://api.example.com/v1?api_key=APIKEY_SECRET_123)
access_token= leaked=true :: ...?access_token=ACCESS_SECRET_123
key=          leaked=true :: ...?key=KEY_SECRET_123
```

- `host/diagnostics-command.ts:53,76,84`：`SENSITIVE_DIAG_PARAM_RE` 仅 `token=`；对照 `host/observability.ts:185-197` 的 redactLogText 覆盖 api_key/secret/password。
- 相反证据：`tests/host/observability.spec.ts:399-414` 只断言 token= 被脱敏。

## 根因（读码确认）

- 脱敏正则只认 token=，未覆盖 api_key/access_token/key 与 userinfo；`\b` 也不匹配 `access_token=` 中被 `_` 隔开的 token。

## 复现

1. `probe-diagnostics-baseurl-redaction.ts` → 三行 leaked=true。
2. 设 `DEEPSEEK_BASE_URL=https://gw.example/v1?api_key=sk-xxx` → 在 debug overlay 输入 `/cabinet-diagnostics status` → 输出含明文。

## 修复方案（候选，未选定）

- 方案 A：readLaunchEnvProvenance 的 value 脱敏复用 redactLogText 并补 access_token/key 词表（代价：小）。
- 方案 B：只显示 `new URL(value).origin`（隐藏 query/userinfo）（代价：丢 path）。
- 方案 C：禁止打印任何 value，只给 source/path（代价：诊断价值下降但最安全）。

## 修好定义

> 回归落点：`tests/host/round4-r8-host-misc.spec.ts`

- **值域**：`DEEPSEEK_BASE_URL` 的 `token=` / `api_key=` / `access_token=` / `key=` 查询参数与 `https://user:pass@host` userinfo。`it('BUG-838 diagnostics redacts api_key/access_token/key and URL userinfo')` 逐个断言 secret 不出现在输出且出现 `<redacted>`。
- **表示**：同语义参数拼写（api_key / api-key / access_token / access-token / key / secret / password）与 URL userinfo 走同一脱敏函数，不再用只认 `\btoken=` 的单词表。同测试。
- **时序**：diagnostics status 输出即进会话转录；脱敏在格式化时完成，无二次路径。同测试经 `formatCabinetDiagnostics(... 'status')` 断言。
- **相反证据**：`tests/host/observability.spec.ts` 的 `surfaces launchEnvironment provenance for DSH_HOME and DEEPSEEK_BASE_URL without secrets and emits plugin:cabinet/lifecycle on seat rotate & desk relocate`（token= 脱敏、无 secret 泄露）与 `negative-control: default Cordis exporter drops DEBUG(3) while installCabinetHostLogger captures WARN(1)/ERROR(0), redacts, rotates, handles circular errors, and disposes cleanly`（redactLogText 既有行为）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/diagnostics-command.ts` — 新增 `redactDiagnosticValue`：先复用 `redactLogText`，再用更宽的 `SENSITIVE_DIAG_PARAM_RE`（`api_key` / `access_token` / `token` / `key` / `secret` / `password`，带 `?&;` / 空白 / 行首边界）与 `URL_USERINFO_RE`（`scheme://user:pass@host`）脱敏。
- **回归**：`tests/host/round4-r8-host-misc.spec.ts` → `BUG-838 diagnostics redacts api_key/access_token/key and URL userinfo`。修前红：`https://api.example.com/v1?api_key=APIKEY_SECRET_123: expected 'Cabinet Diagnostics (rev=2, roster=ac…' not to contain 'APIKEY_SECRET_123'`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
