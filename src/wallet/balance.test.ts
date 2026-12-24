import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ownedInBlocks,
  parseU,
  scanBalance,
  isSpent,
  sdkCrypto,
  TOKEN_PROGRAM,
  type Crypto,
  type Fetcher,
} from "./balance.ts";

// Fake crypto: ciphertext "mine:<amount>:<serial>" is ours, anything else is not.
const crypto: Crypto = {
  open(c) {
    const m = c.match(/^mine:(\d+):(\w+)$/);
    return m ? { amount: BigInt(m[1]), serial: m[2], plaintext: c } : null;
  },
};
const block = (
  height: number,
  outs: string[],
  program = TOKEN_PROGRAM,
  status = "accepted",
) => ({
  header: { metadata: { height } },
  transactions: [
    {
      status,
      type: "execute",
      transaction: {
        id: "at1tx" + height,
        execution: {
          transitions: [
            {
              program,
              outputs: outs.map((value) => ({ type: "record", value })),
            },
          ],
        },
      },
    },
  ],
});

function fakeNet(opts: {
  tip: number;
  blocks: Record<number, unknown>;
  spent?: string[];
  pub?: unknown;
  credits?: unknown;
  calls?: string[];
}): Fetcher {
  return async (path) => {
    opts.calls?.push(path);
    const ok = (v: unknown) => ({ status: 200, json: async () => v });
    if (path === "/block/height/latest") return ok(opts.tip);
    const b = path.match(/^\/blocks\?start=(\d+)&end=(\d+)$/);
    if (b) {
      const out = [];
      for (let h = +b[1]; h < +b[2]; h++)
        out.push(opts.blocks[h] ?? block(h, []));
      return ok(out);
    }
    const s = path.match(/^\/find\/transitionID\/(\w+)$/);
    if (s)
      return opts.spent?.includes(s[1])
        ? ok("au1x")
        : { status: 404, json: async () => ({}) };
    if (path.includes("/mapping/balances/")) return ok(opts.pub ?? null);
    if (path.includes("credits.aleo/mapping/account/"))
      return ok(opts.credits ?? null);
    return { status: 500, json: async () => ({}) };
  };
}

test("ownedInBlocks keeps only our Token outputs of the token program, accepted only", () => {
  const got = ownedInBlocks(
    [
      block(10, ["mine:5:a", "other"]),
      block(11, ["mine:7:b"], "credits.aleo"),
      block(12, ["mine:9:c"], TOKEN_PROGRAM, "rejected"),
    ],
    crypto,
  );
  assert.deepEqual(
    got.map((t) => [t.amount, t.serial, t.height]),
    [[5n, "a", 10]],
  );
});

test("ownedInBlocks survives a crypto that throws", () => {
  const bad: Crypto = {
    open: () => {
      throw new Error("bad");
    },
  };
  assert.deepEqual(ownedInBlocks([block(1, ["x"])], bad), []);
});

test("parseU reads mapping values", () => {
  assert.equal(parseU("1500000u128"), 1500000n);
  assert.equal(parseU('"42u64"'), 42n);
  assert.equal(parseU(null), 0n);
  assert.throws(() => parseU("garbage"));
});

test("isSpent: 404 unspent, 200 spent, other status throws", async () => {
  assert.equal(
    await isSpent(fakeNet({ tip: 1, blocks: {}, spent: ["s"] }), "s"),
    true,
  );
  assert.equal(await isSpent(fakeNet({ tip: 1, blocks: {} }), "s"), false);
  await assert.rejects(
    isSpent(async () => ({ status: 503, json: async () => ({}) }), "s"),
    /503/,
  );
});

