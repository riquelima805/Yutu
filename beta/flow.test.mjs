import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { start } from "./server.mjs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
const origin = "http://localhost:4000",
  key = randomUUID() + randomUUID();
import { Account as SignupAccount } from "@provablehq/sdk/testnet.js";
async function proof(c, email, account = new SignupAccount()) {
  const { id, message } = await c("signupchallenge", { email });
  return {
    signupId: id,
    address: account.toString(),
    signature: account.sign(new TextEncoder().encode(message)).to_string(),
  };
}
async function setup(t, mode, options = {}) {
  const dir = mkdtempSync(tmpdir() + "/yutu-");
  let app, url;
  const mail = new Map();
  async function restart() {
    if (app) {
      await new Promise((r) => app.server.close(r));
      app.db.close();
    }
    app = start({
      ...options,
      dir,
      mode,
      key,
      deliver: async (msg) => mail.set(msg.email, msg.code),
    });
    app.server.listen(0, "127.0.0.1");
    await once(app.server, "listening");
    url = "http://127.0.0.1:" + app.server.address().port;
  }
  await restart();
  t.after(() => {
    app.server.close();
    app.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function client(service = false) {
    let cookie = "";
    return async (a, p = {}, status = 200) => {
      const res = await fetch(url + "/api/" + a, {
        method: "POST",
        headers: {
          origin,
          cookie,
          "content-type": "application/json",
          ...(service ? { authorization: "Bearer " + key } : {}),
        },
        body: JSON.stringify(p),
      });
      if (Array.isArray(status)) assert.ok(status.includes(res.status), a);
      else assert.equal(res.status, status, a);
      if (res.headers.has("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      return res.json();
    };
  }
  async function account(name) {
    const c = client();
    const wallet = await proof(c, name + "@example.org");
    await c("register", {
      ...wallet,
      name,
      email: name + "@example.org",
      password: "test-passphrase",
      accepted: true,
      admin: 1,
      partner: "approved",
    });
    await c("apply", { business: "Pending" }, 403);
    await c("sendcode");
    await c("verify", { code: mail.get(name + "@example.org") });
    const user = (await c("view")).user;
    assert.equal(user.address, wallet.address);
    c.id = user.id;
    // These older fixtures exercise migration and linking on pre-v29.6 accounts.
    app.db.prepare("delete from wallets where uid=?").run(c.id);
    return c;
  }
  const admin = await account("admin"),
    seller = await account("guide"),
    buyer = await account("tourist"),
    hotel = await account("hotel");
  await buyer("create", {}, 403);
  app.db.prepare("UPDATE users SET admin=1 WHERE id=?").run(admin.id);
  for (const c of [seller, hotel]) {
    await c("apply", { business: "Test" });
    await buyer("approve", { id: c.id }, 403);
    await admin("approve", { id: c.id });
  }
  const create = async () => ({
    id: (
      await seller("create", {
        amount: 10001,
        title: "Tour",
        starts: Date.now() + 600000,
        hotel: hotel.id,
        bps: 2000,
      })
    ).code,
  });
  return {
    admin,
    seller,
    buyer,
    hotel,
    create,
    restart,
    client,
    mail,
    db: () => app.db,
    service: client(true),
    past: (b) =>
      app.db
        .prepare("UPDATE bookings SET starts=unixepoch()*1000-1000 WHERE id=?")
        .run(b.id),
  };
}
test("recovery consumes code once and expires other sessions", async (t) => {
  const { buyer, client, mail } = await setup(t, "sandbox");
  const email = "tourist@example.org",
    password = "new-strong-password";
  const alt = client(),
    visitor = client();
  await alt("login", { email, password: "test-passphrase" });
  await visitor("forgot", { email: "nobody@example.org" });
  await visitor("forgot", { email });
  const req = { email, password, code: mail.get(email) };
  await visitor("reset", { ...req, code: "00000000" }, 400);
  await visitor("reset", req);
  await visitor("reset", req, 400);
  assert.equal((await buyer("view")).user, undefined);
  assert.equal((await alt("view")).user, undefined);
  await visitor("login", { email, password: "test-passphrase" }, 401);
  await visitor("login", { email, password });
  assert.equal((await visitor("view")).user.id, buyer.id);
});
test("independent verification, five wrong attempts lock the code", async (t) => {
  const { client, mail } = await setup(t, "sandbox");
  const c = client(),
    email = "new@example.org";
  await c("register", {
    ...(await proof(c, email)),
    email,
    name: "User",
    password: "long-test-password",
    accepted: true,
  });
  await c("sendcode");
  await c("challenge", {}, 403);
  for (let i = 0; i < 5; i++) await c("verify", { code: "00000000" }, 400);
  await c("verify", { code: mail.get(email) }, 400);
  await c("sendcode");
  await c("verify", { code: mail.get(email) });
  assert.ok((await c("view")).user.verified);
});
test("wallet requires account-specific proof, survives restart, cannot be reused by another user", async (t) => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const { buyer, seller, restart } = await setup(t, "sandbox");
  const account = new Account(),
    address = account.toString();
  const sign = (m) => account.sign(new TextEncoder().encode(m)).to_string();
  const { message } = await buyer("challenge");
  await buyer("link", { address, signature: sign("other") }, 403);
  const signed = { address, signature: sign(message) };
  await buyer("link", signed);
  await buyer("link", signed, 409);
  await restart();
  assert.equal((await buyer("view")).user.address, address);
  assert.equal((await seller("view")).user.address, undefined);
  const c = await seller("challenge");
  await seller("link", signed, 403);
  await seller("link", { address, signature: sign(c.message) }, 409);
  account.destroy();
});
test("testnet checks terms, traveler, role, broadcasts and contract state independently of BRL", async (t) => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const env = {
    ALEO_TESTNET: "1",
    reference: { date: "test", at: Date.now(), cents: 500 },
    TEST_PLATFORM_ADDRESS: new Account().toString(),
    TEST_ARBITER_COMMITMENT: "1field",
    PROVABLE_API_KEY: "test",
  };
  let broadcast = "at1test";
  let raw = null,
    resolution = null;
  const read = async (path) =>
    path.includes("latest")
      ? 3000
      : path.includes("resolutions")
        ? resolution
        : raw;
  const transport = async (url) =>
    new Response(
      JSON.stringify(
        url.includes("pubkey")
          ? { public_key: "test", key_id: "abc" }
          : { transaction: { id: broadcast } },
      ),
      { headers: { authorization: "test" } },
    );
  const { seller, buyer, admin, db, restart, past } = await setup(
    t,
    "sandbox",
    { env, read, transport },
  );
  for (const c of [seller, buyer]) {
    const a = new Account(),
      { message } = await c("challenge");
    await c("link", {
      address: a.toString(),
      signature: a.sign(new TextEncoder().encode(message)).to_string(),
    });
    a.destroy();
  }
  const offer = {
    title: "Lagoa",
    starts: Date.now() + 500000,
    same: true,
    amount: 15000,
    chain: true,
  };
  async function create() {
    const b = { id: (await seller("create", offer)).code };
    raw = null;
    const publish = { ...b, fn: "create_booking" };
    await buyer("pubkey", publish, 403);
    await seller("pubkey", publish);
    broadcast = "at1" + randomUUID().replaceAll("-", "");
    await seller("submit", { ...publish, key_id: "abc", ciphertext: "test" });
    await seller("syncchain", b);
    assert.equal((await seller("view")).bookings[0].state, "draft");
    return b;
  }
  const b = await create();
  function snapshot(b, status, over = {}) {
    const z = {
      ...JSON.parse(
        db().prepare("SELECT terms FROM chains WHERE ref=?").get(b.id).terms,
      ),
      ...over,
    };
    return `{ status: ${status}u8, terms: { amount: ${z.amount}u128, deadline_cancel: ${z.cancel}u32, deadline_confirm: ${z.confirm}u32, contest_window: ${z.window}u32, penalty_bps: 0u16, split_commitment: ${z.commit}, arbiter_commitment: ${z.arbiter} }, operator_commitment: ${z.operator}, traveler_commitment: ${z.traveler || "0field"}, operator_confirmed_at: 0u32 }`;
  }
  raw = snapshot(b, 1, { amount: 5 });
  await seller("syncchain", b, 409);
  raw = snapshot(b, 1);
  await seller("syncchain", b);
  const { chain } = await buyer("preview", b);
  assert.equal(chain.amount, 30000000);
  assert.equal(chain.op, undefined);
  await buyer("claim", b);
  await buyer("pay", b, 403);
  await buyer("pubkey", { ...b, fn: "fund_booking" });
  await buyer(
    "submit",
    { ...b, fn: "fund_booking", key_id: "abc", ciphertext: "test" },
    409,
  );
  broadcast = "at1fund";
  await buyer("pubkey", { ...b, fn: "fund_booking" });
  await buyer("submit", {
    ...b,
    fn: "fund_booking",
    key_id: "abc",
    ciphertext: "test",
  });
  raw = snapshot(b, 2, { traveler: "0field" });
  await buyer("pubkey", { ...b, fn: "fund_booking" }, 409);
  await buyer("syncchain", b, 409);
  raw = snapshot(b, 2);
  await buyer("syncchain", b);
  await seller("perform", b, 403);
  await admin("refund", b, 403);
  await restart();
  past(b);
  await seller("pubkey", { ...b, fn: "operator_confirm" }, 403);
  await seller("checkin", {
    code: (await buyer("view")).bookings.find((i) => i.id === b.id).voucher,
  });
  await seller("pubkey", { ...b, fn: "operator_confirm" });
  raw = snapshot(b, 6);
  await seller("syncchain", b);
  await buyer("pubkey", { ...b, fn: "confirm_and_release" });
  assert.equal(
    (await buyer("splitinputs", { ...b, expectedUser: buyer.id })).split.bps2,
    4500,
  );
  raw = snapshot(b, 3);
  await buyer("syncchain", b);
  await buyer("syncchain", b);
  const v = await buyer("view");
  assert.equal(v.bookings[0].state, "released");
  assert.equal(v.bookings[0].chain.history.length, 4);
  assert.equal((await seller("view")).bookings[0].chain.payout, 27000000);
  assert.equal((await seller("view")).balance, undefined);
  assert.equal((await admin("view")).dashboard.stats.volume, 0);
  raw = snapshot(b, 2);
  await buyer("syncchain", b, 409);
  const c = { id: (await seller("create", offer)).code };
  raw = snapshot(c, 1);
  await seller("syncchain", c);
  await buyer("claim", c);
  raw = snapshot(c, 2);
  await buyer("syncchain", c);
  await buyer("pubkey", { ...c, fn: "cancel_booking" });
  raw = snapshot(c, 4);
  await buyer("syncchain", c);
  assert.equal((await buyer("view")).bookings[0].state, "refunded");
  assert.equal((await buyer("view")).balance, undefined);
  const dispute = { id: (await seller("create", offer)).code };
  raw = snapshot(dispute, 1);
  await seller("syncchain", dispute);
  await buyer("claim", dispute);
  raw = snapshot(dispute, 5);
  await buyer("syncchain", dispute);
  raw = snapshot(dispute, 8);
  await buyer("syncchain", dispute, 409);
  resolution =
    "{ refund_bps: 5000u16, providers_paid: false, traveler_paid: false }";
  await buyer("syncchain", dispute);
  await buyer("pubkey", { ...dispute, fn: "claim_refund" });
  resolution = resolution.replace(
    "traveler_paid: false",
    "traveler_paid: true",
  );
  await buyer("syncchain", dispute);
  await buyer("pubkey", { ...dispute, fn: "claim_refund" }, 403);
  raw = snapshot(dispute, 9);
  await buyer("syncchain", dispute, 409);
  resolution = resolution.replace(
    "providers_paid: false",
    "providers_paid: true",
  );
  await buyer("syncchain", dispute);
  assert.equal((await buyer("view")).bookings[0].state, "settled");
});
const tour = (capacity = 3) => ({
  title: "Baía de Paraty",
  description: "Circuito de barco",
  meeting: "Cais",
  category: "sea",
  photo: "barco",
  adult: 6500,
  child: 2000,
  duration: 90,
  same: true,
  slots: [{ starts: Date.now() + 3600000, capacity }],
});
test("saved trips persist per user, reject invalid offers and follow visibility", async (t) => {
  const { seller, buyer, admin, restart } = await setup(t, "sandbox");
  const { id } = await seller("publish", tour());
  await buyer("favorite", { id, saved: "true" }, 400);
  await buyer("favorite", { id: "missing", saved: true }, 404);
  await buyer("favorite", { id, saved: true });
  await buyer("favorite", { id, saved: true });
  await restart();
  assert.equal((await buyer("view")).catalog[0].favorite, 1);
  assert.equal((await admin("view")).catalog[0].favorite, 0);
  await admin("favorite", { id, saved: false });
  assert.equal((await buyer("view")).catalog[0].favorite, 1);
  await seller("visibility", { id, active: false });
  assert.equal((await buyer("view")).catalog.length, 0);
  await buyer("favorite", { id, saved: true }, 404);
  await buyer("favorite", { id, saved: false });
  await seller("visibility", { id, active: true });
  assert.equal((await buyer("view")).catalog[0].favorite, 0);
});

test("private protocols require reauthentication, owner isolation and human review", async (t) => {
  const { buyer, seller, admin, restart, db } = await setup(t, "sandbox");
  const p = {
    expectedUser: buyer.id,
    password: "test-passphrase",
    kind: "erase",
  };
  await buyer("privacyrequest", { ...p, password: "wrong" }, 403);
  await buyer("privacyrequest", { ...p, expectedUser: seller.id }, 403);
  const { id } = await buyer("privacyrequest", p);
  await buyer("privacyrequest", p, 409);
  assert.equal((await seller("view")).requests.length, 0);
  await seller("withdrawprivacy", { id, expectedUser: seller.id }, 403);
  const review = { id, expectedUser: admin.id, status: "review", version: 2 };
  await admin("grantstaff", {
    expectedUser: admin.id,
    id: seller.id,
    email: "guide@example.org",
  });
  await seller("privacyreview", { ...review, expectedUser: seller.id }, 403);
  assert.equal((await admin("view")).privacyQueue[0].id, id);
  await admin("privacyreview", { ...review, status: "replied" }, 409);
  await admin("privacyreview", review);
  await buyer("withdrawprivacy", { id, expectedUser: buyer.id }, 409);
  await admin("privacyreview", { ...review, status: "replied" }, 400);
  const answer = "O cadastro continua ativo para revisão.";
  await admin("privacyreview", { ...review, status: "replied", answer });
  await admin("privacyreview", review, 409);
  await restart();
  assert.equal(
    (await buyer("privacydetail", { id, expectedUser: buyer.id })).history.at(
      -1,
    ).body,
    answer,
  );
  assert.equal(
    (await buyer("exportdata", { expectedUser: buyer.id })).privacy[0].answer,
    answer,
  );
  assert.deepEqual(
    (await seller("exportdata", { expectedUser: seller.id })).privacy,
    [],
  );
  assert.ok(!JSON.stringify(await seller("view")).includes(answer));
  assert.equal((await admin("view")).privacyQueue.length, 0);
  assert.ok(
    !JSON.stringify(db().prepare("SELECT * FROM audit").all()).includes(answer),
  );
  const r = await buyer("privacyrequest", p);
  await buyer("withdrawprivacy", { id: r.id, expectedUser: buyer.id });
  assert.equal((await buyer("view")).requests[0].status, "withdrawn");
  const own = await admin("privacyrequest", { ...p, expectedUser: admin.id });
  await admin("privacyreview", { ...review, id: own.id }, 403);
});
test("exclusive review, private clarification, stale answers, lost session and reassignment", async (t) => {
  const { admin, buyer, hotel, seller, db, restart } = await setup(
    t,
    "sandbox",
  );
  db().prepare("UPDATE users SET admin=1 WHERE id=?").run(hotel.id);
  const { id } = await buyer("privacyrequest", {
    kind: "correct",
    password: "test-passphrase",
    expectedUser: buyer.id,
  });
  const claim = (c) =>
    c(
      "privacyreview",
      { id, status: "review", expectedUser: c.id },
      [200, 409],
    );
  await Promise.all([claim(admin), claim(hotel)]);
  const [a, b] = (await admin("view")).privacyQueue[0].mine
    ? [admin, hotel]
    : [hotel, admin];
  assert.equal((await b("view")).privacyQueue[0].mine, false);
  const question = {
    id,
    expectedUser: a.id,
    status: "question",
    version: 2,
    answer: "Qual campo deseja corrigir?",
  };
  await b("privacyreview", { ...question, expectedUser: b.id }, 403);
  await a("privacyreview", question);
  await a("privacyreview", { ...question, status: "replied" }, 409);
  assert.ok(!JSON.stringify(await b("view")).includes(question.answer));
  const reply = {
    id,
    version: 3,
    answer: "O campo de nome comercial.",
    expectedUser: buyer.id,
  };
  await seller("clarifyprivacy", { ...reply, expectedUser: seller.id }, 403);
  await buyer("clarifyprivacy", reply);
  await buyer("clarifyprivacy", reply, 409);
  await restart();
  await a("privacyreview", question, 409);
  await a("privacyreview", { ...question, version: 4 });
  await buyer("clarifyprivacy", reply, 409);
  db().prepare("UPDATE users SET admin=0 WHERE id=?").run(a.id);
  await claim(b);
  await buyer("clarifyprivacy", { ...reply, version: 6 });
  await b("privacyreview", {
    id,
    status: "replied",
    answer: "A revisão foi registrada.",
    version: 7,
    expectedUser: b.id,
  });
  const events = (await buyer("privacydetail", { id, expectedUser: buyer.id }))
    .history;
  assert.deepEqual(
    events.map((e) => e.kind),
    [
      "open",
      "review",
      "question",
      "clarified",
      "question",
      "review",
      "clarified",
      "replied",
    ],
  );
  assert.equal(
    (await buyer("exportdata", { expectedUser: buyer.id })).privacy[0].history
      .length,
    8,
  );
  await buyer("logout");
  await buyer("clarifyprivacy", reply, 401);
});
test("five item queue and recovery of v26 protocols", async (t) => {
  const { admin, buyer, seller, restart, db } = await setup(t, "sandbox");
  for (const uid of [buyer.id, seller.id])
    for (const kind of ["access", "erase", "correct"])
      db()
        .prepare(
          "INSERT INTO privacy_requests VALUES(?,?,?,'review',10,20,NULL)",
        )
        .run(randomUUID(), uid, kind);
  await restart();
  const first = await admin("view"),
    last = await admin("view", { queuePage: 9 });
  assert.equal(first.privacyQueue.length, 5);
  assert.equal(last.queuePage, 1);
  assert.equal(last.privacyQueue.length, 1);
  assert.equal(
    new Set([...first.privacyQueue, ...last.privacyQueue].map((r) => r.id))
      .size,
    6,
  );
  await admin("privacyreview", {
    expectedUser: admin.id,
    id: last.privacyQueue[0].id,
    status: "review",
  });
  await admin("view", { queuePage: -1 }, 400);
});
test("handoff is atomic, preserves a question and restricts notice links and messages", async (t) => {
  const { admin, buyer, hotel, seller, db, restart } = await setup(
    t,
    "sandbox",
  );
  db()
    .prepare("UPDATE users SET admin=1 WHERE id IN (?,?)")
    .run(hotel.id, buyer.id);
  const { id } = await buyer("privacyrequest", {
    kind: "correct",
    password: "test-passphrase",
    expectedUser: buyer.id,
  });
  const base = { id, expectedUser: admin.id };
  await admin("privacyreview", { ...base, status: "review" });
  const answer = "Informe o campo que deseja corrigir.";
  await admin("privacyreview", {
    ...base,
    status: "question",
    answer,
    version: 2,
  });
  const q = { ...base, recipient: hotel.id, version: 3 };
  for (const c of [buyer, admin, seller])
    await admin("transferprivacy", { ...q, recipient: c.id }, 403);
  await admin("transferprivacy", { ...q, version: 2 }, 409);
  assert.deepEqual(
    (await admin("privacydetail", base)).candidates.map((x) => x.id),
    [hotel.id],
  );
  await Promise.all([1, 2].map(() => admin("transferprivacy", q, [200, 403])));
  assert.equal(
    db()
      .prepare(
        "SELECT count(*) n FROM privacy_handoffs WHERE sender=? AND recipient=?",
      )
      .get(admin.id, hotel.id).n,
    1,
  );
  await restart();
  await admin("privacydetail", base, 403);
  await admin(
    "privacyreview",
    { ...base, status: "replied", answer, version: 4 },
    403,
  );
  const v = await hotel("view"),
    notice = v.notices.find((n) => n.kind === "privacy_assigned").id;
  assert.ok(!JSON.stringify(v).includes(answer));
  assert.ok(!JSON.stringify(await buyer("view")).includes(answer));
  await seller("privacydetail", { expectedUser: seller.id, notice }, 403);
  await hotel("privacydetail", { expectedUser: buyer.id, notice }, 403);
  const detail = await hotel("privacydetail", {
    expectedUser: hotel.id,
    notice,
  });
  assert.equal(detail.history[2].body, answer);
  assert.equal(detail.history[3].kind, "transferred");
  const ownNotice = (await buyer("view")).notices.find(
    (n) => n.kind === "privacy_transferred",
  );
  assert.equal(ownNotice.linked, 1);
  assert.equal(
    (
      await buyer("privacydetail", {
        expectedUser: buyer.id,
        notice: ownNotice.id,
      })
    ).id,
    id,
  );
  await buyer("clarifyprivacy", {
    id,
    version: 4,
    answer: "É o nome do estabelecimento.",
    expectedUser: buyer.id,
  });
  await hotel("privacyreview", {
    id,
    version: 5,
    expectedUser: hotel.id,
    status: "replied",
    answer: "Resposta registrada pelo responsável.",
  });
  await hotel("privacydetail", { expectedUser: hotel.id, notice }, 403);
});
test("personal pagination keeps active kinds across pages and excludes message bodies", async (t) => {
  const { db, buyer } = await setup(t, "sandbox");
  for (let i = 0; i < 7; i++)
    db()
      .prepare("INSERT INTO privacy_requests VALUES(?,?,?, ?,?,?,?)")
      .run(
        randomUUID(),
        buyer.id,
        "erase",
        i ? "replied" : "open",
        i,
        i,
        "Texto confidencial",
      );
  const a = await buyer("view"),
    b = await buyer("view", { requestPage: 999 });
  assert.equal(a.requests.length, 5);
  assert.equal(b.requests.length, 2);
  assert.deepEqual(a.activeKinds, ["erase"]);
  assert.ok(!JSON.stringify(a).includes("Texto confidencial"));
  assert.equal(b.requestPage, 1);
  await buyer("view", { requestPage: -1 }, 400);
});
test("catalog Testnet: reserved buyer, fixed quote, one debit attempt, admission and private split", async (t) => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const env = {
    ALEO_TESTNET: "1",
    PIX_RAMP: "testnet",
    reference: { date: "test", at: Date.now(), cents: 500 },
    TEST_PLATFORM_ADDRESS: new Account().toString(),
    TEST_ARBITER_COMMITMENT: "1field",
    PROVABLE_API_KEY: "test",
  };
  const network = new Map();
  const read = async (path) =>
    path.includes("latest")
      ? 3000
      : (network.get(path.split("/").at(-1)) ?? null);
  const transport = async (url) =>
    new Response(
      JSON.stringify(
        url.includes("pubkey")
          ? { public_key: "test", key_id: "abc" }
          : { transaction: { id: "at1mock" } },
      ),
      { headers: { authorization: "test" } },
    );
  const { buyer, admin, seller, hotel, db, restart, past } = await setup(
    t,
    "sandbox",
    { env, read, transport },
  );
  async function link(c) {
    const a = new Account(),
      { message } = await c("challenge");
    await c("link", {
      address: a.toString(),
      signature: a.sign(new TextEncoder().encode(message)).to_string(),
    });
    a.destroy();
  }
  const tourRef = await seller("publish", {
    ...tour(1),
    adult: 10000,
    same: false,
    hotel: hotel.id,
    bps: 1250,
  });
  const slot = (await buyer("view")).catalog[0].slots[0];
  const p = {
    id: slot.id,
    adults: 1,
    children: 0,
    total: 10000,
    request: randomUUID(),
    chain: true,
    rate: 500,
  };
  await buyer("reserve", p, 403);
  await link(buyer);
  const topup = {
    amount: 5000,
    expectedUser: buyer.id,
    address: (await buyer("view")).user.address,
    previous: null,
  };
  await buyer("topup", topup, 503);
  db().prepare("insert into ramp_live values (1,?)").run(Date.now());
  await buyer("topup", { ...topup, address: env.TEST_PLATFORM_ADDRESS }, 403);
  await buyer("topup", topup);
  await buyer("topup", topup, 409);
  assert.equal((await seller("view")).ramp.order, undefined);
  assert.equal((await buyer("view")).ramp.order.stage, "quote");
  await link(seller);
  await buyer("reserve", p, 422);
  await link(hotel);
  await buyer("reserve", { ...p, rate: 100 }, 409);
  const idle = await buyer("reserve", { ...p, request: randomUUID() });
  assert.equal((await buyer("view")).catalog[0].slots[0].remaining, 0);
  db().prepare("UPDATE guests SET until=1 WHERE ref=?").run(idle.id);
  await seller("pubkey", { ...idle, fn: "create_booking" }, 403);
  assert.equal((await buyer("view")).catalog[0].slots[0].remaining, 1);
  await buyer("reserve", { ...p, total: 1 }, 409);
  const b = await buyer("reserve", p);
  assert.deepEqual(await buyer("reserve", p), b);
  await buyer("reserve", { ...p, chain: false }, 409);
  assert.equal((await buyer("view")).bookings[0].state, "draft");
  await buyer("pubkey", { ...b, fn: "fund_booking" }, 403);
  await seller("pubkey", { ...b, fn: "create_booking" });
  function snapshot(status) {
    const row = db().prepare("SELECT * FROM chains WHERE ref=?").get(b.id);
    const z = JSON.parse(row.terms);
    network.set(
      row.chainid,
      `{ status: ${status}u8, terms: { amount: ${z.amount}u128, deadline_cancel: ${z.cancel}u32, deadline_confirm: ${z.confirm}u32, contest_window: ${z.window}u32, penalty_bps: 0u16, split_commitment: ${z.commit}, arbiter_commitment: ${z.arbiter} }, operator_commitment: ${z.operator}, traveler_commitment: ${status === 1 ? "0field" : z.traveler}, operator_confirmed_at: 0u32 }`,
    );
  }
  snapshot(1);
  await buyer("syncchain", b);
  assert.equal((await buyer("view")).bookings[0].state, "reserved");
  await admin("claim", b, 403);
  await buyer("pay", b, 403);
  const fund = { ...b, fn: "fund_booking" };
  await seller("visibility", { id: tourRef.id, active: false });
  assert.equal((await buyer("view")).catalog.length, 0);
  await buyer("pubkey", fund, 403);
  await seller("visibility", { id: tourRef.id, active: true });
  await buyer("pubkey", fund);
  await buyer("submit", { ...fund, key_id: "abc", ciphertext: "test" });
  await buyer("pubkey", fund, 403);
  db().prepare("UPDATE guests SET until=1 WHERE ref=?").run(b.id);
  await restart();
  const v = await buyer("view");
  assert.equal(v.bookings[0].state, "paying");
  assert.equal(v.bookings[0].chain.split, undefined);
  assert.equal(v.bookings[0].voucher, undefined);
  assert.equal(v.catalog[0].slots[0].remaining, 0);
  snapshot(2);
  await buyer("syncchain", b);
  past(b);
  const op = { ...b, fn: "operator_confirm" };
  await seller("pubkey", op, 403);
  const code = (await buyer("view")).bookings[0].voucher;
  await hotel("checkin", { code }, 403);
  await seller("checkin", { code });
  await seller("checkin", { code }, 409);
  await seller("pubkey", op);
  snapshot(6);
  await seller("syncchain", b);
  await buyer("pubkey", { ...b, fn: "confirm_and_release" });
  assert.equal(
    (await buyer("splitinputs", { ...b, expectedUser: buyer.id })).split.bps2,
    1250,
  );
  assert.equal((await seller("view")).bookings[0].chain.payout, undefined);
  snapshot(3);
  await buyer("syncchain", b);
  await buyer("syncchain", b);
  for (const [c, units] of [
    [seller, 15500000],
    [hotel, 2500000],
    [buyer, undefined],
  ]) {
    const view = await c("view");
    assert.equal(view.bookings[0].chain.payout, units);
    assert.equal(view.bookings[0].chain.rate, 500);
    assert.equal(view.balance, undefined);
    assert.equal(view.entries, undefined);
  }
});
test("Testnet without credentials never issues local balance or bookings", async (t) => {
  const { buyer, seller, service, db } = await setup(t, "testnet", {
    env: { TEST_BRL_CENTS_PER_USDCX: "500" },
  });
  const v = await buyer("view");
  assert.equal(v.canBook, false);
  assert.equal(v.canSign, true);
  assert.equal(v.out.signing, true);
  assert.equal(v.out.pix, undefined);
  assert.equal(v.aleoRate, undefined);
  assert.equal(v.catalog.length, 0);
  for (const a of [
    "credit",
    "queue",
    "event",
    "pay",
    "transfer",
    "prepare",
    "examples",
    "withdraw",
    "deposit",
    "refund",
    "syncpix",
  ])
    await service(a, {}, 403);
  await seller("create", { chain: false }, 409);
  await seller("create", { chain: true }, 503);
  await buyer("reserve", { chain: false }, 409);
  for (const table of ["bookings", "ledger", "jobs", "sends"])
    assert.equal(
      db()
        .prepare("select count(*) n from " + table)
        .get().n,
      0,
    );
});
test("Provable allows direct signing without BCB or platform. Expired rate never enables booking", async (t) => {
  const env = {
    PROVABLE_API_KEY: "test",
    TEST_ARBITER_COMMITMENT: "1field",
    reference: { date: "expired", at: Date.now() - 8 * 86400000, cents: 550 },
  };
  const { buyer, seller } = await setup(t, "testnet", { env });
  const v = await buyer("view");
  assert.equal(v.network, "testnet");
  assert.equal(v.canBook, false);
  assert.equal(v.out.signing, true);
  assert.equal(v.out.pix, undefined);
  assert.equal(v.aleoRate, undefined);
  await seller("create", { chain: true }, 503);
});

import { allowedBurn, publishPool, POOL } from "./pool.mjs";
import { advance } from "./topups.mjs";
for (const enough of [true, false])
  test(
    "same BRL amount, two concurrent API requests, " +
      (enough ? "one wallet funds both" : "only one fits"),
    async (t) => {
      const { Account } = await import("@provablehq/sdk/testnet.js");
      const addresses = [new Account().toString(), new Account().toString()];
      const date = "23/12/2026";
      const env = {
        PIX_RAMP: "pool",
        POOL_ADDRESSES: addresses.join(","),
        POOL_TOTAL_MICRO: "20000000",
        POOL_USER_MICRO: "3000000",
        reference: { date, at: Date.now(), cents: 500 },
      };
      const { db, buyer, seller, hotel, restart } = await setup(t, "testnet", {
        env,
      });
      const clients = [buyer, seller, hotel];
      for (const [i, c] of clients.entries())
        db()
          .prepare("insert into wallets values(?,?,?)")
          .run(c.id, addresses[i] ?? new Account().toString(), Date.now());
      const p = (i) => ({
        source: POOL,
        previous: null,
        expectedUser: clients[i].id,
        address: addresses[i],
        amount: 1500,
        gross: 3000000,
        rate: 500,
        date,
      });
      await buyer("topup", p(0), 503);
      const deps = { provider: POOL, evm: "shared", treasury: "treasury" };
      publishPool(db(), deps, enough ? 20000000n : 5000000n);
      await hotel(
        "topup",
        { ...p(2), address: (await hotel("view")).user.address },
        403,
      );
      await buyer("topup", { ...p(0), address: addresses[1] }, 403);
      await buyer("topup", { ...p(0), gross: 1 }, 409);
      await buyer("topup", { ...p(0), rate: 501 }, 409);
      const results = await Promise.all([
        buyer("topup", p(0), [200, 409]),
        seller("topup", p(1), [200, 409]),
      ]);
      assert.equal(results.filter((x) => x.id).length, enough ? 2 : 1);
      const orders = () => db().prepare("select * from topups").all();
      assert.equal(orders().length, enough ? 2 : 1);
      if (!enough) return;
      assert.notEqual(results[0].id, results[1].id);
      await buyer("topup", p(0), 409);
      await restart();
      const deliveries = [];
      for (const i of [1, 0]) {
        const row = () => orders().find((x) => x.uid === clients[i].id);
        assert.equal(row().id, results[i].id);
        assert.ok(allowedBurn(db(), row(), env));
        assert.equal(
          allowedBurn(db(), row(), { ...env, POOL_USER_MICRO: "2000000" }),
          false,
        );
        const d = {
          ...deps,
          available: async (n) => n === 3000000n,
          burn: async (n) => {
            assert.equal(n, 3000000n);
            return "burn" + i;
          },
          attest: async (h) => h,
          receive: async () => "arc" + i,
          height: async () => 3,
          deposit: async () => "deposit" + i,
          record: async (o) => ({
            tx: "mint" + i,
            amount: 2950000n,
            plaintext: o.deposit,
          }),
          transfer: async (to, n, r) => {
            deliveries.push([to, n, r]);
            return "at1" + String(i).repeat(58);
          },
          confirm: async () => true,
        };
        for (let stage of [
          "base",
          "burn",
          "arc",
          "bridge",
          "treasury",
          "sent",
        ]) {
          assert.equal(row().stage, stage);
          await advance(db(), row(), d);
        }
        const v = (await clients[i]("view")).ramp;
        assert.equal(v.order.stage, "done");
        assert.deepEqual(v.deliveries, ["at1" + String(i).repeat(58)]);
        await clients[i]("topup", { ...p(i), previous: row().id }, 409);
      }
      assert.deepEqual(deliveries, [
        [addresses[1], 2950000n, "deposit1"],
        [addresses[0], 2950000n, "deposit0"],
      ]);
      assert.equal(
        db().prepare("select micro from pool_state").get().micro,
        14000000,
      );
    },
  );
test("signup is atomic, rejects missing or invalid proofs, cross-email reuse and duplicate wallets", async (t) => {
  const { client, db, mail, restart } = await setup(t, "testnet");
  const c = client(),
    email = "native@example.org",
    acc = new SignupAccount();
  const data = {
    email,
    name: "Native",
    accepted: true,
    password: "test-native-123",
  };
  await c("register", data, 409);
  const wrong = await proof(c, email, acc);
  await c("register", { ...data, ...wrong, email: "someone@example.org" }, 409);
  await c("register", { ...data, ...wrong, signature: "a".repeat(216) }, 403);
  await c("register", { ...data, ...wrong }, 409);
  assert.equal(
    db().prepare("select id from users where email=?").get(email),
    undefined,
  );
  const good = await proof(c, email, acc);
  await c("register", { ...data, ...good, pin: "123456" }, 400);
  await c("register", { ...data, ...good });
  assert.equal(
    db().prepare("select address from wallets where uid=?").get(good.signupId)
      .address,
    acc.toString(),
  );
  await c("sendcode");
  await c("verify", { code: mail.get(email) });
  await restart();
  assert.equal((await c("view")).user.address, acc.toString());
  const other = client(),
    email2 = "other296@example.org";
  await other(
    "register",
    { ...data, email: email2, ...(await proof(other, email2, acc)) },
    409,
  );
  assert.equal(
    db().prepare("select id from users where email=?").get(email2),
    undefined,
  );
});
test("Current deposit lookup redacts identifiers, requires staff and is revoked immediately", async (t) => {
  const { admin, buyer, seller, db } = await setup(t, "sandbox");
  const id = randomUUID(),
    suffix = id.slice(-8);
  db()
    .prepare(
      "insert into topups(id,uid,address,cents,stage,created,code) values(?,?,?,1500,'bridge',?,'private-code')",
    )
    .run(id, buyer.id, "private-wallet", Date.now());
  const q = { expectedUser: seller.id, suffix };
  await seller("support", q, 403);
  await admin("grantstaff", {
    expectedUser: admin.id,
    id: seller.id,
    email: "guide@example.org",
  });
  await seller("support", { ...q, suffix: "" }, 403);
  const results = await seller("support", q);
  assert.equal(results.items.length, 1);
  assert.equal(results.items[0].channel, "processingDeposit");
  assert.equal(results.items[0].amount, 1500);
  for (const val of [buyer.id, id, "private-code", "private-wallet"])
    assert(!JSON.stringify(results).includes(val));
  await admin("revokestaff", { expectedUser: admin.id, id: seller.id });
  await seller("support", q, 403);
});
