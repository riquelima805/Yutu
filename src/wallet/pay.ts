// Pedaço 3: pay a Pix order from the in-app wallet. Private USDCx transfer to the treasury
// (test_usdcx_stablecoin.aleo/transfer_private), signed on this device, proved by Provable's
// delegated proving service (DPS).
//
// What leaves the device: the proving request, encrypted in the browser with the DPS's ephemeral
// public key (libsodium sealed box, SDK's encryptProvingRequest). Our API only relays the ciphertext
// and adds the optional Provable API key on the server, so the API key never reaches the app and the API never sees the request.
// The private key never leaves: the request carries an authorization for this one call.
//
// Fee: "feemaster" lets the prover pay the Aleo fee (needs the consumer to have it enabled);
// "public" pays it from the account's public credits.aleo balance. The API tells which via /prove/config.
//
// Network I/O and the SDK are injected so the logic is tested offline.

import type { OwnedToken } from "./balance.ts";

export const TOKEN_PROGRAM = "test_usdcx_stablecoin.aleo";
// Zero-credit guard only. The live flow checks the per-function SDK estimate.
export const MIN_PUBLIC_FEE_MICRO = 1n;

export type FeeMode = "feemaster" | "public";
export type ProveConfig = { enabled: boolean; fee: FeeMode; reason?: string; tesouraria?: string | null };

export type PixOrder = { order_id: string; amount_micro: string; tesouraria: string | null; state?: string; provedor?: string };

// Smallest single record that covers the amount, so the change record stays large.
// null when no single record is enough (records would need `join` first; not done here).
export function pickRecord(tokens: OwnedToken[], amount: bigint): OwnedToken | null {
  let best: OwnedToken | null = null;
  for (const t of tokens) if (t.amount >= amount && (!best || t.amount < best.amount)) best = t;
  return best;
}

export type Readiness =
  | { ok: true; record: OwnedToken; fee: FeeMode }
  | { ok: false; reason: string };

export function readiness(o: {
  amount: bigint;
  tokens: OwnedToken[];
  privateTotal: bigint;
  credits: bigint;
  config: ProveConfig;
  treasury: string | null;
}): Readiness {
  if (!o.config.enabled) return { ok: false, reason: o.config.reason ?? "Prova delegada desligada no servidor" };
  if (!o.treasury || !o.treasury.startsWith("aleo1")) return { ok: false, reason: "Servidor sem endereço da tesouraria" };
  if (o.privateTotal < o.amount) return { ok: false, reason: "Saldo insuficiente" };
  const record = pickRecord(o.tokens, o.amount);
  if (!record) return { ok: false, reason: "Saldo dividido em vários records; nenhum cobre o valor sozinho" };
  if (o.config.fee === "public" && o.credits < MIN_PUBLIC_FEE_MICRO)
    return { ok: false, reason: "Sem créditos Aleo para a taxa de rede" };
  return { ok: true, record, fee: o.config.fee };
}

export const transferInputs = (treasury: string, amount: bigint, record: string, proof: string) => [
  treasury,
  `${amount}u128`,
  record,
  proof,
];

export type Http = (path: string, init?: { method?: string; body?: string }) => Promise<{ status: number; json: () => Promise<any> }>;

export type Deps = {
  http: Http; // our API (same origin)
  // Builds the proving request with the SDK and returns it encrypted for the given DPS public key.
  buildEncrypted(o: { privateKey: string; inputs: string[]; fee: FeeMode; publicKey: string; program?: string; fn?: string }): Promise<string>;
  merkleProof(address: string): Promise<string>;
};

export type PayResult = { tx: string; broadcast?: string };

export async function proveConfig(http: Http): Promise<ProveConfig> {
  try {
    const r = await http("/prove/config");
    if (r.status !== 200) return { enabled: false, fee: "public", reason: "API sem prova delegada" };
    return await r.json();
  } catch {
    return { enabled: false, fee: "public", reason: "API fora do ar" };
  }
}

export async function createOrder(http: Http, raw: string, cents: number, refund: string): Promise<PixOrder> {
  const r = await http("/pix/orders", { method: "POST", body: JSON.stringify({ copia_e_cola: raw, valor_brl_cents: cents, refund_address: refund }) });
  const o = await r.json();
  if (r.status !== 201 || !o.order_id) throw new Error(o.error ?? "Falha ao criar o pedido Pix");
  return o;
}

