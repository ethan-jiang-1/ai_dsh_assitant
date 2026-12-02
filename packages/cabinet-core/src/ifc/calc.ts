/**
 * Zero-network deterministic local arithmetic & tabular calculation sandbox (`cabinet_calc`)
 * for `cabinet-sealed` advisors (P0-1).
 *
 * Hard containment (BUG-137). User code runs in a **fresh `node:vm` realm per call** that holds
 * no reference to any host-realm object:
 *
 * 1. The read helpers (`readText` / `readCsv`) are defined *inside* the realm and reach the host
 *    only through a closure over a private bridge. The bridge accepts and returns strings only
 *    (a JSON envelope), so no host function, constructor, prototype, or error object ever
 *    crosses into the realm. Injected helpers are frozen.
 * 2. The realm's own intrinsics are hardened before user code runs: every reachable `constructor`
 *    is removed, intrinsic prototypes/constructors and the `__proto__` accessor are neutralized,
 *    and every global binding is made non-writable/non-configurable. Only the realm's own
 *    intrinsic objects therefore exist behind any user-visible value.
 * 3. `codeGeneration` stays `{ strings: false, wasm: false }`, so `eval`, `Function`, generator /
 *    async constructors and `Reflect.construct(Function, …)` are all blocked at the engine level;
 *    strict mode removes `this` and `arguments.callee`.
 * 4. Dynamic `import()` is refused *before* compilation. It is the one JS construct whose
 *    rejection reason is a host-realm `TypeError` (handing user code a host `constructor` chain),
 *    and `node:vm` cannot intercept it without `--experimental-vm-modules`. The `import` keyword
 *    cannot be escaped or spelled through an identifier, so the raw-token refusal below is sound.
 *
 * @module cabinet-core/ifc/calc
 */
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import vm from 'node:vm'
import { isInsideDir, resolveCanonicalSync } from './paths.ts'

export interface OfflineCalcResult {
  readonly ok: boolean
  readonly result?: unknown
  readonly error?: string
  readonly filesRead: readonly string[]
}

const MAX_READ_BYTES = 2 * 1024 * 1024
const MAX_RESULT_BYTES = 4 * 1024 * 1024
const MAX_ERROR_CHARS = 500

/**
 * Refuse dynamic `import(...)` in the calculation body (BUG-137). `node:vm` evaluates the
 * rejection of an un-intercepted dynamic import in the *host* realm, so a caught rejection would
 * hand user code `hostTypeError.constructor.constructor` — a full escape. Keywords cannot contain
 * unicode escapes and `import` cannot be an identifier, so any live dynamic import expression
 * contains this token sequence (comments may sit between the keyword and the parenthesis).
 * Over-matching text inside a string/comment is acceptable for a calculator: it fails safe.
 */
