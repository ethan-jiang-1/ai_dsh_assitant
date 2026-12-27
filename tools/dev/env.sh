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
_assistant_node_satisfies() { # <have> <range> [nodeBin]：按 package.json 的完整 SemVer range（含 || / ^ / ~ / >=，拒预发布与空分支）校验
  local node_bin="${3:-node}"
  "$node_bin" -e '
    const haveRaw = String(process.argv[1] || "").trim().replace(/^v/, "");
    const rangeRaw = String(process.argv[2] || "").trim();
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(haveRaw);
    if (!m || !rangeRaw) process.exit(1);
    const have = [Number(m[1]), Number(m[2]), Number(m[3])];
    const cmp = (a, b) => a[0] !== b[0] ? a[0] - b[0] : (a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2]);
    const matchTok = (tok) => {
      const t = tok.trim();
      const cm = /^(\^|~|>=|<=|>|<|=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(t);
      if (!cm) return false;
      const op = cm[1] || "=";
      const v = [Number(cm[2]), Number(cm[3] || 0), Number(cm[4] || 0)];
      if (op === ">=") return cmp(have, v) >= 0;
      if (op === ">") return cmp(have, v) > 0;
      if (op === "<=") return cmp(have, v) <= 0;
      if (op === "<") return cmp(have, v) < 0;
      if (op === "=") return cmp(have, v) === 0;
      if (op === "~") return have[0] === v[0] && have[1] === v[1] && cmp(have, v) >= 0;
      if (op === "^") {
        if (cmp(have, v) < 0) return false;
        if (v[0] > 0) return have[0] === v[0];
        if (v[1] > 0) return have[0] === 0 && have[1] === v[1];
        return cmp(have, v) === 0;
      }
      return false;
    };
    const branches = rangeRaw.split("||").map(b => b.trim());
    if (branches.some(b => b === "")) process.exit(1);
    const ok = branches.some(branch => branch.split(/\s+/).every(matchTok));
    process.exit(ok ? 0 : 1);
  ' "$1" "$2" 2>/dev/null
}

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

# 候选 bin 目录（一行一个）：测试钩子优先，否则扫 nvm 的 v<major>* 布局（纯 shell 提取全部主版本，不依赖 PATH 上有 node）。
_assistant_node_candidates() { # <range>
  local range="$1" dir root majors m
  if [ -n "${ASSISTANT_NODE_SEARCH_DIRS:-}" ]; then
    printf '%s\n' "$ASSISTANT_NODE_SEARCH_DIRS" | tr ':' '\n'
    return 0
  fi
  root="${NVM_DIR:-$HOME/.nvm}"
  majors="$(printf '%s\n' "$range" | grep -oE '[0-9]+\.' | tr -d '.' | sort -u | tr '\n' ' ')" || true
  for m in ${majors:-24}; do
    for dir in "$root"/versions/node/v"$m"*/bin; do
      [ -x "$dir/node" ] && printf '%s\n' "$dir"
    done
  done
  return 0
}

# 候选里挑满足 range 且版本最高的一个 bin 目录（使用候选自身 node 执行校验，不依赖 PATH 上有 node）。
_assistant_node_pick() { # <range>
  local range="$1" dir version pick='' pick_version=''
  while IFS= read -r dir; do
    [ -n "$dir" ] && [ -x "$dir/node" ] || continue
    version="$("$dir/node" --version 2>/dev/null | sed 's/^v//')" || true
    [ -n "$version" ] || continue
    if _assistant_node_satisfies "$version" "$range" "$dir/node"; then
      if [ -z "$pick" ] || _assistant_node_ge "$version" "$pick_version"; then
        pick="$dir"; pick_version="$version"
      fi
    fi
  done
  [ -n "$pick" ] && printf '%s\n' "$pick"
  return 0
}

