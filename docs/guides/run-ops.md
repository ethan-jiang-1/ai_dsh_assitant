# 运行与排障手册（V2）

## 一、日常起停

```sh
pnpm start                # 自动复用健康实例（或新起）；preflight 绿才交 URL
pnpm start -- --fresh     # 强制新起实例
pnpm sweep                # 预览 runtime/tmp/ 过期临时文件（加 --apply 清理）
```

停止后台交接的实例：执行 `pnpm start` 打印的 `kill -TERM -- -<pid>`（负 pid 连同进程组一并收回）。

## 二、常见排障

| 现象 | 原因与处理 |
|---|---|
| `pnpm verify` 报 Gate 7 `lib/` 陈旧 | 改了 `src/` 未重建：执行 `pnpm build` |
| `pnpm verify` 报 Gate 12 `cabinet-core` 泄漏 | 检查 `tsdown.node.config.ts` 的 `deps.alwaysBundle` 与 `dts.resolve` 是否含 `'cabinet-core'` |
| `dev-task` 报 pending 服务 | 检查 `tools/dev/overlays/profile-patch-headless.yml` 是否将 `cabinet-roster` 置为 `disabled: true` |
| 旧 V1 profile 升级后报 `agent-preset/not-found` | 运行 `bash tools/dev/setup.sh`（dev）或 `node packages/dsh-smart-assistant/bootstrap.mjs --cleanup-legacy` 清理旧 `selectedDefault: assistant` |
| `vendor/dsh` 产物缺失导致起不来 | 执行 `bash tools/dev/prepare.sh`（或 `pnpm repair-vendor`） |
