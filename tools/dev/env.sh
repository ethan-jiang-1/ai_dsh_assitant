#!/usr/bin/env bash
# 双 home 隔离的兜底。用法：source tools/dev/env.sh
#
# 为什么必须兜底：coding agent 不会自己想起来"开发 home ≠ 日用 home"这件事（FAQ 13 双 home 篇的结论）。
# 这个脚本一 source，之后 agent 起的一切会话都落在 repo 内的开发 home，做崩了也不碰日用的 ~/.dsh。
#
# 出口只有一个，且必须与代码、脚本、启动器一致：`ASSISTANT_DSH_HOME` 显式指定另一个开发用 home
# （冒烟/实验/并行实例）。缺了这句，「用 ASSISTANT_DSH_HOME 隔离 + 按文档跑 setup.sh」会把 profile
# 建进 repo dev home、而启动器去别的 home 找 —— 两边自相矛盾，报的是 "profile does not exist"。
# 指向日用 ~/.dsh 时不拦截但显著警告（与 tools/dev/dsh.ts 同一语义：不设开关矩阵，只让发生的事可见）。
#
# 注意：凭据按 home 隔离 —— 开发 home 要在 $DSH_HOME/.credentials.yaml 自己配一次
# DEEPSEEK_API_KEY（或接受真实 API 的测试 self-skip）。

: "${ASSISTANT_REPO:=$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
export ASSISTANT_REPO

# ── Node floor（单一事实源 = package.json 的 engines.node）───────────────────────
# 旧 Node 上跑出来的结论不具代表性（Gate 6 会红，构建与原生模块更早失真），所以仍然"先挡"；
# 但不再是"报一句 nvm use 让接手者自己想办法"：nvm 是 shell 函数，非交互 shell（CI run 步骤、
# agent 的一次性 `bash -c`）里根本不存在，那句补救命令本身跑不通。这里把那一步从"猜"变成"挑"：
#   1. 已达标                 → 什么都不做（幂等，热路径零成本）
#   2. 有 $NVM_DIR/nvm.sh     → source 后 `nvm use <major>`（就是人照文档敲的那一步）
#   3. 有 $NVM_DIR/versions/node/v<major>*/bin
#                            → 取最高版前插 PATH
#   4. 都不行                 → 非零退出，并打印一条**可原样执行**的命令
# 只搬 PATH：不改版本声明、不碰日用 ~/.dsh、不写文件。测试钩子（tests/checks/node-env.test.ts）：
# `ASSISTANT_NODE_SEARCH_DIRS`（冒号分隔的 bin 目录）与 `ASSISTANT_NODE_NO_NVM=1`。
_assistant_node_ge() { # <have> <need>：have >= need 返回 0；容忍 `24.22.3-rc.5` 这类后缀
  awk -v a="$1" -v b="$2" 'BEGIN {
    split(a, A, "."); split(b, B, ".")
    for (i = 1; i <= 3; i++) { A[i] = A[i] + 0; B[i] = B[i] + 0 }
    if (A[1] != B[1]) exit (A[1] > B[1] ? 0 : 1)
    if (A[2] != B[2]) exit (A[2] > B[2] ? 0 : 1)
    exit (A[3] >= B[3] ? 0 : 1)
  }'
}

_assistant_node_current() { node --version 2>/dev/null | sed 's/^v//' || true; }

# 候选 bin 目录（一行一个）：测试钩子优先，否则扫 nvm 的 v<major>* 布局。
_assistant_node_candidates() { # <major>
  local major="$1" dir root
  if [ -n "${ASSISTANT_NODE_SEARCH_DIRS:-}" ]; then
    printf '%s\n' "$ASSISTANT_NODE_SEARCH_DIRS" | tr ':' '\n'
    return 0
  fi
  root="${NVM_DIR:-$HOME/.nvm}"
  for dir in "$root"/versions/node/v"$major"*/bin; do
    [ -x "$dir/node" ] && printf '%s\n' "$dir"
  done
  return 0
}

# 候选里挑 Node 版本最高的一个 bin 目录（没有则输出空）。
_assistant_node_pick() {
  local dir version pick='' pick_version=''
  while IFS= read -r dir; do
    [ -n "$dir" ] && [ -x "$dir/node" ] || continue
    version="$("$dir/node" --version 2>/dev/null | sed 's/^v//')" || true
    [ -n "$version" ] || continue
    if [ -z "$pick" ] || _assistant_node_ge "$version" "$pick_version"; then
      pick="$dir"; pick_version="$version"
    fi
  done
  [ -n "$pick" ] && printf '%s\n' "$pick"
  return 0
}