// Generic: DPS public key -> build + encrypt locally -> relay -> transaction id. Throws with a readable message.
export async function proveAndSend(
  d: Pick<Deps, "http"> & { build(publicKey: string): Promise<string> },
): Promise<PayResult> {
  const pk = await d.http("/prove/pubkey");
  if (pk.status !== 200) throw new Error(`Prova delegada indisponível (HTTP ${pk.status})`);
  const { key_id, public_key } = await pk.json();
  const ciphertext = await d.build(public_key);
  const r = await d.http("/prove/submit", { method: "POST", body: JSON.stringify({ key_id, ciphertext, kind: "authorization" }) });
  const body = await r.json();
  if (r.status !== 200) throw new Error(body?.message ?? body?.error ?? `Prova recusada (HTTP ${r.status})`);
  const tx = body?.transaction?.id;
  if (typeof tx !== "string" || !tx.startsWith("at1")) throw new Error("Resposta da prova sem transação");
  const b = body?.broadcast_result;
  if (b && b.status && /fail|reject|error|invalid/i.test(String(b.status))) throw new Error(`Transação não transmitida: ${b.status}`);
  return { tx, broadcast: b?.status };
}

// Signs locally and sends the encrypted proving request through the API relay. Throws with a readable message.
export async function sendToTreasury(d: Deps, o: { privateKey: string; address: string; treasury: string; amount: bigint; record: OwnedToken; fee: FeeMode }): Promise<PayResult> {
  const proof = await d.merkleProof(o.address);
  return proveAndSend({
    http: d.http,
    build: (publicKey) =>
      d.buildEncrypted({ privateKey: o.privateKey, inputs: transferInputs(o.treasury, o.amount, o.record.plaintext, proof), fee: o.fee, publicKey }),
  });
}

// Polls the order until the treasury confirms (treasury-watch) or a terminal state.
export async function waitOrder(http: Http, id: string, o: { tries?: number; every?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let last: PixOrder | null = null;
  for (let i = 0; i < (o.tries ?? 60); i++) {
    const r = await http(`/pix/orders/${id}`);
    if (r.status === 200) {
      last = await r.json();
      if (last && last.state && last.state !== "AWAITING_USDCX" && last.state !== "PAYING_PIX") return last;
    }
    await sleep(o.every ?? 5000);
  }
  return last;
}

// SDK-backed builder for the browser. Imported lazily (wasm). Generic since pedaço 4: any program/function.
export async function sdkBuildEncrypted(o: { privateKey: string; inputs: string[]; fee: FeeMode; publicKey: string; host?: string; program?: string; fn?: string }): Promise<string> {
  const sdk = await import("@provablehq/sdk/testnet.js");
  const account = new sdk.Account({ privateKey: o.privateKey });
  try {
    // v2: v1 has no amendment_count, so the SDK would fall back to edition 1 (testnet token is on edition 2).
    const pm = new sdk.ProgramManager(o.host ?? "https://api.explorer.provable.com/v2", new sdk.AleoKeyProvider(), undefined);
    pm.setAccount(account);
    const req = await pm.provingRequest({
      programName: o.program ?? TOKEN_PROGRAM,
      functionName: o.fn ?? "transfer_private",
      inputs: o.inputs,
      priorityFee: 0,
      privateFee: false,
      useFeeMaster: o.fee === "feemaster",
      broadcast: true,
    });
    try {
      return sdk.encryptProvingRequest(o.publicKey, req);
    } finally {
      req.free();
    }
  } finally {
    account.destroy();
  }
}

export async function sdkMerkleProof(address: string): Promise<string> {
  // @ts-expect-error plain .mjs module, no types
  const m = await import("../../rota/packages/aleo-client/src/merkle.mjs");
  const { proof, fresh } = await m.proofFor(address);
  if (!fresh) throw new Error("Lista de bloqueio mudou durante o cálculo; tente de novo");
  return String(proof);
}

export const sameOriginHttp: Http = async (path, init) => {
  const r = await fetch(path, { method: init?.method ?? "GET", body: init?.body, headers: init?.body ? { "content-type": "application/json" } : undefined });
  return { status: r.status, json: () => r.json() };
};
