import { identity } from "./kyc.mjs";
import { initPods } from "./pods.mjs";
import { POOL, initPool, poolAccess } from "./pool.mjs";
import { randomUUID } from "node:crypto";
export function initRamp(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ramp_live(id INTEGER PRIMARY KEY,at INTEGER);
CREATE TABLE IF NOT EXISTS topups(id TEXT PRIMARY KEY, uid TEXT REFERENCES users, address TEXT NOT NULL, cents INTEGER NOT NULL, created INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT 'quote', quote TEXT UNIQUE, code TEXT, expires INTEGER, units INTEGER, base TEXT UNIQUE, burn TEXT UNIQUE, arc TEXT UNIQUE, deposit TEXT UNIQUE, mint TEXT UNIQUE, delivery TEXT UNIQUE, pending TEXT, evm TEXT, treasury TEXT, provider TEXT,net INTEGER,cursor INTEGER,payload TEXT UNIQUE);
CREATE UNIQUE INDEX IF NOT EXISTS active_topup ON topups(uid) WHERE stage NOT IN ('done','closed');`);
}
export function topups(
  db,
  enabled,
  check,
  auth,
  env = {},
  reference = () => undefined,
) {
  initRamp(db);
  initPool(db);
  initPods(db);
  const pods = env.PIX_RAMP === "pods";
  const ready = () =>
    !!db
      .prepare("select 1 from ramp_live where id=2 and at>?")
      .get(Date.now() - 90000);
  const pool =
    pods || env.PIX_RAMP === "pool"
      ? poolAccess(db, env, reference, auth, check)
      : null;
  function live() {
    if (pool) return false;
    return (
      enabled &&
      !!db
        .prepare("select 1 from ramp_live where id=1 and at>?")
        .get(Date.now() - 90000)
    );
  }
  function person(uid) {
    return identity(db, env, uid, auth.address(uid));
  }
  function verify(uid, p) {
    check(
      pods &&
        enabled &&
        ready() &&
        pool.view(uid)?.rate &&
        p.expectedUser === uid &&
        p.address === auth.address(uid) &&
        p.consent === true,
      403,
    );
    const k = person(uid);
    check(["start", "retry"].includes(k.state), 409);
    if (k.state === "start")
      db.prepare(
        "insert into pods_people(uid,aleo,wallet,state,changed) values(?,?,?,'queued',?)",
      ).run(uid, p.address, k.wallet, Date.now());
    else {
      check(Date.now() - k.changed >= 3000, 429);
      db.prepare(
        "update pods_people set state='queued',changed=? where uid=?",
      ).run(Date.now(), uid);
    }
    return {};
  }
  function view(uid) {
    const order = db
      .prepare(
        "select id,stage,created,pending is not null as reviewing,(select outcome from pods_orders where id=topups.id) as outcome,provider='base-pool-v1' as pooled,cents,coalesce(net,units) units,delivery,case when stage='pix' and expires>? then code end code,expires from topups where uid=? order by rowid desc limit 1",
      )
      .get(Date.now(), uid);
    if (!enabled && !order) return;
    return {
      pool:
        pods && !ready() ? (pool?.view(uid) ? {} : undefined) : pool?.view(uid),
      ...(pods
        ? {
            pods: true,
            kyc:
              ready() && pool?.view(uid)?.rate
                ? person(uid).state
                : "unavailable",
          }
        : {}),
      live: live(),
      order,
      deliveries: db
        .prepare(
          "select delivery from topups where uid=? and stage='done' order by rowid desc limit 20",
        )
        .all(uid)
        .map((x) => x.delivery),
    };
  }
  function open(uid, p) {
    const address = auth.address(uid);
    check(
      enabled && address && p.expectedUser === uid && address === p.address,
      403,
    );
    if (!pool) {
      check(!p.source, 409);
      check(live(), 503);
    }
    check(
      Number.isSafeInteger(p.amount) &&
        p.amount >= (pods ? 1000 : 500) &&
        p.amount <= 10000,
      400,
    );
    const prev = view(uid).order;
    check(
      (prev?.id ?? null) === p.previous &&
        (!prev || ["done", "closed"].includes(prev.stage)),
      409,
    );
    if (pods) {
      check(ready(), 503);
      const k = person(uid);
      check(k.state === "approved" && k.profile, 403);
      const result = pool.reserve(uid, p);
      db.prepare("insert into pods_binding values(?,?,?,?)").run(
        result.id,
        uid,
        k.profile,
        k.wallet,
      );
      return result;
    }
    if (pool) return pool.reserve(uid, p);
    db.prepare(
      "insert into topups(id,uid,address,cents,created) values(?,?,?,?,?)",
    ).run(randomUUID(), uid, address, p.amount, Date.now());
    return {};
  }
  function pay(uid, p) {
    check(
      enabled && pods && p.expectedUser === uid && ready() && pool.view(uid),
      403,
    );
    check(
      db
        .prepare(
          "update topups set stage='pods_confirm' where id=? and uid=? and address=? and stage='pods_wait' and expires>?",
        )
        .run(p.id, uid, auth.address(uid), Date.now()).changes,
      409,
    );
    check(
      db
        .prepare(
          "update pods_orders set confirmedAt=? where id=? and confirmedAt is null",
        )
        .run(Date.now(), p.id).changes,
      409,
    );
    return {};
  }
  let offset = 0;
  async function reconcile(read) {
    const rows = db
      .prepare(
        "select rowid,id,delivery from topups where stage='sent' and pending is null order by (rowid<=?),rowid limit 4",
      )
      .all(offset);
    offset = rows.at(-1)?.rowid || 0;
    await Promise.allSettled(
      rows.map(async ({ id, delivery }) => {
        if (!/^at1[a-z0-9]{58}$/.test(delivery)) return;
        const item = await read("/transaction/confirmed/" + delivery);
        if (
          item?.status !== "accepted" ||
          item.transaction?.id !== delivery ||
          !item.transaction.execution?.transitions?.some(
            (t) =>
              t.program === "test_usdcx_stablecoin.aleo" &&
              t.function === "transfer_private",
          )
        )
          return;
        db.prepare(
          "update topups set stage='done' where id=? and stage='sent' and delivery=? and pending is null",
        ).run(id, delivery);
      }),
    );
  }
  return { view, open, pay, verify, reconcile };
}
// Compare-and-set before each non-repeatable operation. Unknown broadcast => manual reconciliation.
export async function advance(db, o, d) {
  const update = (stage, fields = {}) => {
    const r = db
      .prepare(
        "update topups set stage=?,pending=null" +
          Object.keys(fields)
            .map((k) => "," + k + "=?")
            .join("") +
          " where id=? and stage=? and pending IS ?",
      )
      .run(stage, ...Object.values(fields), o.id, o.stage, o.pending);
    if (!r.changes) throw Error("stale");
  };
  if (o.pending) return;
  const claim = () => {
    if (
      !db
        .prepare(
          "update topups set pending=? where id=? and stage=? and pending is null",
        )
        .run(o.stage, o.id, o.stage).changes
    )
      throw Error("busy");
    o.pending = o.stage;
  };
  if (o.stage === "quote") {
    const q = await d.quote(o.id, o.cents);
    if (
      !q.id ||
      typeof q.id !== "string" ||
      typeof q.pix !== "string" ||
      !q.pix.length ||
      q.pix.length > 1024 ||
      !Number.isSafeInteger(q.micro) ||
      q.micro <= 100000 ||
      q.micro > 100000000 ||
      !Number.isSafeInteger(q.expires) ||
      q.expires <= Date.now()
    )
      throw Error("quote");
    return update("pix", {
      quote: q.id,
      code: q.pix,
      units: q.micro - 100000,
      expires: q.expires,
      evm: d.evm,
      treasury: d.treasury,
      provider: d.provider,
    });
  }
  if (o.evm !== d.evm || o.treasury !== d.treasury || o.provider !== d.provider)
    throw Error("configuration changed");
  const amount = BigInt(o.units) + 100000n;
  if (o.stage === "pix") {
    const s = await d.status(o.quote);
    if (s.id !== o.quote) throw Error("mismatch");
    if (["expired", "refunded", "failed"].includes(s.status))
      return update("closed", { code: null });
    if (
      s.status !== "fulfilled" ||
      !(await d.received(s.hash, amount, o.created, s.logIndex))
    )
      return;
    return update("base", {
      base:
        s.hash.toLowerCase() +
        (s.logIndex === undefined ? "" : ":" + s.logIndex),
      code: null,
    });
  }
  if (o.stage === "base") {
    if (o.provider === POOL) {
      const proof = db
        .prepare("select outcome,mintHash from pods_orders where id=?")
        .get(o.id);
      if (proof && (proof.outcome !== "verified" || !proof.mintHash)) return;
      const row = db
        .prepare("select gross from pool_orders where id=?")
        .get(o.id);
      if (!row || BigInt(row.gross) !== amount || !(await d.available(amount)))
        return;
      // Reduce the snapshot before releasing the reservation, even during a long cycle.
      const state = db.prepare("select * from pool_state where id=1").get();
      if (!state || state.micro < row.gross) return;
    }
    claim();
    const burn = await d.burn(amount);
    if (o.provider === POOL)
      db.prepare("update pool_state set micro=max(0,micro-?) where id=1").run(
        Number(amount),
      );
    return update("burn", { burn });
  }
  if (o.stage === "burn") {
    const msg = await d.attest(o.burn);
    if (!msg) return;
    claim();
    return update("arc", { arc: await d.receive(msg, amount) });
  }
  if (o.stage === "arc") {
    const cursor = await d.height();
    claim();
    return update("bridge", { deposit: await d.deposit(amount), cursor });
  }
  if (o.stage === "bridge") {
    const record = await d.record(o);
    if (!record || record.amount < BigInt(o.units) || record.amount > amount)
      return;
    update("treasury", { mint: record.tx, net: Number(record.amount) });
    return;
  }
  if (o.stage === "treasury") {
    const record = await d.record(o);
    if (
      !record ||
      record.tx !== o.mint ||
      record.amount !== BigInt(o.net) ||
      record.amount < BigInt(o.units) ||
      record.amount > amount
    )
      return;
    claim();
    const delivery = await d.transfer(
      o.address,
      BigInt(o.net),
      record.plaintext,
    );
    if (!/^at1[a-z0-9]{58}$/.test(delivery)) throw Error("unknown transfer");
    return update("sent", { delivery });
  }
  if (o.stage === "sent" && (await d.confirm(o.delivery))) update("done");
}
// Operator-only. Associate exactly one pre-funded Base Sepolia transfer with one linked address.
export async function fromBase(db, d, hash, address, micro) {
  if (
    !/^0x[0-9a-f]{64}$/i.test(hash) ||
    !Number.isSafeInteger(micro) ||
    micro <= 100000 ||
    micro > 100000000
  )
    throw Error("Verifique hash e valor em micro-USDC");
  const user = db
    .prepare("select uid from wallets where address=?")
    .get(address);
  if (!user || address === d.treasury)
    throw Error("Carteira de destino inválida ou não vinculada");
  hash = hash.toLowerCase();
  const get = () => db.prepare("select * from topups where base=?").get(hash);
  const old = get();
  if (old) {
    if (
      old.uid !== user.uid ||
      old.address !== address ||
      old.units !== micro - 100000 ||
      old.provider !== d.provider ||
      old.evm !== d.evm ||
      old.treasury !== d.treasury
    )
      throw Error("Este depósito já está vinculado a outro pedido");
    return old;
  }
  if (!(await d.received(hash, BigInt(micro), 0)))
    throw Error("Depósito não confirmado");
  if (!(await d.available(BigInt(micro))))
    throw Error("Saldo insuficiente na Base Sepolia");
  db.prepare(
    "insert into topups(id,uid,address,cents,created,stage,units,base,provider,evm,treasury) values(?,?,?,0,?,'base',?,?,?,?,?)",
  ).run(
    randomUUID(),
    user.uid,
    address,
    Date.now(),
    micro - 100000,
    hash,
    d.provider,
    d.evm,
    d.treasury,
  );
  return get();
}
