import { test } from "node:test";
import assert from "node:assert/strict";
import { why, inputs, refundOf, isSplit, splitLiteral, parseResolution, runAction, waitStatus, type Ctx, type Split } from "./escrow.ts";
import { deriveSalt, ESCROW_PROGRAM, type OnchainBooking } from "./booking.ts";
import type { Fetcher } from "./balance.ts";
import type { Http } from "./pay.ts";

const A = (c: string) => "aleo1" + c.repeat(58);
const split: Split = { r1: A("q"), r2: A("p"), r3: A("z"), bps1: 7000, bps2: 2000, bps3: 1000, salt: "9field" };
const bk = (o: Partial<OnchainBooking> = {}): OnchainBooking => ({ status: 2, amount: 1000000n, deadline_cancel: 500, deadline_confirm: 900, contest_window: 50, penalty_bps: 3000, operator_confirmed_at: 0, ...o });
const ctx = (o: Partial<Ctx> = {}): Ctx => ({ booking: bk(), height: 100, split, ...o });

test("isSplit validates addresses, bps summing to 10000 and a field salt", () => {
  assert.ok(isSplit(split));
  assert.ok(!isSplit({ ...split, bps3: 999 }));
  assert.ok(!isSplit({ ...split, r1: "aleo1short" }));
  assert.ok(!isSplit({ ...split, salt: "9" }));
  assert.equal(splitLiteral(split), `{ r1: ${A("q")}, r2: ${A("p")}, r3: ${A("z")}, bps1: 7000u16, bps2: 2000u16, bps3: 1000u16, salt: 9field }`);
});

test("why mirrors the contract's finalize rules", () => {
  assert.equal(why("cancel_booking", ctx()), null);
  assert.match(why("cancel_booking", ctx({ height: 496 }))!, /grátis passou/);
  assert.match(why("cancel_booking", ctx({ booking: bk({ status: 6 }) }))!, /pagas/);
  assert.match(why("cancel_late", ctx())!, /dentro do cancelamento/);
  assert.equal(why("cancel_late", ctx({ height: 600 })), null);
  assert.match(why("cancel_late", ctx({ height: 600, split: undefined }))!, /divisão/);
  assert.match(why("cancel_late", ctx({ height: 896 }))!, /passou/);
  assert.equal(why("confirm_and_release", ctx({ booking: bk({ status: 6 }) })), null);
  assert.match(why("confirm_and_release", ctx({ split: undefined }))!, /automática/);
  assert.match(why("confirm_and_release", ctx({ booking: bk({ status: 1 }) }))!, /não está paga/);
  assert.equal(why("open_dispute", ctx()), null);
  assert.match(why("open_dispute", ctx({ height: 899 }))!, /passou/);
  assert.equal(why("open_dispute", ctx({ booking: bk({ status: 6, operator_confirmed_at: 90 }) })), null);
  assert.match(why("open_dispute", ctx({ height: 140, booking: bk({ status: 6, operator_confirmed_at: 90 }) }))!, /contestação/);
  assert.match(why("claim_refund", ctx())!, /não resolvida/);
  assert.equal(why("claim_refund", ctx({ booking: bk({ status: 8 }), resolution: { refund_bps: 5000, traveler_paid: false } })), null);
  assert.match(why("claim_refund", ctx({ booking: bk({ status: 8 }), resolution: { refund_bps: 5000, traveler_paid: true } }))!, /já recebido/);
  assert.match(why("claim_refund", ctx({ booking: bk({ status: 8 }), resolution: { refund_bps: 0, traveler_paid: false } }))!, /não prevê/);
});

