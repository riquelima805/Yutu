import { Address } from "@provablehq/sdk/testnet.js";
import { makeProveRelay } from "../rota/apps/api/src/prove-relay.mjs";
import { TOKEN_PROGRAM } from "../src/wallet/pay.ts";
export function initSends(db) {
  db.exec(`create table if not exists sends(id text primary key,uid text references users,source text,kind text,dest text,units integer,cents integer,treasury text,created integer,state text,tx text unique,external text unique,refund text unique);
create unique index if not exists single_send on sends(uid) where state not in ('accepted','paid','refunded','rejected');
create table if not exists efi_ready(id integer primary key,at integer,treasury text,destination text);`);
}
export function sends({ db, auth, env, check, chain, read, transport }) {
  initSends(db);
  const ready = () =>
    env.PIX_OUT === "efi" && chain.canSign && chain.rate
      ? db
          .prepare(
            "select treasury,destination from efi_ready where id=1 and at>?",
          )
          .get(Date.now() - 60000)
      : null;
  const relay = makeProveRelay(
    {
      PROVABLE_API_KEY: env.PROVABLE_API_KEY,
      PROVABLE_FEE_MASTER: env.PROVABLE_FEE_MASTER,
    },
    transport,
  );
  const tickets = new Map(),
    limit = new Map();
  function view(uid) {
    if (!chain.enabled) return;
    return {
      fee: relay.config().fee,
      signing: chain.canSign,
      pix: ready() || undefined,
      history: db
        .prepare(
          "select id,kind,dest,units,cents,state,tx,refund,created from sends where uid=? order by rowid desc limit 10",
        )
        .all(uid),
    };
  }
  async function run(uid, token, p, submit) {
    const source = auth.address(uid);
    check(
      chain.canSign && p.expectedUser === uid && source && p.source === source,
      403,
    );
    const { id, kind, dest, units, cents } = p;
    check(
      typeof id === "string" &&
        /^[a-f0-9-]{36}$/.test(id) &&
        typeof dest === "string" &&
        dest.length <= 100 &&
        Number.isSafeInteger(units) &&
        units > 0 &&
        units <= 1000000000,
      400,
    );
    const pix = kind === "pix" ? ready() : null;
    if (kind === "pix") {
      check(
        !chain.reference || Date.now() - chain.reference.at <= 604800000,
        503,
      );
      check(
        pix &&
          pix.destination === dest &&
          p.treasury === pix.treasury &&
          pix.treasury !== source,
        409,
      );
      check(
        Number.isSafeInteger(cents) &&
          cents >= 1 &&
          cents <= 2000 &&
          units === Math.ceil((cents * 1e6) / chain.rate),
        400,
      );
    } else {
      check(
        kind === "aleo" && dest !== source && /^aleo1[a-z0-9]{58}$/.test(dest),
        400,
      );
      try {
        Address.from_string(dest).free();
      } catch {
        check(false, 400);
      }
    }
    const fingerprint = JSON.stringify([
      uid,
      source,
      id,
      kind,
      dest,
      units,
      cents,
      pix?.treasury,
    ]);
    check(
      !db
        .prepare(
          "select 1 from sends where id=? or (uid=? and state not in ('accepted','paid','refunded','rejected'))",
        )
        .get(id, uid),
      409,
    );
    if (!submit) {
      const now = Date.now();
      for (const [key, v] of limit) if (v.exp < now) limit.delete(key);
      for (const [key, v] of tickets) if (v.exp < now) tickets.delete(key);
      const v = limit.get(uid) || { count: 0, exp: now + 60000 };
      limit.set(uid, v);
      check(++v.count <= 5 && tickets.size < 200, 429);
      const r = await relay.pubkey();
      check(r.status === 200 && r.body.key_id && r.body.public_key, 503);
      tickets.set(token, {
        fingerprint,
        key: r.body.key_id,
        exp: Date.now() + 180000,
      });
      return r.body;
    }
    const ticket = tickets.get(token);
    check(
      ticket &&
        ticket.exp > Date.now() &&
        ticket.fingerprint === fingerprint &&
        ticket.key === p.key_id,
      403,
    );
    check(
      typeof p.ciphertext === "string" &&
        p.ciphertext.length > 0 &&
        p.ciphertext.length <= 4000000,
      400,
    );
    tickets.delete(token);
    db.prepare(
      "insert into sends(id,uid,source,kind,dest,units,cents,treasury,created,state) values(?,?,?,?,?,?,?,?,?,'sending')",
    ).run(
      id,
      uid,
      source,
      kind,
      dest,
      units,
      pix ? cents : null,
      pix?.treasury ?? null,
      Date.now(),
    );
    try {
      const r = await relay.submit({
        key_id: p.key_id,
        ciphertext: p.ciphertext,
        kind: "authorization",
      });
      const tx = r.body?.transaction?.id;
      check(
        r.status === 200 &&
          typeof tx === "string" &&
          /^at1[a-z0-9]{58}$/.test(tx) &&
          !/fail|invalid|reject|error/i.test(
            r.body?.broadcast_result?.status || "",
          ),
        503,
      );
      db.prepare("update sends set state='broadcast',tx=? where id=?").run(
        tx,
        id,
      );
      return { transaction: { id: tx } };
    } catch (e) {
      db.prepare("update sends set state='review' where id=?").run(id);
      throw e;
    }
  }
  let cursor = 0;
  async function sync() {
    if (!chain.enabled) return;
    const rows = db
      .prepare(
        "select rowid,id,tx,kind from sends where state='broadcast' order by rowid<=?,rowid limit 8",
      )
      .all(cursor);
    cursor = rows.at(-1)?.rowid || 0;
    await Promise.allSettled(
      rows.map(async (o) => {
        const r = await read("/transaction/confirmed/" + o.tx);
        if (!r || r.transaction?.id !== o.tx) return;
        if (r.status !== "accepted") return;
        const valid = r.transaction.execution?.transitions?.some(
          (t) =>
            t.program === TOKEN_PROGRAM && t.function === "transfer_private",
        );
        db.prepare(
          "update sends set state=? where id=? and state='broadcast'",
        ).run(
          valid ? (o.kind === "pix" ? "verify" : "accepted") : "review",
          o.id,
        );
      }),
    );
  }
  return { view, run, sync };
}
