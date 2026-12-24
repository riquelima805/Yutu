import { wallets } from "./kyc.mjs";
import { config } from "./config.mjs";
import { configured, PATH } from "./pods.mjs";
import { limits } from "./pool.mjs";
const env = config();
const keys = [
  "PODS_API_BASE_URL",
  "PODS_API_KEY",
  "PODS_WEBHOOK_SECRET",
  "PODS_SANDBOX_WALLETS",
  "BRIDGE_EVM_ADDRESS",
  "ORIGIN",
];
const missing = keys.filter((k) => !env[k]);
if (
  missing.length ||
  !configured(env) ||
  !wallets(env).length ||
  new Set(wallets(env)).size !== env.PODS_SANDBOX_WALLETS.split(",").length ||
  !/^0x[0-9a-f]{40}$/i.test(env.BRIDGE_EVM_ADDRESS)
) {
  console.error("Revise a configuração de staging.", missing.join(", "));
  process.exitCode = 1;
} else {
  console.log("Webhook a publicar", env.ORIGIN + PATH);
  console.log("Endereços disponíveis na configuração", wallets(env).length);
  console.log(
    "Validação local. A Pods só será consultada após ativação pelo usuário.",
  );
  if (!limits(env)) {
    console.error("Revise POOL_ADDRESSES e os limites da reserva.");
    process.exitCode = 1;
  }
}