test("scanBalance sums unspent private records, reads public and credits", async () => {
  const net = fakeNet({
    tip: 120,
    blocks: {
      100: block(100, ["mine:2000000:a"]),
      110: block(110, ["mine:3500000:b", "nope"]),
      115: block(115, ["mine:1000000:c"]),
    },
    spent: ["a"],
    pub: "250000u128",
    credits: "4000000u64",
  });
  const { balance, cache } = await scanBalance({
    address: "aleo1me",
    crypto,
    fetcher: net,
    startHeight: 90,
  });
  assert.equal(balance.privateMicro, 4500000n);
  assert.equal(balance.publicMicro, 250000n);
  assert.equal(balance.creditsMicro, 4000000n);
  assert.deepEqual(
    balance.tokens.map((t) => t.serial),
    ["c", "b"],
  ); // newest first
  assert.equal(balance.height, 120);
  assert.equal(cache.next, 121);
});

test("scanBalance with cache only reads new blocks and drops records spent since", async () => {
  const calls: string[] = [];
  const blocks: Record<number, unknown> = {
    100: block(100, ["mine:2000000:a"]),
  };
  const spent: string[] = [];
  const net = fakeNet({ tip: 149, blocks, spent, calls });
  const first = await scanBalance({
    address: "aleo1me",
    crypto,
    fetcher: net,
    startHeight: 100,
  });
  assert.equal(first.balance.privateMicro, 2000000n);

  blocks[160] = block(160, ["mine:1900000:d"]); // change after paying 0.1
  spent.push("a");
  const net2 = fakeNet({ tip: 170, blocks, spent, calls });
  calls.length = 0;
  const second = await scanBalance({
    address: "aleo1me",
    crypto,
    fetcher: net2,
    cache: first.cache,
  });
  assert.equal(second.balance.privateMicro, 1900000n);
  assert.ok(calls.includes("/blocks?start=150&end=171"));
  assert.ok(!calls.some((c) => c.startsWith("/blocks?start=100")));
});

test("scanBalance ignores a cache of another address and caps blocks per call", async () => {
  const net = fakeNet({ tip: 10000, blocks: {} });
  const { balance } = await scanBalance({
    address: "aleo1b",
    crypto,
    fetcher: net,
    cache: { address: "aleo1a", next: 9990, tokens: [] },
    lookback: 8000,
    maxBlocks: 100,
  });
  assert.equal(balance.height, 2000 + 99);
});

test("scanBalance reports progress and fails loudly on HTTP errors", async () => {
  const seen: number[] = [];
  await scanBalance({
    address: "aleo1me",
    crypto,
    fetcher: fakeNet({ tip: 120, blocks: {} }),
    startHeight: 1,
    onProgress: (d) => seen.push(d),
  });
  assert.deepEqual(seen, [50, 100, 120]);
  const broken: Fetcher = async (p) =>
    p === "/block/height/latest"
      ? { status: 200, json: async () => 5 }
      : { status: 502, json: async () => ({}) };
  await assert.rejects(
    scanBalance({ address: "x", crypto, fetcher: broken, startHeight: 1 }),
    /502/,
  );
});

