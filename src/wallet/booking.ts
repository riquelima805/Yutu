// Pedaço 4a: traveler funds a booking from the in-app wallet (booking_escrow_r6.aleo/fund_booking),
// signed on this device and proved by the delegated prover, like the Pix payment (pay.ts).
//
// fund_booking(public booking_id: field, public amount: u128, token: Token, proofs: [MerkleProof; 2], traveler_salt: field)
// The booking must already exist on-chain with status 1 (CREATED by the operator via create_booking), and the
// current height must be below terms.deadline_cancel (finalize_fund asserts both).
//
// traveler_salt: the contract stores BHP256(Party{signer, salt}) as the traveler commitment. Every later traveler
// step (confirm_and_release, cancel_booking, cancel_late, open_dispute, claim_refund: pedaço 5) needs the same salt.
// Pedaço 4b item 4 (decision): the salt is DERIVED from the private key and the booking id
//   salt = HMAC-SHA-256(key = private key, "rota-traveler-salt-v1|" + booking_id), first 31 bytes as a field
// so the key backup alone recovers every booking on any device, nothing extra is stored, and the salt stays
// secret (it needs the private key) and differs per booking (no link between a traveler's bookings on-chain).
// Every traveler step signs with the private key anyway, so the key is at hand whenever the salt is needed.
// SaltStore (sealed random salts, pedaço 4a) is kept only to READ salts of bookings funded before this change.

import { seal, open, type VaultStorage } from "./keystore.ts";
import { proveAndSend, pickRecord, type Http, type FeeMode, type PayResult, type ProveConfig } from "./pay.ts";
import type { OwnedToken } from "./balance.ts";
import type { Fetcher } from "./balance.ts";

export const ESCROW_PROGRAM = "booking_escrow_r6.aleo";
export const SALTS_KEY = "rota-reservas-v1";
export const STATUS: Record<number, string> = {
  1: "CREATED", 2: "FUNDED", 3: "RELEASED", 4: "REFUNDED", 5: "DISPUTED", 6: "OPERATOR_CONFIRMED", 7: "CANCELLED_LATE", 8: "RESOLVED", 9: "SETTLED",
};

export type OnchainBooking = {
  status: number;
  amount: bigint;
  deadline_cancel: number;
  deadline_confirm: number;
  contest_window: number;
  penalty_bps: number;
  operator_confirmed_at: number;
};

// "{ status: 1u8, terms: { amount: 1000000u128, deadline_cancel: 10u32, ... }, ... }" -> fields. null if absent/garbled.
export function parseOnchainBooking(raw: unknown): OnchainBooking | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw);
  const n = (k: string) => {
    const m = s.match(new RegExp(k + ":\\s*(\\d+)u"));
    return m ? m[1] : null;
  };
  const status = n("status"), amount = n("amount"), dc = n("deadline_cancel"), dconf = n("deadline_confirm");
  if (status === null || amount === null || dc === null || dconf === null) return null;
  return {
    status: Number(status),
    amount: BigInt(amount),
    deadline_cancel: Number(dc),
    deadline_confirm: Number(dconf),
    contest_window: Number(n("contest_window") ?? 0),
    penalty_bps: Number(n("penalty_bps") ?? 0),
    operator_confirmed_at: Number(n("operator_confirmed_at") ?? 0),
  };
}

// booking ids are field literals on-chain.
export function isFieldId(id: string): boolean {
  return /^\d{1,77}field$/.test(id.trim());
}