const DYNAMIC_IMPORT_PATTERN = /\bimport\b(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\n|$))*\(/

/**
 * Bootstrap evaluated inside the fresh realm. It builds the helper bridge and the runner,
 * then severs every prototype/constructor path that could otherwise be walked back to the host.
 * It receives exactly one host value: the string-in/string-out bridge (kept in a closure and
 * never exposed). It returns the realm's never-settling promise (used to neutralize dynamic
 * import when Node runs with `--experimental-vm-modules`) and the runner installer.
 */
const CALC_BOOTSTRAP = `(function install(hostBridge) {
  'use strict';
  var ErrorCtor = Error;
  var ObjectCtor = Object;
  var freeze = Object.freeze;
  var define = Object.defineProperty;
  var getProto = Object.getPrototypeOf;
  var ownNames = Object.getOwnPropertyNames;
  var ownDescriptor = Object.getOwnPropertyDescriptor;
  var stringify = JSON.stringify;
  var parse = JSON.parse;
  var StringCtor = String;

  var makeReadHelper = (kind) => (arg) => {
    if (typeof arg !== 'string') {
      throw new ErrorCtor(kind + ' requires a single string path argument');
    }
    var envelope = parse(hostBridge(kind, arg));
    if (envelope === null || envelope.ok !== true) {
      throw new ErrorCtor(typeof envelope.error === 'string' ? envelope.error : kind + ' failed');
    }
    return envelope.value;
  };
  var round = (n, digits) => {
    var places = digits === undefined ? 2 : digits;
    var factor = Math.pow(10, places);
    return Math.round((n + Number.EPSILON) * factor) / factor;
  };
  var sum = (values) => {
    var total = 0;
    for (var i = 0; i < values.length; i += 1) total += values[i];
    return total;
  };
  var mean = (values) => {
    return values.length === 0 ? 0 : sum(values) / values.length;
  };

  var helpers = {
    readText: freeze(makeReadHelper('readText')),
    readCsv: freeze(makeReadHelper('readCsv')),
    round: freeze(round),
    sum: freeze(sum),
    mean: freeze(mean),
  };
  var helperNames = ObjectCtor.keys(helpers);
  for (var h = 0; h < helperNames.length; h += 1) {
    define(globalThis, helperNames[h], {
      value: helpers[helperNames[h]],
      writable: false,
      enumerable: true,
      configurable: false,
    });
  }

  var installRunner = (userFunction) => {
    var run = () => {
      try {
        var value = userFunction();
        return stringify({ ok: true, result: value === undefined ? null : value });
      } catch (error) {
        var message;
        try {
          message = error !== null && error !== undefined && typeof error.message === 'string'
            ? error.message
            : StringCtor(error);
        } catch (nested) {
          message = 'calculation failed with an unprintable error';
        }
        return stringify({ ok: false, error: StringCtor(message).slice(0, ${MAX_ERROR_CHARS}) });
      }
    };
    define(globalThis, '__runCalc', { value: freeze(run), writable: false, enumerable: false, configurable: false });
  };

  // Sever every prototype path back to a constructor, then freeze the realm's intrinsics.
  try { delete ObjectCtor.prototype.__proto__; } catch (e) {}
  try { delete ObjectCtor.prototype.__defineGetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__defineSetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__lookupGetter__; } catch (e) {}
  try { delete ObjectCtor.prototype.__lookupSetter__; } catch (e) {}
  var prototypes = [
    getProto(globalThis), ObjectCtor.prototype, Function.prototype, Array.prototype,
    String.prototype, Number.prototype, Boolean.prototype, Date.prototype, RegExp.prototype,
    Error.prototype, EvalError.prototype, RangeError.prototype, ReferenceError.prototype,
    SyntaxError.prototype, TypeError.prototype, URIError.prototype, AggregateError.prototype,
    Map.prototype, Set.prototype, WeakMap.prototype, WeakSet.prototype, Promise.prototype,
    Symbol.prototype, BigInt.prototype,
    getProto(function* () {}), getProto(async function () {}), getProto(async function* () {}),
  ];
  for (var p = 0; p < prototypes.length; p += 1) {
    try { delete prototypes[p].constructor; } catch (e) {}
    try { freeze(prototypes[p]); } catch (e) {}
  }
  var intrinsics = [
    ObjectCtor, Function, Array, String, Number, Boolean, Date, RegExp, Error, EvalError,
    RangeError, ReferenceError, SyntaxError, TypeError, URIError, AggregateError, Map, Set,
    WeakMap, WeakSet, Promise, Symbol, Math, JSON, Reflect, BigInt, ArrayBuffer, DataView,
    Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array,
    Float32Array, Float64Array, BigInt64Array, BigUint64Array,
  ];
  for (var k = 0; k < intrinsics.length; k += 1) {
    try { freeze(intrinsics[k]); } catch (e) {}
    try {
      var intrinsicPrototype = intrinsics[k].prototype;
      if (intrinsicPrototype) {
        try { delete intrinsicPrototype.constructor; } catch (e) {}
        freeze(intrinsicPrototype);
      }
    } catch (e) {}
  }
  // vm contexts cannot be made non-extensible, so pin every existing global binding instead.
  var globalNames = ownNames(globalThis);
  for (var g = 0; g < globalNames.length; g += 1) {
    var descriptor;
    try { descriptor = ownDescriptor(globalThis, globalNames[g]); } catch (e) { continue; }
    if (descriptor === undefined || descriptor.configurable !== true || !('value' in descriptor)) continue;
    try {
      define(globalThis, globalNames[g], {
        value: descriptor.value,
        writable: false,
        enumerable: descriptor.enumerable,
        configurable: false,
      });
    } catch (e) {}
  }

  return freeze({
    never: new Promise(function () {}),
    installRunner: freeze(installRunner),
  });
})`

function parseCsvSimple(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0)
  if (lines.length < 2) return []
  const splitRow = (row: string): string[] => {
    const cells: string[] = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i]
      if (ch === '"') {
        if (quoted && row[i + 1] === '"') { cur += '"'; i += 1 }
        else quoted = !quoted
      } else if (ch === ',' && !quoted) {
        cells.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    cells.push(cur.trim())
    return cells
  }
  const headers = splitRow(lines[0]!)
  return lines.slice(1).map((line) => {
    const vals = splitRow(line)
    const obj: Record<string, string> = {}
    for (let i = 0; i < headers.length; i += 1) {
      obj[headers[i]!] = vals[i] ?? ''
    }
    return obj
  })
}

/** JSON envelope used on BOTH sides of the bridge — primitives only, never objects. */
function envelope(payload: Record<string, unknown>): string {
  return JSON.stringify(payload) ?? '{"ok":false,"error":"calculation bridge failed"}'
}

/**
 * Extract a printable message from a failure without ever stringifying an unknown object.
 * Node's script-timeout error is created inside the sandbox realm, so a host `instanceof Error`
 * check would drop it; only the `message` data property is read (never a user-facing coercion).
 */
function describeError(error: unknown): string {
  if (typeof error === 'string') return error.slice(0, MAX_ERROR_CHARS)
  if (error !== null && typeof error === 'object') {
    try {
      const message = (error as { message?: unknown }).message
      if (typeof message === 'string') return message.slice(0, MAX_ERROR_CHARS)
    } catch {
      // A throwing message getter is not printable; fall through to the generic message.
    }
  }
  return 'calculation failed'
}

