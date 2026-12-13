#!/usr/bin/env bash
# fresh clone 的第一次预建：把 boot 需要的 vendor/dsh 产物补齐。幂等，已在位就跳过。
# 用法：bash tools/dev/prepare.sh
#
# 为什么包一层（而不是让人按 `docs/guides/bootstrap.md` §二 逐条敲）：§二 那四条命令与产物是"每个 pin 一次"的搬运，
# 而它们是**起服务的前置**——漏一条，下一个失败点是一句无关的报错（缺 boot lib 时 setup.sh 会
# fail loud，但它只报"没建"，不替你把构建跑一遍）。搬进脚本后，新 clone 到能起服务只剩
# `pnpm install` + 本脚本 + `tools/dev/setup.sh` 三件，且每一件都能重跑。
#
# 四个约束固化成代码，而不是靠读手册记住：
#   1. vendor 树的根 postinstall（lefthook）在 submodule 里必然失败 —— 包已就位；
#      但它会卡住 pnpm 的 verify-deps-before-run 自动 install，故所有 pnpm 调用统一禁用它。
#   2. 完整 boot 需要 host + client 双 face 的 lib/、native addon、以及跑 Web UI 才用的 web dist。
#   3. 阶段完整度只消费单一正本 `checks/release/vendor-artifacts.ts`，不再用易假绿的 bash glob。
#   4. 钉位新鲜度只看内容寻址印记 `runtime/state/vendor-artifacts.stamp.json`（BUG-619），
#      不受 CI `actions/checkout` 与 `actions/cache` 的 mtime 倒挂影响。
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
# shellcheck source=tools/dev/env.sh
source "$repo_root/tools/dev/env.sh"
cd "$repo_root"

# fresh clone 的第一坑：submodule 没拉起时，下面的 vendor 探测会全部落空、
# `pnpm --dir vendor/dsh install` 死在一句无关的 "no package.json"——在这里 fail loud 指回正解。
if [ ! -f vendor/dsh/package.json ]; then
  echo "✗ vendor/dsh is empty — the submodule is not initialized. Run: git submodule update --init" >&2
  exit 1
fi

# 与 setup.sh 的守卫同一约定：不碰日用 home（本脚本自己不装 profile，但保持一致，免得抄错改坏）。
if [ -z "${ASSISTANT_DSH_HOME:-}" ] && [ "$DSH_HOME" = "$HOME/.dsh" ]; then
  echo "✗ DSH_HOME resolves to the daily ~/.dsh — refusing to touch it." >&2
  echo "  Unset it, source tools/dev/env.sh, or point ASSISTANT_DSH_HOME at a scratch home on purpose." >&2
  exit 1
fi

# 包装 pnpm：vendor 树里没人「publish 前」跑一遍 lefthook，自动 install 只会白跑一趟（约束 1）。
pnpm_vendor() { pnpm --config.verify-deps-before-run=false --dir vendor/dsh "$@"; }
vendor_stage_ok() { node "$repo_root/checks/release/vendor-artifacts.ts" --stage "$1" --quiet; }
stamp_file="$repo_root/runtime/state/vendor-artifacts.stamp.json"

built=0
if vendor_stage_ok deps && node "$repo_root/tools/dev/vendor-stamp.ts" --check-lock; then
  echo "▸ vendor deps: present"
else
  echo "▸ vendor deps: missing or lockfile changed — installing"
  built=1
  # The vendor root postinstall (lefthook) cannot install worktree-local hooks from a submodule
  # and dies there; the upstream script itself takes the CI no-op path, so tell it we are CI.
  # Install still fails loud on a real resolution error (a failed install leaves no .modules.yaml).
  CI=true pnpm_vendor install
fi

pin_fresh=0
if node "$repo_root/tools/dev/vendor-stamp.ts" --check; then
  pin_fresh=1
elif [ ! -f "$stamp_file" ] && [ -f 'vendor/dsh/apps/cli/lib/bin.js' ] && [ ! 'vendor/UPSTREAM.md' -nt 'vendor/dsh/apps/cli/lib/bin.js' ]; then
  # One-time legacy migration for local trees already prepared before stamps existed.
  pin_fresh=1
fi

if [ "$pin_fresh" = 1 ] && vendor_stage_ok native; then
  echo "▸ native addon: present"
else
  echo "▸ native addon: missing or stale — building"
  built=1
  pnpm_vendor run build:native-system
fi

if [ "$pin_fresh" = 1 ] && vendor_stage_ok lib; then
  echo "▸ host/client libs (build:lib): present & pin-matched"
else
  echo "▸ host/client libs (build:lib): missing or stale for current pin — building"
  built=1
  pnpm_vendor run build:lib
fi

if [ "$pin_fresh" = 1 ] && vendor_stage_ok web; then
  echo "▸ web dist (Web UI): present"
else
  echo "▸ web dist (Web UI): missing or stale — building"
  built=1
  pnpm_vendor run build:web
fi

# Always validate full completeness from the single-source judge before writing or trusting a stamp.
node "$repo_root/checks/release/vendor-artifacts.ts"
if [ "$built" = 1 ] || [ ! -f "$stamp_file" ]; then
  node "$repo_root/tools/dev/vendor-stamp.ts" --write
fi

if [ "$built" = 0 ]; then
  echo "already prepared — nothing to build (idempotent)."
else
  echo "prepared."
fi
echo "next: bash tools/dev/setup.sh    # 建 dev（web）+ dev-task（headless）两个 profile 并装本插件"
