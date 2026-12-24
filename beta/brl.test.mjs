import { test } from "node:test";
import assert from "node:assert/strict";
import { dollarReference } from "./brl.mjs";
test("BCB reference checks dates and values and never substitutes a preset on failure", async () => {
  const query = (data, valor = "5.4312") =>
    dollarReference(
      async () => new Response(JSON.stringify([{ data, valor }])),
      Date.parse("2026-12-23T12:00Z"),
    );
  assert.equal((await query("22/12/2026")).cents, 543);
  for (const date of ["24/12/2026", "05/09/2025", "32/12/2026"])
    await assert.rejects(query(date));
  await assert.rejects(query("22/12/2026", "0.00"));
  await assert.rejects(query("22/12/2026", "7.8oops"));
  await assert.rejects(
    dollarReference(async () => new Response("", { status: 500 })),
  );
});
