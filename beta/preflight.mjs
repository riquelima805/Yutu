import { configured } from "./pods.mjs";
import { config, smtpReady } from "./config.mjs";
import { limits } from "./pool.mjs";
const e = config();
if (
  e.ORIGIN &&
  !/^https:\/\/[^/]+$|^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(e.ORIGIN)
)
  throw Error("Revise ORIGIN");
console.log("Aleo Testnet • cotação via BCB");
for (const [name, ready] of Object.entries({
  "E-mail": smtpReady(e),
  [e.PROVABLE_API_KEY ? "Provas com chave" : "Provas no plano gratuito"]: true,
  "Contrato (endereços)": e.TEST_PLATFORM_ADDRESS && e.TEST_ARBITER_COMMITMENT,
  "Solicitar Pix": e.PIX_OUT === "efi",
  "Recarga com reserva na Base": e.PIX_RAMP === "pool" && limits(e),
  "Pix Pods sandbox": configured(e) && limits(e),
  "Recarga via parceiro": e.PIX_RAMP === "testnet",
}))
  console.log(
    name,
    ready ? "• configurado, conexão não verificada" : "• desativado",
  );
