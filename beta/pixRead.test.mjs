import test from "node:test";
import assert from "node:assert/strict";
import { readPix, units } from "../src/pixRead.ts";
import { buildPixQr, crc16 } from "../rota/packages/pix-qr/src/index.ts";
const code = buildPixQr({
  key: "test",
  amount_brl_cents: 2150n,
  name: "EXEMPLO",
  city: "PARATY",
});
test("local Pix reader verifies checksum and rejects malformed currency, duplicate fields and non-Pix QR", () => {
  assert.deepEqual(readPix(code), {
    name: "EXEMPLO",
    amount: 2150,
    dynamic: false,
  });
  const fix = (s) => s.slice(0, -4) + crc16(s.slice(0, -4));
  for (const bad of [
    code + "x",
    code.replace("21.50", "20.50"),
    fix(code.replace("986", "840")),
    fix(code.replace("6304", "54041.006304")),
    "yutu-pass:demo:fake",
  ])
    assert.throws(() => readPix(bad));
  assert.equal(
    readPix(fix(code.replace("0104test", "2504test"))).dynamic,
    true,
  );
});
test("exact BRL cents and USDCx micro units", () => {
  assert.equal(units("0,000001", 6), 1);
  assert.equal(units("21.50", 2), 2150);
  for (const s of ["0", "-2", "1e2", "0,001", "1.20.1"])
    assert.throws(() => units(s, 2));
});
