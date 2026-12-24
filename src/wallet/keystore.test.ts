import { test } from "node:test";
import assert from "node:assert/strict";
import { Vault, VAULT_KEY, WrongPinError, LockedOutError, isValidPin, seal, open } from "./keystore.ts";

class MemStore {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const PK = "APrivateKey1zkpFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE";
const ADDR = "aleo1testaddressfortestsonlyxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
const PIN = "123456";

test("isValidPin accepts exactly 6 digits", () => {
  assert.equal(isValidPin("123456"), true);
  assert.equal(isValidPin("12345"), false);
  assert.equal(isValidPin("1234567"), false);
  assert.equal(isValidPin("12a456"), false);
  assert.equal(isValidPin(" 123456"), false);
});

test("seal/open round trip returns the key with the right PIN", async () => {
  const s = await seal(PK, PIN, ADDR, 1000);
  const back = await open({ address: ADDR, ...s }, PIN);
  assert.equal(back, PK);
});

test("ciphertext does not contain the plaintext key, and each seal uses a fresh salt and IV", async () => {
  const a = await seal(PK, PIN, ADDR, 1000);
  const b = await seal(PK, PIN, ADDR, 1000);
  assert.ok(!a.ct.includes("APrivateKey"));
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
});

test("open with a wrong PIN throws WrongPinError", async () => {
  const s = await seal(PK, PIN, ADDR, 1000);
  await assert.rejects(open({ address: ADDR, ...s }, "000000"), WrongPinError);
});

test("changing the bound address makes decryption fail (AAD)", async () => {
  const s = await seal(PK, PIN, ADDR, 1000);
  await assert.rejects(open({ address: ADDR + "x", ...s }, PIN), WrongPinError);
});

test("changing the stored iteration count makes decryption fail (AAD)", async () => {
  const s = await seal(PK, PIN, ADDR, 1000);
  await assert.rejects(open({ address: ADDR, ...s, iter: 1001 }, PIN), WrongPinError);
});

test("seal refuses a malformed PIN", async () => {
  await assert.rejects(seal(PK, "12", ADDR, 1000), /6 dígitos/);
});

test("Vault: create then status is ready; unlock returns the key", async () => {
  const st = new MemStore();
  const v = new Vault(st);
  assert.deepEqual(v.status(), { kind: "none" });
  await v.create(PK, PIN, ADDR, false);
  assert.deepEqual(v.status(), { kind: "ready", address: ADDR, backedUp: false });
  assert.equal(await v.unlock(PIN), PK);
  assert.ok(!st.getItem(VAULT_KEY)!.includes("APrivateKey"), "storage must not hold the clear key");
});

test("Vault: refuses to overwrite an existing wallet", async () => {
  const v = new Vault(new MemStore());
  await v.create(PK, PIN, ADDR, false);
  await assert.rejects(v.create(PK, PIN, ADDR, false), /Já existe/);
});

test("Vault: five wrong PINs are free, the sixth starts a 30 s lockout that doubles", async () => {
  let t = 1_000_000;
  const v = new Vault(new MemStore(), () => t);
  await v.create(PK, PIN, ADDR, false);
  for (let i = 0; i < 5; i++) {
    await assert.rejects(v.unlock("000000"), (e: unknown) => e instanceof WrongPinError && e.retryAt === 0);
  }
  await assert.rejects(v.unlock("000000"), (e: unknown) => e instanceof WrongPinError && e.retryAt === t + 30_000);
  assert.equal(v.status().kind, "locked-out");
  // Even the right PIN is refused during the lockout.
  await assert.rejects(v.unlock(PIN), LockedOutError);
  t += 30_000;
  await assert.rejects(v.unlock("000000"), (e: unknown) => e instanceof WrongPinError && e.retryAt === t + 60_000);
  t += 60_000;
  assert.equal(await v.unlock(PIN), PK);
  assert.deepEqual(v.status(), { kind: "ready", address: ADDR, backedUp: false });
});

test("Vault: a correct PIN resets the failure counter", async () => {
  let t = 0;
  const v = new Vault(new MemStore(), () => t);
  await v.create(PK, PIN, ADDR, false);
  for (let i = 0; i < 4; i++) await assert.rejects(v.unlock("000000"));
  assert.equal(await v.unlock(PIN), PK);
  for (let i = 0; i < 5; i++) await assert.rejects(v.unlock("000000"), (e: unknown) => e instanceof WrongPinError && e.retryAt === 0);
});

test("Vault: a record with a swapped address cannot be unlocked", async () => {
  const st = new MemStore();
  const v = new Vault(st);
  await v.create(PK, PIN, ADDR, false);
  const r = JSON.parse(st.getItem(VAULT_KEY)!);
  r.address = "aleo1attackerxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
  st.setItem(VAULT_KEY, JSON.stringify(r));
  await assert.rejects(v.unlock(PIN), WrongPinError);
});

test("Vault: corrupt storage is reported, not silently replaced", async () => {
  const st = new MemStore();
  st.setItem(VAULT_KEY, "{not json");
  const v = new Vault(st);
  assert.deepEqual(v.status(), { kind: "corrupt" });
  await assert.rejects(v.create(PK, PIN, ADDR, false), /Já existe/);
  await assert.rejects(v.unlock(PIN), /Nenhuma carteira válida/);
});

test("Vault: backup flag can be set once the user confirms", async () => {
  const v = new Vault(new MemStore());
  await v.create(PK, PIN, ADDR, false);
  v.markBackedUp();
  assert.deepEqual(v.status(), { kind: "ready", address: ADDR, backedUp: true });
});

test("Vault: wipe removes the encrypted key and returns to none", async () => {
  const st = new MemStore();
  const v = new Vault(st);
  await v.create(PK, PIN, ADDR, true);
  v.wipe();
  assert.deepEqual(v.status(), { kind: "none" });
  assert.equal(st.getItem(VAULT_KEY), null);
});

test("setStartHeight keeps the first valid height and shows it in status", async () => {
  const { Vault } = await import("./keystore.ts");
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  const v = new Vault(store);
  await v.create("APrivateKey1fake", "123456", "aleo1addr", false);
  v.setStartHeight(-5);
  v.setStartHeight(1.5);
  assert.equal((v.status() as { start?: number }).start, undefined);
  v.setStartHeight(22884461);
  v.setStartHeight(1);
  assert.equal((v.status() as { start?: number }).start, 22884461);
  assert.equal(await v.unlock("123456"), "APrivateKey1fake");
});
