import { share, initShares } from "./shares.mjs";
import sharp from "sharp";
import { createHmac } from "node:crypto";
export function trips({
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
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS tours(id TEXT PRIMARY KEY,merchant TEXT REFERENCES users,hotel TEXT REFERENCES users,title TEXT,description TEXT,meeting TEXT,category TEXT,photo TEXT,adult INTEGER,child INTEGER,duration INTEGER,active INTEGER DEFAULT 1);
 CREATE TABLE IF NOT EXISTS favorites(uid TEXT NOT NULL REFERENCES users(id),tour TEXT NOT NULL REFERENCES tours(id),PRIMARY KEY(uid,tour));
 CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY,jpeg BLOB);
 CREATE TABLE IF NOT EXISTS departures(id TEXT PRIMARY KEY,tour TEXT REFERENCES tours,starts INTEGER,capacity INTEGER,UNIQUE(tour,starts));
 CREATE TABLE IF NOT EXISTS guests(ref TEXT PRIMARY KEY REFERENCES bookings,departure TEXT REFERENCES departures,adults INTEGER,children INTEGER,until INTEGER,request TEXT UNIQUE);
 CREATE INDEX IF NOT EXISTS guest_slots ON guests(departure);
 CREATE TABLE IF NOT EXISTS admissions(ref TEXT PRIMARY KEY REFERENCES bookings,staff TEXT REFERENCES users,at INTEGER);
 CREATE TABLE IF NOT EXISTS ticketkey(id INTEGER PRIMARY KEY,secret TEXT);
 `);
  initShares(db);
  run("INSERT OR IGNORE INTO ticketkey VALUES(1,?)", rand() + rand());
  const secret = one("SELECT secret FROM ticketkey").secret;
  function voucher(id) {
    return (
      "yutu-pass:" +
      mode +
      ":" +
      id +
      ":" +
      createHmac("sha256", secret)
        .update(mode + "|" + id)
        .digest("hex")
        .slice(0, 32)
    );
  }
  const approved = (id) =>
    one("SELECT 1 FROM users WHERE id=? AND partner='approved'", id);
  const available = `SELECT d.*,sum(CASE WHEN b.state IN ('paid','performed','released','releasing','disputed','resolved','settled') THEN g.adults+g.children ELSE 0 END) confirmed, d.capacity-coalesce(sum(CASE WHEN b.state NOT IN ('cancelled','expired','refunded','latefund') AND (b.state NOT IN ('draft','reserved') OR g.until>?) THEN g.adults+g.children ELSE 0 END),0) remaining FROM departures d LEFT JOIN guests g ON d.id=g.departure LEFT JOIN bookings b ON g.ref=b.id`;
  const info = (ref) =>
    one(
      `SELECT g.adults,g.children,g.until,t.active,t.meeting,t.duration,t.photo FROM guests g JOIN departures d ON d.id=g.departure JOIN tours t ON t.id=d.tour WHERE g.ref=?`,
      ref,
    );
  const admission = (ref) =>
    one("SELECT at FROM admissions WHERE ref=?", ref)?.at;
  function expire(now) {
    run(
      "UPDATE bookings SET state='expired' WHERE state IN ('draft','reserved') AND id IN (SELECT ref FROM guests WHERE until<=?)",
      now,
    );
  }
  function catalog(uid) {
    const now = Date.now();
    const slots = all(
      available + " WHERE d.starts>? GROUP BY d.id ORDER BY d.starts",
      now,
      now,
    );
    return all(
      `SELECT t.*,EXISTS(SELECT 1 FROM wallets WHERE uid=t.merchant) AND EXISTS(SELECT 1 FROM wallets WHERE uid=t.hotel) wallets,u.business seller,p.city,p.bio,r.stars,r.votes,EXISTS(SELECT 1 FROM favorites f WHERE f.uid=? AND f.tour=t.id) favorite FROM tours t LEFT JOIN profiles p ON p.uid=t.merchant LEFT JOIN (SELECT d.tour,round(avg(score),1) stars,count(*) votes FROM ratings JOIN guests USING(ref) JOIN departures d ON d.id=guests.departure GROUP BY d.tour) r ON r.tour=t.id JOIN users u ON u.id=t.merchant JOIN users h ON h.id=t.hotel WHERE t.merchant=? OR (t.active=1 AND u.partner='approved' AND h.partner='approved') ORDER BY t.rowid DESC`,
      uid,
      uid,
    )
      .map(({ merchant, hotel, ...tour }) => ({
        ...tour,

        ...(uid === merchant
          ? {
              bps:
                one("SELECT bps FROM tour_shares WHERE ref=?", tour.id)?.bps ??
                (merchant === hotel ? 0 : 2000),
            }
          : {}),
        mine: uid === merchant,
        own: [merchant, hotel].includes(uid),
        slots: slots.filter((s) => s.tour === tour.id),
      }))
      .filter((t) => t.mine || t.slots.length);
  }
  function detail(b, uid) {
    const trip = info(b.id),
      checked = admission(b.id);
    const end = b.starts + (trip?.duration || 240) * 60000;
    return {
      trip,
      checked,
      voucher:
        uid === b.buyer && b.state === "paid" && !checked && Date.now() < end
          ? voucher(b.id)
          : undefined,
    };
  }
  function addSlots(id, slots) {
    check(Array.isArray(slots) && slots.length && slots.length <= 30, 400);
    for (const s of slots) {
      const now = Date.now();
      check(
        Number.isSafeInteger(s?.starts) &&
          s.starts > now &&
          s.starts < now + 365 * 86400000 &&
          Number.isInteger(s.capacity) &&
          s.capacity > 0 &&
          s.capacity <= 500,
        400,
      );
      check(
        run(
          "INSERT OR IGNORE INTO departures VALUES(?,?,?,?)",
          rand(),
          id,
          s.starts,
          s.capacity,
        ).changes,
      );
    }
  }
  async function photo(input) {
    if (["barco", "paraty", "centro"].includes(input))
      return { path: "/" + input + ".jpg" };
    check(
      typeof input === "string" &&
        input.startsWith("data:image/jpeg;base64,") &&
        input.length < 2000000,
      400,
    );
    try {
      const bytes = Buffer.from(input.slice(23), "base64");
      check(bytes[0] === 255 && bytes[1] === 216, 400);
      const jpeg = await sharp(bytes, { limitInputPixels: 16000000 })
        .rotate()
        .resize(1200, 800, { fit: "cover", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return { path: "/photos/" + rand() + ".jpg", jpeg };
    } catch {
      check(false, 400);
    }
  }
  function action(u, a, p, img) {
    const uid = u.id,
      now = Date.now();
    if (a === "reserve") {
      check(
        typeof p.request === "string" && /^[a-f0-9-]{36}$/.test(p.request),
        400,
      );
      const old = one("SELECT * FROM guests WHERE request=?", p.request);
      if (old) {
        check(
          booking(old.ref).buyer === uid &&
            old.departure === p.id &&
            old.adults === p.adults &&
            old.children === p.children &&
            booking(old.ref).amount === p.total &&
            !!one("SELECT 1 FROM chains WHERE ref=?", old.ref) === !!p.chain,
        );
        return { id: old.ref };
      }
      const slot = one(available + " WHERE d.id=? GROUP BY d.id", now, p.id);
      check(slot && slot.starts > now, 409);
      const tour = one("SELECT * FROM tours WHERE id=?", slot.tour);
      check(
        tour.active &&
          approved(tour.merchant) &&
          approved(tour.hotel) &&
          ![tour.merchant, tour.hotel].includes(uid),
        403,
      );
      const { adults, children } = p;
      check(
        Number.isInteger(adults) &&
          adults > 0 &&
          Number.isInteger(children) &&
          children >= 0 &&
          adults + children <= 500,
        400,
      );
      check(adults + children <= slot.remaining);
      check(
        !one(
          "SELECT 1 FROM bookings b JOIN guests g ON g.ref=b.id WHERE b.buyer=? AND g.departure=? AND b.state NOT IN ('cancelled','expired','refunded')",
          uid,
          p.id,
        ),
      );
      const total = cents(tour.adult * adults + tour.child * children);
      check(total === p.total);
      const ref = rand();
      run(
        "INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?)",
        ref,
        tour.merchant,
        tour.hotel,
        uid,
        tour.title,
        slot.starts,
        total,
        "draft",
      );
      run(
        "INSERT INTO guests VALUES(?,?,?,?,?,?)",
        ref,
        p.id,
        adults,
        children,
        Math.min(now + 900000, slot.starts),
        p.request,
      );
      run(
        "INSERT INTO booking_shares VALUES(?,?)",
        ref,
        one("SELECT bps FROM tour_shares WHERE ref=?", tour.id)?.bps ??
          (tour.hotel === tour.merchant ? 0 : 2000),
      );
      return { id: ref };
    }
    check(u.partner === "approved", 403);

    if (a === "publish") {
      const id = rand(),
        hotel = p.same === true ? uid : text(p.hotel);
      check(approved(hotel) && (hotel !== uid || p.same === true), 400);
      check(
        ["sea", "culture", "nature", "food"].includes(p.category) &&
          Number.isInteger(p.duration) &&
          p.duration >= 15 &&
          p.duration <= 1440,
        400,
      );
      check(
        Number.isSafeInteger(p.child) && p.child >= 0 && p.child <= p.adult,
        400,
      );
      if (img.jpeg) run("INSERT INTO photos VALUES(?,?)", img.path, img.jpeg);
      run(
        "INSERT INTO tours VALUES(?,?,?,?,?,?,?,?,?,?,?,1)",
        id,
        uid,
        hotel,
        text(p.title),
        text(p.description, 700),
        text(p.meeting, 120),
        p.category,
        img.path,
        cents(p.adult),
        p.child,
        p.duration,
      );
      run("INSERT INTO tour_shares VALUES(?,?)", id, share(p, check));
      addSlots(id, p.slots);
      return { id };
    }
    if (a === "schedule" || a === "visibility") {
      check(
        one("SELECT 1 FROM tours WHERE id=? AND merchant=?", p.id, uid),
        403,
      );
      if (a === "schedule") addSlots(p.id, p.slots);
      else {
        check(typeof p.active === "boolean", 400);
        run("UPDATE tours SET active=? WHERE id=?", Number(p.active), p.id);
      }
      return {};
    }
    if (a === "checkin") {
      const code = text(p.code, 140),
        id = code.split(":")[2];
      check(id && code === voucher(id), 404);
      const b = booking(id);
      check(b && b.merchant === uid, 403);
      check(b.state === "paid" && !admission(id), 409);
      const trip = info(id);
      check(
        now >= b.starts - 7200000 &&
          now < b.starts + (trip?.duration || 240) * 60000,
        422,
      );
      run("INSERT INTO admissions VALUES(?,?,?)", id, uid, now);
      return {
        title: b.title,
        starts: b.starts,
        count: trip ? trip.adults + trip.children : 1,
        id,
      };
    }
    check(false, 404);
  }
  return { action, photo, catalog, detail, expire, info, admission };
}
