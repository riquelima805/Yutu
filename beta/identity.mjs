import { randomInt } from "node:crypto";
import { smtpReady } from "./config.mjs";
export function mailer(env) {
  if (!smtpReady(env)) return null;
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_PORT = "465" } = env;
  return async ({ email, kind, code }) => {
    const { default: mailer } = await import("nodemailer");
    const smtp = mailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: SMTP_PORT === "465",
      requireTLS: true,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: 10000,
      socketTimeout: 15000,
    });
    const subject =
      kind === "verify" ? "Yutu • Confirmar e-mail" : "Yutu • Redefinir senha";
    await smtp.sendMail({
      from: SMTP_FROM,
      to: { address: email, name: "" },
      subject,
      text:
        subject +
        "\n\n" +
        code +
        "\n\nCódigo válido por 10 minutos. Não compartilhe. Se não solicitou, ignore esta mensagem.",
    });
  };
}
export function identity({
  db,
  one,
  run,
  check,
  transaction,
  digest,
  deliver,
  derive,
  rand,
  origin,
  mode,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS verified(uid TEXT PRIMARY KEY REFERENCES users,at INTEGER);
 CREATE TABLE IF NOT EXISTS codes(uid TEXT REFERENCES users,kind TEXT,hash TEXT,expires INTEGER,tries INTEGER,PRIMARY KEY(uid,kind));
 CREATE TABLE IF NOT EXISTS wallets(uid TEXT PRIMARY KEY REFERENCES users,address TEXT UNIQUE,at INTEGER);
 CREATE TABLE IF NOT EXISTS challenges(token TEXT PRIMARY KEY,uid TEXT,message TEXT,expires INTEGER);`);
  const limits = new Map();
  function limit(k, n) {
    const now = Date.now();
    for (const [key, v] of limits) if (v.end < now) limits.delete(key);
    const v = limits.get(k) || { end: now + 600000, count: 0 };
    limits.set(k, v);
    check(++v.count <= n, 429);
  }
  const verified = (uid) => !!one("SELECT 1 FROM verified WHERE uid=?", uid);
  const address = (uid) =>
    one("SELECT address FROM wallets WHERE uid=?", uid)?.address;
  async function request(user, email, kind, ip) {
    check(deliver, 503);
    limit("mail:" + ip, 50);
    limit(kind + email, 4);
    if (!user) return;
    const code = String(randomInt(10000000, 100000000));
    run(
      "INSERT OR REPLACE INTO codes VALUES(?,?,?,?,0)",
      user.id,
      kind,
      digest(user.id + kind + code),
      Date.now() + 600000,
    );
    const send = () => deliver({ uid: user.id, email, kind, code });
    if (kind === "reset")
      void Promise.resolve()
        .then(send)
        .catch(() => console.error("Delivery failed"));
    else
      try {
        await send();
      } catch {
        check(false, 503);
      }
  }
  async function consume(user, kind, p, ip) {
    limit("try:" + ip, 80);
    const id = user?.id || "",
      record = one("SELECT * FROM codes WHERE uid=? AND kind=?", id, kind);
    check(record && record.expires > Date.now() && record.tries < 5, 400);
    run("UPDATE codes SET tries=tries+1 WHERE uid=? AND kind=?", id, kind);
    check(
      typeof p.code === "string" && record.hash === digest(id + kind + p.code),
      400,
    );
    let salt, hash;
    if (kind === "reset") {
      check(
        typeof p.password === "string" &&
          p.password.trim().length >= 12 &&
          p.password.length <= 128,
        400,
      );
      salt = rand();
      hash = await derive(p.password, salt);
    }
    transaction(() => {
      check(
        run(
          "DELETE FROM codes WHERE uid=? AND kind=? AND hash=? AND expires>?",
          id,
          kind,
          record.hash,
          Date.now(),
        ).changes,
        400,
      );
      if (kind === "reset") {
        run("UPDATE users SET salt=?,hash=? WHERE id=?", salt, hash, id);
        run("DELETE FROM sessions WHERE uid=?", id);
        run("DELETE FROM challenges WHERE uid=?", id);
        run("DELETE FROM codes WHERE uid=?", id);
      } else {
        run(
          "DELETE FROM sessions WHERE uid=? AND token<>?",
          id,
          user.currentToken,
        );
      }
      run("INSERT OR REPLACE INTO verified VALUES(?,?)", id, Date.now());
      run("INSERT INTO audit VALUES(?,?,?,?)", id, kind, "", Date.now());
    });
  }
  async function proveWallet(message, p) {
    check(
      /^aleo1[a-z0-9]{58}$/.test(p.address) &&
        typeof p.signature === "string" &&
        p.signature.length === 216,
      400,
    );
    const { Signature, Address } = await import("@provablehq/sdk/testnet.js");
    let valid = false;
    try {
      valid = Signature.from_string(p.signature).verify(
        Address.from_string(p.address),
        new TextEncoder().encode(message),
      );
    } catch {}
    check(valid, 403);
  }
  async function link(u, token, p) {
    const c = one(
      "SELECT * FROM challenges WHERE token=? AND uid=?",
      token,
      u.id,
    );
    check(c && c.expires > Date.now(), 409);
    await proveWallet(c.message, p);
    transaction(() => {
      check(
        one(
          "SELECT 1 FROM sessions WHERE token=? AND uid=? AND expires>?",
          token,
          u.id,
          Date.now(),
        ),
        401,
      );
      check(
        run(
          "DELETE FROM challenges WHERE token=? AND message=? AND expires>?",
          token,
          c.message,
          Date.now(),
        ).changes,
      );
      check(
        !one(
          "SELECT 1 FROM wallets WHERE address=? AND uid<>?",
          p.address,
          u.id,
        ),
      );
      check(!address(u.id) || address(u.id) === p.address);
      run(
        "INSERT OR IGNORE INTO wallets VALUES(?,?,?)",
        u.id,
        p.address,
        Date.now(),
      );
      run("INSERT INTO audit VALUES(?,'wallet','',?)", u.id, Date.now());
    });
  }
  function challenge(u, token) {
    limit("wallet:" + u.id, 30);
    const message = [
      "YUTU LINK TESTNET WALLET",
      origin,
      mode,
      u.id,
      rand(),
    ].join("|");
    run("DELETE FROM challenges WHERE expires<=?", Date.now());
    run(
      "INSERT OR REPLACE INTO challenges VALUES(?,?,?,?)",
      token,
      u.id,
      message,
      Date.now() + 120000,
    );
    return { message };
  }
  return { request, consume, verified, address, challenge, link, proveWallet };
}