export async function readBooking(f: Fetcher, id: string, program = ESCROW_PROGRAM): Promise<OnchainBooking | null> {
  const r = await f(`/program/${program}/mapping/bookings/${id}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`reserva: HTTP ${r.status}`);
  return parseOnchainBooking(await r.json());
}

export const SALT_DOMAIN = "rota-traveler-salt-v1|";

export async function deriveSalt(privateKey: string, bookingId: string): Promise<string> {
  if (!privateKey.startsWith("APrivateKey1")) throw new Error("Chave privada inválida");
  if (!isFieldId(bookingId)) throw new Error("Código da reserva inválido");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(privateKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(SALT_DOMAIN + bookingId.trim())));
  let x = 0n;
  for (const v of mac.subarray(0, 31)) x = (x << 8n) | BigInt(v); // < 2^248, below the field modulus
  return `${x}field`;
}

// Salt for a booking: a legacy sealed one if this device has it, else the derived one.
export async function travelerSalt(o: { privateKey: string; bookingId: string; pin?: string; salts?: SaltStore }): Promise<string> {
  if (o.salts && o.pin && o.salts.has(o.bookingId)) return o.salts.get(o.bookingId, o.pin);
  return deriveSalt(o.privateKey, o.bookingId);
}

// Random field salt below 2^248 (safely under the field modulus), as escrow.mjs randomSalt.
export function randomSalt(rand: (n: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  const b = rand(new Uint8Array(31));
  let x = 0n;
  for (const v of b) x = (x << 8n) | BigInt(v);
  return `${x}field`;
}

export const fundInputs = (id: string, amount: bigint, record: string, proof: string, salt: string) => [
  id,
  `${amount}u128`,
  record,
  proof,
  salt,
];

export type FundReadiness = { ok: true; record: OwnedToken; fee: FeeMode } | { ok: false; reason: string };

export function fundReadiness(o: {
  booking: OnchainBooking | null;
  height: number;
  tokens: OwnedToken[];
  privateTotal: bigint;
  credits: bigint;
  config: ProveConfig;
  minFee?: bigint;
}): FundReadiness {
  if (!o.config.enabled) return { ok: false, reason: o.config.reason ?? "Prova delegada desligada no servidor" };
  const b = o.booking;
  if (!b) return { ok: false, reason: "Reserva não encontrada na rede" };
  if (b.status !== 1) return { ok: false, reason: `Reserva já está em ${STATUS[b.status] ?? b.status}` };
  // a few blocks of margin: the transaction lands some blocks after it is built
  if (o.height + 5 >= b.deadline_cancel) return { ok: false, reason: "Prazo para pagar esta reserva já passou" };
  if (o.privateTotal < b.amount) return { ok: false, reason: "Saldo insuficiente" };
  const record = pickRecord(o.tokens, b.amount);
  if (!record) return { ok: false, reason: "Saldo dividido em vários records; nenhum cobre o valor sozinho" };
  // The live flow estimates this program function before requesting the proof.
  if (o.config.fee === "public" && o.credits < (o.minFee ?? 1n)) return { ok: false, reason: "Sem créditos Aleo para a taxa de rede" };
  return { ok: true, record, fee: o.config.fee };
}

// ---- sealed salts, one per booking ----
type SaltEntry = { address: string; iter: number; salt: string; iv: string; ct: string; at: number };

export class SaltStore {
  private store: VaultStorage;
  private now: () => number;
  constructor(store: VaultStorage, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }
  private all(): Record<string, SaltEntry> {
    try {
      const r = JSON.parse(this.store.getItem(SALTS_KEY) ?? "{}");
      return r && typeof r === "object" ? r : {};
    } catch {
      return {};
    }
  }
  has(id: string) {
    return id in this.all();
  }
  ids(address: string) {
    return Object.entries(this.all()).filter(([, e]) => e.address === address).map(([id]) => id);
  }
  // Refuses to overwrite: replacing a salt of a funded booking would lock the traveler out.
  async put(id: string, salt: string, pin: string, address: string, iter?: number) {
    const all = this.all();
    if (all[id]) throw new Error("Já existe um segredo guardado para esta reserva");
    const s = await seal(salt, pin, address, iter);
    all[id] = { address, ...s, at: this.now() };
    this.store.setItem(SALTS_KEY, JSON.stringify(all));
  }
  async get(id: string, pin: string): Promise<string> {
    const e = this.all()[id];
    if (!e) throw new Error("Segredo desta reserva não está neste aparelho");
    return open(e, pin);
  }
  // Only for a salt whose fund transaction never reached the chain (status still CREATED).
  drop(id: string) {
    const all = this.all();
    delete all[id];
    this.store.setItem(SALTS_KEY, JSON.stringify(all));
  }
}

export type FundDeps = {
  http: Http;
  merkleProof(address: string): Promise<string>;
  buildEncrypted(o: { privateKey: string; inputs: string[]; fee: FeeMode; publicKey: string; program?: string; fn?: string }): Promise<string>;
  salts?: SaltStore; // legacy sealed salts only (read, never written)
};

// Uses the derived salt (or a legacy sealed one), then proves and sends. Retries give the same salt by construction.
export async function fundBooking(
  d: FundDeps,
  o: { privateKey: string; pin: string; address: string; id: string; amount: bigint; record: OwnedToken; fee: FeeMode },
): Promise<PayResult & { salt: string }> {
  if (!isFieldId(o.id)) throw new Error("Código da reserva inválido");
  const salt = await travelerSalt({ privateKey: o.privateKey, bookingId: o.id, pin: o.pin, salts: d.salts });
  const proof = await d.merkleProof(o.address);
  const r = await proveAndSend({
    http: d.http,
    build: (publicKey) =>
      d.buildEncrypted({
        privateKey: o.privateKey,
        inputs: fundInputs(o.id, o.amount, o.record.plaintext, proof, salt),
        fee: o.fee,
        publicKey,
        program: ESCROW_PROGRAM,
        fn: "fund_booking",
      }),
  });
  return { ...r, salt };
}

// Polls bookings[id] until it leaves CREATED (FUNDED expected) or tries run out.
export async function waitFunded(f: Fetcher, id: string, o: { tries?: number; every?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let last: OnchainBooking | null = null;
  for (let i = 0; i < (o.tries ?? 60); i++) {
    last = await readBooking(f, id);
    if (last && last.status !== 1) return last;
    await sleep(o.every ?? 5000);
  }
  return last;
}
