import {
  configured,
  client as podsClient,
  initPods,
  stepPods,
  mintVerified,
} from "./pods.mjs";
import { processKyc, wallets } from "./kyc.mjs";
import { config } from "./config.mjs";
// Run independently of HTTP. Testnet only. Use a dedicated signer per network.
import { DatabaseSync } from "node:sqlite";
import { matchesMint, validPayload } from "./mint.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { createPublicClient, http, parseEventLogs, erc20Abi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { Account } from "@provablehq/sdk/testnet.js";
import { CHAINS, sendCalls as sendEvm } from "../rota/packages/ramp/src/evm.ts";
import {
  CCTP,
  burnCalls,
  cctpMessage,
  receiveCall,
} from "../rota/packages/ramp/src/cctp.ts";
import {
  XRESERVE,
  depositCalls,
  attestationByTx,
} from "../rota/packages/ramp/src/xreserve.ts";
import {
  payTreasury,
  TOKEN_PROGRAM,
} from "../rota/packages/aleo-client/src/pay-treasury.mjs";
import {
  parseU,
  browserFetcher,
  sdkCrypto,
  isSpent,
  API_DEFAULT,
} from "../src/wallet/balance.ts";
import { readPix } from "../src/pixRead.ts";
import { advance, initRamp, fromBase } from "./topups.mjs";
import {
  allowedBurn,
  POOL,
  initPool,
  limits,
  publishPool,
  transferEvent,
} from "./pool.mjs";
const env = config(),
  pods = env.PIX_RAMP === "pods" && configured(env) ? podsClient(env) : null,
  pool = ["pool", "pods"].includes(env.PIX_RAMP),
  manual = process.argv[2] === "--base";
function sendCalls(chain, calls) {
  ensure(["base_sepolia", "arc_testnet"].includes(chain));
  return sendEvm(
    chain,
    calls,
    env.BRIDGE_EVM_PRIVATE_KEY,
    env["RPC_" + chain.toUpperCase()],
  );
}
function ensure(ok) {
  if (!ok) throw Error("Verifique configuração ou comprovante Testnet");
}
ensure(
  env.MODE === "sandbox" &&
    (env.PIX_RAMP === "testnet" || (pool && !manual && limits(env))) &&
    env.ALEO_TESTNET === "1" &&
    env.PIX_DRIVER !== "efi" &&
    (pool || manual || env.PIX_TEST_KEY) &&
    env.TREASURY_PRIVATE_KEY &&
    TOKEN_PROGRAM === "test_usdcx_stablecoin.aleo",
);
const url = new URL(
  pool || manual ? "https://base-sepolia.invalid" : env.PIX_TEST_URL,
);
ensure(
  url.protocol === "https:" &&
    url.href === url.origin + "/" &&
    url.hostname !== "api.pods.finance",
);
const evm = privateKeyToAccount(env.BRIDGE_EVM_PRIVATE_KEY).address;
const a = new Account({ privateKey: env.TREASURY_PRIVATE_KEY }),
  treasury = a.toString();
a.destroy();
ensure(
  evm.toLowerCase() === env.BRIDGE_EVM_ADDRESS?.toLowerCase() &&
    treasury === env.TREASURY_ADDRESS,
);
const client = (k) =>
  createPublicClient({
    chain: CHAINS[k],
    transport: http(env["RPC_" + k.toUpperCase()]),
  });
const base = client("base_sepolia"),
  arc = client("arc_testnet");
