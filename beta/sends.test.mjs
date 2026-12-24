import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { Account } from "@provablehq/sdk/testnet.js";
import { sends } from "./sends.mjs";
import { settle } from "./pix-out.mjs";
import {
  EfiPix,
  idEnvioFor,
} from "../rota/packages/payout-adapters/src/efi.ts";
import { fromBase, initRamp } from "./topups.mjs";
import { pixKey } from "../src/pixRead.ts";
import { buildPixQr } from "../rota/packages/pix-qr/src/index.ts";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table users(id text primary key);insert into users values('u'),('v');create table wallets(uid text,address text)",
  );
  const source = new Account().toString(),
    dest = new Account().toString(),
    treasury = new Account().toString(),
    tx = "at1" + "a".repeat(58),
    destination = "test@example.org";
  db.prepare("insert into wallets values(?,?)").run("u", source);
  const network = new Map(),
    api = sends({
      db,
      auth: { address: (uid) => (uid === "u" ? source : dest) },
      chain: { canSign: true, enabled: true, rate: 500 },
      env: {
        PIX_OUT: "efi",
        PROVABLE_API_KEY: "test",
      },
      check: (v, n) => {
        if (!v) throw Error(String(n));
      },
      transport: async (url) =>
        new Response(
          JSON.stringify(
            url.endsWith("pubkey")
              ? { key_id: "k", public_key: "pk" }
              : { transaction: { id: tx } },
          ),
          { headers: { authorization: "test" } },
        ),
      read: (path) => network.get(path),
    });
  const p = {
    id: randomUUID(),
    kind: "aleo",
    source,
    dest,
    expectedUser: "u",
    units: 500000,
  };
  const call = (params = {}, submit = false) =>
    api.run(
      "u",
      "t",
      {
        ...p,
        ...params,
        ...(submit ? { key_id: "k", ciphertext: "encrypted" } : {}),
      },
      submit,
    );
  const accepted = async () => {
    network.set("/transaction/confirmed/" + tx, {
      status: "accepted",
      transaction: {
        id: tx,
        execution: {
          transitions: [
            {
              program: "test_usdcx_stablecoin.aleo",
              function: "transfer_private",
            },
          ],
        },
      },
    });
    await api.sync();
  };
  const pix = { kind: "pix", cents: 250, treasury, dest: destination };
  const ready = () =>
    db
      .prepare("insert into efi_ready values(1,?,?,?)")
      .run(Date.now(), treasury, destination);
  return { call, api, pix, p, db, accepted, ready, treasury, destination };
}
test("wallet sends require another Aleo address, bound session and on-chain acceptance", async () => {
  const { call, api, p, db, accepted } = setup();
  await assert.rejects(call({ dest: "123" }), /400/);
  await assert.rejects(call({ dest: p.source }), /400/);
  await assert.rejects(call({ expectedUser: "v" }), /403/);
  await call();
  await assert.rejects(call({ units: 15 }, true), /403/);
  await call({}, true);
  await assert.rejects(call({}, true), /409/);
  assert.equal(api.view("v").history.length, 0);
  await api.sync();
  assert.equal(api.view("u").history[0].state, "broadcast");
  await accepted();
  assert.equal(api.view("u").history[0].state, "accepted");
  db.close();
});
for (const fails of [false, true])
  test(
    "Pix gated by exact treasury record and Efí reconciliation " +
      (fails ? "with refund" : "on success"),
    async () => {
      const { call, api, pix, db, accepted, ready, treasury, destination, p } =
        setup();
      await assert.rejects(call(pix), /409/);
      ready();
      await assert.rejects(call({ ...pix, dest: "other" }), /409/);
      await assert.rejects(call({ ...pix, cents: 251 }), /400/);
      await call(pix);
      await call(pix, true);
      await accepted();
      let writes = 0,
        match = false;
      const id = idEnvioFor(p.id);
      const efi = new EfiPix(
        {
          env: "homolog",
          clientId: "test",
          clientSecret: "test",
          payerKey: "payer",
        },
        async (method, path, body) => {
          if (path === "/oauth/token")
            return { status: 200, json: { access_token: "test" } };
          if (method === "PUT") {
            writes++;
            assert.equal(path, "/v3/gn/pix/" + id);
            assert.equal(body.valor, "2.50");
            assert.equal(body.favorecido.chave, destination);
            throw Error("lost response");
          }
          assert.equal(path, "/v2/gn/pix/enviados/id-envio/" + id);
          return {
            status: 200,
            json: {
              idEnvio: id,
              valor: match ? "2.50" : "2.60",
              favorecido: { chave: destination },
              status: fails ? "NAO_REALIZADO" : "REALIZADO",
              endToEndId: "end",
            },
          };
        },
      );
      const step = (amount = 500000n, confirmed = false) =>
        settle(db, db.prepare("select * from sends").get(), {
          efi,
          treasury,
          destination,
          receipt: () => ({ amount }),
          refund: (addr) => {
            assert.equal(addr, p.source);
            return "at1" + "b".repeat(58);
          },
          confirm: () => confirmed,
        });
      const state = () => api.view("u").history[0].state;
      await step(1n);
      assert.equal(writes, 0);
      await assert.rejects(step(), /lost response/);
      await step();
      assert.equal(state(), "checking");
      match = true;
      await step();
      assert.equal(writes, 1);
      if (fails) {
        assert.equal(state(), "refund");
        await step();
        await step();
        assert.equal(state(), "sentback");
        await step(500000n, true);
        assert.equal(state(), "refunded");
      } else assert.equal(state(), "paid");
      db.close();
    },
  );
