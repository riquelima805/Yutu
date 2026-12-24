import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOnchainBooking, isFieldId, readBooking, randomSalt, fundInputs, fundReadiness, SaltStore, fundBooking, waitFunded, deriveSalt, ESCROW_PROGRAM, SALTS_KEY } from "./booking.ts";
import type { OwnedToken, Fetcher } from "./balance.ts";
import type { Http } from "./pay.ts";

const RAW = "{\n  status: 1u8,\n  terms: {\n    amount: 1000000u128,\n    deadline_cancel: 500u32,\n    deadline_confirm: 900u32,\n    contest_window: 50u32,\n    penalty_bps: 3000u16,\n    split_commitment: 12field,\n    arbiter_commitment: 0field\n  },\n  operator_commitment: 3field,\n  traveler_commitment: 0field,\n  operator_confirmed_at: 0u32\n}";
const tok = (amount: bigint, k = String(amount)): OwnedToken => ({ commitmentKey: k, amount, serial: "s" + k, tx: "at1", height: 1, plaintext: `{ amount: ${amount}u128.private }` });
const mem = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const ITER = 1000; // fast KDF for tests
const cfg = { enabled: true, fee: "public" as const };

test("parseOnchainBooking reads the mapping value; null when absent", () => {
  const b = parseOnchainBooking(RAW)!;
  assert.deepEqual(b, { status: 1, amount: 1000000n, deadline_cancel: 500, deadline_confirm: 900, contest_window: 50, penalty_bps: 3000, operator_confirmed_at: 0 });
  assert.equal(parseOnchainBooking(null), null);
  assert.equal(parseOnchainBooking("garbage"), null);
});

test("isFieldId and fundInputs match fund_booking(field, u128, Token, [MerkleProof;2], field)", () => {
  assert.ok(isFieldId("123field"));
  assert.ok(!isFieldId("123"));
  assert.ok(!isFieldId("abcfield"));
  assert.deepEqual(fundInputs("7field", 5n, "{r}", "[p]", "9field"), ["7field", "5u128", "{r}", "[p]", "9field"]);
});

test("randomSalt is a field literal below 2^248", () => {
  const s = randomSalt((b) => b.fill(255));
  assert.equal(s, `${2n ** 248n - 1n}field`);
  assert.notEqual(randomSalt(), randomSalt());
});

test("readBooking: 404 -> null, other errors throw", async () => {
  const f = (status: number, body: unknown): Fetcher => async (p) => {
    assert.equal(p, `/program/${ESCROW_PROGRAM}/mapping/bookings/1field`);
    return { status, json: async () => body };
  };
  assert.equal((await readBooking(f(200, RAW), "1field"))?.amount, 1000000n);
  assert.equal(await readBooking(f(404, {}), "1field"), null);
  await assert.rejects(readBooking(f(500, {}), "1field"), /500/);
});

test("fundReadiness explains each blocker", () => {
  const base = { booking: parseOnchainBooking(RAW), height: 100, tokens: [tok(2000000n)], privateTotal: 2000000n, credits: 1000000n, config: cfg };
  const r = fundReadiness(base);
  assert.ok(r.ok && r.record.amount === 2000000n);
  const why = (o: object) => (fundReadiness({ ...base, ...o }) as { reason: string }).reason;
  assert.match(why({ config: { enabled: false, fee: "public" } }), /desligada/);
  assert.match(why({ booking: null }), /não encontrada/);
  assert.match(why({ booking: { ...base.booking!, status: 2 } }), /FUNDED/);
  assert.match(why({ height: 496 }), /Prazo/);
  assert.match(why({ privateTotal: 10n }), /insuficiente/);
  assert.match(why({ tokens: [tok(600000n), tok(600000n, "b")], privateTotal: 1200000n }), /vários/);
  assert.ok(fundReadiness({...base,credits:100000n}).ok);
  assert.match(why({ credits: 0n }), /taxa/);
  assert.ok(fundReadiness({ ...base, credits: 0n, config: { enabled: true, fee: "feemaster" } }).ok);
});

