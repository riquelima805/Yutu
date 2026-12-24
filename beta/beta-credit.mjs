import { config } from "./config.mjs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import {
  Account,
  Address,
  AleoKeyProvider,
  ProgramManager,
} from "@provablehq/sdk/testnet.js";
import { API_DEFAULT, parseU } from "../src/wallet/balance.ts";
import { explorer } from "./chain.mjs";
export const MICRO = 100000n;
function requireValue(ok, message) {
  if (!ok) throw Error(message);
}
export function creditPlan(db, addresses) {
  requireValue(
    addresses.length && addresses.length === new Set(addresses).size,
    "Informe endereços distintos do beta",
  );
  db.exec(
    `CREATE TABLE IF NOT EXISTS beta_credit(uid TEXT PRIMARY KEY REFERENCES users(id),address TEXT UNIQUE NOT NULL,tx TEXT UNIQUE NOT NULL,created INTEGER NOT NULL,confirmed INTEGER)`,
  );
  return addresses.map((address) => {
    Address.from_string(address).free();
    const row = db
      .prepare(
        "SELECT uid FROM wallets JOIN verified USING(uid) WHERE address=?",
      )
      .get(address);
    requireValue(row, "Endereço sem vínculo com conta verificada");
    const prior = db
      .prepare("SELECT * FROM beta_credit WHERE uid=? OR address=?")
      .get(row.uid, address);
    requireValue(
      !prior || (prior.uid === row.uid && prior.address === address),
      "Registro divergente",
    );
    return { uid: row.uid, address, prior };
  });
}
export async function grant(db, order, d) {
  const { uid, address } = order;
  const old = db
    .prepare("SELECT * FROM beta_credit WHERE uid=? OR address=?")
    .get(uid, address);
  let id = old?.tx;
  if (!old) {
    const tx = await d.build(address);
    try {
      id = tx.id();
      requireValue(/^at1[a-z0-9]{58}$/.test(id), "Transação inválida");
      // Persist before the first network broadcast. Even a crash cannot trigger a second grant.
      const added = db
        .prepare(
          "INSERT INTO beta_credit(uid,address,tx,created) SELECT uid,address,?,? FROM wallets JOIN verified USING(uid) WHERE uid=? AND address=?",
        )
        .run(id, Date.now(), uid, address);
      requireValue(added.changes === 1, "Vínculo mudou");
      requireValue(
        (await d.send(tx)) === id,
        "Resposta incerta. Consultar hash",
      );
    } finally {
      tx.free();
    }
  } else {
    requireValue(
      old.uid === uid && old.address === address,
      "Vínculo divergente",
    );
    if (old.confirmed) return { tx: id, confirmed: true };
  }
  const r = await d.read("/transaction/confirmed/" + id);
  const confirmed =
    r?.status === "accepted" &&
    r.transaction?.id === id &&
    r.transaction.execution?.transitions?.some(
      (t) =>
        t.program === "credits.aleo" &&
        t.function === "transfer_public" &&
        t.inputs?.[0]?.value === address &&
        t.inputs?.[1]?.value === MICRO + "u64",
    );
  if (confirmed)
    db.prepare("update beta_credit set confirmed=? where tx=?").run(
      Date.now(),
      id,
    );
  return { tx: id, confirmed: !!confirmed };
}
async function main() {
  const env = config();
  const [command, ...addresses] = process.argv.slice(2);
  requireValue(
    env.MODE === "sandbox" &&
      env.ALEO_TESTNET === "1" &&
      ["check", "send"].includes(command) &&
      existsSync("data/sandbox.sqlite"),
    "Use check ou send no servidor de teste configurado",
  );
  const db = new DatabaseSync("data/sandbox.sqlite");
  db.exec("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000");
  let a;
  try {
    const plan = creditPlan(db, addresses);
    if (command === "send" && plan.some((p) => !p.prior)) {
      const key = env.BETA_ALEO_PRIVATE_KEY;
      requireValue(
        key,
        "Falta BETA_ALEO_PRIVATE_KEY no processo de distribuição",
      );
      a = new Account({ privateKey: key });
      requireValue(
        a.toString() === env.BETA_ALEO_ADDRESS &&
          !addresses.includes(a.toString()),
        "Confira carteira de taxas",
      );
    }
    const d = {
      read: explorer,
      async build(address) {
        const pm = new ProgramManager(
          API_DEFAULT.replace(/\/testnet$/, ""),
          new AleoKeyProvider(),
          undefined,
        );
        pm.setAccount(a);
        d.pm = pm;
        const tx = await pm.buildTransferTransaction(
          0.1,
          address,
          "public",
          0,
          false,
        );
        const balance = parseU(
          await explorer(
            "/program/credits.aleo/mapping/account/" + a.toString(),
          ),
        );
        requireValue(
          balance >= MICRO + tx.feeAmount(),
          "Saldo de distribuição insuficiente",
        );
        return tx;
      },
      send: (tx) => d.pm.networkClient.submitTransaction(tx),
    };
    for (const item of plan) {
      if (!item.prior && command === "check") {
        console.log(item.address, "elegível · sem envio");
        continue;
      }
      const r = await grant(db, item, d);
      console.log(
        item.address,
        r.tx,
        r.confirmed ? "confirmado" : "aguardando confirmação",
      );
      if (!r.confirmed) break;
    }
  } finally {
    a?.destroy();
    db.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => {
    console.error(
      "Distribuição interrompida. Confira configuração e vínculo. Consulte o histórico com check antes de prosseguir.",
    );
    process.exitCode = 1;
  });
