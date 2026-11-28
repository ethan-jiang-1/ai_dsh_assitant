/**
 * The small helpers every browser probe re-declared: CLI argument parsing and sleep.
 *
 * Shared CLI helpers across browser probes: argument parsing and sleep.
 * The functions take `args` explicitly instead of closing over it so each probe
 * owns how it slices argv.
 *
 * Style: checks/README.md — pure ESM, Node built-ins only.
 */

/**
 * Read a `--name value` option from an argv slice.
 * @param {string[]} args - the probe's argv (typically process.argv.slice(2)).
 * @param {string} name - option name without the leading dashes.
 * @param {string} [fallback] - value returned when the option is absent or has no value.
 * @returns {string | undefined} the option's value, or the fallback when there is none.
 */
export const option = (args, name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && at + 1 < args.length ? args[at + 1] : fallback
}

/**
 * Read a boolean flag from an argv slice.
 * @param {string[]} args - the probe's argv.
 * @param {string} name - flag name without the leading dashes.
 * @returns {boolean} whether the flag is present.
 */
export const flag = (args, name) => args.includes(`--${name}`)

/** @param {number} ms @returns {Promise<void>} resolves after `ms` milliseconds. */
export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
