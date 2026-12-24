export const POOL = "base-pool-v1";
export function initPool(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pool_state(id INTEGER PRIMARY KEY,at INTEGER,evm TEXT,treasury TEXT,micro INTEGER);
 CREATE TABLE IF NOT EXISTS pool_orders(id TEXT PRIMARY KEY REFERENCES topups(id),rate INTEGER,rate_date TEXT,gross INTEGER);
 CREATE TRIGGER IF NOT EXISTS protect_base_update BEFORE UPDATE OF base ON topups WHEN NEW.base IS NOT NULL AND EXISTS(
 SELECT 1 FROM topups WHERE id<>NEW.id AND (base=substr(NEW.base,1,66) OR NEW.base=substr(base,1,66)))
 BEGIN SELECT RAISE(ABORT,'UNIQUE Base transfer'); END;
 CREATE TRIGGER IF NOT EXISTS protect_base_insert BEFORE INSERT ON topups WHEN NEW.base IS NOT NULL AND EXISTS(
 SELECT 1 FROM topups WHERE base=substr(NEW.base,1,66) OR NEW.base=substr(base,1,66))
 BEGIN SELECT RAISE(ABORT,'UNIQUE Base transfer'); END;`);
}
// Only the worker holding the local sender lock publishes the chain balance.
// All orders still at 'base' count against it, including ambiguous broadcasts.
export function publishPool(db, d, balance) {
  if (typeof balance !== "bigint" || balance < 0n)
    throw Error("invalid balance");
  db.prepare("insert or replace into pool_state values(1,?,?,?,?)").run(
    Date.now(),
    d.evm,
    d.treasury,
    Number(balance > 9000000000000n ? 9000000000000n : balance),
  );
}
export function limits(env) {
  const total = Number(env.POOL_TOTAL_MICRO),
    perUser = Number(env.POOL_USER_MICRO);
  const allowed = new Set(
    (env.POOL_ADDRESSES || "")
      .split(",")
      .map((v) => v.trim())
      .filter((v) => /^aleo1[a-z0-9]{58}$/.test(v)),
  );
  if (
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(perUser) ||
    perUser <= 100000 ||
    perUser > total ||
    total > 9000000000000 ||
    !allowed.size
  )
    return;
  return { total, perUser, allowed };
}
export function poolAccess(db, env, reference, auth, check) {
  const rule = limits(env);
  function capacity(uid) {
    const address = auth.address(uid);
    if (!rule?.allowed.has(address)) return;
    const state = db
      .prepare("select * from pool_state where id=1 and at between ? and ?")
      .get(Date.now() - 90000, Date.now());
    const ref = reference();
    if (!state || !ref || state.treasury === address) return;
    const sums = db
      .prepare(
        `select coalesce(sum(gross),0) total,coalesce(sum(case when uid=? or address=? then gross end),0) personal,coalesce(sum(case when stage='base' or stage like 'pods_%' then gross end),0) held from pool_orders join topups using(id) where stage!='closed'`,
      )
      .get(uid, address);
    return {
      state,
      rate: ref.cents,
      date: ref.date,
      max: Math.max(
        0,
        Math.min(
          state.micro - sums.held,
          rule.total - sums.total,
          rule.perUser - sums.personal,
        ),
      ),
    };
  }
  function view(uid) {
    if (!rule?.allowed.has(auth.address(uid))) return;
    const c = capacity(uid);
    return c
      ? {
          rate: c.rate,
          date: c.date,
          maxCents: Math.min(10000, Math.floor((c.max * c.rate) / 1e6)),
        }
      : {};
  }
  // server transaction uses BEGIN IMMEDIATE. Recompute all limits inside it.
  function reserve(uid, p) {
    check(rule?.allowed.has(auth.address(uid)), 403);
    const c = capacity(uid);
    check(c, 503);
    const gross = Math.ceil((p.amount * 1e6) / c.rate);
    check(
      p.source === (env.PIX_RAMP === "pods" ? "pods" : POOL) &&
        p.rate === c.rate &&
        p.date === c.date &&
        p.gross === gross &&
        gross > 100000 &&
        gross <= 100000000 &&
        gross <= c.max,
      409,
    );
    const id = crypto.randomUUID();
    db.prepare(
      "insert into topups(id,uid,address,cents,created,stage,units,provider,evm,treasury) values(?,?,?,?,?,'base',?,?,?,?)",
    ).run(
      id,
      uid,
      p.address,
      p.amount,
      Date.now(),
      gross - 100000,
      POOL,
      c.state.evm,
      c.state.treasury,
    );
    db.prepare("insert into pool_orders values(?,?,?,?)").run(
      id,
      c.rate,
      c.date,
      gross,
    );
    if (env.PIX_RAMP === "pods") {
      db.prepare("update topups set stage='pods_quote' where id=?").run(id);
      db.prepare("insert into pods_orders(id) values(?)").run(id);
    }
    return { id };
  }
  return { view, reserve };
}
export function transferEvent(logs, token, evm, amount, index) {
  const matches = logs.filter(
    (x) =>
      x.address.toLowerCase() === token.toLowerCase() &&
      x.args.to.toLowerCase() === evm.toLowerCase() &&
      x.args.value === amount,
  );
  if (index === undefined) return matches.length === 1;
  return (
    Number.isSafeInteger(index) &&
    index >= 0 &&
    matches.filter((x) => x.logIndex === index).length === 1
  );
}
// Recheck operator limits independently in the signing process before any burn.
export function allowedBurn(db, o, env) {
  const policy = limits(env);
  if (!policy?.allowed.has(o.address)) return false;
  const booked = db
    .prepare(
      `select sum(gross) total,sum(case when uid=? or address=? then gross else 0 end) personal
 from pool_orders join topups using(id) where stage!='closed'`,
    )
    .get(o.uid, o.address);
  return (
    booked.total <= policy.total &&
    booked.personal <= policy.perUser &&
    !!db
      .prepare("select 1 from wallets where uid=? and address=?")
      .get(o.uid, o.address)
  );
}
