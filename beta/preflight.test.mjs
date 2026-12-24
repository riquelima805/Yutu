import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
function run(env) {
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./preflight.mjs", import.meta.url))],
    { env, encoding: "utf8" },
  );
}
import { config } from "./config.mjs";
import { start } from "./server.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
test("reject unsafe modes and drivers", () => {
  for (const env of [
    { MODE: "demo" },
    { MODE: "production" },
    { ALEO_TESTNET: "0" },
    { PIX_DRIVER: "efi" },
  ]) {
    assert.throws(() => start({ env }));
    assert.equal(run(env).status, 1);
  }
  assert.throws(() => start({ mode: "demo" }));
});
test("automatic config, empty and partial secrets, process takes precedence", async (t) => {
  const dir = mkdtempSync(tmpdir() + "/env-"),
    file = dir + "/.env";
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(config(file, {}).ALEO_TESTNET, "1");
  writeFileSync(
    file,
    'MODE=testnet\nSMTP_HOST=mail\nPROVABLE_API_KEY="hidden"\n',
  );
  assert.equal(config(file, {}).PROVABLE_API_KEY, "hidden");
  const env = config(file, { SMTP_HOST: "override" });
  assert.equal(env.SMTP_HOST, "override");
  const { server, db } = start({ env, dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    db.close();
  });
  for (const a of ["view", "register", "forgot"]) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/" + a,
      {
        method: "POST",
        headers: {
          origin: "http://localhost:4000",
          "content-type": "application/json",
        },
        body: "{}",
      },
    );
    assert.equal(res.status, a === "view" ? 200 : 503);
    if (a === "view") assert.equal((await res.json()).mailReady, false);
  }
  const r = run(env);
  assert.equal(r.status, 0);
  assert.ok(!(r.stdout + r.stderr).includes("hidden"));
});
test("Efí production and incomplete credentials are refused", async () => {
  const { EfiPix, efiConfigFromEnv } =
    await import("../rota/packages/payout-adapters/src/efi.ts");
  assert.equal(efiConfigFromEnv({ EFI_ENV: "homolog" }), null);
  assert.throws(() => new EfiPix({ env: "prod" }));
});