async function partner(path, id, body) {
  const res = await fetch(url.origin + path, {
    method: body ? "POST" : "GET",
    headers: {
      "x-api-key": env.PIX_TEST_KEY,
      "Idempotency-Key": id,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  ensure(res.ok);
  return res.json();
}
async function aleo(path) {
  const r = await fetch(API_DEFAULT + path, {
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  ensure(r.ok);
  return r.json();
}
async function height() {
  const n = Number(await aleo("/block/height/latest"));
  ensure(Number.isSafeInteger(n) && n > 0);
  return n;
}
async function findMint(o, payload) {
  if (o.mint) return o.mint;
  const start = o.cursor,
    end = Math.min(start + 50, (await height()) + 1);
  if (end <= start) return;
  const blocks = await aleo("/blocks?start=" + start + "&end=" + end);
  const seen = new Set(blocks.map((b) => b.header.metadata.height));
  for (let i = start; i < end; i++) ensure(seen.has(i));
  for (const b of blocks)
    for (const item of b.transactions ?? []) {
      if (
        item.status === "accepted" &&
        matchesMint(item.transaction?.execution?.transitions ?? [], payload)
      )
        return item.transaction.id;
    }
  db.prepare(
    "update topups set cursor=? where id=? and cursor=? and stage='bridge'",
  ).run(end, o.id, start);
}
async function tx(id) {
  ensure(/^at1[a-z0-9]{58}$/.test(id));
  const r = await fetch(API_DEFAULT + "/transaction/confirmed/" + id, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  ensure(r.ok);
  const j = await r.json();
  ensure(j.status === "accepted" && j.transaction?.id === id);
  return j.transaction.execution.transitions;
}
function credited(receipt, token, amount) {
  return (
    receipt.status === "success" &&
    parseEventLogs({
      abi: erc20Abi,
      eventName: "Transfer",
      logs: receipt.logs,
    }).some(
      (x) =>
        x.address.toLowerCase() === token.toLowerCase() &&
        x.args.to.toLowerCase() === evm.toLowerCase() &&
        x.args.value === amount,
    )
  );
}
const deps = {
  evm,
  treasury,
  provider: pool ? POOL : manual ? "base-sepolia" : url.origin,
  async available(n) {
    return (
      (await base.readContract({
        address: CCTP.testnet.usdc.base,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [evm],
      })) >= n
    );
  },
  async quote(id, cents) {
    const q = await partner("/quotes", id, {
      id,
      cents,
      chainId: 84532,
      token: CCTP.testnet.usdc.base,
      destination: evm,
    });
    ensure(
      q.chainId === 84532 &&
        q.destination === evm &&
        q.cents === cents &&
        q.token === CCTP.testnet.usdc.base &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(q.id),
    );
    const qr = readPix(q.pix);
    ensure(qr.dynamic || qr.amount === cents);
    return q;
  },
  status: (id) => partner("/quotes/" + id, id),
  async received(hash, amount, created, index) {
    ensure(/^0x[a-fA-F0-9]{64}$/.test(hash));
    const r = await base.getTransactionReceipt({ hash });
    return (
      transferEvent(
        parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: r.logs }),
        CCTP.testnet.usdc.base,
        evm,
        amount,
        index,
      ) &&
      r.status === "success" &&
      r.blockNumber <=
        (await base.getBlock({ blockTag: "finalized" })).number &&
      Number((await base.getBlock({ blockHash: r.blockHash })).timestamp) *
        1000 >=
        created - 1000
    );
  },
  async burn(amount) {
    return (
      await sendCalls(
        "base_sepolia",
        burnCalls("base", amount, evm, false, 0n, "testnet"),
      )
    )[1];
  },
  attest: (h) => cctpMessage("base", h, "testnet"),
  async receive(msg, amount) {
    const [hash] = await sendCalls("arc_testnet", [
      receiveCall(msg, "testnet"),
    ]);
    ensure(
      credited(
        await arc.getTransactionReceipt({ hash }),
        XRESERVE.arc_testnet.usdc,
        amount,
      ),
    );
    return hash;
  },
  async deposit(amount) {
    return (
      await sendCalls(
        "arc_testnet",
        depositCalls("arc_testnet", treasury, amount, 1, 100000n),
      )
    )[1];
  },
  height,
  async record(o) {
    const payload =
      o.payload ??
      validPayload(await attestationByTx("arc_testnet", o.deposit), treasury);
    if (!payload) return;
    if (!o.payload)
      db.prepare(
        "update topups set payload=? where id=? and payload is null",
      ).run(payload, o.id);
    const id = await findMint(o, payload);
    if (!id) return;
    const list = await tx(id);
    ensure(matchesMint(list, payload));
    const key = await sdkCrypto(env.TREASURY_PRIVATE_KEY);
    try {
      for (const t of list.filter((t) => t.program === TOKEN_PROGRAM))
        for (const out of t.outputs) {
          if (out.type !== "record") continue;
          const r = key.open(out.value);
          if (
            r &&
            r.amount >= BigInt(o.units) &&
            r.amount <= BigInt(o.units) + 100000n &&
            !(await isSpent(browserFetcher(), r.serial))
          )
            return { ...r, tx: id };
        }
    } finally {
      key.done();
    }
  },
  async transfer(to, amountMicro, tokenRecord) {
    const r = await payTreasury({
      privateKey: env.TREASURY_PRIVATE_KEY,
      treasury: to,
      amountMicro,
      tokenRecord,
    });
    return String(r);
  },
  async confirm(id) {
    return (await tx(id)).some(
      (t) => t.program === TOKEN_PROGRAM && t.function === "transfer_private",
    );
  },
};
const db = new DatabaseSync("data/sandbox.sqlite", { open: true });
db.exec("pragma busy_timeout=5000;pragma foreign_keys=on");
db.prepare("select id from users limit 1").get();
initRamp(db);
initPool(db);
initPods(db);
const senderLock = new DatabaseSync("data/ramp-lock.sqlite");
try {
  senderLock.exec("begin exclusive");
} catch {
  throw Error("Outro processo de ponte já está ativo");
}
process.once("exit", () => senderLock.close());
const incompatible = db
  .prepare(
    "select 1 from topups where stage not in ('done','closed') and coalesce(provider,'')" +
      (pool ? "<>?" : manual ? "<>?" : " in (?,?)"),
  )
  .get(...(pool ? [POOL] : manual ? ["base-sepolia"] : [POOL, "base-sepolia"]));
ensure(!incompatible);
db.exec("delete from pool_state;delete from ramp_live");

if (manual) {
  const [, , , hash, address, value] = process.argv;
  ensure(
    (await base.getChainId()) === 84532 && (await arc.getChainId()) === 5042002,
  );
  const { id } = await fromBase(db, deps, hash, address, Number(value));
  for (;;) {
    const o = db.prepare("select * from topups where id=?").get(id);
    console.log(o.stage, o.delivery || o.deposit || o.arc || o.burn || o.base);
    if (o.stage === "done") {
      db.close();
      process.exit(0);
    }
    if (o.pending)
      throw Error("Envio incerto. Reconciliar antes de continuar.");
    ensure(
      (await base.getBalance({ address: evm })) > 0n &&
        (await arc.getBalance({ address: evm })) > 0n,
    );
    await advance(db, o, deps);
    await sleep(10000);
  }
}
if (pods && wallets(env).length) {
  void (async () => {
    for (;;) {
      try {
        await processKyc(db, env, pods.call);
      } catch {
        console.error("Verifique a fila de identificação");
      }
      await sleep(2000);
    }
  })();
}
for (;;) {
  try {
    ensure(
      (await base.getChainId()) === 84532 &&
        (await arc.getChainId()) === 5042002,
    );
    ensure(
      (await base.getBalance({ address: evm })) > 0n &&
        (await arc.getBalance({ address: evm })) > 0n,
    );
    let funded = true;
    if (pool) {
      try {
        funded =
          parseU(
            await aleo("/program/credits.aleo/mapping/account/" + treasury),
          ) > 0n;
      } catch {
        funded = false;
      }
      if (!funded) db.exec("delete from pool_state");
      else {
        const micro = await base.readContract({
          address: CCTP.testnet.usdc.base,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [evm],
        });
        publishPool(db, deps, micro);
        if (pods && (wallets(env).length || env.PODS_KYC_USER_ID))
          db.prepare("insert or replace into ramp_live values(2,?)").run(
            Date.now(),
          );
      }
    } else
      db.prepare("insert or replace into ramp_live values(1,?)").run(
        Date.now(),
      );
    for (const o of db
      .prepare(
        "select * from topups where coalesce(provider,'')!='base-sepolia' and stage not in ('done','closed') and pending is null order by created",
      )
      .all()) {
      try {
        if (pool !== (o.provider === POOL)) continue;
        if (o.stage.startsWith("pods_")) {
          if (
            pods &&
            o.evm === evm &&
            o.treasury === treasury &&
            (["pods_check", "pods_wait"].includes(o.stage) ||
              (funded && allowedBurn(db, o, env)))
          ) {
            const binding = db
              .prepare(
                "select b.*,p.host from pods_binding b join pods_people p on b.uid=p.uid and b.profile=p.profile and b.wallet=p.wallet where b.id=? and b.uid=? and p.aleo=?",
              )
              .get(o.id, o.uid, o.address);
            if (binding) {
              ensure(binding.host === new URL(env.PODS_API_BASE_URL).origin);
              const api = podsClient({
                ...env,
                PODS_KYC_USER_ID: binding.profile,
              });
              const order = { ...o, evm: binding.wallet };
              if (o.stage === "pods_confirm" && Date.now() < o.expires)
                await api.checkProfile(order);
              await stepPods(db, order, api, (item, hash) =>
                mintVerified(base, item, hash),
              );
            } else {
              ensure(
                !db
                  .prepare("select 1 from pods_binding where id=?")
                  .get(o.id) && env.PODS_KYC_USER_ID,
              );
              await stepPods(db, o, pods, (item, hash) =>
                mintVerified(base, item, hash),
              );
            }
          }
          continue;
        }
        if (pool && o.stage === "base" && (!funded || !allowedBurn(db, o, env)))
          continue;
        await advance(db, o, deps);
      } catch {
        console.error("Verificar pedido", o.id, o.stage);
      }
    }
  } catch {
    if (pool) db.exec("delete from pool_state");
    console.error("Verifique RPC e gás de teste");
  }
  await sleep(10000);
}