test("inputs follow each Leo signature", () => {
  const c = ctx({ resolution: { refund_bps: 5000, traveler_paid: false } });
  assert.deepEqual(inputs("cancel_booking", "1field", c, "7field"), ["1field", "1000000u128", "7field"]);
  assert.deepEqual(inputs("open_dispute", "1field", c, "7field"), ["1field", "7field"]);
  assert.deepEqual(inputs("cancel_late", "1field", c, "7field"), ["1field", "1000000u128", "3000u16", splitLiteral(split), "7field"]);
  assert.deepEqual(inputs("confirm_and_release", "1field", c, "7field"), ["1field", "1000000u128", splitLiteral(split), "7field", "100u32"]);
  assert.deepEqual(inputs("claim_refund", "1field", c, "7field"), ["1field", "1000000u128", "5000u16", "7field"]);
});

test("refundOf: full, minus penalty, by resolution", () => {
  assert.equal(refundOf("cancel_booking", ctx()), 1000000n);
  assert.equal(refundOf("cancel_late", ctx()), 700000n);
  assert.equal(refundOf("claim_refund", ctx({ resolution: { refund_bps: 2500, traveler_paid: false } })), 250000n);
  assert.equal(refundOf("open_dispute", ctx()), 0n);
});

test("parseResolution", () => {
  assert.deepEqual(parseResolution("{ refund_bps: 5000u16, providers_paid: false, traveler_paid: true }"), { refund_bps: 5000, traveler_paid: true });
  assert.equal(parseResolution(null), null);
});

const RAW = (status: number) => `{ status: ${status}u8, terms: { amount: 1000000u128, deadline_cancel: 500u32, deadline_confirm: 900u32, contest_window: 50u32, penalty_bps: 3000u16, split_commitment: 1field, arbiter_commitment: 0field }, operator_commitment: 1field, traveler_commitment: 2field, operator_confirmed_at: 0u32 }`;
const net = (status: number, height = 100): Fetcher => async (p) => {
  if (p === "/block/height/latest") return { status: 200, json: async () => height };
  if (p.includes("/mapping/bookings/")) return { status: 200, json: async () => RAW(status) };
  if (p.includes("/mapping/resolutions/")) return { status: 200, json: async () => "{ refund_bps: 4000u16, providers_paid: true, traveler_paid: false }" };
  return { status: 404, json: async () => ({}) };
};
const prover = (log: unknown[]): Http => async (p, init) => {
  if (p === "/prove/pubkey") return { status: 200, json: async () => ({ key_id: "k", public_key: "PK" }) };
  log.push(JSON.parse(init!.body!));
  return { status: 200, json: async () => ({ transaction: { id: "at1act" }, broadcast_result: { status: "Accepted" } }) };
};

test("runAction reads the chain, uses the derived salt, builds the right function", async () => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const key = new Account().privateKey().to_string();
  const built: any[] = [], log: unknown[] = [];
  const deps = { http: prover(log), fetcher: net(2), buildEncrypted: async (o: any) => { built.push(o); return "CT"; } };
  const r = await runAction(deps, { action: "cancel_booking", id: "1field", privateKey: key, fee: "public" });
  assert.equal(r.tx, "at1act");
  assert.equal(built[0].program, ESCROW_PROGRAM);
  assert.equal(built[0].fn, "cancel_booking");
  assert.deepEqual(built[0].inputs, ["1field", "1000000u128", await deriveSalt(key, "1field")]);
  const c = await runAction({ ...deps, fetcher: net(8) }, { action: "claim_refund", id: "1field", privateKey: key, fee: "public" });
  assert.equal(built[1].inputs[2], "4000u16");
  assert.equal(refundOf("claim_refund", c.ctx), 400000n);
  await assert.rejects(runAction({ ...deps, fetcher: net(2, 499) }, { action: "cancel_booking", id: "1field", privateKey: key, fee: "public" }), /grátis passou/);
  assert.equal(built.length, 2, "nothing built when the chain would reject");
  assert.ok(!JSON.stringify(log).includes("APrivateKey1"));
});

test("waitStatus polls until the wanted status", async () => {
  const seq = [2, 2, 4];
  const f: Fetcher = async () => ({ status: 200, json: async () => RAW(seq.shift() ?? 4) });
  assert.equal((await waitStatus(f, "1field", 4, { sleep: async () => {} }))?.status, 4);
});
