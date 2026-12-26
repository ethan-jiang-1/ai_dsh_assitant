#!/usr/bin/env node
/**
 * dev 工具的 DSH home 解析：一个地方回答「这个工具读/驱动哪个 home」。
 *
 * 硬规则的正文 owner 是 `tools/dev/dsh.ts`（启动器只读继承值是为了覆盖并警告），这里只写
 * 工具侧口径：dev 工具**永不继承** `DSH_HOME`（`pnpm verify` 逐文件守这条），唯一出口是
 * `ASSISTANT_DSH_HOME`；两个都没给就落仓内 dev home——日用的 `~/.dsh` 在任何情况下都不碰。
 *
 * 优先级与各处原实现一致：本工具自己的 `--home` 类旗标 > `ASSISTANT_DSH_HOME` >
 * `<repo>/runtime/harness-home`。空串按"没给"处理（`eval/run.ts` 原本就是这么判的，
 * 空 home 从来不是意图）。
 */
import { join, resolve } from 'node:path'
import { repoRoot } from './tmp.ts'

/**
 * 解析本次运行使用的 DSH home。
 */
export function devHome(explicit?: string): string {
  if (explicit !== undefined && explicit !== '') return resolve(explicit)
  const fromEnv = process.env.ASSISTANT_DSH_HOME
  if (fromEnv !== undefined && fromEnv !== '') return resolve(fromEnv)
  return resolve(join(repoRoot, 'runtime', 'harness-home'))
}

/**
 * 把一个已经建好的隔离 home 设为当前进程的 DSH_HOME，并返回恢复函数。
 *
 * 这是维护/测试工具里**唯一**允许直接写 `process.env.DSH_HOME` 的边界：caller 必须已经
 * 算出隔离路径（`runtime/tmp/` / 一个 trial 的 `trialHome`）。`tools/dev/dsh.ts` 的显式覆盖
 * 与警告仍然独立存在；本 helper 不读 ambient 值来当默认路径，只负责保存/恢复做作用域。
 */
export function swapDshHomeEnv(home: string): () => void {
  const previous = {
    DSH_HOME: process.env.DSH_HOME,
    DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
  }
  process.env.DSH_HOME = home
  process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
  return () => {
    if (previous.DSH_HOME === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous.DSH_HOME
    if (previous.DSH_AGENTS_HOME === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = previous.DSH_AGENTS_HOME
  }
}
