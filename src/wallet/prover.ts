// Main-thread side of prover.worker.ts. Falls back to the main thread where Workers are missing (tests, old browsers).
import { sdkBuildEncrypted } from "./pay.ts";

type Args = Parameters<typeof sdkBuildEncrypted>[0];
let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<
  number,
  { ok: (c: string) => void; fail: (e: Error) => void }
>();

function get(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!worker) {
    worker = new Worker(new URL("./prover.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      e: MessageEvent<{ id: number; ciphertext?: string; error?: string }>,
    ) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.error !== undefined) w.fail(new Error(e.data.error));
      else w.ok(e.data.ciphertext!);
    };
    worker.onerror = (e) => {
      for (const w of waiting.values())
        w.fail(new Error(e.message || "Falha no worker de prova"));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

export function buildEncrypted(args: Args): Promise<string> {
  const w = get();
  if (!w) return sdkBuildEncrypted(args);
  const id = ++seq;
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    w.postMessage({ id, args });
  });
}

export function stopProver() {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.fail(Error("Locked"));
  waiting.clear();
}