test("SaltStore seals per booking, refuses overwrite, wrong PIN fails, nothing in clear", async () => {
  const st = mem();
  const s = new SaltStore(st);
  await s.put("1field", "42field", "123456", "aleo1me", ITER);
  assert.ok(!st.m.get(SALTS_KEY)!.includes("42field"));
  assert.equal(await s.get("1field", "123456"), "42field");
  await assert.rejects(s.get("1field", "000000"));
  await assert.rejects(s.put("1field", "43field", "123456", "aleo1me", ITER), /Já existe/);
  assert.deepEqual(s.ids("aleo1me"), ["1field"]);
  s.drop("1field");
  assert.equal(s.has("1field"), false);
});

function api(log: unknown[]): Http {
  return async (path, init) => {
    if (path === "/prove/pubkey") return { status: 200, json: async () => ({ key_id: "k", public_key: "PK" }) };
    if (path === "/prove/submit") { log.push(JSON.parse(init!.body!)); return { status: 200, json: async () => ({ transaction: { id: "at1fund" }, broadcast_result: { status: "Accepted" } }) }; }
    return { status: 404, json: async () => ({}) };
  };
}

test("deriveSalt: deterministic per key and booking, different across both, a field below 2^248", async () => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const k1 = new Account().privateKey().to_string(), k2 = new Account().privateKey().to_string();
  const a = await deriveSalt(k1, "5field");
  assert.equal(a, await deriveSalt(k1, " 5field"));
  assert.notEqual(a, await deriveSalt(k1, "6field"));
  assert.notEqual(a, await deriveSalt(k2, "5field"));
  assert.match(a, /^\d+field$/);
  assert.ok(BigInt(a.slice(0, -5)) < 2n ** 248n);
  assert.ok(!a.includes(k1));
  await assert.rejects(deriveSalt("x", "5field"), /Chave/);
  await assert.rejects(deriveSalt(k1, "5"), /reserva/);
});

test("fundBooking uses the derived salt, same on retry and on another device; legacy sealed salt wins", async () => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const key = new Account().privateKey().to_string();
  const log: unknown[] = [], built: any[] = [];
  const deps = { http: api(log), merkleProof: async () => "[p]", buildEncrypted: async (o: any) => { built.push(o); return "CT"; } };
  const o = { privateKey: key, pin: "123456", address: "aleo1me", id: "5field", amount: 1000000n, record: tok(2000000n), fee: "public" as const };
  const r = await fundBooking({ ...deps, salts: new SaltStore(mem()) }, o);
  assert.equal(r.tx, "at1fund");
  assert.equal(r.salt, await deriveSalt(key, "5field"));
  assert.equal(built[0].program, ESCROW_PROGRAM);
  assert.equal(built[0].fn, "fund_booking");
  assert.deepEqual(built[0].inputs, ["5field", "1000000u128", tok(2000000n).plaintext, "[p]", r.salt]);
  const other = await fundBooking(deps, o); // "restored on another device": no store at all
  assert.equal(other.salt, r.salt);
  const st = mem(), legacy = new SaltStore(st);
  await legacy.put("5field", "42field", "123456", "aleo1me", ITER);
  assert.equal((await fundBooking({ ...deps, salts: legacy }, o)).salt, "42field");
  assert.ok(!st.m.has("x"));
  assert.ok(!JSON.stringify(log).includes("APrivateKey1"));
  await assert.rejects(fundBooking(deps, { ...o, id: "bad" }), /inválido/);
});

test("fundBooking stores nothing, even when the prover fails", async () => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const st = mem();
  const http: Http = async (p) => p === "/prove/pubkey" ? { status: 200, json: async () => ({ key_id: "k", public_key: "P" }) } : { status: 500, json: async () => ({ message: "boom" }) };
  await assert.rejects(fundBooking({ http, salts: new SaltStore(st), merkleProof: async () => "[p]", buildEncrypted: async () => "C" },
    { privateKey: new Account().privateKey().to_string(), pin: "123456", address: "a", id: "8field", amount: 1n, record: tok(1n), fee: "public" }), /boom/);
  assert.equal(st.m.size, 0);
});

test("waitFunded polls until the booking leaves CREATED", async () => {
  const seq = [RAW, RAW, RAW.replace("status: 1u8", "status: 2u8")];
  const f: Fetcher = async () => ({ status: 200, json: async () => seq.shift() ?? RAW });
  assert.equal((await waitFunded(f, "1field", { sleep: async () => {} }))?.status, 2);
});