test("Base Sepolia operator funding needs a verified existing deposit and cannot be redirected or duplicated", async () => {
  const { db, p, treasury } = setup();
  initRamp(db);
  const hash = "0x" + "a".repeat(64),
    d = {
      treasury,
      provider: "base-sepolia",
      evm: "e",
      received: () => false,
      available: () => true,
    };
  const start = () => fromBase(db, d, hash, p.source, 1000000);
  await assert.rejects(start());
  d.received = () => true;
  const first = await start();
  assert.equal(first.stage, "base");
  assert.equal((await start()).id, first.id);
  await assert.rejects(fromBase(db, d, hash, p.source, 2000000));
  await assert.rejects(fromBase(db, d, hash, p.dest, 1000000));
  db.close();
});
test("extract static Pix key only after validating the QR", () => {
  const code = buildPixQr({
    key: "test@example.org",
    amount_brl_cents: 250n,
    name: "TESTE",
    city: "PARATY",
  });
  assert.equal(pixKey(code), "test@example.org");
  assert.throws(() => pixKey(code.replace("2.50", "3.50")));
});

import { makeProveRelay } from "../rota/apps/api/src/prove-relay.mjs";
for (const key of [undefined, "only-on-server"]) {
  test(
    "Provable Testnet encrypted transfer " +
      (key ? "with optional key" : "on free tier"),
    async () => {
      const calls = [];
      const relay = makeProveRelay(
        { PROVABLE_API_KEY: key },
        async (url, options) => {
          calls.push(url);
          assert.equal(options.headers["x-api-key"], key);
          assert.equal(options.headers.Authorization, undefined);
          assert.equal(options.redirect, "error");
          if (url.endsWith("/pubkey"))
            return Response.json(
              { key_id: "k", public_key: "pub" },
              { headers: { "set-cookie": "route=one; Path=/; HttpOnly" } },
            );
          assert.equal(options.headers.Cookie, "route=one");
          assert.deepEqual(JSON.parse(options.body), {
            key_id: "k",
            ciphertext: "encrypted",
          });
          return Response.json({ transaction: { id: "tx" } });
        },
      );
      assert.equal(relay.config().enabled, true);
      assert.deepEqual((await relay.pubkey()).body, {
        key_id: "k",
        public_key: "pub",
      });
      await relay.submit({
        key_id: "k",
        ciphertext: "encrypted",
        kind: "authorization",
      });
      assert.deepEqual(calls, [
        "https://api.provable.com/prove/testnet/pubkey",
        "https://api.provable.com/prove/testnet/prove/authorization",
      ]);
    },
  );
}
