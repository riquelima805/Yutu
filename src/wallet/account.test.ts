import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccount, importAccount, isValidAddress } from "./account.ts";

test("createAccount returns APrivateKey1 / AViewKey1 / aleo1 strings", async () => {
  const a = await createAccount();
  assert.ok(a.privateKey.startsWith("APrivateKey1"));
  assert.ok(a.viewKey.startsWith("AViewKey1"));
  assert.ok(a.address.startsWith("aleo1"));
  assert.equal(await isValidAddress(a.address), true);
});

test("two created accounts are different", async () => {
  const a = await createAccount();
  const b = await createAccount();
  assert.notEqual(a.privateKey, b.privateKey);
  assert.notEqual(a.address, b.address);
});

test("importAccount rebuilds the same address and view key from the private key", async () => {
  const a = await createAccount();
  const b = await importAccount("  " + a.privateKey + "\n");
  assert.equal(b.address, a.address);
  assert.equal(b.viewKey, a.viewKey);
});

test("importAccount rejects a non-key and a malformed APrivateKey1 string", async () => {
  await assert.rejects(importAccount("hello"), /APrivateKey1/);
  await assert.rejects(importAccount("APrivateKey1zkpnotvalid"), /inválida/);
});