test("sdkCrypto: a record that is not ours is ignored (real SDK)", async () => {
  const { Account } = await import("@provablehq/sdk/testnet.js");
  const me = new Account();
  const c = await sdkCrypto(me.privateKey().to_string());
  // A ciphertext string that fails to parse is reported as not ours by ownedInBlocks.
  assert.deepEqual(ownedInBlocks([block(1, ["record1notvalid"])], c), []);
  c.done();
  me.destroy();
});
test("older confirmed treasury deliveries are scanned for ownership, duplicates and spent records", async () => {
  const id = "at1" + "k".repeat(58);
  const net = fakeNet({ tip: 3000, blocks: {}, spent: ["used"] });
  const entry = block(1, ["mine:12:valid", "mine:18:used", "other"])
    .transactions[0];
  entry.transaction.id = id;
  const fetcher: Fetcher = (path) =>
    path === "/transaction/confirmed/" + id
      ? Promise.resolve({ status: 200, json: async () => entry })
      : net(path);
  const { balance } = await scanBalance({
    address: "aleo1a",
    crypto,
    fetcher,
    lookback: 2,
    deliveries: [id, id],
  });
  assert.equal(balance.privateMicro, 12n);
});
test("missing or incomplete block data never becomes a zero balance", async () => {
  for (const status of [200, 404, 503]) {
    const fetcher: Fetcher = async (p) =>
      p.includes("latest")
        ? { status: 200, json: async () => 10 }
        : { status, json: async () => [] };
    await assert.rejects(scanBalance({ address: "aleo1me", crypto, fetcher }));
  }
});
import { verifiedDelivery } from "./balance.ts";
test("fast delivery read bypasses block history, verifies ownership, accepted id and spent status", async () => {
  const id = "at1" + "a".repeat(58);
  let item = block(1, [
    "mine:1666785:ok",
    "mine:1666785:ok",
    "mine:8:spent",
    "other",
  ]).transactions[0];
  item.transaction.id = id;
  const net = fakeNet({ tip: 3000, blocks: {}, spent: ["spent"] });
  const fetcher: Fetcher = async (path) => {
    if (path === "/transaction/confirmed/" + id)
      return { status: 200, json: async () => item };
    if (!path.startsWith("/find/")) throw Error("no block scan");
    return net(path);
  };
  assert.equal(await verifiedDelivery(id, fetcher, crypto), 1666785n);
  item.status = "rejected";
  await assert.rejects(verifiedDelivery(id, fetcher, crypto));
  item.status = "accepted";
  item.transaction.id = "wrong";
  await assert.rejects(verifiedDelivery(id, fetcher, crypto));
  item = block(1, ["other"]).transactions[0];
  item.transaction.id = id;
  await assert.rejects(verifiedDelivery(id, fetcher, crypto));
});
import { scanForTransfer } from "./balance.ts";
test("verified deposit can fund USDCx even if history fails, without counting spent or foreign records", async () => {
  const id = "at1" + "x".repeat(58);
  const entry = block(1, ["other", "mine:2826856:our", "mine:4000000:old"])
    .transactions[0];
  entry.transaction.id = id;
  const net = fakeNet({
    tip: 3000,
    blocks: {},
    spent: ["old"],
    credits: "100000u64",
  });
  let history = 0;
  const fetcher: Fetcher = async (path) => {
    if (path === "/transaction/confirmed/" + id)
      return { status: 200, json: async () => entry };
    if (path.startsWith("/blocks?")) {
      history++;
      return { status: 503, json: async () => null };
    }
    return net(path);
  };
  const params = { address: "mine", crypto, fetcher, deliveries: [id] };
  const b = await scanForTransfer(params, 2826856n, false);
  assert.equal(b.tokens.length, 1);
  assert.equal(b.privateMicro, 2826856n);
  assert.equal(b.creditsMicro, 100000n);
  assert.equal(history, 0);
  await assert.rejects(scanForTransfer(params, 2826857n, false));
  assert.equal(history, 1);
  entry.status = "rejected";
  await assert.rejects(scanForTransfer(params, 1n, false));
});
test("Testnet inclusive endpoint never counts the next block or accepts holes", async () => {
  const net = fakeNet({ tip: 12, blocks: {} });
  const scan = (heights: number[]) =>
    scanBalance({
      address: "mine",
      crypto,
      startHeight: 10,
      fetcher: async (path) =>
        path.startsWith("/blocks?")
          ? {
              status: 200,
              json: async () => heights.map((n) => block(n, ["mine:10:s" + n])),
            }
          : net(path),
    });
  const r = await scan([13, 12, 11, 10]);
  assert.equal(r.balance.privateMicro, 30n);
  assert.equal(r.cache.next, 13);
  for (const list of [
    [10, 12, 13],
    [10, 11, 11, 13],
    [10, 11, 12, 14],
  ])
    await assert.rejects(scan(list));
});
