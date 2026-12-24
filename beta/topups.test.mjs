import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { topups, advance } from "./topups.mjs";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table users(id text primary key);insert into users values('buyer'),('other')",
  );
  const r = topups(
    db,
    true,
    (ok, n) => {
      if (!ok) throw Error(String(n));
    },
    { address: (uid) => uid + "Wallet" },
  );
  const open = (uid) =>
    r.open(uid, {
      expectedUser: uid,
      address: uid + "Wallet",
      amount: 5000,
      previous: null,
    });
  assert.throws(() => open("buyer"), /503/);
  db.prepare("insert into ramp_live values(1,?)").run(Date.now());
  open("buyer");
  assert.throws(() => open("buyer"), /409/);
  assert.equal(r.view("other").order, undefined);
  const row = () => db.prepare("select * from topups where uid=?").get("buyer");
  const d = {
    provider: "sandbox",
    evm: "evm",
    treasury: "reserve",
    quote: (id) => ({
      id,
      pix: "test",
      micro: 10000000,
      expires: Date.now() + 60000,
    }),
    status: (id) => ({ id, status: "fulfilled", hash: "0x01" }),
    received: () => true,
    burn: () => "burn",
    attest: () => ({}),
    receive: () => "arc",
    height: () => 3000,
    deposit: () => "deposit",
    record: () => ({ tx: "mint", amount: 9900000n, plaintext: "private" }),
    transfer: (addr, n, record) => {
      assert.deepEqual([addr, n, record], ["buyerWallet", 9900000n, "private"]);
      return "at1" + "x".repeat(58);
    },
    confirm: () => true,
  };
  return {
    db,
    r,
    open,
    row,
    d,
    tick: (patch = {}) => advance(db, row(), { ...d, ...patch }),
  };
}
test("Pix and treasury must be verified independently before private delivery", async () => {
  const { db, r, open, row, d, tick } = setup();
  await tick();
  await tick({ received: () => false });
  assert.equal(row().stage, "pix");
  await tick();
  open("other");
  const other = () =>
    db.prepare("select * from topups where uid='other'").get();
  await advance(db, other(), d);
  await assert.rejects(advance(db, other(), d), /UNIQUE/);
  await tick();
  await tick({ attest: () => null });
  assert.equal(row().stage, "burn");
  await tick();
  await tick();
  await tick({ record: () => null });
  assert.equal(row().stage, "bridge");
  await tick();
  await tick({ record: () => ({ tx: "wrong", amount: 9900000n }) });
  assert.equal(row().stage, "treasury");
  await tick();
  await tick({ confirm: () => false });
  assert.equal(row().stage, "sent");
  await tick();
  assert.equal(r.view("buyer").order.stage, "done");
  assert.equal(r.view("buyer").order.mint, undefined);
  db.close();
});
test("unknown broadcast blocks replay including concurrent execution", async () => {
  const { tick, row, db } = setup();
  await tick();
  await tick();
  let calls = 0;
  const send = () =>
    tick({
      burn: () => {
        calls++;
        throw Error("unknown");
      },
    });
  await Promise.allSettled([send(), send()]);
  await send();
  assert.equal(calls, 1);
  assert.equal(row().pending, "base");
  db.close();
});
import { validPayload, matchesMint } from "./mint.mjs";
import { Account } from "@provablehq/sdk/testnet.js";
import { keccak256, toHex } from "viem";
import {
  XRESERVE,
  aleoAddressToBytes32,
} from "../rota/packages/ramp/src/xreserve.ts";
test("only an exact xReserve payload matches an Aleo private mint", () => {
  const a = new Account(),
    addr = a.toString(),
    bytes = Buffer.alloc(305);
  bytes.set(Buffer.from(aleoAddressToBytes32(addr).slice(2), "hex"), 76);
  bytes.writeUInt32BE(10002, 40);
  bytes.set(Buffer.from(XRESERVE.arc_testnet.usdc.slice(2), "hex"), 120);
  bytes[240] = 1;
  const payload = toHex(bytes);
  assert.equal(
    validPayload(
      { attestation: { payload, messageHash: keccak256(payload) } },
      addr,
    ),
    payload,
  );
  const proof = { payload, messageHash: keccak256(payload) };
  assert.equal(validPayload({ attestations: [null, proof] }, addr), payload);
  assert.equal(
    validPayload({ attestations: [{ ...proof, messageHash: "0x0" }] }, addr),
    undefined,
  );
  const other = toHex(Buffer.from(bytes).fill(1, 36, 37));
  assert.equal(
    validPayload(
      {
        attestations: [
          proof,
          { payload: other, messageHash: keccak256(other) },
        ],
      },
      addr,
    ),
    undefined,
  );
  const list = () => [
    {
      program: XRESERVE.arc_testnet.bridge,
      function: "mint_record",
      inputs: [
        {
          type: "public",
          value: "[" + Array.from(bytes, (v) => v + "u8").join(", ") + "]",
        },
      ],
    },
  ];
  assert.ok(matchesMint(list(), payload));
  bytes[204] = 1;
  assert.ok(!matchesMint(list(), payload));
  a.destroy();
});
import { transferEvent } from "./pool.mjs";
test("one batched partner transaction, two equal transfers, index required, replay blocked", async () => {
  const hash = "0x" + "a".repeat(64);
  const logs = [4, 8].map((logIndex) => ({
    address: "token",
    logIndex,
    args: { value: 10000000n, to: "evm" },
  }));
  const received = (_h, n, _created, index) =>
    transferEvent(logs, "token", "evm", n, index);
  const { db, open, d, row, tick } = setup();
  open("other");
  const other = () =>
    db.prepare("select * from topups where uid='other'").get();
  await tick();
  await advance(db, other(), { ...d, quote: () => d.quote("otherquote") });
  const provider = (logIndex) => ({
    ...d,
    received,
    status: (id) => ({ id, status: "fulfilled", hash, logIndex }),
  });
  await tick(provider());
  assert.equal(row().stage, "pix");
  await tick(provider(4));
  await assert.rejects(advance(db, other(), provider(4)), /UNIQUE/);
  await advance(db, other(), provider(8));
  assert.equal(row().base, hash + ":4");
  assert.equal(other().base, hash + ":8");
  assert.throws(
    () =>
      db
        .prepare(
          "insert into topups(id,uid,address,cents,created,base,stage) values('old','buyer','wallet',0,0,?,'done')",
        )
        .run(hash),
    /UNIQUE/,
  );
  db.close();
});
test("reconcile old sent deposits without replay, no credit on hash alone", async () => {
  const { db, r, row } = setup(),
    delivery = "at1" + "k".repeat(58);
  db.prepare("update topups set stage='sent',delivery=?").run(delivery);
  const tx = (status, id, fn) => ({
    status,
    transaction: {
      id,
      execution: {
        transitions: [{ program: "test_usdcx_stablecoin.aleo", function: fn }],
      },
    },
  });
  for (const res of [
    null,
    tx("rejected", delivery, "transfer_private"),
    tx("accepted", delivery, "other"),
    tx("accepted", "wrong", "transfer_private"),
  ]) {
    await r.reconcile(async () => res);
    assert.equal(row().stage, "sent");
    assert.deepEqual(r.view("buyer").deliveries, []);
  }
  await r.reconcile(async (path) =>
    path === "/transaction/confirmed/" + delivery
      ? tx("accepted", delivery, "transfer_private")
      : null,
  );
  assert.equal(row().stage, "done");
  assert.deepEqual(r.view("buyer").deliveries, [delivery]);
  assert.deepEqual(r.view("other").deliveries, []);
  let calls = 0;
  await r.reconcile(async () => {
    calls++;
  });
  assert.equal(calls, 0);
  db.close();
});
