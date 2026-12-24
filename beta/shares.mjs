// A basis point is 0.01% of the full booking. Existing unconfigured bookings keep their legacy allocation.
export function share(p, check) {
  if (p.same === true) {
    check(p.bps === undefined || p.bps === 0, 400);
    return 0;
  }
  check(Number.isInteger(p.bps) && p.bps > 0 && p.bps < 9000, 400);
  return p.bps;
}
export function initShares(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS tour_shares(ref TEXT PRIMARY KEY REFERENCES tours(id),bps INTEGER NOT NULL CHECK(bps>=0 AND bps<9000));
 CREATE TABLE IF NOT EXISTS booking_shares(ref TEXT PRIMARY KEY REFERENCES bookings(id),bps INTEGER NOT NULL CHECK(bps>=0 AND bps<9000));`);
}