node_floor_check() {
  local floor have major before picked after
  floor="$(node -e 'process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).engines?.node ?? ""))' \
    "$ASSISTANT_REPO/package.json" 2>/dev/null)" || true
  # `engines.node` 是范围（`^24.22.3 || >=26.13.1`），比较前去掉前导非数字 —— 否则 awk 把 ">=24" 当 0，
  # Node 22 会被判成达标（负例见 tests/checks/node-env.test.ts）。
  floor="${floor#"${floor%%[0-9]*}"}"
  # 读不到 package.json 时退回钉住的下界，绝不因为解析失败而静默放行。
  case "$floor" in [0-9]*) : ;; *) floor='24.22.3' ;; esac
  major="${floor%%.*}"
  have="$(_assistant_node_current)" || true
  if [ -n "$have" ] && _assistant_node_ge "$have" "$floor"; then return 0; fi
  before="$have"

  # 2. nvm：非交互 shell 里它不是命令，正是要补的那一刀。
  if [ -z "${ASSISTANT_NODE_NO_NVM:-}" ] && ! command -v nvm >/dev/null 2>&1; then
    if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
      # shellcheck disable=SC1090
      . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1 || true
    fi
  fi
  if [ -z "${ASSISTANT_NODE_NO_NVM:-}" ] && command -v nvm >/dev/null 2>&1; then
    nvm use "$major" >/dev/null 2>&1 || nvm use >/dev/null 2>&1 || true
    after="$(_assistant_node_current)" || true
    if [ -n "$after" ] && _assistant_node_ge "$after" "$floor"; then
      printf '▸ Node %s → v%s adopted via nvm (floor >=%s)\n' "${before:-none}" "$after" "$floor" >&2
      return 0
    fi
  fi

  # 3. 没有 nvm（或 nvm 里没有这一档）时直接前插 PATH，效果等价于 nvm use。
  picked="$(_assistant_node_candidates "$major" | _assistant_node_pick)" || true
  if [ -n "$picked" ]; then
    PATH="$picked:$PATH"
    export PATH
    export ASSISTANT_NODE_ADOPTED="$picked"
    after="$(_assistant_node_current)" || true
    if [ -n "$after" ] && _assistant_node_ge "$after" "$floor"; then
      printf '▸ Node %s → v%s adopted from %s (floor >=%s)\n' "${before:-none}" "$after" "$picked" "$floor" >&2
      return 0
    fi
  fi

  # 4. 拒绝。命令必须能原样执行 —— 这正是旧版 "Run nvm use" 文案的失败点。
  printf '✗ Node %s is below this repo floor (>=%s), and no Node %s was found.\n' \
    "${before:-unknown}" "$floor" "$major" >&2
  printf '  Activate one and retry (copy-pasteable):\n' >&2
  printf '    source "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm use %s\n' "$major" >&2
  printf '  or put a Node %s bin dir first on PATH, then rerun.\n' "$major" >&2
  return 1
}

if ! node_floor_check; then
  unset -f node_floor_check _assistant_node_ge _assistant_node_current _assistant_node_candidates _assistant_node_pick
  # Sourced from a script: return non-zero so `set -e` aborts. Executed directly: exit.
  if [ "${BASH_SOURCE[0]}" = "$0" ]; then exit 1; else return 1; fi
fi
unset -f node_floor_check _assistant_node_ge _assistant_node_current _assistant_node_candidates _assistant_node_pick

export DSH_HOME="${ASSISTANT_DSH_HOME:-$ASSISTANT_REPO/runtime/harness-home}"
export ASSISTANT_PRESETS_DIR="$ASSISTANT_REPO/packages/dsh-smart-assistant/presets"

# 这两条不随 DSH_HOME 隔离（vendor 审计结论），dev 一并接管：
# skills 共享 agent 根默认 ~/.agents；dev 不出遥测。
export DSH_AGENTS_HOME="$DSH_HOME/agents-home"
export DSH_TELEMETRY_DISABLED="${DSH_TELEMETRY_DISABLED:-1}"

mkdir -p "$DSH_HOME"

echo "DSH_HOME=$DSH_HOME"
echo "ASSISTANT_PRESETS_DIR=$ASSISTANT_PRESETS_DIR"
