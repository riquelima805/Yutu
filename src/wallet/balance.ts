// Real USDCx balance for the in-app wallet (ADR 011, pedaço 2).
// Private balance = sum of unspent `Token` records of test_usdcx_stablecoin.aleo owned by the account.
// Public balance  = `balances[address]` mapping of the same program (USDCx can also sit in public).
// Network fee money = public `credits.aleo/account[address]` (microcredits), shown so the user sees
// whether they can pay the Aleo fee (pending question in docs/open-questions.md).
//
// Discovery: walks blocks from the explorer API (`/blocks?start&end`, 50 per call, as the SDK's own
// findRecords does), keeps the outputs the view key owns, and checks each one is unspent by looking its
// serial number up in `/find/transitionID/{sn}` (404 = unspent). The serial number needs the private key,
// so a scan requires an unlocked session. Free scan keys in the caller after use.
// The scan cursor and the found records are kept in memory only (ScanCache), never in localStorage.
// Testnet only. Network I/O and the SDK are injected, so the logic is tested offline.

export const TOKEN_PROGRAM = "test_usdcx_stablecoin.aleo";
export const TOKEN_RECORD = "Token";
export const API_DEFAULT = "https://api.explorer.provable.com/v2/testnet";
export const BLOCK_CHUNK = 50;

