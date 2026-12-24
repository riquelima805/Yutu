import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
export function validate(env) {
  if (
    (env.MODE && !["testnet", "sandbox"].includes(env.MODE)) ||
    (env.ALEO_TESTNET && env.ALEO_TESTNET !== "1") ||
    (env.PIX_DRIVER && env.PIX_DRIVER !== "external")
  )
    throw Error("Somente Testnet. Confira MODE, ALEO_TESTNET e PIX_DRIVER.");
}
export function config(
  file = new URL("../.env", import.meta.url),
  base = process.env,
) {
  let values = {};
  try {
    values = parseEnv(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw Error("Falha ao ler .env");
  }
  const env = Object.fromEntries(
    Object.entries({ ...values, ...base }).filter(([, v]) => v?.trim()),
  );
  validate(env);
  return { ...env, MODE: "sandbox", ALEO_TESTNET: "1", BRL_SOURCE: "bcb" };
}
export const smtpReady = (e) =>
  !!(
    e.SMTP_HOST &&
    e.SMTP_USER &&
    e.SMTP_PASS &&
    e.SMTP_FROM &&
    ["465", "587"].includes(e.SMTP_PORT || "465")
  );
export function webConfig() {
  const e = config();
  const keys = [
    "MODE",
    "ORIGIN",
    "ALEO_TESTNET",
    "TEST_PLATFORM_ADDRESS",
    "TEST_ARBITER_COMMITMENT",
    "PROVABLE_API_KEY",
    "PROVABLE_FEE_MASTER",
    "PIX_OUT",
    "PIX_RAMP",
    "PODS_WEBHOOK_SECRET",
    "PODS_SANDBOX_WALLETS",
    "BRIDGE_EVM_ADDRESS",
    "POOL_TOTAL_MICRO",
    "POOL_USER_MICRO",
    "POOL_ADDRESSES",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_PASS",
    "SMTP_USER",
    "SMTP_FROM",
  ];
  return Object.fromEntries(keys.map((k) => [k, e[k]]));
}