node_floor_check() {
  local range major have before picked after
  if command -v node >/dev/null 2>&1; then
    range="$(node -e 'process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).engines?.node ?? ""))' \
      "$ASSISTANT_REPO/package.json" 2>/dev/null)" || true
  else
    range="$(sed -n 's/.*"node"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ASSISTANT_REPO/package.json" 2>/dev/null | head -n 1)" || true
  fi
  # 读不到 package.json 时退回钉住的完整 range，绝不因为解析失败而静默放行。
  if [ -z "$range" ]; then range='^24.22.3 || >=26.13.1'; fi
  major="$(printf '%s\n' "$range" | grep -oE '[0-9]+' | head -n 1)" || true
  if [ -z "$major" ]; then major='24'; fi
  have="$(_assistant_node_current)" || true
  if [ -n "$have" ] && _assistant_node_satisfies "$have" "$range"; then return 0; fi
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
    if [ -n "$after" ] && _assistant_node_satisfies "$after" "$range"; then
      printf '▸ Node %s → v%s adopted via nvm (engines.node %s)\n' "${before:-none}" "$after" "$range" >&2
      return 0
    fi
  fi

  # 3. 没有 nvm（或 nvm 里没有这一档）时直接前插 PATH，效果等价于 nvm use。
  picked="$(_assistant_node_candidates "$range" | _assistant_node_pick "$range")" || true
  if [ -n "$picked" ]; then
    PATH="$picked:$PATH"
    export PATH
    export ASSISTANT_NODE_ADOPTED="$picked"
    after="$(_assistant_node_current)" || true
    if [ -n "$after" ] && _assistant_node_satisfies "$after" "$range"; then
      printf '▸ Node %s → v%s adopted from %s (engines.node %s)\n' "${before:-none}" "$after" "$picked" "$range" >&2
      return 0
    fi
  fi

  # 4. 拒绝。命令必须能原样执行 —— 这正是旧版 "Run nvm use" 文案的失败点。
  printf '✗ Node %s is below this repo floor (engines.node %s), and no matching Node was found.\n' \
    "${before:-unknown}" "$range" >&2
  printf '  Activate one and retry (copy-pasteable):\n' >&2
  printf '    source "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm use %s\n' "$major" >&2
  printf '  or put a matching Node bin dir first on PATH, then rerun.\n' >&2
  return 1
}

if ! node_floor_check; then
  unset -f node_floor_check _assistant_node_satisfies _assistant_node_ge _assistant_node_current _assistant_node_candidates _assistant_node_pick
  # Sourced from a script: return non-zero so `set -e` aborts. Executed directly: exit.
  if [ "${BASH_SOURCE[0]}" = "$0" ]; then exit 1; else return 1; fi
fi
unset -f node_floor_check _assistant_node_satisfies _assistant_node_ge _assistant_node_current _assistant_node_candidates _assistant_node_pick

export DSH_HOME="${ASSISTANT_DSH_HOME:-$ASSISTANT_REPO/runtime/harness-home}"
export ASSISTANT_PRESETS_DIR="$ASSISTANT_REPO/packages/dsh-smart-assistant/presets"

# 这两条不随 DSH_HOME 隔离（vendor 审计结论），dev 一并接管：
# skills 共享 agent 根默认 ~/.agents；dev 不出遥测。
export DSH_AGENTS_HOME="$DSH_HOME/agents-home"
export DSH_TELEMETRY_DISABLED="${DSH_TELEMETRY_DISABLED:-1}"

# 项目级 Node 模块编译缓存（Node 22.1+；仅在未显式定义时补默认，绝不覆盖 CI 的 runner.temp
# 或调用者显式置空停用；不预建目录，写失败由 Node 静默降级以兼容只读沙箱）。
if [ -z "${NODE_COMPILE_CACHE+x}" ]; then
  if [ -n "${XDG_CACHE_HOME:-}" ]; then
    export NODE_COMPILE_CACHE="$XDG_CACHE_HOME/node-compile-cache"
  elif [ -n "${HOME:-}" ]; then
    export NODE_COMPILE_CACHE="$HOME/.cache/node-compile-cache"
  fi
fi

mkdir -p "$DSH_HOME"

echo "DSH_HOME=$DSH_HOME"
echo "ASSISTANT_PRESETS_DIR=$ASSISTANT_PRESETS_DIR"