export type Fetcher = (
  path: string,
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export type OwnedToken = {
  commitmentKey: string; // the record ciphertext string, unique per output
  amount: bigint; // micro USDCx
  serial: string; // serial number, used to know if it was spent
  tx: string;
  height: number;
  plaintext: string; // record text, needed by pedaço 3 to spend it; memory only
};

// What the SDK must provide; wasm objects are freed inside.
export type Crypto = {
  // null when the ciphertext is not owned by this account or is not a Token.
  open(
    ciphertext: string,
  ): { amount: bigint; serial: string; plaintext: string } | null;
};

export type ScanCache = { address: string; next: number; tokens: OwnedToken[] };

export type Balance = {
  privateMicro: bigint;
  publicMicro: bigint;
  creditsMicro: bigint; // Aleo credits (public) for fees
  tokens: OwnedToken[]; // unspent, newest first
  height: number; // last block scanned
  tip: number; // chain height at scan time; height < tip means there is more to scan
  at: number;
};

type BlockJSON = {
  header?: { metadata?: { height?: number } };
  transactions?: Array<{
    status?: string;
    type?: string;
    transaction?: {
      id?: string;
      execution?: {
        transitions?: Array<{
          program?: string;
          outputs?: Array<{ type?: string; value?: string }>;
        }>;
      };
    };
  }>;
};

// Pure: the Token outputs of `blocks` this account owns.
export function ownedInBlocks(
  blocks: BlockJSON[],
  crypto: Crypto,
  program = TOKEN_PROGRAM,
): OwnedToken[] {
  const out: OwnedToken[] = [];
  for (const b of blocks) {
    const height = Number(b.header?.metadata?.height ?? 0);
    for (const t of b.transactions ?? []) {
      if (t.status && t.status !== "accepted") continue;
      for (const tr of t.transaction?.execution?.transitions ?? []) {
        if (tr.program !== program) continue;
        for (const o of tr.outputs ?? []) {
          if (o.type !== "record" || !o.value) continue;
          let r: ReturnType<Crypto["open"]> = null;
          try {
            r = crypto.open(o.value);
          } catch {
            r = null;
          }
          if (r)
            out.push({
              commitmentKey: o.value,
              tx: t.transaction?.id ?? "",
              height,
              ...r,
            });
        }
      }
    }
  }
  return out;
}

// Parses `123u128` / `123u64` / `"123u128"` / `null` from a mapping read.
export function parseU(v: unknown): bigint {
  if (v === null) return 0n;
  const m =
    typeof v === "string" &&
    v.match(/^(?:"(\d+)u(?:64|128)"|(\d+)u(?:64|128))$/);
  if (!m) throw Error("Resposta de saldo inválida");
  return BigInt(m[1] || m[2]);
}

async function getJSON(f: Fetcher, path: string): Promise<unknown> {
  const r = await f(path);
  if (r.status === 404 && path.includes("/mapping/")) return null;
  if (r.status < 200 || r.status >= 300)
    throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

export async function isSpent(f: Fetcher, serial: string): Promise<boolean> {
  const r = await f(`/find/transitionID/${serial}`);
  if (r.status === 404) return false;
  if (r.status >= 200 && r.status < 300) return true;
  throw new Error(`spent check: HTTP ${r.status}`);
}

export type ScanOptions = {
  deliveries?: string[];
  address: string;
  crypto: Crypto;
  fetcher: Fetcher;
  cache?: ScanCache | null;
  startHeight?: number; // first block to look at when there is no cache (e.g. wallet creation height)
  lookback?: number; // without cache or startHeight: blocks back from the tip (default 2000)
  maxBlocks?: number; // cap per call, so one refresh does not run forever (default 5000)
  onProgress?: (done: number, total: number) => void;
};

// Scans new blocks, drops spent records, reads public balances. Returns the balance and the new cache.
export async function scanBalance(
  o: ScanOptions,
): Promise<{ balance: Balance; cache: ScanCache }> {
  const f = o.fetcher;
  const tip = Number(await getJSON(f, "/block/height/latest"));
  if (!Number.isSafeInteger(tip) || tip <= 0)
    throw new Error("altura do bloco inválida");
  const prev = o.cache && o.cache.address === o.address ? o.cache : null;
  let from = prev
    ? prev.next
    : (o.startHeight ?? Math.max(0, tip - (o.lookback ?? 2000)));
  const to = Math.min(tip, from + (o.maxBlocks ?? 5000) - 1);
  const total = Math.max(0, to - from + 1);
  const byKey = new Map<string, OwnedToken>(
    (prev?.tokens ?? []).map((t) => [t.commitmentKey, t]),
  );

  for (let h = from; h <= to; h += BLOCK_CHUNK) {
    const end = Math.min(h + BLOCK_CHUNK - 1, to);
    const blocks = ((await getJSON(f, `/blocks?start=${h}&end=${end + 1}`)) ??
      []) as BlockJSON[];
    if (Array.isArray(blocks))
      blocks.sort(
        (a, b) =>
          Number(a?.header?.metadata?.height) -
          Number(b?.header?.metadata?.height),
      );
    // Some Testnet nodes include the end boundary. Only drop that exact extra
    // height, then verify the entire requested interval before counting anything.
    if (
      Array.isArray(blocks) &&
      blocks.length === end - h + 2 &&
      blocks.at(-1)?.header?.metadata?.height === end + 1
    )
      blocks.pop();
    if (
      !Array.isArray(blocks) ||
      blocks.length !== end - h + 1 ||
      blocks.some(
        (b, i) =>
          b?.header?.metadata?.height !== h + i ||
          !Array.isArray(b.transactions),
      )
    )
      throw Error("Leitura de blocos incompleta");
    for (const t of ownedInBlocks(blocks, o.crypto))
      byKey.set(t.commitmentKey, t);
    o.onProgress?.(end - from + 1, total);
  }

  // Recover older Yutu deliveries using accepted transactions. The server never supplies balances.
  for (const id of new Set(o.deliveries ?? [])) {
    if (
      !/^at1[a-z0-9]{58}$/.test(id) ||
      [...byKey.values()].some((t) => t.tx === id)
    )
      continue;
    const entry = (await getJSON(f, "/transaction/confirmed/" + id)) as
      NonNullable<BlockJSON["transactions"]>[number] | null;
    if (entry?.status !== "accepted" || entry.transaction?.id !== id)
      throw Error("Unconfirmed delivery");
    const owned = ownedInBlocks([{ transactions: [entry] }], o.crypto);
    if (!owned.length) throw Error("Private record unavailable");
    for (const t of owned) byKey.set(t.commitmentKey, t);
  }
  const unspent: OwnedToken[] = [];
  for (const t of byKey.values())
    if (!(await isSpent(f, t.serial))) unspent.push(t);
  unspent.sort((a, b) => b.height - a.height);

  const [pub, cred] = await Promise.all([
    getJSON(f, `/program/${TOKEN_PROGRAM}/mapping/balances/${o.address}`),
    getJSON(f, `/program/credits.aleo/mapping/account/${o.address}`),
  ]);

  const balance: Balance = {
    privateMicro: unspent.reduce((a, t) => a + t.amount, 0n),
    publicMicro: parseU(pub),
    creditsMicro: parseU(cred),
    tokens: unspent,
    height: to,
    tip,
    at: Date.now(),
  };
  return {
    balance,
    cache: { address: o.address, next: to + 1, tokens: unspent },
  };
}

export const browserFetcher =
  (base = API_DEFAULT): Fetcher =>
  async (path) => {
    const r = await fetch(base + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(path.startsWith("/blocks?") ? 45000 : 20000),
    });
    return { status: r.status, json: () => r.json() };
  };

// SDK-backed Crypto. Holds wasm keys until `done()` is called.
export async function sdkCrypto(
  privateKey: string,
): Promise<Crypto & { done(): void }> {
  const { PrivateKey, ViewKey, RecordCiphertext } =
    await import("@provablehq/sdk/testnet.js");
  const pk = PrivateKey.from_string(privateKey);
  const vk = ViewKey.from_private_key(pk);
  return {
    open(ciphertext) {
      const c = RecordCiphertext.fromString(ciphertext);
      try {
        if (!c.isOwner(vk)) return null;
        const p = c.decrypt(vk);
        try {
          const text = p.toString();
          const m = text.match(/amount:\s*(\d+)u128/);
          if (!m || /sender:|freeze_list_root:/.test(text)) return null; // ComplianceRecord / Credentials
          const rvk = p.recordViewKey(vk).toString();
          const serial = p.serialNumberString(
            pk,
            TOKEN_PROGRAM,
            TOKEN_RECORD,
            rvk,
          );
          return { amount: BigInt(m[1]), serial, plaintext: text };
        } finally {
          p.free();
        }
      } finally {
        c.free();
      }
    },
    done() {
      vk.free();
      pk.free();
    },
  };
}

// A receipt is a discovery hint only. Read chain data, verify ownership and check spent state.
async function deliveryTokens(id: string, fetcher: Fetcher, crypto: Crypto) {
  if (!/^at1[a-z0-9]{58}$/.test(id)) throw Error("Invalid transaction");
  const entry = (await getJSON(
    fetcher,
    "/transaction/confirmed/" + id,
  )) as NonNullable<BlockJSON["transactions"]>[number];
  if (entry?.status !== "accepted" || entry.transaction?.id !== id)
    throw Error("Unconfirmed delivery");
  const owned = ownedInBlocks([{ transactions: [entry] }], crypto);
  if (!owned.length) throw Error("Private record unavailable");
  const tokens = new Map<string, OwnedToken>();
  for (const record of owned)
    if (!(await isSpent(fetcher, record.serial)))
      tokens.set(record.serial, record);
  return [...tokens.values()];
}
export async function verifiedDelivery(
  id: string,
  fetcher: Fetcher,
  crypto: Crypto,
) {
  const tokens = await deliveryTokens(id, fetcher, crypto);
  return tokens.reduce((sum, t) => sum + t.amount, 0n);
}

// A spend needs one live private record. Never infer spendability from a displayed balance.
export async function scanForTransfer(
  o: ScanOptions,
  amount: bigint,
  sponsored: boolean,
) {
  const id = o.deliveries?.[0];
  if (id) {
    const records = await deliveryTokens(id, o.fetcher, o.crypto).catch(
      () => [],
    );
    if (records.some((r) => r.amount >= amount)) {
      const creditsMicro = sponsored
        ? 0n
        : parseU(
            await getJSON(
              o.fetcher,
              "/program/credits.aleo/mapping/account/" + o.address,
            ),
          );
      return {
        tokens: records,
        privateMicro: records.reduce((n, t) => n + t.amount, 0n),
        creditsMicro,
      };
    }
  }
  return (await scanBalance(o)).balance;
}
