export function community({ db, one, all, run, check, text }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS profiles(uid TEXT PRIMARY KEY REFERENCES users,city TEXT NOT NULL,bio TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ratings(ref TEXT PRIMARY KEY REFERENCES guests,score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5));
 CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,uid TEXT NOT NULL REFERENCES users,kind TEXT,title TEXT,at INTEGER,seen INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS inbox ON notices(uid,id);
 CREATE INDEX IF NOT EXISTS receipts ON ledger(uid,kind,at);
 CREATE TRIGGER IF NOT EXISTS wallet_notice AFTER UPDATE OF state ON jobs
 WHEN NEW.state<>OLD.state AND NEW.kind IN ('deposit','withdraw') AND NEW.state IN ('done','failed') BEGIN
 INSERT INTO notices(uid,kind,title,at) VALUES(NEW.uid,NEW.kind||'_'||NEW.state,'#'||substr(NEW.id,-8),unixepoch()*1000);
 END;
 CREATE TRIGGER IF NOT EXISTS wallet_issue AFTER UPDATE OF issue ON pixmeta WHEN NEW.issue=1 AND OLD.issue=0 BEGIN
 INSERT INTO notices(uid,kind,title,at) SELECT uid,kind||'_issue','#'||substr(id,-8),unixepoch()*1000 FROM jobs WHERE id=NEW.id AND state='pending';
 END;
 CREATE TRIGGER IF NOT EXISTS partner_notice AFTER UPDATE OF partner ON users WHEN NEW.partner<>OLD.partner BEGIN
 INSERT INTO notices(uid,kind,title,at) VALUES(NEW.id,NEW.partner,NEW.business,unixepoch()*1000);
 END;
 CREATE TRIGGER IF NOT EXISTS catalog_draft_notice AFTER INSERT ON bookings WHEN NEW.state='draft' AND NEW.buyer IS NOT NULL BEGIN
 INSERT INTO notices(uid,kind,title,at) SELECT id,NEW.state,NEW.title,unixepoch()*1000 FROM users WHERE id IN (NEW.buyer,NEW.merchant,NEW.hotel);
 END;
 CREATE TRIGGER IF NOT EXISTS start_notice AFTER INSERT ON bookings WHEN NEW.state='reserved' BEGIN
 INSERT INTO notices(uid,kind,title,at) SELECT id,NEW.state,NEW.title,unixepoch()*1000 FROM users WHERE id IN (NEW.buyer,NEW.merchant,NEW.hotel);
 END;
 CREATE TRIGGER IF NOT EXISTS booking_notice AFTER UPDATE OF state ON bookings WHEN NEW.state<>OLD.state BEGIN
 INSERT INTO notices(uid,kind,title,at) SELECT id,NEW.state,NEW.title,unixepoch()*1000 FROM users WHERE id IN (NEW.buyer,NEW.merchant,NEW.hotel);
 END;
 CREATE TRIGGER IF NOT EXISTS admission_notice AFTER INSERT ON admissions BEGIN
 INSERT INTO notices(uid,kind,title,at) SELECT buyer,'admitted',title,NEW.at FROM bookings WHERE id=NEW.ref;
 END;`);
  function act(u, a, p) {
    if (a === "profile") {
      check(u.partner === "approved", 403);
      if (p.clear === true) run("DELETE FROM profiles WHERE uid=?", u.id);
      else
        run(
          "INSERT INTO profiles VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET city=excluded.city,bio=excluded.bio",
          u.id,
          text(p.city, 60),
          text(p.bio, 240),
        );
    } else if (a === "rate") {
      check(Number.isInteger(p.score) && p.score >= 1 && p.score <= 5, 400);
      const b = one("SELECT buyer,state FROM bookings WHERE id=?", p.id);
      check(b?.buyer === u.id, 403);
      check(
        b.state === "released" &&
          one(
            "SELECT 1 FROM guests JOIN admissions USING(ref) WHERE ref=?",
            p.id,
          ),
      );
      check(
        run("INSERT OR IGNORE INTO ratings VALUES(?,?)", p.id, p.score).changes,
      );
    } else if (a === "read") {
      check(
        Number.isSafeInteger(p.last) &&
          one("SELECT 1 FROM notices WHERE uid=? AND id=?", u.id, p.last),
        400,
      );
      run(
        "UPDATE notices SET seen=1 WHERE uid=? AND id<=? AND seen=0",
        u.id,
        p.last,
      );
    }
    return { ok: true };
  }
  function account(u) {
    const notices = all(
      "SELECT id,kind,title,at,seen,EXISTS(SELECT 1 FROM privacy_links WHERE notice=notices.id) linked FROM notices WHERE uid=? ORDER BY id DESC LIMIT 30",
      u.id,
    );
    if (u.partner !== "approved") return { notices };

    const d = new Date(Date.now() - 10800000);
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 3);
    const earnings = one(
      `SELECT coalesce(sum(amount),0) total,coalesce(sum(amount) FILTER(WHERE at>=?),0) month,
 count(DISTINCT ref) bookings,coalesce(sum(amount) FILTER(WHERE kind='guide'),0) guide,coalesce(sum(amount) FILTER(WHERE kind='hotel'),0) hotel FROM ledger WHERE uid=? AND kind IN ('guide','hotel')`,
      start,
      u.id,
    );
    return {
      notices,
      earnings,
      profile: one("SELECT city,bio FROM profiles WHERE uid=?", u.id),
    };
  }
  return { account, act };
}
