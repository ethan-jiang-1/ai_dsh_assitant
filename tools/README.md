# tools/ —— 操作面（run + act）

> 面：operate ｜ 合同见 [`docs/policy.md`](../docs/policy.md)
> **装：** 拉起或复用开发期服务的启动器，以及改写受控生成物、维护 submodule、清扫临时目录、写 `_dist/` 的维护脚本。
> **不装：** 阻断性裁决门禁（→ `checks/`）、只读取证脚本（→ `probes/`）、运行期状态数据与隔离 home（→ `runtime/`）。

## 目录分组

| 目录 | 用途 |
|---|---|
| [`dev/`](dev/README.md) | 开发期双 home 隔离启动器、profile 准备、`setup.sh`、构建新鲜度自补、临时目录入口与 `--patch` overlay |
| [`build/`](build/README.md) | 受控生成物写入器（`gen-paths.ts` → `tsconfig.tsx.json`、`gen-customization-atlas.ts` → 定制全景图谱、`gen-personas.ts` → core/headless persona 标量块） |
| [`maintenance/`](maintenance/README.md) | 仓库与隔离环境维护（`install-hooks.ts`、`probe-gates.ts`、`sync-dsh.ts`、`sync-bookkeeping.ts`、`repair-vendor-artifacts.ts`、`sweep.ts`、`cabinet-cli.ts` 承 `cabinet:*` 五个动词） |
| [`release/`](release/README.md) | 发布与分发的写操作入口（`export-dist.ts`、`market.ts`、`publish.ts`） |
