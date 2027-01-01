# Agent Note: 错误类别注册表与类级棘轮：把七轮复发的缺陷类别变成机械记忆

Status: implemented

## Problem

2026-12-20 至 2026-12-23 的七轮对抗审计登记了 343 张缺陷卡（`BUG-671`–`BUG-1013`，34 P0 / 205 P1 / 104 P2）。逃逸率取证确认了三件事：机械防线没有抓到其中任何一张产品缺陷（`source: gate` 的 16 张全是门禁自身的假绿与绕过，`source: e2e` 1 张由 Agent 自建探针触发，`source: runtime` 0 张）；同类问题跨轮复发（12 个错误类别里 9 类七轮全勤）；修复把缺陷压回自己的表面（只算生产 src 并与随机基线比较，重叠率 63% / 63% / 72%，基线 40% / 43% / 50%，富集 1.4–1.6 倍）。

根因是防线与缺陷不在同一条轨道上：17 道门禁全是静态文本 / AST / YAML / git / 构建产物比对，零运行态行为，而缺陷是表示变体、fail-open 与并发。更深一层是四处「写了但没有牙」的规则：R6 有 56/73 张卡把 `## 修好定义` 的时序轴答成「不适用」，同一批卡里并发 / 二次进入类缺陷照旧出现；12-21「停止按轮次堆叠补丁测试」之后新增的 365 个 `it()` 里 346 个（95%）标题仍以 `BUG-` 开头；`commit-adversarial-review` 在 `checks/`、`tests/`、`tools/`、`.github/` 零引用；约四成规则没有任何机械强制。

## Decision

不新增第 18 道门禁（对产品缺陷的发现率是 0%，且 `docs/policy.md` 已冻结 Gate 13–16 的词法扩容），改为把「错误类别」变成四样可查的东西。

1. **错误类别注册表（活账本）**：12 个类别 M1–M12，每类记历史计数、当前最高强制层、已知缺口，以及第 3 次出现即熔断的阈值。`pnpm mistake:classes` 是账本的审计器而不是门禁：`--recount` 用取证的关键词规则复算七轮窗口（BUG-671–BUG-1013）并与表对账。历史卡不补 `classes:`——把 409 张卡手工回填只是把猜测当数据——水位线是 BUG-1013；其后的新卡必须在 frontmatter 声明 `classes: [M…]` 或显式的 `未归类`。
2. **类级棘轮，挂在现有 Gate 2 与测试跑器上**（不新增门禁编号）：
   - `rawFsImportRatchetProblems`：`src/` 里 `node:fs` / `node:fs/promises` 的导入必须落在 6 个边界拥有者之内；初始 37 个历史文件入账于 `checks/gates/raw-fs-imports.baseline.json`（M3 路径围栏，108 张），现已全量迁清归零（`{}`），任何新绕过即红；每条 `_approvals` 仍须带 reason/approver/expires。
   - `failOpenCollapseRatchetProblems`：`ReadResult` 五态结果被折叠成 `[]` / `{}` / `undefined` / `new Map()` 时必须带 `// fail-open-ok: <原因> | owner: <谁> | approver: <谁> | expires: <YYYY-MM-DD>`；缺字段或过期即红。初始 47 个历史站点入账于 `checks/gates/fail-open-collapses.baseline.json`（M4 fail-open，69 张），现已全量迁清归零（`{}`），仅留带到期日的显式 `fail-open-ok` 豁免。2027-01-01 起这些 legacy inline 豁免另受 `checks/gates/fail-open-ok.allowlist.json` 单调 allowlist 约束；新增 inline 豁免即红。
   - `assetDisciplineProblems`：测试文件名不得命名审计轮次，`it()` 标题不得以 `BUG-` 锚定缺陷实例；计数走 AST 而不是正则，夹具字符串里的同名文字不算。历史 72 个 round 文件与 654 个标题已并域迁移，`checks/test/asset-discipline.baseline.json` 保持为空。
   三道棘轮都只能降不能升，陈旧条目必须剪掉，且各有先红后绿负例。
3. **关卡与提交前的卡口**：`pnpm backlog:close-bug` 拒收没有 `classes:`、`## 修好定义` 缺第五轴「升维：为什么更高一层行不通」、以及 M7 / M9 把「时序」答成「不适用」的卡。`pre-push` 与 `.github/workflows/ci.yml` 把推送的 commit 送进 `tools/maintenance/commit-evidence.ts`，强制核查 4 个 trailer：高危面（core ifc / knowledge / verify、roster 状态文件、host routes / coordinators / core-surfaces / fs-gateway、client/api）要 `Adversarial-Review:`，高危面或门禁自扫描改动要 `Class-Premise:`，同时改 `src/` 与 `tests/` 要 `Contract:`，修改 `>= 3` 个代码文件且未同步更新卡片要 `Card:`。旧历史仅按 `COMMIT_EVIDENCE_BASELINE_SHA` 的祖先关系豁免，不按作者日期过滤。
4. **规则 ↔ 强制器对照表（活账本）**：立表时登记 29 条规则与 3 条 MUST HANDLE；经修复与流程提醒降级后，当前 `pnpm rule:enforcement` 报 0 条「无强制且已翻车」（退出码 0；规则总数以命令实跑为准）。两条铁律：无强制且已翻车的规则不许靠加粗语气重写，必须升维或删除；被架构消灭的规则从表里删掉。

