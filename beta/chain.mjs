import { makeProveRelay } from "../rota/apps/api/src/prove-relay.mjs";
import {
  partyCommitment,
  splitCommitment,
} from "../rota/packages/aleo-client/src/commit.mjs";
import { parseResolution } from "../src/wallet/escrow.ts";
import { Address } from "@provablehq/sdk/testnet.js";
import { parseOnchainBooking, ESCROW_PROGRAM } from "../src/wallet/booking.ts";
import { API_DEFAULT } from "../src/wallet/balance.ts";
import { randomBytes } from "node:crypto";
const field = () => BigInt("0x" + randomBytes(30).toString("hex")) + "field";
export async function explorer(path) {
  const r = await fetch(API_DEFAULT + path, {
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (r.status === 404) return null;
  if (!r.ok) throw Error("Explorer unavailable");
  return r.json();
}
export function escrow({
  db,
  one,
  run,
  all,
  check,
  transaction,
  booking,
  auth,
  env,
  read = explorer,
  transport,
}) {
  const enabled = true;
  const reference = () => {
      const r = env.reference;
      return r?.date &&
        Number.isSafeInteger(r.cents) &&
        r.cents > 0 &&
        r.cents <= 100000 &&
        r.at <= Date.now() &&
        Date.now() - r.at <= 604800000
        ? r
        : undefined;
    },
    currentRate = () => reference()?.cents,
    platform = env.TEST_PLATFORM_ADDRESS,
    arbiter = env.TEST_ARBITER_COMMITMENT;
  const relay = makeProveRelay(
    {
      PROVABLE_API_KEY: env.PROVABLE_API_KEY,
      PROVABLE_FEE_MASTER: env.PROVABLE_FEE_MASTER,
    },
    transport,
  );
  const canSign = relay.config().enabled;
  let validPlatform = false;
  if (platform)
    try {
      Address.from_string(platform).free();
      validPlatform = true;
    } catch {}
  const canBook = () =>
    !!(
      canSign &&
      currentRate() &&
      validPlatform &&
      /^\d{1,76}field$/.test(arbiter)
    );
  db.exec(`CREATE TABLE IF NOT EXISTS chains(ref TEXT PRIMARY KEY REFERENCES bookings,chainid TEXT UNIQUE,terms TEXT,status INTEGER,updated INTEGER);
 CREATE TABLE IF NOT EXISTS decisions(ref TEXT PRIMARY KEY REFERENCES bookings, bps INTEGER, traveler INTEGER, providers INTEGER);
 CREATE TABLE IF NOT EXISTS chainlog(ref TEXT,status INTEGER,at INTEGER,PRIMARY KEY(ref,status));
 CREATE TABLE IF NOT EXISTS broadcasts(ref TEXT,actor TEXT,fn TEXT,tx TEXT UNIQUE,at INTEGER);`);
  const load = (id) => one("SELECT * FROM chains WHERE ref=?", id);
  const approved = (id) =>
    one("SELECT 1 FROM users WHERE id=? AND partner='approved'", id);
  function create(b, h) {
    const rate = currentRate();
    check(!reference() || Date.now() - reference().at <= 604800000, 503);
    check(canBook() && Number.isSafeInteger(h) && h > 0 && h < 4000000000, 503);
    const r1 = auth.address(b.merchant),
      r2 = auth.address(b.hotel);
    check(r1 && r2, 422);
    // The deployed program needs two non-zero provider outputs. A sole operator owns both.
    const recipient = one(
      "SELECT bps FROM booking_shares WHERE ref=?",
      b.id,
    )?.bps;
    const bps2 = recipient === 0 ? 4500 : (recipient ?? 2000);
    const split = {
      r1,
      r2,
      r3: platform,
      bps1: 9000 - bps2,
      bps2,
      bps3: 1000,
      salt: field(),
    };
    const op = field(),
      amount = Math.round((b.amount * 1000000) / rate);
    check(
      [split.bps1, split.bps2, split.bps3].every(
        (k) => Math.floor((amount * k) / 10000) > 0,
      ),
      422,
    );
    // Fixed block windows are for rehearsal and intentionally independent of local calendar time.
    const terms = {
      rate,
      rateDate: reference()?.date,
      amount,
      split,
      op,
      operator: partyCommitment(r1, op),
      commit: splitCommitment(split),
      arbiter,
      cancel: h + 10000,
      confirm: h + 20000,
      window: 1000,
    };
    if (b.buyer) {
      const traveler = auth.address(b.buyer);
      check(traveler, 422);
      terms.salt = field();
      terms.traveler = partyCommitment(traveler, terms.salt);
    }
    run(
      "INSERT INTO chains VALUES(?,?,?,0,0)",
      b.id,
      field(),
      JSON.stringify(terms),
    );
    run("UPDATE bookings SET state='draft' WHERE id=?", b.id);
  }
  function claim(b, uid) {
    const row = load(b.id);
    check(enabled && row.status === 1 && !b.buyer && auth.address(uid), 403);
    const t = JSON.parse(row.terms);
    t.salt = field();
    t.traveler = partyCommitment(auth.address(uid), t.salt);
    run("UPDATE chains SET terms=? WHERE ref=?", JSON.stringify(t), b.id);
  }
  function view(b, uid) {
    const row = load(b.id);
    if (!row) return;
    const t = JSON.parse(row.terms);
    return {
      enabled: canSign,
      id: row.chainid,
      status: row.status,
      at: row.updated,
      payout:
        row.status === 3 && (b.merchant === uid || b.hotel === uid)
          ? (b.merchant === uid
              ? Number((BigInt(t.amount) * BigInt(t.split.bps1)) / 10000n)
              : 0) +
            (b.hotel === uid
              ? Number((BigInt(t.amount) * BigInt(t.split.bps2)) / 10000n)
              : 0)
          : undefined,
      amount: t.amount,
      rate: t.rate,
      rateDate: t.rateDate,
      cancel: t.cancel,
      confirm: t.confirm,
      window: t.window,
      fee: relay.config().fee,
      ...(uid === b.merchant
        ? { op: t.op, commit: t.commit, arbiter: t.arbiter }
        : {}),
      ...(uid === b.buyer ? { salt: t.salt } : {}),
      decision: one(
        "SELECT bps,traveler,providers FROM decisions WHERE ref=?",
        b.id,
      ),
      history: all(
        "SELECT status,at FROM chainlog WHERE ref=? ORDER BY rowid",
        b.id,
      ),
      broadcasts: all(
        "SELECT fn,tx,at FROM broadcasts WHERE ref=? ORDER BY rowid DESC LIMIT 6",
        b.id,
      ),
    };
  }
  async function sync(id) {
    const row = load(id);
    check(enabled && row, 403);
    const raw = await read(
      "/program/" + ESCROW_PROGRAM + "/mapping/bookings/" + row.chainid,
    );
    if (raw == null) {
      check(!row.status, 503);
      return;
    }
    const x = parseOnchainBooking(raw),
      t = JSON.parse(row.terms);
    function literal(k) {
      return String(raw).match(new RegExp("\\b" + k + ":\\s*(\\d+field)"))?.[1];
    }
    check(
      x &&
        x.amount === BigInt(t.amount) &&
        x.deadline_cancel === t.cancel &&
        x.deadline_confirm === t.confirm &&
        x.contest_window === t.window &&
        x.penalty_bps === 0 &&
        /penalty_bps:\s*0u16/.test(raw) &&
        literal("split_commitment") === t.commit &&
        literal("operator_commitment") === t.operator &&
        literal("arbiter_commitment") === t.arbiter,
      409,
    );
    const n = x.status;
    check(n >= 1 && n <= 9, 409);
    check(
      n === 1 || (t.traveler && literal("traveler_commitment") === t.traveler),
      409,
    );
    let decision;
    if (n === 8 || n === 9) {
      const resolution = await read(
        "/program/" + ESCROW_PROGRAM + "/mapping/resolutions/" + row.chainid,
      );
      const r = parseResolution(resolution);
      check(
        r &&
          r.refund_bps <= 10000 &&
          /providers_paid:\s*(true|false)/.test(resolution) &&
          /traveler_paid:\s*(true|false)/.test(resolution),
        409,
      );
      decision = {
        bps: r.refund_bps,
        traveler: Number(r.traveler_paid),
        providers: Number(/providers_paid:\s*true/.test(resolution)),
      };
      if (n === 9) check(decision.traveler && decision.providers, 409);
    }
    const states = [
      "",
      "open",
      "paid",
      "released",
      "refunded",
      "disputed",
      "performed",
      "refunded",
      "resolved",
      "settled",
    ];
    const allowed = [
      [1],
      [2, 3, 4, 5, 6, 7, 8, 9],
      [3, 4, 5, 6, 7, 8, 9],
      [],
      [],
      [8, 9],
      [3, 5, 8, 9],
      [],
      [9],
      [],
    ];
    transaction(() => {
      const current = load(id).status;
      check(n === current || allowed[current]?.includes(n), 409);
      if (decision) {
        const previous = one("SELECT * FROM decisions WHERE ref=?", id);
        check(
          !previous ||
            (previous.bps === decision.bps &&
              previous.traveler <= decision.traveler &&
              previous.providers <= decision.providers),
          409,
        );
        run(
          "INSERT OR REPLACE INTO decisions VALUES(?,?,?,?)",
          id,
          decision.bps,
          decision.traveler,
          decision.providers,
        );
      }
      if (n !== current) {
        if (n !== 1) check(booking(id).buyer);
        const b = booking(id);
        const guest = one("SELECT until FROM guests WHERE ref=?", id);
        let state = states[n];
        if (guest && n === 1)
          state =
            guest.until > Date.now() && b.state !== "expired"
              ? "reserved"
              : "expired";
        if (
          guest &&
          n === 2 &&
          b.state !== "paying" &&
          (guest.until <= Date.now() || b.state === "expired")
        )
          state = "latefund";
        run("UPDATE bookings SET state=? WHERE id=?", state, id);
        run("INSERT INTO chainlog VALUES(?,?,?)", id, n, Date.now());
      }
      run(
        "UPDATE chains SET status=?,updated=? WHERE ref=?",
        n,
        Date.now(),
        id,
      );
    });
  }
  const tickets = new Map(),
    limits = new Map();
  function permit(u, id, fn) {
    const b = booking(id),
      row = load(id);
    check(canSign, 503);
    check(enabled && row && b, 403);
    const seller = b.merchant === u.id,
      buyer = b.buyer === u.id,
      now = Date.now();
    if (
      ![
        "cancel_booking",
        "cancel_late",
        "open_dispute",
        "claim_refund",
      ].includes(fn)
    )
      check(approved(b.merchant) && approved(b.hotel), 403);
    const guest = one(
      "SELECT g.until,t.active FROM guests g JOIN departures d ON d.id=g.departure JOIN tours t ON t.id=d.tour WHERE g.ref=?",
      id,
    );
    const inTime = !guest || (guest.active && guest.until > now);
    const admitted = !!one("SELECT 1 FROM admissions WHERE ref=?", id);
    const ok = {
      create_booking: inTime && seller && b.state === "draft" && b.starts > now,
      fund_booking: inTime && buyer && b.state === "reserved" && b.starts > now,
      operator_confirm:
        admitted && seller && b.state === "paid" && now >= b.starts,
      confirm_and_release: admitted && buyer && b.state === "performed",
      cancel_booking: buyer && ["paid", "latefund"].includes(b.state),
      cancel_late: buyer && ["paid", "latefund"].includes(b.state),
      open_dispute: buyer && ["paid", "performed"].includes(b.state),
      claim_refund:
        buyer &&
        b.state === "resolved" &&
        one("SELECT 1 FROM decisions WHERE ref=? AND traveler=0 AND bps>0", id),
    };
    check(Object.hasOwn(ok, fn) && ok[fn], 403);
  }
  const sending = new Set();
  async function prove(u, a, p, token) {
    permit(u, p.id, p.fn);
    const key = p.id + "/" + p.fn;
    check(!sending.has(key), 409);
    sending.add(key);
    try {
      if (
        p.fn === "fund_booking" ||
        one("SELECT 1 FROM broadcasts WHERE ref=? AND fn=?", p.id, p.fn)
      ) {
        await sync(p.id);
        permit(u, p.id, p.fn);
      }
      return await processProof(u, a, p, token);
    } finally {
      sending.delete(key);
    }
  }
  async function processProof(u, a, p, token) {
    permit(u, p.id, p.fn);
    if (a === "pubkey") {
      for (const [k, v] of limits) if (v.until < Date.now()) limits.delete(k);
      const budget = limits.get(u.id) || { until: Date.now() + 60000, n: 0 };
      limits.set(u.id, budget);
      check(++budget.n <= 8, 429);
      const r = await relay.pubkey();
      check(r.status === 200 && r.body.key_id && r.body.public_key, 503);
      if (tickets.size >= 200) tickets.delete(tickets.keys().next().value);
      tickets.set(token, {
        id: p.id,
        key: r.body.key_id,
        fn: p.fn,
        exp: Date.now() + 180000,
      });
      return r.body;
    }
    const ticket = tickets.get(token);
    check(
      ticket &&
        ticket.key === p.key_id &&
        ticket.id === p.id &&
        ticket.fn === p.fn &&
        ticket.exp > Date.now(),
      403,
    );
    tickets.delete(token);
    // Once handed to the relay, an uncertain funding result must hold capacity.
    if (
      p.fn === "fund_booking" &&
      one("SELECT 1 FROM guests WHERE ref=?", p.id)
    ) {
      check(
        run(
          "UPDATE bookings SET state='paying' WHERE id=? AND state='reserved'",
          p.id,
        ).changes === 1,
      );
    }
    const r = await relay.submit({
      key_id: p.key_id,
      ciphertext: p.ciphertext,
      kind: "authorization",
    });
    const tx = r.body?.transaction?.id;
    check(
      r.status === 200 &&
        typeof tx === "string" &&
        /^at1[a-z0-9]+$/.test(tx) &&
        !/fail|reject|error|invalid/i.test(
          r.body?.broadcast_result?.status || "",
        ),
      503,
    );
    run(
      "INSERT OR IGNORE INTO broadcasts VALUES(?,?,?,?,?)",
      p.id,
      u.id,
      p.fn,
      tx,
      Date.now(),
    );
    check(
      one(
        "SELECT 1 FROM broadcasts WHERE tx=? AND ref=? AND actor=? AND fn=?",
        tx,
        p.id,
        u.id,
        p.fn,
      ),
      409,
    );
    return { transaction: { id: tx } };
  }
  return {
    enabled,
    canSign,
    get canBook() {
      return canBook();
    },
    get rate() {
      return currentRate();
    },
    get reference() {
      return reference();
    },
    load,
    view,
    create,
    claim,
    sync,
    prove,
    height: async () => Number(await read("/block/height/latest")),
  };
}
