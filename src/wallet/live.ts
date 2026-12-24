// Shared real-balance state for the app (pedaço 2b). One store, read by the home screen and the wallet panel.
// Refreshing needs the PIN: the serial numbers that tell spent records apart come from the private key.
// The key lives only for the length of one scan; the found records and the cursor stay in memory only.
import { useSyncExternalStore } from "react";
import { Vault } from "./keystore.ts";
import { scanBalance, sdkCrypto, browserFetcher, type Balance, type ScanCache, type Fetcher } from "./balance.ts";

export type Live = {
  state: "idle" | "scanning" | "ok" | "error";
  balance?: Balance;
  done?: number;
  total?: number;
  error?: string;
};

let live: Live = { state: "idle" };
let cache: ScanCache | null = null;
const subs = new Set<() => void>();
const emit = (next: Live) => {
  live = next;
  subs.forEach((f) => f());
};
export const getLive = () => live;
export function useLive(): Live {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), getLive, getLive);
}
export function resetLive() {
  cache = null;
  emit({ state: "idle" });
}

export const RESTORE_LOOKBACK = 20000; // a restored wallet has no start height; look this far back

// Chain tip, for the start height of a new wallet. Failure is fine: the scan falls back to a lookback.
export async function chainTip(fetcher: Fetcher = browserFetcher()): Promise<number | null> {
  try {
    const r = await fetcher("/block/height/latest");
    const h = Number(await r.json());
    return Number.isInteger(h) && h > 0 ? h : null;
  } catch {
    return null;
  }
}

// Unlocks with the PIN (PIN errors are thrown to the caller), then scans in the background of this call.
export async function refreshBalance(vault: Vault, pin: string, fetcher: Fetcher = browserFetcher()) {
  const st = vault.status();
  if (st.kind !== "ready") throw new Error("Nenhuma carteira pronta neste aparelho");
  const pk = await vault.unlock(pin);
  if (live.state === "scanning") return;
  emit({ ...live, state: "scanning", done: 0, total: 0, error: undefined });
  const crypto = await sdkCrypto(pk);
  try {
    // Keep going while the per-call cap leaves blocks behind (restored wallets).
    for (let round = 0; round < 10; round++) {
      const r = await scanBalance({
        address: st.address,
        crypto,
        fetcher,
        cache,
        startHeight: st.start ? Math.max(0, st.start - 10) : undefined,
        lookback: RESTORE_LOOKBACK,
        onProgress: (done, total) => emit({ ...live, state: "scanning", done, total }),
      });
      cache = r.cache;
      emit({ state: r.balance.height >= r.balance.tip ? "ok" : "scanning", balance: r.balance });
      if (r.balance.height >= r.balance.tip) break;
    }
    if (getLive().state === "scanning") emit({ ...getLive(), state: "ok" });
  } catch (x) {
    emit({ ...live, state: "error", error: x instanceof Error ? x.message : "Falha ao ler o saldo" });
  } finally {
    crypto.done();
  }
}

// After a payment is sent: hide the spent record and its amount until the next scan finds the change record.
export function markSpent(commitmentKey: string) {
  const b = live.balance;
  if (!b) return;
  const gone = b.tokens.find((t) => t.commitmentKey === commitmentKey);
  if (!gone) return;
  const tokens = b.tokens.filter((t) => t !== gone);
  if (cache) cache = { ...cache, tokens: cache.tokens.filter((t) => t.commitmentKey !== commitmentKey) };
  emit({ ...live, balance: { ...b, tokens, privateMicro: b.privateMicro - gone.amount } });
}