效果验收（kill criterion）：自 R8 起连续 3 轮审计后，若 `source: gate` + `source: e2e` 抓到的产品缺陷仍为 0，这套机制撤掉而不是继续叠加。该复核挂在触发账本 `triggers.md` 的触发行上，立项时口径与全部复算命令见已归档的逃逸率研究题。

## Alternatives considered

- **第 18 道机械门禁**：否决。七轮里门禁数恒为 17（`checks/verify/gates.baseline.json`），而产品缺陷发现率是 0%；新增的门禁按已知形状写死，缺陷换形状绕过。
- **把 M5（表示变体，47 张）也做成 L2 规则**：实测后否决。「比较扩展名 / 文件名前必须 toLowerCase」的规则在 `src/` + `checks/` + `tools/` + `probes/` 命中 63 处，逐条看全部合法（仓内文件按约定小写、构建产物比对、BUG-1007 已修成 `lowerName`）。真正的 M5 缺陷只在输入不可信面（tarball 内容扫描、路径白名单）成立，那是每个面各自的领域判断。M5 的杠杆在共享对抗语料的采用，不在新增规则。
- **把行为评测拉回主链路**：否决。343 张几乎全是确定性轨道（把 LLM 换成人按同样接口填参数，系统照样会崩），评测修不了这批。
- **用 TLA+ / Lean4 形式验证并发与竞态（M7，52 张）**：不重提。既有否决仍有效，重启条件是 M7 在这套机制落地后仍不收敛。
- **把文档写得更重**：否决。七轮里规则被写过的次数不比被读过少；规则墙的加法没有带来机械强制。
- **把账本本身做成门禁**：否决。Gate 13–16 已冻结词法扩容；账本的审计走独立命令（`pnpm mistake:classes` / `pnpm rule:enforcement`），只对付「无强制且已翻车」这一类必须处理的情形。

## Consequences

- 三条棘轮锁住的是**增量**：初始记账的 M3（37 个历史文件）、M4（47 个历史站点）与 M12（72 个 round 文件 / 654 个标题）现均已在各自基线文件清零，新增即红。升级或删除基线要用 `tools/maintenance/gen-raw-fs-baseline.ts`、`gen-fail-open-baseline.ts`、`gen-asset-discipline-baseline.ts` 重新生成，基线由与门禁同一个收集器派生，不会漂移；`pnpm mistake:classes` 同时校核账本中的数字与盘上三份基线 JSON 一致。
- 豁免不烂在树里：`fail-open-ok` 的 `expires` 一过，棘轮就红；`Adversarial-Review:` / `Contract:` / `Card:` / `Class-Premise:` 是 commit message 里的 trailer，可被伪造，但它把「跳过复核」从默认静默变成可 grep 的显式动作。
- 每次 `pnpm backlog:close-bug` 都能挡住缺类别、缺第五轴、时序轴被错误豁免的卡；`pnpm rule:enforcement` 现以退出码 0 报出 0 条 MUST HANDLE（原 3 条已升维或移出硬规则表）。
- kill criterion 仍然是未决的效果验收：R8 已完成归档，复核窗口为 R8–R10 连续三轮审计收口后，挂在 `_backlog/triggers.md` 的对应触发行。
- 规则对照表还发现 `docs/policy.md` 里一条与事实不符的断言（Gate 7b 校验 `new Function`），已就地改为如实说明该检查不存在。

## Testing

- `pnpm check`：1490/1490 用例（201 文件）、`verify` 17/17 门禁全绿、typecheck 5 个工程通过、lint 零告警、dup 零克隆。
- `pnpm check:ci` 全绿：`walk:dirty` 全 6 视口与英文暗色叠加、`pack-parity` 55 文件一致、`release-smoke` 与 `upgrade-smoke` 通过。
- 先红后绿：`tests/checks/v2-gates.test.ts`（raw-fs / fail-open 两种棘轮：新违规者、新文件、边界拥有者豁免、缺字段、已过期、完整未过期）、`tests/checks/test-runner.test.ts`（round 文件、BUG 标题、夹具字符串不误判、`it.each` 链）、`tests/checks/backlog-close-bug.test.ts`（缺 `classes:`、缺第五轴、M7/M9 时序豁免、`未归类` 逃生口）、`tests/checks/commit-evidence.test.ts`（8 个高危面、空 trailer、水位线）、`tests/checks/rule-enforcement.test.ts`（must-handle 与对照表解析）。
