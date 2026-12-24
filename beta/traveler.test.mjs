import test from "node:test";
import assert from "node:assert/strict";
import { upcoming, movements } from "../src/traveler.ts";
const b = {
  id: "late",
  buyer: true,
  starts: 200,
  state: "paid",
  voucher: "active",
};
test("home selects buyer trips in chronological order without mutating input", () => {
  const rows = [
    b,
    { ...b, id: "early", starts: 130, state: "reserved", trip: { until: 105 } },
    { ...b, buyer: false },
    { ...b, checked: 94 },
    { ...b, chain: {} },
    { ...b, state: "reserved", trip: { until: 100 } },
    ...[
      "cancelled",
      "refunded",
      "disputed",
      "performed",
      "released",
      "expired",
    ].map((state) => ({ ...b, state })),
  ];
  assert.deepEqual(
    upcoming(rows, 100).map((x) => x.id),
    ["early", "late"],
  );
  assert.equal(upcoming(rows, 105).length, 1);
  assert.equal(rows[0].id, "late");
});
test("started trip requires a valid voucher and disappears at end", () => {
  const trip = { ...b, trip: { duration: 90 } };
  assert.equal(upcoming([trip], 201).length, 1);
  assert.equal(upcoming([{ ...trip, voucher: undefined }], 201).length, 0);
  assert.equal(upcoming([trip], 200 + 90 * 60000).length, 0);
});
test("statement separates debits, returns and refunds by ledger sign", () => {
  const rows = [
    { amount: 100, kind: "refund" },
    { amount: -300, kind: "pay" },
    { amount: 200, kind: "returned" },
  ];
  assert.deepEqual(movements(rows, "out"), [rows[1]]);
  assert.deepEqual(movements(rows, "in"), [rows[0], rows[2]]);
  assert.deepEqual(movements(rows, "all"), rows);
});
import { equivalent, tokens } from "../src/quote.ts";
test("equivalent rounds only at the cent and preserves the token units", () => {
  assert.equal(equivalent(14000000n, 500), "R$ 70,00");
  assert.equal(equivalent(1n, 500), "R$ 0,00");
  assert.equal(equivalent(1000n, 500), "R$ 0,01");
  assert.equal(tokens(1n), "0,000001");
  assert.equal(tokens(14000000n), "14,000000");
  assert.throws(() => equivalent(1n, 0));
});
test("catalog trips on Testnet remain visible until admission", () => {
  const trip = {
    ...b,
    chain: {},
    trip: { meeting: "Cais", duration: 60, until: 120 },
  };
  assert.equal(upcoming([{ ...trip, state: "draft" }], 100).length, 1);
  assert.equal(upcoming([trip], 201).length, 1);
  assert.equal(upcoming([{ ...trip, checked: 202 }], 203).length, 0);
});
