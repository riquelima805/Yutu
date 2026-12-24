import { randomInt, randomUUID } from "node:crypto";
import { isAddress, zeroAddress } from "viem";
export function initKyc(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pods_people(uid TEXT PRIMARY KEY REFERENCES users(id),aleo TEXT UNIQUE NOT NULL,wallet TEXT UNIQUE NOT NULL,profile TEXT UNIQUE,state TEXT NOT NULL,changed INTEGER NOT NULL,host TEXT);
 CREATE TABLE IF NOT EXISTS pods_binding(id TEXT PRIMARY KEY REFERENCES pods_orders(id),uid TEXT NOT NULL REFERENCES pods_people(uid),profile TEXT NOT NULL,wallet TEXT NOT NULL);`);
}
export function wallets(env) {
  return (env.PODS_SANDBOX_WALLETS || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => isAddress(x))
    .map((x) => x.toLowerCase())
    .filter(
      (x) => x !== zeroAddress && x !== env.BRIDGE_EVM_ADDRESS?.toLowerCase(),
    );
}
export function identity(db, env, uid, aleo) {
  const p = db.prepare("select * from pods_people where uid=?").get(uid);
  const list = wallets(env);
  if (!p) {
    const wallet = list.find(
      (x) =>
        !db
          .prepare("select 1 from pods_people where wallet=? or aleo=?")
          .get(x, aleo),
    );
    return { state: wallet ? "start" : "unavailable", wallet };
  }
  if (p.aleo !== aleo || !list.includes(p.wallet))
    return { state: "unavailable" };
  if (p.state === "creating" && Date.now() - p.changed > 60000)
    return { state: "review" };
  return p;
}
// The sandbox guide requires generated test data. Never use login details.
function testCpf() {
  const digits = Array.from({ length: 9 }, () => randomInt(10));
  if (new Set(digits).size === 1) digits[0] = (digits[0] + 1) % 10;
  for (let n = 10; n <= 11; n++) {
    const k = digits.reduce((s, v, i) => s + v * (n - i), 0) % 11;
    digits.push(k < 2 ? 0 : 11 - k);
  }
  return digits.join("");
}
export async function processKyc(db, env, call) {
  const host = new URL(env.PODS_API_BASE_URL).origin;
  const p = db
    .prepare(
      "select * from pods_people where state in ('queued','pending') order by changed limit 1",
    )
    .get();
  if (!p) return;
  const update = (state) =>
    db
      .prepare("update pods_people set state=?,changed=? where uid=?")
      .run(state, Date.now(), p.uid);
  if (!wallets(env).includes(p.wallet) || (p.host && p.host !== host))
    return update("review");
  const path = "/api/v1/kyc/";
  try {
    if (!p.profile) {
      // Persist before POST. Never create a second identity after an ambiguous timeout.
      if (
        !db
          .prepare(
            "update pods_people set state='creating',changed=?,host=? where uid=? and state='queued' and profile is null",
          )
          .run(Date.now(), host, p.uid).changes
      )
        return;
      const s = await call(path + "hosted/sessions", {
        cpf: testCpf(),
        email: randomUUID() + "@example.org",
        walletAddress: p.wallet,
      });
      if (
        typeof s.kycUserId !== "string" ||
        !/^[-\w]{1,128}$/.test(s.kycUserId) ||
        s.status !== "created"
      )
        return update("review");
      db.prepare(
        "update pods_people set profile=?,state='pending',changed=? where uid=?",
      ).run(s.kycUserId, Date.now(), p.uid);
      return;
    }
    const k = await call(
      path + "status?" + new URLSearchParams({ kycUserId: p.profile }),
    );
    if (
      k.kycUserId !== p.profile ||
      k.walletAddress?.toLowerCase() !== p.wallet
    )
      return update("review");
    if (k.status === "approved")
      return update(k.brlaEnabled === true ? "approved" : "blocked");
    if (!["created", "provider_pending"].includes(k.status))
      return update("blocked");
    // Only the official sandbox controls can move the profile. Never trust their POST as approval.
    await call(
      path +
        "status/sandbox/" +
        (k.status === "created" ? "provider_pending" : "approved"),
      { kycUserId: p.profile },
    );
    update("pending");
  } catch {
    update(p.profile ? "retry" : "review");
  }
}
