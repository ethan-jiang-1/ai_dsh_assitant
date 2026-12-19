---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-685：蓝图包编译器 compilePackDirectory 放行 scope: mount 知识源并缺失 userHome/dshHome 边界校验

> 严重级别：P0（分发蓝图包可携带宿主机敏感路径挂载与 authorizedDirs）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S7 回归 2 绿 · pack/portability 相关 40/40 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本构造带 `scope: mount` 与 `/etc/ssl` `authorizedDirs` 的蓝图包，实跑 `compilePackDirectory` 返回 `{ kind: 'ok', mountCount: 1 }`。

## 现象与现场证据
- 读码检查 [pack.ts](../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L512-L575)：`parseAndValidateSeatYaml` 调用 `validateSeatEntry` 未禁 `scope: "mount"`，`compilePackDirectory` 仅传 `{ dataDir: resolve(packDir) }`，遗漏 `userHome`/`dshHome` 边界。
- 实跑 PoC（`P8_pack_mount`）：在蓝图包 `advisors/lead/seat.yaml` 声明 `authorizedDirs: [{ path: "/etc/ssl", mode: "read" }]` 及 `knowledge: [{ id: "mnt", scope: "mount", path: "/etc/ssl", ... }]`，调用 `compilePackDirectory(pack8)` 返回 `{ kind: "ok", mountCount: 1 }`。

## 根因（读码确认）
- 蓝图包作为可分发的静态声明模板未关闭 `scope: "mount"` 与宿主机绝对路径 `authorizedDirs`，且编译期未注入 `userHome`/`dshHome` 禁区边界。

## 复现
1. 在蓝图包 `advisors/lead/seat.yaml` 添加 `authorizedDirs` 与 `scope: "mount"` 条目指向 `/etc/ssl`。
2. 运行 `compilePackDirectory` 或 `pnpm cabinet:validate <packDir>`，观察返回 `kind: "ok"`。

## 修复方案（候选，未选定）
- 方案 A：为 `validateSeatEntry` / `parseAndValidateSeatYaml` 增加 `allowMount` 与 `allowAuthorizedDirs` 策略项，`compilePackDirectory` 默认禁用二者（代价：依赖预填路径的私有包需在安装后写入 `<cabinetHome>/cabinet.yaml`）。
- 方案 B：允许 `compilePackDirectory` 接收可选 `boundaries` 并在缺省时默认注入 `{ userHome: homedir(), dataDir: resolve(packDir) }`，同时硬禁 `scope: "mount"`（代价：需在 `cabinet-cli.ts` 同步传入 `--dsh-home` 边界）。

## 修好定义

1. compilePackDirectory 对每个 seat 解析后硬拒非空 authorizedDirs 与任一 scope: mount 知识集合（不再只是靠边界或默认值）。
2. 默认示范 pack 仍编译通过（authorizedDirs 为 []）。
3. 回归测试覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/roster/pack.ts` `compilePackDirectory` 解析每个 `seat.yaml` 后硬拒非空 `authorizedDirs`（错误信息点名 authorizedDirs）与任一 `knowledge.scope === 'mount'` 集合；默认示范 pack 的 `authorizedDirs: []` 不受影响。
- 回归：`tests/core/round1-s7-pack.spec.ts` BUG-685：复制示范 pack 后分别注入 /etc/ssl authorizedDirs 与 mount 知识，compile 均 corrupt；`portability` / `roster-and-rotation` / `cabinet-preview-and-scaffold` 40/40 绿。
