import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  encodeEventTopics,
  encodeAbiParameters,
  zeroAddress,
  erc20Abi,
} from "viem";
import {
  client,
  configured,
  stepPods,
  PBRL,
  PATH,
  mintVerified,
} from "./pods.mjs";
import { topups, advance } from "./topups.mjs";
import { publishPool } from "./pool.mjs";
import { start } from "./server.mjs";
const evm = "0x" + "a".repeat(40),
  hash = "0x" + "3".repeat(64);
const address = (id) => "aleo1" + id.repeat(58);
const env = {
  PIX_RAMP: "pods",
  ORIGIN: "https://example.org",
  PODS_API_BASE_URL: "https://staging.example.org",
  PODS_API_KEY: "test-only",
  PODS_WEBHOOK_SECRET: "whsec_" + randomBytes(32).toString("hex"),
  PODS_KYC_USER_ID: "kyc",
  PODS_SANDBOX_WALLETS: ["b", "c"].map((x) => "0x" + x.repeat(40)).join(","),
  POOL_ADDRESSES: ["a", "b"].map(address).join(","),
  POOL_TOTAL_MICRO: "20000000",
  POOL_USER_MICRO: "10000000",
};
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table users(id text primary key);insert into users values('a'),('b')",
  );
  const r = topups(
    db,
    true,
    (ok, n) => {
      if (!ok) throw Error(String(n));
    },
    { address },
    env,
    () => ({ cents: 500, date: "today" }),
  );
  publishPool(db, { evm, treasury: "t" }, 6000000n);
  db.prepare("insert into ramp_live values(2,?)").run(Date.now());
  for (const uid of ["a", "b"]) {
    r.verify(uid, { address: address(uid), expectedUser: uid, consent: true });
    db.prepare(
      "update pods_people set profile=?,state='approved' where uid=?",
    ).run(uid, uid);
  }
  const open = (id, source = "pods") =>
    r.open(id, {
      expectedUser: id,
      address: address(id),
      amount: 1500,
      source,
      gross: 3000000,
      rate: 500,
      date: "today",
      previous: null,
    }).id;
  const row = (id) => db.prepare("select * from topups where id=?").get(id);
  const api = {
    profile: "p",
    quote: async (o) => ({
      id: o.id,
      action: o.id,
      expires: Date.now() + 600000,
    }),
    confirm: async () => {},
    status: async (id) => ({
      id,
      status: "fulfilled",
      destinationTxHash: hash,
    }),
  };
  const step = (id, v = async () => true) => stepPods(db, row(id), api, v);
  const pay = (id, u) => r.pay(u, { id, expectedUser: u });
  return { db, open, row, api, step, pay, r };
}
test("Pods staging validates approved profile, exact pBRL quote and sandbox only", async () => {
  assert(!configured({ ...env, PODS_API_BASE_URL: "" }));
  assert(
    !configured({ ...env, PODS_API_BASE_URL: "https://api.pods.finance" }),
  );
  let destination = evm,
    approved = true;
  const api = client(env, async (url, opts) => {
    const u = new URL(url);
    assert.equal(opts.headers["x-api-key"], env.PODS_API_KEY);
    assert.equal(opts.redirect, "error");
    if (u.pathname === "/api/v1/kyc/status")
      return Response.json({
        status: "approved",
        walletAddress: evm,
        kycUserId: "kyc",
        brlaEnabled: approved,
      });
    if (u.pathname.endsWith("confirmed")) {
      assert.deepEqual(JSON.parse(opts.body), {
        quoteId: "q",
        kycUserId: "kyc",
      });
      return Response.json({});
    }
    assert.equal(u.searchParams.get("webhookURL"), env.ORIGIN + PATH);
    assert.equal(u.searchParams.get("amountIn"), "1500");
    return Response.json({
      quote: {
        id: "q",
        originChain: "fiat",
        destinationChain: "base-sepolia",
        chainIdOut: 84532,
        destinationAddress: destination,
        status: "pending",
        tokenIn: { symbol: "BRL", decimals: 2, amount: "1500" },
        tokenOut: {
          contract: PBRL,
          decimals: 18,
          amount: "15000000000000000000",
        },
      },
      paymentInstructions: {
        method: "PIX SANDBOX",
        pix: { copyPaste: "sandbox-only-dont-pay-it:q" },
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  const order = { cents: 1500, evm };
  assert.equal((await api.quote(order)).id, "q");
  await api.confirm("q");
  destination = zeroAddress;
  await assert.rejects(api.quote(order));
  destination = evm;
  approved = false;
  await assert.rejects(api.quote(order));
});
test("Two simultaneous identical amounts reserve liquidity separately. One mint cannot activate both", async () => {
  const { db, r, open, step, pay, row } = setup();
  assert.throws(() => open("a", "base-pool-v1"));
  const a = open("a"),
    b = open("b");
  assert.equal(r.view("a").pool.maxCents, 0);
  await step(a);
  await step(b);
  assert.throws(() => pay(a, "b"));
  pay(a, "a");
  assert.throws(() => pay(a, "a"));
  pay(b, "b");
  await step(a);
  await step(b);
  await step(a);
  assert.equal(row(a).stage, "base");
  await assert.rejects(step(b), /UNIQUE/);
  assert.equal(row(b).stage, "pods_check");
  await advance(db, row(a), {
    provider: "base-pool-v1",
    evm,
    treasury: "t",
    available: async () => true,
    burn: async (amount) => {
      assert.equal(amount, 3000000n);
      return "burn";
    },
  });
  assert.equal(row(a).stage, "burn");
  db.close();
});
test("Uncertain POST never retried, no verified mint means no release", async () => {
  const { db, api, open, step, pay, row } = setup();
  const a = open("a");
  await step(a);
  pay(a, "a");
  let attempts = 0;
  api.confirm = async () => {
    attempts++;
    throw Error("dropped");
  };
  await assert.rejects(step(a));
  await step(a, async () => false);
  await step(a);
  assert.equal(attempts, 1);
  assert.equal(row(a).stage, "pods_check");
  db.close();
});
test("Expired quote is not a closed payment before the Pix deadline; refund releases capacity", async () => {
  const { db, api, open, step, pay, row, r } = setup();
  const a = open("a");
  await step(a);
  pay(a, "a");
  await step(a);
  api.status = async (id) => ({ id, status: "expired" });
  await step(a);
  assert.equal(row(a).stage, "pods_check");
  db.exec("update pods_orders set nextCheck=0");
  api.status = async (id) => ({ id, status: "refunded" });
  await step(a);
  assert.equal(row(a).stage, "closed");
  assert.equal(r.view("a").pool.maxCents, 3000);
  db.close();
});
test("Only finalized matching pBRL delivery on Base Sepolia counts", async () => {
  const log = {
    address: PBRL,
    topics: encodeEventTopics({
      abi: erc20Abi,
      eventName: "Transfer",
      args: { from: zeroAddress, to: evm },
    }),
    data: encodeAbiParameters([{ type: "uint256" }], [15n * 10n ** 18n]),
  };
  const base = {
    getChainId: async () => 84532,
    getTransactionReceipt: async () => ({
      transactionHash: hash,
      status: "success",
      blockNumber: 7n,
      blockHash: hash,
      logs: [log],
    }),
    getBlock: async () => ({ number: 7n, hash, timestamp: 22n }),
  };
  assert(await mintVerified(base, { evm, cents: 1500, created: 21000 }, hash));
  assert(
    !(await mintVerified(base, { evm, cents: 1501, created: 21000 }, hash)),
  );
  log.topics = encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from: "0x" + "b".repeat(40), to: evm },
  });
  assert(await mintVerified(base, { evm, cents: 1500, created: 21000 }, hash));
  assert(
    !(await mintVerified(
      base,
      { evm, cents: 1500, created: 21000, legacyToken: true },
      hash,
    )),
  );
  log.topics = encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from: evm, to: evm },
  });
  assert(
    !(await mintVerified(base, { evm, cents: 1500, created: 21000 }, hash)),
  );
  log.address = zeroAddress;
  assert(
    !(await mintVerified(base, { evm, cents: 1500, created: 21000 }, hash)),
  );
});
test("HTTPS proxy webhook route verifies raw bytes, timestamps and retries without a login or credit", async () => {
  const dir = mkdtempSync(tmpdir() + "/ytpods-");
  const { server, db } = start({ dir, env });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const body =
    '{"messageType":"ACTION_UPDATE", "data":{"id":"action","status":"SUCCESS"}}';
  const send = async (content, offset = 0) => {
    const ts = String(Math.floor(Date.now() / 1000) + offset);
    const mac = createHmac("sha256", env.PODS_WEBHOOK_SECRET)
      .update(ts + ".event1." + body)
      .digest("hex");
    return (
      await fetch("http://127.0.0.1:" + server.address().port + PATH, {
        method: "POST",
        body: content,
        headers: {
          "Content-Type": "application/json",
          "X-Deframe-Webhook-Id": "event1",
          "X-Deframe-Webhook-Timestamp": ts,
          "X-Deframe-Webhook-Signature": "v1=" + mac,
        },
      })
    ).status;
  };
  try {
    assert.equal(await send(body + " "), 401);
    assert.equal(await send(body, -400), 401);
    assert.equal(await send(body), 200);
    assert.equal(await send(body), 200);
    assert.equal(db.prepare("select count(*) n from pods_events").get().n, 1);
    assert.equal(db.prepare("select count(*) n from topups").get().n, 0);
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("Sandbox BRL 10 minimum enforced on server", () => {
  const { r, db } = setup();
  const order = {
    expectedUser: "a",
    address: address("a"),
    source: "pods",
    rate: 500,
    date: "today",
    previous: null,
  };
  assert.throws(
    () => r.open("a", { ...order, amount: 999, gross: 1998000 }),
    /400/,
  );
  assert(r.open("a", { ...order, amount: 1000, gross: 2000000 }).id);
  db.close();
});
import { processKyc } from "./kyc.mjs";
test("Hosted sandbox, separate users, consent and server-only approval", async () => {
  const { r, db, open } = setup();
  db.exec("delete from pods_people");
  const data = { address: address("a"), expectedUser: "a", consent: true };
  assert.throws(() => r.verify("b", data));
  assert.throws(() => r.verify("a", { ...data, consent: false }));
  r.verify("a", data);
  assert.throws(() => r.verify("a", data));
  assert.throws(() => open("a"), /403/);
  let state = "created",
    wallet,
    posts = 0;
  const call = async (path, body) => {
    if (path.endsWith("/sessions")) {
      posts++;
      assert.match(body.cpf, /^\d{11}$/);
      assert.match(body.email, /@example.org$/);
      wallet = body.walletAddress;
      return { kycUserId: "one", status: state };
    }
    if (body) {
      assert.equal(body.kycUserId, "one");
      state = path.split("/").pop();
      return {};
    }
    return {
      status: state,
      kycUserId: "one",
      walletAddress: wallet,
      brlaEnabled: true,
    };
  };
  for (let i = 0; i < 3; i++) await processKyc(db, env, call);
  assert.equal(state, "approved");
  assert.throws(() => open("a"));
  await processKyc(db, env, call);
  assert.equal(posts, 1);
  assert.equal(r.view("a").kyc, "approved");
  assert.equal(r.view("b").kyc, "start");
  assert.throws(() => open("b"));
  const id = open("a");
  assert.equal(
    db.prepare("select wallet from pods_binding where id=?").get(id).wallet,
    wallet,
  );
  assert(!JSON.stringify(r.view("a")).includes(wallet));
  db.close();
});
test("KYC never assumes approval or blindly resubmits hosted creation", async () => {
  for (const reason of ["timeout", "wallet", "brl", "profile", "rejected"]) {
    const { db, r, open } = setup();
    db.exec("update pods_people set state='pending' where uid='a'");
    if (reason === "timeout")
      db.exec(
        "update pods_people set profile=null,state='queued' where uid='a'",
      );
    const call = async () => {
      if (reason === "timeout") throw Error();
      return {
        kycUserId: reason === "profile" ? "b" : "a",
        status: reason === "rejected" ? "rejected" : "approved",
        walletAddress: "0x" + (reason === "wallet" ? "c" : "b").repeat(40),
        brlaEnabled: reason !== "brl",
      };
    };
    await processKyc(db, env, call);
    assert(["review", "blocked"].includes(r.view("a").kyc));
    assert.throws(() => open("a"));
    assert.throws(() =>
      r.verify("a", {
        address: address("a"),
        expectedUser: "a",
        consent: true,
      }),
    );
    db.close();
  }
});
