import { dollarReference } from "./brl.mjs";
import { sends } from "./sends.mjs";
import { webhook, PATH } from "./pods.mjs";
import { topups } from "./topups.mjs";
import { share } from "./shares.mjs";
import { accessControl } from "./access.mjs";
import { support } from "./support.mjs";
import { webConfig, validate } from "./config.mjs";
import { community } from "./community.mjs";
import { trips } from "./trips.mjs";
import { escrow, explorer } from "./chain.mjs";

import { identity, mailer } from "./identity.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomBytes, createHash, timingSafeEqual, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const rand = () => randomBytes(18).toString("hex");
const digest = (s) => createHash("sha256").update(s).digest("hex");
const derive = (pass, salt) =>
  promisify(scrypt)(pass, salt, 64, { N: 32768, maxmem: 67108864 });
function check(ok, status = 409) {
  if (!ok) throw Object.assign(new Error(), { status });
}
const text = (v, max = 80) => {
  check(typeof v === "string" && v.trim() && v.length <= max, 400);
  return v.trim();
};
function cents(n) {
  check(Number.isSafeInteger(n) && n >= 100 && n <= 10000000, 400);
  return n;
}
export function start({
  deliver,
  env = {},
  transport,
  read = explorer,
  dir = "data",
  mode = "sandbox",
  origin = "http://localhost:4000",
} = {}) {
  validate(env);
  validate({ MODE: mode });
  mode = "sandbox";
  const secure = origin.startsWith("https://");
  if (!secure && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))
    throw Error("HTTPS required");

  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(dir, "sandbox.sqlite"));
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,salt TEXT,hash BLOB,partner TEXT DEFAULT 'none',business TEXT,admin INTEGER DEFAULT 0,accepted INTEGER,terms TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT REFERENCES users,expires INTEGER);
 CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,merchant TEXT REFERENCES users,hotel TEXT REFERENCES users,buyer TEXT REFERENCES users,title TEXT,starts INTEGER,amount INTEGER,state TEXT);
 CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,uid TEXT REFERENCES users,amount INTEGER,kind TEXT,ref TEXT,at INTEGER);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,uid TEXT REFERENCES users,kind TEXT,amount INTEGER,ref TEXT,state TEXT,external TEXT UNIQUE,at INTEGER);
 CREATE TABLE IF NOT EXISTS audit(actor TEXT,action TEXT,ref TEXT,at INTEGER);`);
  const one = (sql, ...args) => db.prepare(sql).get(...args),
    all = (sql, ...args) => db.prepare(sql).all(...args),
    run = (sql, ...args) => db.prepare(sql).run(...args);
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const delivery = deliver ?? mailer(env),
    mailReady = !!delivery;
  const auth = identity({
    db,
    one,
    run,
    check,
    transaction,
    digest,
    deliver: delivery,
    derive,
    rand,
    origin,
    mode,
  });
  const chain = escrow({
    db,
    one,
    run,
    all,
    check,
    transaction,
    auth,
    env,
    read,
    transport,
    booking: (id) => booking(id),
  });
  db.exec(
    "CREATE TABLE IF NOT EXISTS pixmeta(id TEXT PRIMARY KEY REFERENCES jobs,code TEXT,checked INTEGER DEFAULT 0,issue INTEGER DEFAULT 0)",
  );
  db.exec(`CREATE TABLE IF NOT EXISTS pix_attempts(id TEXT PRIMARY KEY REFERENCES pixmeta,attempted INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS job_pending ON jobs(uid,kind,state);`);

  const select = `SELECT b.*,m.business seller,h.business lodging FROM bookings b JOIN users m ON b.merchant=m.id JOIN users h ON b.hotel=h.id`;
  const booking = (id) => one(select + " WHERE b.id=?", id);

  const access = accessControl({ db, one, all, run, check, rand });
  const ops = support({
    isStaff: access.isStaff,
    personal: access.personal,
    db,
    run,
    all,
    check,

    mode,
  });
  let polling = false,
    chainCursor = 0;
  async function tick() {
    if (polling) return;
    polling = true;
    try {
      await Promise.all([out.sync(),ramp.reconcile(read)]);
      if (chain.enabled)
        for (const r of all(
          "SELECT ref,rowid AS cursor FROM chains WHERE ref NOT IN (SELECT id FROM bookings WHERE state='expired') AND status NOT IN (3,4,7,9) ORDER BY (rowid<=?),rowid LIMIT 8",
          chainCursor,
        )) {
          try {
            chainCursor = r.cursor;
            await chain.sync(r.ref);
          } catch {}
        }
    } finally {
      polling = false;
    }
  }
  const travel = trips({
    db,
    one,
    all,
    run,
    check,
    text,
    cents,
    rand,
    booking,
    mode,
  });

  const ramp = topups(
    db,
    ["testnet", "pool", "pods"].includes(env.PIX_RAMP),
    check,
    auth,
    env,
    () => chain.reference,
  );
  const out = sends({ db, auth, env, check, chain, read, transport });
  const social = community({ db, one, all, run, check, text });
  function action(u, a, p, h, img) {
    const uid = u.id,
      partner = u.partner === "approved",
      id = p.id || "",
      now = Date.now();
    check(typeof id === "string", 400);
    if (
      [
        "grantstaff",
        "revokestaff",
        "privacyrequest",
        "privacyreview",
        "transferprivacy",
        "clarifyprivacy",
        "withdrawprivacy",
      ].includes(a)
    )
      return access.act(u, a, p);
    if (a === "podskyc") return ramp.verify(uid,p);
    if (a === "podspay") return ramp.pay(uid, p);
    if (a === "topup") return ramp.open(uid, p);
    if (a === "privacydetail") return access.detail(u, p);
    if (a === "splitinputs") {
      check(p.expectedUser === uid, 403);
      const b = booking(id),
        c = chain.load(id);
      check(
        c &&
          b?.buyer === uid &&
          ["paid", "latefund", "performed"].includes(b.state),
        403,
      );
      return { split: JSON.parse(c.terms).split };
    }
    if (a === "support") return ops.search(u, p);
    if (a === "exportdata") {
      check(p.expectedUser === uid, 403);
      return ops.exportData(u);
    }

    if (["profile", "rate", "read"].includes(a)) return social.act(u, a, p);
    if (a === "reserve") {
      check(p.chain === true, 409);
      check(chain.canBook, 503);
      const ticket = travel.action(u, a, p, img);
      const existing = chain.load(ticket.id);
      if (existing) {
        check(p.chain === true && JSON.parse(existing.terms).rate === p.rate);
        return ticket;
      }
      if (p.chain) {
        check(chain.enabled && chain.rate === p.rate, 409);
        const b = booking(ticket.id);
        check(b.state === "draft" && b.buyer === uid && b.amount === p.total);
        check(Number.isSafeInteger(h));
        chain.create(b, h);
      }
      run("INSERT INTO audit VALUES(?,?,?,?)", uid, a, ticket.id, now);
      return ticket;
    }
    if (a === "favorite") {
      check(typeof p.saved === "boolean" && id.length > 0, 400);
      if (p.saved) {
        check(
          one(
            `SELECT 1 FROM tours t JOIN users m ON m.id=t.merchant JOIN users h ON h.id=t.hotel
          WHERE t.id=? AND t.active=1 AND m.partner='approved' AND h.partner='approved'
          AND EXISTS(SELECT 1 FROM departures d WHERE d.tour=t.id AND d.starts>?)`,
            id,
            now,
          ),
          404,
        );
        run("INSERT OR IGNORE INTO favorites(uid,tour) VALUES(?,?)", uid, id);
      } else run("DELETE FROM favorites WHERE uid=? AND tour=?", uid, id);
      return {};
    }
    run("INSERT INTO audit VALUES(?,?,?,?)", uid, a, id, now);
    if (["publish", "schedule", "visibility", "checkin"].includes(a))
      return travel.action(u, a, p, img);
    if (a === "suspend" || a === "restore") {
      check(u.admin && uid !== id, 403);
      const suspend = a === "suspend";
      check(
        run(
          "UPDATE users SET partner=? WHERE id=? AND partner=?",
          suspend ? "suspended" : "approved",
          id,
          suspend ? "approved" : "suspended",
        ).changes,
      );
    } else if (a === "apply") {
      check(["none", "rejected"].includes(u.partner));
      run(
        "UPDATE users SET partner='pending',business=? WHERE id=?",
        text(p.business),
        uid,
      );
    } else if (["approve", "reject"].includes(a)) {
      check(u.admin && uid !== id, 403);
      check(
        run(
          "UPDATE users SET partner=? WHERE id=? AND partner='pending'",
          a === "approve" ? "approved" : "rejected",
          id,
        ).changes,
      );
    } else if (a === "create") {
      check(partner, 403);
      check(p.chain === true, 409);
      check(chain.canBook, 503);
      const hotel = p.same === true ? uid : text(p.hotel);
      check(hotel !== uid || p.same === true, 400);
      check(
        one("SELECT id FROM users WHERE id=? AND partner='approved'", hotel),
        400,
      );
      check(
        Number.isSafeInteger(p.starts) &&
          p.starts > now &&
          p.starts < now + 31536000000,
        400,
      );
      const code = rand();
      run(
        "INSERT INTO bookings VALUES(?,?,?,NULL,?,?,?,'open')",
        code,
        uid,
        hotel,
        text(p.title),
        p.starts,
        cents(p.amount),
      );
      run("INSERT INTO booking_shares VALUES(?,?)", code, share(p, check));
      chain.create(booking(code), h);
      return { code };
    } else {
      check(a === "claim", 403);
      const b = booking(id);
      check(b && chain.load(id), 404);
      check(chain.canSign, 503);
      chain.claim(b, uid);
      for (const who of [b.merchant, b.hotel])
        check(
          one("SELECT 1 FROM users WHERE id=? AND partner='approved'", who),
          403,
        );
      check(b.merchant !== uid && b.hotel !== uid, 403);
      check(b.state === "open" && b.starts > now);
      run("UPDATE bookings SET buyer=?,state='reserved' WHERE id=?", uid, id);
    }
    return {};
  }
  function view(u, page, personalPage) {
    const { id, email, name, partner, business, admin } = u;
    if (!auth.verified(id))
      return { mode, mailReady, user: { id, email, verified: false } };
    return {
      mode,
      mailReady,
      ...social.account(u),
      ...access.view(u, page, personalPage),

      catalog: travel.catalog(id),

      ramp: ramp.view(id),
      out: out.view(id),
      aleo: true,
      canSign: chain.canSign,
      canBook: chain.canBook,
      aleoRate: chain.rate,
      rateDate: chain.reference?.date,
      user: {
        id,
        email,
        name,
        partner,
        business,
        admin,
        staff: access.isStaff(id),
        verified: true,
        address: auth.address(id),
      },
      dashboard: admin
        ? {
            stats: one(
              "SELECT (SELECT count(*) FROM users) users, (SELECT count(*) FROM bookings) bookings,(SELECT coalesce(sum(amount),0) FROM bookings WHERE state='released' AND id NOT IN (SELECT ref FROM chains)) volume,(SELECT coalesce(sum(amount),0) FROM ledger WHERE kind='fee') fees,((SELECT count(*) FROM jobs WHERE state='pending')+(SELECT count(*) FROM topups WHERE cents>0 AND stage NOT IN ('done','closed'))) waiting",
            ),
            partners: all(
              "SELECT id,business,partner FROM users WHERE partner IN ('approved','suspended') ORDER BY business",
            ),
            log: all(
              "SELECT action,substr(actor,-8) actor,at FROM audit ORDER BY rowid DESC LIMIT 20",
            ),
          }
        : undefined,

      bookings: all(
        select +
          " WHERE b.buyer=? OR b.merchant=? OR b.hotel=? OR (?=1 AND b.state IN ('disputed','refund_failed')) ORDER BY b.rowid DESC",
        id,
        id,
        id,
        admin,
      ).map((b) => ({
        ...b,
        lodging: undefined,
        ...travel.detail(b, id),
        score:
          b.buyer === id && b.state === "released"
            ? one("SELECT score FROM ratings WHERE ref=?", b.id)?.score
            : undefined,
        chain: chain.view(b, id),
        buyer: b.buyer === id,
        merchant: b.merchant === id,
        hotel: b.hotel === id,
      })),
      pending: admin
        ? all(
            "SELECT id,name,business,email FROM users WHERE partner='pending'",
          )
        : [],
    };
  }
  const attempts = new Map(),
    signup = new Map();
  const server = createServer(async (req, res) => {
    const path = req.url;
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' https://api.explorer.provable.com; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const send = (o = {}, n = 200) => {
      res.writeHead(n, { "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    };
    try {
      if (req.method === "POST" && path === PATH) {
        const status = await webhook(db, req, env.PODS_WEBHOOK_SECRET);
        return send({ ok: status === 200 }, status);
      }
      if (req.method === "GET" && /^\/photos\/[a-f0-9]{36}\.jpg$/.test(path)) {
        const pic = one("SELECT jpeg FROM photos WHERE id=?", path);
        check(pic, 404);
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "private,max-age=3600");
        return res.end(pic.jpeg);
      }
      if (
        req.method === "GET" &&
        (path === "/" ||
          /^\/(assets\/[\w.-]+|paraty.jpg|barco.jpg|centro.jpg|foto-conceitual.jpg|manifest\.webmanifest|sw\.js|icon-(192|512)\.png)$/.test(
            path,
          ))
      ) {
        const file = path === "/" ? "/index.html" : path;
        const url = new URL("../dist" + file, import.meta.url);
        let data;
        try {
          data = readFileSync(url);
        } catch {
          return send({ error: true }, 404);
        }
        if (file.startsWith("/assets/"))
          res.setHeader("Cache-Control", "public,max-age=31536000,immutable");
        res.setHeader(
          "Content-Type",
          {
            js: "text/javascript",
            wasm: "application/wasm",
            bin: "application/octet-stream",
            css: "text/css",
            jpg: "image/jpeg",
            png: "image/png",
            webmanifest: "application/manifest+json",
            woff2: "font/woff2",
            html: "text/html; charset=utf-8",
          }[file.split(".").pop()] || "application/octet-stream",
        );
        return res.end(data);
      }
      check(req.method === "POST" && /^\/api\/[a-z]+$/.test(path), 404);
      const a = path.slice(5);
      check(req.headers["content-type"] === "application/json", 400);
      check(req.headers.origin === origin, 403);
      if (
        [
          "queue",
          "event",
          "credit",
          "syncpix",
          "examples",
          "transfer",
          "prepare",
          "discard",
          "receipts",
          "withdraw",
          "deposit",
          "pay",
          "refund",
          "resolve",
          "release",
          "perform",
          "cancel",
          "dispute",
        ].includes(a)
      )
        check(false, 403);
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        check(
          raw.length <=
            (["submit", "sendsubmit"].includes(a)
              ? 4010000
              : a === "publish"
                ? 2010000
                : 4096),
          413,
        );
      }
      const p = JSON.parse(raw);
      check(p && typeof p === "object", 400);

      const token = digest(
        req.headers.cookie?.match(/(?:^|; )yutu=([a-f0-9]+)/)?.[1] || "",
      );
      const cookie = (s, age) =>
        res.setHeader(
          "Set-Cookie",
          "yutu=" +
            s +
            "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
            age +
            (secure ? "; Secure" : ""),
        );
      const ip = req.socket.remoteAddress;
      if (["signupchallenge", "register", "forgot", "sendcode"].includes(a))
        check(mailReady, 503);
      if (a === "signupchallenge") {
        const now = Date.now();
        for (const [id, item] of signup)
          if (item.until <= now) signup.delete(id);
        check(signup.size < 1000, 429);
        const email = text(p.email, 254).toLowerCase();
        const id = rand(),
          message = [
            "YUTU CREATE TESTNET WALLET",
            origin,
            mode,
            id,
            rand(),
          ].join("|");
        signup.set(id, { email, message, until: now + 120000 });
        return send({ id, message });
      }
      if (a === "forgot" || a === "reset") {
        const email = text(p.email, 254).toLowerCase();
        const target = one("SELECT id FROM users WHERE email=?", email);
        if (a === "forgot") await auth.request(target, email, "reset", ip);
        else await auth.consume(target, "reset", p, ip);
        return send();
      }
      if (a === "logout") {
        run("DELETE FROM sessions WHERE token=?", token);
        cookie("", 0);
        return send();
      }
      if (a === "login" || a === "register") {
        const email = text(p.email, 254).toLowerCase(),
          password = p.password;
        check(
          typeof password === "string" &&
            password.length <= 128 &&
            password.trim().length >= 12,
          400,
        );
        check(
          /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) &&
            password.length >= 12,
          400,
        );
        const now = Date.now();
        for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
        for (const [k, max] of [
          [email, 12],
          [req.socket.remoteAddress, 100],
        ]) {
          const entry = attempts.get(k) || { n: 0, until: now + 60000 };
          attempts.set(k, entry);
          check(++entry.n <= max, 429);
        }
        if (a === "register") {
          check(
            !["pin", "again", "key", "privateKey"].some((k) => k in p),
            400,
          );
          const item = signup.get(p.signupId);
          check(item && item.email === email && item.until > Date.now(), 409);
          signup.delete(p.signupId);
          await auth.proveWallet(item.message, p);
        }
        const old = one("SELECT * FROM users WHERE email=?", email);
        const salt = old?.salt || rand(),
          hash = await derive(password, salt);
        const uid = a === "register" ? p.signupId : old?.id || rand(),
          sid = rand();
        transaction(() => {
          if (a === "register") {
            check(p.accepted === true, 400);
            check(
              !one("select 1 from wallets where address=?", p.address),
              409,
            );
            check(!one("SELECT id FROM users WHERE email=?", email));
            run(
              "INSERT INTO users(id,email,name,salt,hash,accepted,terms) VALUES(?,?,?,?,?,?,'beta-29.18')",
              uid,
              email,
              text(p.name, 50),
              salt,
              hash,
              Date.now(),
            );
            run(
              "INSERT INTO wallets(uid,address,at) VALUES(?,?,?)",
              uid,
              p.address,
              Date.now(),
            );
            run(
              "INSERT INTO audit VALUES(?,?,?,?)",
              uid,
              "wallet",
              "",
              Date.now(),
            );
          } else
            check(
              old &&
                timingSafeEqual(old.hash, hash) &&
                one("SELECT 1 FROM users WHERE id=? AND salt=?", uid, salt),
              401,
            );
          run("DELETE FROM sessions WHERE expires<=? OR token=?", now, token);
          run(
            "INSERT INTO sessions VALUES(?,?,?)",
            digest(sid),
            uid,
            now + 43200000,
          );
        });
        cookie(sid, 43200);
        return send();
      }
      const u = one(
        "SELECT users.* FROM sessions JOIN users ON users.id=sessions.uid WHERE token=? AND expires>?",
        token,
        Date.now(),
      );
      if (u && ["view", "reserve"].includes(a)) travel.expire(Date.now());
      if (a === "view")
        return send({
          network: "testnet",
          ...(u ? view(u, p.queuePage, p.requestPage) : { mode, mailReady }),
        });
      check(u, 401);
      check(p.expectedUser === undefined || p.expectedUser === u.id, 403);
      if (a === "sendcode" || a === "verify") {
        check(!auth.verified(u.id));
        if (a === "sendcode") await auth.request(u, u.email, "verify", ip);
        else await auth.consume({ ...u, currentToken: token }, "verify", p, ip);
        return send();
      }
      check(auth.verified(u.id), 403);
      let proof;
      if (a === "privacyrequest") {
        check(p.expectedUser === u.id, 403);
        check(typeof p.password === "string" && p.password.length <= 128, 400);
        const key = "privacy:" + u.id,
          now = Date.now();
        for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
        const limit = attempts.get(key) || { n: 0, until: now + 60000 };
        attempts.set(key, limit);
        check(++limit.n <= 5, 429);
        check(timingSafeEqual(u.hash, await derive(p.password, u.salt)), 403);
        proof = u.salt;
      }
      if (a === "challenge") return send(auth.challenge(u, token));
      if (a === "link") {
        await auth.link(u, token, p);
        return send();
      }
      if (a === "preview") {
        const b = booking(text(p.id));
        check(b && b.state === "open" && b.starts > Date.now(), 404);
        const { id, title, amount, starts, seller, lodging } = b;
        return send({
          id,
          title,
          amount,
          starts,
          seller,

          chain: chain.view(b, "preview"),
        });
      }

      if (a === "syncchain") {
        const b = booking(text(p.id));
        check(
          b && (u.admin || [b.buyer, b.merchant, b.hotel].includes(u.id)),
          403,
        );
        await chain.sync(p.id);
        return send();
      }
      if (["sendkey", "sendsubmit"].includes(a))
        return send(await out.run(u.id, token, p, a === "sendsubmit"));
      if (["pubkey", "submit"].includes(a))
        return send(await chain.prove(u, a, p, token));
      let img;
      if (a === "publish") {
        check(u.partner === "approved", 403);
        img = await travel.photo(p.photo);
      }
      let h;
      if (a === "reserve" && p.chain === true) {
        check(chain.enabled && auth.address(u.id), 403);
        check(chain.canBook, 503);
        check(p.rate === chain.rate, 409);
        if (
          !one(
            "SELECT 1 FROM guests WHERE request=?",
            typeof p.request === "string" ? p.request : "",
          )
        )
          h = await chain.height();
      }
      if (a === "create" && p.chain) {
        check(chain.enabled && u.partner === "approved", 403);
        check(chain.canBook, 503);
        h = await chain.height();
      }
      send(
        transaction(() => {
          const current = one(
            "SELECT users.* FROM sessions JOIN users ON users.id=sessions.uid WHERE token=? AND expires>?",
            token,
            Date.now(),
          );
          check(current && current.id === u.id, 401);
          if (a === "privacyrequest") check(current.salt === proof, 403);
          return action(current, a, p, h, img);
        }),
      );
    } catch (e) {
      if (!e.status && !(e instanceof SyntaxError))
        console.error(e.code || "server error");
      send({ error: true }, e.status || (e instanceof SyntaxError ? 400 : 500));
    }
  });
  let timer;
  server.on("listening", () => {
    if (chain.enabled)
      timer = setInterval(
        () => tick().catch(() => console.error("Sync unavailable")),
        30000,
      ).unref();
  });
  server.on("close", () => clearInterval(timer));
  return { server, db, tick };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const env = webConfig();
  const { server, db } = start({ env, origin: env.ORIGIN });
  if (process.argv[2] !== "admin") {
    async function refresh() {
      try {
        env.reference = await dollarReference();
      } catch {
        console.error(
          "BCB indisponível. Apenas referências datadas e válidas serão usadas.",
        );
      }
    }
    void refresh();
    setInterval(refresh, 3600000).unref();
  }
  if (process.argv[2] === "admin") {
    const r = db
      .prepare(
        "UPDATE users SET admin=1 WHERE id=? AND email=? AND id IN (SELECT uid FROM verified)",
      )
      .run(process.argv[3], process.argv[4]);
    if (!r.changes) throw Error("Check account ID and email");
    db.close();
  } else
    server.listen(4000, "127.0.0.1", () =>
      console.log(env.ORIGIN || "http://localhost:4000"),
    );
}
