import { initKyc } from "./kyc.mjs";
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import { parseEventLogs, erc20Abi, zeroAddress } from "viem";
export const PBRL = "0xc6419050bead27b2531edc7101cd435be9c04116";
const previousPbrl = "0x9762f60740142cf11c0f32c6e24cd3e86016c0f2";
export const PATH = "/api/webhooks/pods";
const validId = (v) => typeof v === "string" && /^[\w-]{1,128}$/.test(v);
const secretOK = (s) => /^whsec_[a-f0-9]{64}$/i.test(s || "");
const requireOk = (ok) => {
  if (!ok) throw Error("Pods sandbox: confira os dados da operação");
};
export function initPods(db) {
  initKyc(db);
  db.exec(`CREATE TABLE IF NOT EXISTS pods_orders(id TEXT PRIMARY KEY REFERENCES topups(id),action TEXT UNIQUE,profile TEXT,confirmedAt INTEGER,mintHash TEXT UNIQUE,outcome TEXT,nextCheck INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS pods_events(id TEXT PRIMARY KEY,at INTEGER);`);
}
export function configured(e) {
  try {
    const url = new URL(e.PODS_API_BASE_URL);
    return (
      e.PIX_RAMP === "pods" &&
      url.protocol === "https:" &&
      url.href === url.origin + "/" &&
      url.hostname !== "api.pods.finance" &&
      url.hostname !== "pods.finance" &&
      !!e.PODS_API_KEY &&
      /^(?:[a-z0-9-]+[.-])*(?:staging|sandbox|stg|stage|testnet)(?:[.-][a-z0-9-]+)+$/.test(
        url.hostname,
      ) &&
      /^https:\/\/[^/]+$/.test(e.ORIGIN || "") &&
      secretOK(e.PODS_WEBHOOK_SECRET)
    );
  } catch {
    return false;
  }
}
export async function webhook(db, req, secret) {
  if (!secretOK(secret)) return 503;
  const h = req.headers,
    id = h["x-deframe-webhook-id"],
    ts = h["x-deframe-webhook-timestamp"],
    sig = h["x-deframe-webhook-signature"];
  if (
    !validId(id) ||
    !/^\d{10}$/.test(ts) ||
    Math.abs(Date.now() / 1000 - Number(ts)) > 300 ||
    !/^v1=[\da-f]{64}$/i.test(sig)
  )
    return 401;
  const mac = createHmac("sha256", secret).update(ts + "." + id + ".");
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 262144) return 413;
    mac.update(chunk);
    chunks.push(chunk);
  }
  if (!timingSafeEqual(mac.digest(), Buffer.from(sig.slice(3), "hex")))
    return 401;
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (body?.messageType !== "ACTION_UPDATE") return 200;
  const action = body.data?.id;
  if (!validId(action)) return 400;
  // Events can be late or out of order. Only accelerate a fresh status query.
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("delete from pods_events where at<?").run(
      Date.now() - 7 * 86400000,
    );
    if (
      db
        .prepare("insert or ignore into pods_events values(?,?)")
        .run(id, Date.now()).changes
    )
      db.prepare(
        "update pods_orders set nextCheck=0 where action=? and outcome is null",
      ).run(action);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return 200;
}
export function client(env, request = fetch) {
  requireOk(configured(env));
  const origin = new URL(env.PODS_API_BASE_URL).origin;
  const ky = env.PODS_KYC_USER_ID;
  async function call(path, body) {
    const res = await request(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        "x-api-key": env.PODS_API_KEY,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!res.ok) throw Error("Pods HTTP " + res.status);
    return res.json();
  }
  async function checkProfile(o) {
    requireOk(validId(ky));
    const k = await call(
      "/api/v1/kyc/status?" + new URLSearchParams({ kycUserId: ky }),
    );
    requireOk(
      k.status === "approved" &&
        k.brlaEnabled === true &&
        k.kycUserId === ky &&
        k.walletAddress.toLowerCase() === o.evm.toLowerCase(),
    );
  }
  return {
    call,
    previousProfile: createHash("sha256")
      .update(origin + "|" + ky)
      .digest("hex"),
    profile: createHash("sha256")
      .update(origin + "|" + ky + "|" + PBRL)
      .digest("hex"),
    checkProfile,
    async quote(o) {
      requireOk(
        Number.isSafeInteger(o.cents) && o.cents >= 1000 && o.cents <= 10000,
      );
      await checkProfile(o);
      const result = await call(
        "/v2/swap/quote?" +
          new URLSearchParams({
            originChain: "fiat",
            destinationChain: "base-sepolia",
            tokenIn: "BRL",
            tokenOut: PBRL,
            amountIn: String(o.cents),
            destinationAddress: o.evm,
            webhookURL: env.ORIGIN + PATH,
          }),
      );
      const q = result.quote,
        pi = result.paymentInstructions ?? q.paymentInstructions,
        expires = Date.parse(pi.expiresAt);
      requireOk(
        validId(q.id) &&
          (!q.quoteId || q.quoteId === q.id) &&
          q.status === "pending" &&
          q.originChain === "fiat" &&
          q.destinationChain === "base-sepolia" &&
          q.chainIdOut === 84532 &&
          q.destinationAddress.toLowerCase() === o.evm.toLowerCase() &&
          q.tokenIn.symbol === "BRL" &&
          q.tokenIn.decimals === 2 &&
          q.tokenIn.amount === String(o.cents) &&
          q.tokenOut.contract.toLowerCase() === PBRL &&
          q.tokenOut.decimals === 18 &&
          q.tokenOut.amount === String(BigInt(o.cents) * 10n ** 16n) &&
          pi.method === "PIX SANDBOX" &&
          pi.pix.copyPaste === "sandbox-only-dont-pay-it:" + q.id &&
          expires > Date.now() &&
          expires < Date.now() + 900000,
      );
      return {
        id: q.id,
        action: validId(result.id) ? result.id : null,
        expires,
      };
    },
    confirm: (quoteId) =>
      call("/v2/swap/status/sandbox/confirmed", { quoteId, kycUserId: ky }),
    status: (id) => call("/v2/swap/status/" + encodeURIComponent(id)),
  };
}
export async function mintVerified(base, o, hash) {
  requireOk(
    /^0x[0-9a-f]{64}$/.test(hash) && (await base.getChainId()) === 84532,
  );
  const r = await base.getTransactionReceipt({ hash });
  if (
    r.status !== "success" ||
    r.transactionHash.toLowerCase() !== hash ||
    r.blockNumber > (await base.getBlock({ blockTag: "finalized" })).number
  )
    return false;
  const block = await base.getBlock({ blockNumber: r.blockNumber });
  if (
    block.hash !== r.blockHash ||
    Number(block.timestamp) * 1000 < o.created - 1000
  )
    return false;
  const transfers = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: r.logs,
  }).filter(
    (x) =>
      x.address.toLowerCase() === (o.legacyToken ? previousPbrl : PBRL) &&
      (o.legacyToken
        ? x.args.from === zeroAddress
        : x.args.from.toLowerCase() !== o.evm.toLowerCase()) &&
      x.args.to.toLowerCase() === o.evm.toLowerCase() &&
      x.args.value === BigInt(o.cents) * 10n ** 16n,
  );
  return transfers.length === 1;
}
export async function stepPods(db, o, api, verify) {
  const row = db.prepare("select * from pods_orders where id=?").get(o.id);
  const legacyToken = !!row?.profile && row.profile === api.previousProfile;
  requireOk(
    row &&
      (o.stage === "pods_quote"
        ? !row.profile
        : legacyToken || row.profile === api.profile),
  );
  const move = (stage, sql = "", ...args) =>
    db
      .prepare("update topups set stage=?" + sql + " where id=? and stage=?")
      .run(stage, ...args, o.id, o.stage).changes;
  function finish(outcome, hash = null) {
    db.exec("begin immediate");
    try {
      requireOk(move(hash ? "base" : "closed"));
      db.prepare("update pods_orders set outcome=?,mintHash=? where id=?").run(
        outcome,
        hash,
        o.id,
      );
      db.exec("commit");
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
  }
  if (o.stage === "pods_quote") {
    // A quote never authorizes a mint. Fail closed on invalid or missing instructions.
    let q;
    try {
      q = await api.quote(o);
    } catch (err) {
      finish("unavailable");
      throw err;
    }
    db.exec("begin immediate");
    try {
      requireOk(move("pods_wait", ",quote=?,expires=?", q.id, q.expires));
      db.prepare("update pods_orders set action=?,profile=? where id=?").run(
        q.action,
        api.profile,
        o.id,
      );
      db.exec("commit");
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
    return;
  }
  if (o.stage === "pods_wait" && Date.now() < o.expires) return;
  if (o.stage === "pods_confirm") {
    // Save the transition BEFORE the non-repeatable call. After a crash, poll only.
    if (Date.now() >= o.expires) {
      move("pods_wait");
      return;
    }
    if (!move("pods_check")) return;
    await api.confirm(o.quote);
    return;
  }
  if (row.nextCheck > Date.now()) return;
  db.prepare("update pods_orders set nextCheck=? where id=?").run(
    Date.now() + 25000,
    o.id,
  );
  const s = await api.status(o.quote);
  requireOk(
    (s.id ?? s.quoteId) === o.quote &&
      (!s.quoteId || s.quoteId === o.quote) &&
      (!s.destinationChain || s.destinationChain === "base-sepolia") &&
      (!s.destinationAddress ||
        s.destinationAddress.toLowerCase() === o.evm.toLowerCase()),
  );
  if (
    ["refunded", "failed"].includes(s.status) ||
    (s.status === "expired" && Date.now() >= o.expires)
  )
    return finish(s.status);
  if (s.status !== "fulfilled") return;
  requireOk(
    o.stage === "pods_check" &&
      row.confirmedAt &&
      /^0x[a-f0-9]{64}$/i.test(s.destinationTxHash),
  );
  const hash = s.destinationTxHash.toLowerCase();
  if (await verify({ ...o, legacyToken }, hash)) finish("verified", hash);
}
