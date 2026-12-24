import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Account } from "@provablehq/sdk/testnet.js";
import { creditPlan, grant } from "./beta-credit.mjs";
test("closed beta only credits linked verified users once, even after lost response", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table users(id text primary key);insert into users values('a');create table wallets(uid text,address text);create table verified(uid text)",
  );
  const addr = new Account().toString(),
    tx = "at1" + "a".repeat(58);
  db.prepare("insert into wallets values('a',?)").run(addr);
  assert.throws(() => creditPlan(db, [addr]));
  db.exec("insert into verified values('a')");
  assert.throws(() => creditPlan(db, [addr, addr]));
  const [order] = creditPlan(db, [addr]);
  let calls = 0,
    amount = "99999u64";
  const d = {
    build: () => ({ id: () => tx, free() {} }),
    send: () => {
      calls++;
      throw Error("lost response");
    },
    read: () => ({
      status: "accepted",
      transaction: {
        id: tx,
        execution: {
          transitions: [
            {
              program: "credits.aleo",
              function: "transfer_public",
              inputs: [{ value: addr }, { value: amount }],
            },
          ],
        },
      },
    }),
  };
  await assert.rejects(grant(db, order, d), /lost/);
  assert.equal((await grant(db, order, d)).confirmed, false);
  amount = "100000u64";
  assert.equal((await grant(db, order, d)).confirmed, true);
  assert.equal((await grant(db, order, d)).confirmed, true);
  assert.equal(calls, 1);
  db.close();
});
