import url from "yutu-aleo-core?url";
const size = 1048576;
let loading: Promise<WebAssembly.Module> | undefined;
let progress = 0;
const notify = (value: number) => {
  progress = value;
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("wallet-load"));
};
export const loadedPercent = () => progress;
export class ModuleIssue extends Error {}
async function read(
  path: string,
  expected: number,
  compressed: boolean,
  attempt = 0,
): Promise<Uint8Array<ArrayBuffer>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), compressed ? 12000 : 45000);
  try {
    const r = await fetch(path, {
      signal: stop.signal,
      credentials: "omit",
      cache: attempt ? "reload" : "default",
      redirect: "error",
    });
    if (!r.ok) throw new ModuleIssue("HTTP-" + r.status);
    if (r.headers.get("content-type")?.includes("text/html"))
      throw new ModuleIssue("HTML");
    let buffer = await r.arrayBuffer();
    if (compressed && new Uint8Array(buffer)[0] === 31) {
      buffer = await new Response(
        new Blob([buffer])
          .stream()
          .pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
    }
    if (buffer.byteLength !== expected) throw new ModuleIssue("SIZE");
    return new Uint8Array(buffer);
  } catch (e) {
    const err =
      e instanceof ModuleIssue
        ? e
        : new ModuleIssue(stop.signal.aborted ? "TIME" : "FETCH");
    if (
      compressed &&
      !attempt &&
      ["TIME", "SIZE", "FETCH", "HTTP-502", "HTTP-503", "HTTP-504"].includes(
        err.message,
      )
    )
      return read(path, expected, true, 1);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function parts() {
  const result = new Uint8Array(__ALEO_BYTES__);
  let next = 0,
    done = 0,
    failed = false;
  async function run() {
    while (!failed && next * size < result.length) {
      const i = next++,
        start = i * size;
      try {
        const bytes = await read(
          url.slice(0, -5) + "-" + i + ".bin",
          Math.min(size, result.length - start),
          true,
        );
        if (failed) return;
        result.set(bytes, start);
        done += bytes.length;
        notify(Math.floor((94 * done) / result.length));
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  }
  await Promise.all([run(), run(), run()]);
  return result;
}
async function verified(data: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  if (
    Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") !==
    __ALEO_DIGEST__
  )
    throw new ModuleIssue("INTEGRITY");
  return data;
}
async function prepare() {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle)
    throw new ModuleIssue("HTTPS");
  if (typeof WebAssembly === "undefined") throw new ModuleIssue("WASM");
  try {
    new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
  } catch {
    throw new ModuleIssue("MEMORY");
  }
  try {
    await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  } catch {
    throw new ModuleIssue("CSP");
  }
  notify(1);
  let bytes;
  try {
    if (typeof DecompressionStream === "undefined")
      throw new ModuleIssue("GZIP");
    bytes = await verified(await parts());
  } catch (e) {
    if (
      e instanceof ModuleIssue &&
      ["HTTP-401", "HTTP-403", "HTTP-429", "INTEGRITY"].includes(e.message)
    )
      throw e;
    notify(1);
    bytes = await verified(await read(url, __ALEO_BYTES__, false));
  }
  notify(96);
  try {
    const module = await WebAssembly.compile(bytes);
    notify(100);
    return module;
  } catch {
    throw new ModuleIssue("COMPILE");
  }
}
export function loadCore() {
  if (!loading)
    loading = prepare().catch((e) => {
      loading = undefined;
      notify(0);
      throw e;
    });
  return loading;
}
