import { test } from "node:test";
import assert from "node:assert/strict";
import { pickRecord, readiness, transferInputs, sendToTreasury, waitOrder, createOrder, proveConfig, type Http } from "./pay.ts";
import type { OwnedToken } from "./balance.ts";

const tok = (amount: bigint, k = String(amount)): OwnedToken => ({ commitmentKey: k, amount, serial: "s" + k, tx: "at1", height: 1, plaintext: `{ amount: ${amount}u128.private }` });
const cfg = { enabled: true, fee: "public" as const };
const T = "aleo1treasury";

test("pickRecord takes the smallest record that covers the amount", () => {
  assert.equal(pickRecord([tok(5n), tok(20n), tok(12n)], 10n)?.amount, 12n);
  assert.equal(pickRecord([tok(5n), tok(6n)], 10n), null);
});

test("readiness explains each blocker in order", () => {
  const base = { amount: 10n, tokens: [tok(20n)], privateTotal: 20n, credits: 1_000_000n, config: cfg, treasury: T };
  assert.equal(readiness(base).ok, true);
  assert.match((readiness({ ...base, config: { enabled: false, fee: "public" } }) as any).reason, /desligada/);
  assert.match((readiness({ ...base, treasury: null }) as any).reason, /tesouraria/);
  assert.match((readiness({ ...base, privateTotal: 5n }) as any).reason, /insuficiente/);
  assert.match((readiness({ ...base, tokens: [tok(6n), tok(6n)], privateTotal: 12n }) as any).reason, /vários records/);
  assert.ok(readiness({...base,credits:100000n}).ok);
  assert.match((readiness({ ...base, credits: 0n }) as any).reason, /taxa/);
  assert.equal(readiness({ ...base, credits: 0n, config: { enabled: true, fee: "feemaster" } }).ok, true);
});

test("transferInputs matches transfer_private(address, u128, Token, [MerkleProof;2])", () => {
  assert.deepEqual(transferInputs(T, 1500000n, "{rec}", "[p]"), [T, "1500000u128", "{rec}", "[p]"]);
});

function api(routes: Record<string, (body?: any) => [number, any]>, log: string[] = []): Http {
  return async (path, init) => {
    log.push((init?.method ?? "GET") + " " + path);
    const k = Object.keys(routes).find((r) => path === r || path.startsWith(r));
    const [status, body] = k ? routes[k](init?.body ? JSON.parse(init.body) : undefined) : [404, {}];
    return { status, json: async () => body };
  };
}

test("sendToTreasury signs with the DPS key and returns the transaction id", async () => {
  let built: any = null, submitted: any = null;
  const http = api({
    "/prove/pubkey": () => [200, { key_id: "k1", public_key: "PK" }],
    "/prove/submit": (b) => { submitted = b; return [200, { transaction: { id: "at1abc" }, broadcast_result: { status: "Accepted" } }]; },
  });
  const r = await sendToTreasury(
    { http, merkleProof: async () => "[proof]", buildEncrypted: async (o) => { built = o; return "CIPHER"; } },
    { privateKey: "APrivateKey1x", address: "aleo1me", treasury: T, amount: 7n, record: tok(9n), fee: "feemaster" },
  );
  assert.equal(r.tx, "at1abc");
  assert.equal(built.publicKey, "PK");
  assert.equal(built.fee, "feemaster");
  assert.deepEqual(built.inputs, [T, "7u128", tok(9n).plaintext, "[proof]"]);
  assert.deepEqual(submitted, { key_id: "k1", ciphertext: "CIPHER", kind: "authorization" });
  assert.ok(!JSON.stringify(submitted).includes("APrivateKey1"), "private key never sent");
});

test("sendToTreasury surfaces prover and broadcast failures", async () => {
  const deps = (submit: [number, any]) => ({ http: api({ "/prove/pubkey": () => [200, { key_id: "k", public_key: "P" }], "/prove/submit": () => submit }), merkleProof: async () => "[p]", buildEncrypted: async () => "C" });
  const o = { privateKey: "k", address: "a", treasury: T, amount: 1n, record: tok(1n), fee: "public" as const };
  await assert.rejects(sendToTreasury(deps([400, { message: "insufficient fee" }]), o), /insufficient fee/);
  await assert.rejects(sendToTreasury(deps([200, { transaction: {}, broadcast_result: {} }]), o), /sem transação/);
  await assert.rejects(sendToTreasury(deps([200, { transaction: { id: "at1x" }, broadcast_result: { status: "Rejected" } }]), o), /não transmitida/);
  await assert.rejects(sendToTreasury({ ...deps([200, {}]), http: api({ "/prove/pubkey": () => [503, {}] }) }, o), /indisponível/);
});

test("createOrder sends the refund address; proveConfig falls back when the API is missing", async () => {
  let sent: any;
  const http = api({ "/pix/orders": (b) => { sent = b; return [201, { order_id: "pix_1", amount_micro: "100", tesouraria: T }]; } });
  const o = await createOrder(http, "000201...", 1234, "aleo1me");
  assert.equal(o.order_id, "pix_1");
  assert.deepEqual(sent, { copia_e_cola: "000201...", valor_brl_cents: 1234, refund_address: "aleo1me" });
  await assert.rejects(createOrder(api({ "/pix/orders": () => [422, { error: "informe o valor" }] }), "x", 0, "a"), /informe o valor/);
  assert.equal((await proveConfig(api({}))).enabled, false);
  assert.equal((await proveConfig(async () => { throw new Error("off"); })).reason, "API fora do ar");
});

test("waitOrder polls until a terminal state", async () => {
  const states = ["AWAITING_USDCX", "PAYING_PIX", "PAID"];
  const http: Http = async () => ({ status: 200, json: async () => ({ order_id: "p", amount_micro: "1", tesouraria: T, state: states.shift() ?? "PAID" }) });
  const r = await waitOrder(http, "p", { sleep: async () => {} });
  assert.equal(r?.state, "PAID");
  const stuck: Http = async () => ({ status: 200, json: async () => ({ state: "AWAITING_USDCX" }) });
  assert.equal((await waitOrder(stuck, "p", { tries: 3, sleep: async () => {} }))?.state, "AWAITING_USDCX");
});
