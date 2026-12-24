import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSession, SESSION_MS } from "../src/wallet/session.ts";
test("wallet reuses unlock only for the same account and only until fixed expiry", async () => {
  let n = 0,
    time = 5;
  const s = makeSession(() => time);
  const key = await s.access("a", async () => String(++n));
  assert.equal(key(), "1");
  time += SESSION_MS - 1;
  assert.equal((await s.access("a", async () => String(++n)))(), "1");
  time++;
  assert.throws(key);
  const newer = await s.access("a", async () => String(++n));
  assert.equal(newer(), "2");
  await s.access("b", async () => "other");
  assert.throws(newer);
  s.lock();
});
test("leaving the app invalidates pending unlocks and pending signing tickets", async () => {
  let resolve,
    hidden = false;
  const s = makeSession(Date.now, () => hidden);
  const pending = s.access("a", () => new Promise((ok) => (resolve = ok)));
  s.lock();
  resolve("secret");
  await assert.rejects(pending);
  const key = await s.access("a", async () => "secret");
  hidden = true;
  assert.throws(key);
  await assert.rejects(s.access("a", async () => "other"));
  s.lock();
  hidden = false;
  assert.throws(key);
});
import { proveAndSend } from "../src/wallet/pay.ts";
test("a lock while proving prevents handing the ciphertext to submit", async () => {
  const s = makeSession(),
    key = await s.access("buyer", async () => "test");
  let submitted = 0;
  const call = proveAndSend({
    http: async (path) => {
      key();
      if (path.endsWith("submit")) submitted++;
      return {
        status: 200,
        json: async () => ({ key_id: "k", public_key: "test" }),
      };
    },
    build: async () => {
      key();
      s.lock();
      return "encrypted";
    },
  });
  await assert.rejects(call, /Locked/);
  assert.equal(submitted, 0);
});
test("foreground session stays open past timeout but fails closed on lock", async () => {
  let t = 0;
  const s = makeSession(
    () => t,
    () => false,
    () => {},
    true,
  );
  const key = await s.access("alice", async () => "value");
  t += SESSION_MS * 20;
  assert.equal(key(), "value");
  assert.equal(s.valid("bob"), false);
  s.lock();
  assert.throws(key);
});
