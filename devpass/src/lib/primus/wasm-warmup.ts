/**
 * Warm-up for the Primus core SDK's WASM runtime.
 *
 * Root causes of "WASM module initialization timeout." (read from
 * @primuslabs/zktls-core-sdk dist/primus_zk.js, `tryLoadWasm`):
 *   1. The SDK waits for the Emscripten runtime with a HARD-CODED 5 s timeout. A
 *      cold serverless instance (slow CPU, 5 MB module to compile) can need longer.
 *   2. It assigns `Module.onRuntimeInitialized` AFTER requiring the module. The
 *      module is a cached singleton, so on a WARM instance the runtime is already
 *      initialised, the callback never fires again, and every second `init()` in
 *      the same process times out after 5 s.
 *
 * Fix without touching node_modules: load the module ourselves, wait for the
 * runtime with our own, longer deadline, then replace `onRuntimeInitialized` with
 * an accessor that fires immediately. The SDK's own `init()` then succeeds at once.
 * This only changes WHEN the SDK is told the runtime is ready; the attestation
 * algorithm itself is untouched.
 */

export interface EmscriptenModule {
  calledRun?: boolean;
  onRuntimeInitialized?: () => void;
}

export interface WarmTimings {
  /** true when the runtime was already initialised in this process (warm instance). */
  alreadyWarm: boolean;
  loadModuleMs: number;
  wasmReadyMs: number;
}

export class WarmupError extends Error {
  readonly phase = "wasm_ready";
  constructor(message: string) {
    super(message);
    this.name = "WarmupError";
  }
}

interface WarmState {
  ready: boolean;
  promise: Promise<WarmTimings> | null;
}

const KEY = "__devpass_wasm_warm__";
const state = (): WarmState => {
  const g = globalThis as unknown as Record<string, WarmState | undefined>;
  return (g[KEY] ??= { ready: false, promise: null });
};

export type ModuleLoader = () => Promise<EmscriptenModule>;

/** Literal specifier so the build traces the file into the serverless bundle. */
const defaultLoader: ModuleLoader = async () => {
  const ns = (await import("@primuslabs/zktls-core-sdk/dist/algorithm/client_plugin.js")) as unknown as { default?: EmscriptenModule } & EmscriptenModule;
  return ns.default ?? ns;
};

function installImmediateCallback(mod: EmscriptenModule): void {
  Object.defineProperty(mod, "onRuntimeInitialized", {
    configurable: true,
    enumerable: true,
    get: () => undefined,
    set: (fn: unknown) => {
      if (typeof fn === "function") queueMicrotask(() => (fn as () => void)());
    },
  });
}

async function warm(loader: ModuleLoader): Promise<WarmTimings> {
  const t0 = Date.now();
  const mod = await loader();
  const loadModuleMs = Date.now() - t0;
  if (mod.calledRun) {
    installImmediateCallback(mod);
    return { alreadyWarm: true, loadModuleMs, wasmReadyMs: 0 };
  }
  const t1 = Date.now();
  await new Promise<void>((resolve) => {
    mod.onRuntimeInitialized = () => resolve();
  });
  installImmediateCallback(mod);
  return { alreadyWarm: false, loadModuleMs, wasmReadyMs: Date.now() - t1 };
}

/**
 * Resolves when the WASM runtime is initialised, waiting at most `timeoutMs`.
 * On timeout the initialisation keeps running in the background so the next
 * request on this instance benefits from the progress already made.
 */
export async function warmWasm(timeoutMs: number, loader: ModuleLoader = defaultLoader): Promise<WarmTimings> {
  const s = state();
  if (s.ready && loader === defaultLoader) return { alreadyWarm: true, loadModuleMs: 0, wasmReadyMs: 0 };
  const started = Date.now();
  const work = (loader === defaultLoader ? (s.promise ??= warm(loader).then((t) => ((s.ready = true), t), (e: unknown) => ((s.promise = null), Promise.reject(e)))) : warm(loader));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WarmupError(`The Primus WASM runtime did not become ready within ${Math.round((Date.now() - started) / 100) / 10} s.`)), Math.max(1000, timeoutMs));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function isWasmWarm(): boolean {
  return state().ready;
}

/** Test helper. */
export function resetWarmState(): void {
  const g = globalThis as unknown as Record<string, WarmState | undefined>;
  delete g[KEY];
}
