import { config } from "./config.mjs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { Account } from "@provablehq/sdk/testnet.js";
import { accessSync, constants } from "node:fs";
import { initSends } from "./sends.mjs";
import { settle } from "./pix-out.mjs";
import {
  EfiPix,
  efiConfigFromEnv,
} from "../rota/packages/payout-adapters/src/efi.ts";
import {
  payTreasury,
  TOKEN_PROGRAM,
} from "../rota/packages/aleo-client/src/pay-treasury.mjs";
import { browserFetcher, sdkCrypto, isSpent } from "../src/wallet/balance.ts";
import { explorer } from "./chain.mjs";
const env = config(),
  cfg = efiConfigFromEnv(env),
  destination = env.EFI_TEST_DESTINATION,
  secret = env.PIX_TREASURY_PRIVATE_KEY;
if (
  !cfg ||
  env.MODE !== "sandbox" ||
  env.PIX_OUT !== "efi" ||
  env.PIX_DRIVER === "efi" ||
  env.ALEO_TESTNET !== "1" ||
  env.EFI_ENV !== "homolog" ||
  !destination ||
  destination.startsWith("000201") ||
  destination.length > 100 ||
  !secret ||
  TOKEN_PROGRAM !== "test_usdcx_stablecoin.aleo"
)
  throw Error("Configure somente Efí homologação e Aleo Testnet");
accessSync(cfg.certPath, constants.R_OK);
const a = new Account({ privateKey: secret }),
  treasury = a.toString();
a.destroy();
if (treasury !== env.PIX_TREASURY_ADDRESS || treasury === env.TREASURY_ADDRESS)
  throw Error("Use tesouraria separada para saída");
async function transfers(id) {
  const r = await explorer("/transaction/confirmed/" + id);
  if (r?.status !== "accepted" || r.transaction?.id !== id) return [];
  return r.transaction.execution.transitions.filter(
    (t) => t.program === TOKEN_PROGRAM && t.function === "transfer_private",
  );
}
const d = {
  treasury,
  destination,
  efi: new EfiPix(cfg),
  async receipt(o) {
    const list = await transfers(o.tx);
    if (list.length !== 1) return;
    const key = await sdkCrypto(secret);
    try {
      const records = [];
      for (const out of list[0].outputs) {
        if (out.type !== "record") continue;
        const rec = key.open(out.value);
        if (rec) records.push(rec);
      }
      if (
        records.length === 1 &&
        records[0].amount === BigInt(o.units) &&
        !(await isSpent(browserFetcher(), records[0].serial))
      )
        return records[0];
    } finally {
      key.done();
    }
  },
  async refund(to, r) {
    return String(
      await payTreasury({
        privateKey: secret,
        treasury: to,
        amountMicro: r.amount,
        tokenRecord: r.plaintext,
      }),
    );
  },
  async confirm(id) {
    return (await transfers(id)).length === 1;
  },
};
const db = new DatabaseSync("data/sandbox.sqlite");
db.exec("pragma foreign_keys=on;pragma busy_timeout=5000");
db.prepare("select id from users limit 1").get();
initSends(db);
for (;;) {
  try {
    await d.efi.checkSandboxAuth();
    db.prepare("insert or replace into efi_ready values(1,?,?,?)").run(
      Date.now(),
      treasury,
      destination,
    );
    const rows = db
      .prepare(
        "select * from sends where kind='pix' and state in ('verify','checking','refund','sentback') order by created",
      )
      .all();
    for (const o of rows) {
      try {
        await settle(db, o, d);
      } catch {
        console.error("Verificar pagamento", o.id, o.state);
      }
    }
  } catch {
    console.error("Verificar serviço Pix");
  }
  await sleep(10000);
}
