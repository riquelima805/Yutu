// Encrypted key vault for the on-device Aleo account (piece 1 of the in-app wallet).
// The Aleo private key is sealed with AES-GCM under a key derived from a 6-digit PIN
// with PBKDF2-SHA-256. Only the address is stored in clear. This module does not
// import the Aleo SDK, so it can be unit-tested in plain Node with WebCrypto.
// Testnet only (ADR 011). Nothing here talks to the network.

export const VAULT_KEY = "rota-carteira-v1";
export const PIN_LENGTH = 6;
// OWASP (2023) recommends >= 600k iterations for PBKDF2-HMAC-SHA256.
export const KDF_ITERATIONS = 600_000;
// Failed PIN attempts: no delay for the first 5, then 30s doubling, capped at 1h.
const FREE_ATTEMPTS = 5;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 3_600_000;

export type VaultStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

type Record = {
  v: 1;
  address: string;
  iter: number;
  salt: string; // base64, 16 bytes
  iv: string; // base64, 12 bytes
  ct: string; // base64, AES-GCM ciphertext + tag
  backedUp: boolean;
  fails: number;
  until: number; // epoch ms before which unlock is refused
  start?: number; // block height when the wallet was made: the balance scan begins here (public info)
};

export type VaultStatus =
  | { kind: "none" }
  | { kind: "ready"; address: string; backedUp: boolean; start?: number }
  | { kind: "locked-out"; address: string; backedUp: boolean; retryAt: number; start?: number }
  | { kind: "corrupt" };

export class WrongPinError extends Error {
  retryAt: number;
  constructor(retryAt: number) {
    super("PIN incorreto");
    this.name = "WrongPinError";
    this.retryAt = retryAt;
  }
}
export class LockedOutError extends Error {
  retryAt: number;
  constructor(retryAt: number) {
    super("Muitas tentativas. Aguarde antes de tentar de novo.");
    this.name = "LockedOutError";
    this.retryAt = retryAt;
  }
}

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(pin: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: iter, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Binds the ciphertext to its version, address and KDF parameters, so a swapped
// address or a changed iteration count makes decryption fail.
const aad = (address: string, iter: number) => enc.encode(`${VAULT_KEY}|${address}|${iter}`);

export async function seal(privateKey: string, pin: string, address: string, iter = KDF_ITERATIONS) {
  if (!isValidPin(pin)) throw new Error("PIN deve ter 6 dígitos");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pin, salt, iter);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(address, iter) },
    key,
    enc.encode(privateKey),
  );
  return { iter, salt: toB64(salt), iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function open(rec: Pick<Record, "address" | "iter" | "salt" | "iv" | "ct">, pin: string): Promise<string> {
  const key = await deriveKey(pin, fromB64(rec.salt), rec.iter);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(rec.iv) as BufferSource, additionalData: aad(rec.address, rec.iter) },
      key,
      fromB64(rec.ct) as BufferSource,
    );
    return dec.decode(pt);
  } catch {
    throw new WrongPinError(0); // caller fills in retryAt after bookkeeping
  }
}

export class Vault {
  private store: VaultStorage;
  private now: () => number;
  constructor(store: VaultStorage, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  private read(): Record | null | "corrupt" {
    const raw = this.store.getItem(VAULT_KEY);
    if (raw === null) return null;
    try {
      const r = JSON.parse(raw) as Record;
      if (r && r.v === 1 && typeof r.address === "string" && typeof r.ct === "string") return r;
    } catch {
      /* fall through */
    }
    return "corrupt";
  }
  private write(r: Record) {
    this.store.setItem(VAULT_KEY, JSON.stringify(r));
  }

  status(): VaultStatus {
    const r = this.read();
    if (r === null) return { kind: "none" };
    if (r === "corrupt") return { kind: "corrupt" };
    if (r.until > this.now())
      return { kind: "locked-out", address: r.address, backedUp: r.backedUp, retryAt: r.until, ...(r.start ? { start: r.start } : {}) };
    return { kind: "ready", address: r.address, backedUp: r.backedUp, ...(r.start ? { start: r.start } : {}) };
  }

  // Stores a new account. Refuses to overwrite: losing a stored key loses funds.
  async create(privateKey: string, pin: string, address: string, backedUp: boolean) {
    if (this.read() !== null) throw new Error("Já existe uma carteira neste aparelho");
    const s = await seal(privateKey, pin, address);
    this.write({ v: 1, address, ...s, backedUp, fails: 0, until: 0 });
  }

  // Returns the private key string when the PIN is right; otherwise records the failure.
  async unlock(pin: string): Promise<string> {
    const r = this.read();
    if (r === null || r === "corrupt") throw new Error("Nenhuma carteira válida neste aparelho");
    const t = this.now();
    if (r.until > t) throw new LockedOutError(r.until);
    if (!isValidPin(pin)) throw new WrongPinError(0);
    try {
      const pk = await open(r, pin);
      if (r.fails) this.write({ ...r, fails: 0, until: 0 });
      return pk;
    } catch {
      const fails = r.fails + 1;
      const over = fails - FREE_ATTEMPTS;
      const delay = over > 0 ? Math.min(BASE_DELAY_MS * 2 ** (over - 1), MAX_DELAY_MS) : 0;
      const until = delay ? t + delay : 0;
      this.write({ ...r, fails, until });
      throw new WrongPinError(until);
    }
  }

  // Records where the balance scan should start. Only the first value is kept, and only a positive integer.
  setStartHeight(h: number) {
    const r = this.read();
    if (r && r !== "corrupt" && r.start === undefined && Number.isInteger(h) && h > 0) this.write({ ...r, start: h });
  }

  markBackedUp() {
    const r = this.read();
    if (r && r !== "corrupt") this.write({ ...r, backedUp: true });
  }

  // Irreversible: removes the encrypted key from this device.
  wipe() {
    this.store.removeItem(VAULT_KEY);
  }
}