interface CalcRealm {
  readonly never: Promise<never>
  readonly installRunner: (userFunction: (...args: never[]) => unknown) => void
}

/**
 * Run deterministic JS arithmetic inside a freshly created, hardened, zero-network `node:vm`
 * realm. All file reads are fenced via `resolveCanonicalSync` against `allowedReadRoots` and
 * reject credential paths. The public signature is unchanged (BUG-137).
 */
export function runOfflineCalc(
  code: string,
  allowedReadRoots: readonly string[],
  cwd: string,
  options: { readonly timeoutMs?: number; readonly dshHome?: string; readonly userHome?: string } = {},
): OfflineCalcResult {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2_000, 100), 10_000)
  const filesRead: string[] = []

  if (typeof code !== 'string') {
    return { ok: false, error: 'calculation code must be a string', filesRead }
  }
  if (DYNAMIC_IMPORT_PATTERN.test(code)) {
    return {
      ok: false,
      error: 'dynamic import() is not available inside cabinet_calc: the offline calculator refuses module loading',
      filesRead,
    }
  }

  const canonicalRoots = allowedReadRoots.map(r => resolveCanonicalSync(r, cwd))
  const dshHomeCanonical = options.dshHome ? resolveCanonicalSync(options.dshHome, cwd) : undefined
  const userHomeCanonical = options.userHome ? resolveCanonicalSync(options.userHome, cwd) : undefined

  const readText = (relPath: string): string => {
    if (typeof relPath !== 'string' || relPath.trim() === '') {
      throw new Error('readText requires a non-empty file path')
    }
    const canonical = resolveCanonicalSync(relPath, cwd)
    if (dshHomeCanonical && isInsideDir(canonical, dshHomeCanonical) && basename(canonical).startsWith('.credentials')) {
      throw new Error(`access denied to credential file: ${relPath}`)
    }
    if (userHomeCanonical) {
      for (const secret of ['.ssh', '.aws', '.gnupg', '.netrc', '.npmrc']) {
        if (isInsideDir(canonical, join(userHomeCanonical, secret))) {
          throw new Error(`access denied to credential path: ${relPath}`)
        }
      }
    }
    if (!canonicalRoots.some(root => isInsideDir(canonical, root))) {
      throw new Error(`path outside authorized calculation roots: ${relPath}`)
    }
    const content = readFileSync(canonical, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > MAX_READ_BYTES) {
      throw new Error(`file exceeds ${MAX_READ_BYTES} byte calculation read limit: ${relPath}`)
    }
    filesRead.push(canonical)
    return content
  }

  const readCsv = (relPath: string): Record<string, string>[] => parseCsvSimple(readText(relPath))

  // The only host value that ever enters the realm: a function taking/returning plain strings.
  // It must never throw (a host error would hand user code a host-realm prototype chain) and must
  // never return an object.
  const hostBridge = (kind: unknown, arg: unknown): string => {
    try {
      if (typeof kind !== 'string' || typeof arg !== 'string') {
        return envelope({ ok: false, error: 'invalid calculation bridge request' })
      }
      if (kind === 'readText') return envelope({ ok: true, value: readText(arg) })
      if (kind === 'readCsv') return envelope({ ok: true, value: readCsv(arg) })
      return envelope({ ok: false, error: `unknown calculation helper: ${kind}` })
    } catch (error) {
      return envelope({ ok: false, error: describeError(error) })
    }
  }

  try {
    const context = vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
      microtaskMode: 'afterEvaluate',
    })
    const installer = new vm.Script(CALC_BOOTSTRAP, { filename: 'cabinet-calc.bootstrap.js' })
      .runInContext(context, { timeout: timeoutMs })
    const realm = installer(hostBridge) as CalcRealm

    const userFunction = vm.compileFunction(`"use strict";\n${code}`, [], {
      parsingContext: context,
      filename: 'cabinet-calc.vm.js',
      importModuleDynamically: () => realm.never,
    })
    realm.installRunner(userFunction as (...args: never[]) => unknown)

    const raw: unknown = new vm.Script('"use strict"; __runCalc()', { filename: 'cabinet-calc.runner.js' })
      .runInContext(context, { timeout: timeoutMs })
    if (typeof raw !== 'string') {
      return { ok: false, error: 'calculation produced no readable result', filesRead }
    }
    if (Buffer.byteLength(raw, 'utf8') > MAX_RESULT_BYTES) {
      return { ok: false, error: 'calculation result exceeds the serialized result limit', filesRead }
    }
    const decoded = JSON.parse(raw) as { ok?: unknown; result?: unknown; error?: unknown }
    if (decoded.ok !== true) {
      return {
        ok: false,
        error: typeof decoded.error === 'string' ? decoded.error : 'calculation failed',
        filesRead,
      }
    }
    return { ok: true, result: decoded.result === undefined ? null : decoded.result, filesRead }
  } catch (error) {
    return { ok: false, error: describeError(error), filesRead }
  }
}
