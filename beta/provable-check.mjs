import { webConfig } from "./config.mjs";
import { makeProveRelay } from "../rota/apps/api/src/prove-relay.mjs";
const env = webConfig();
console.log(
  env.PROVABLE_API_KEY
    ? "Provable Testnet com chave"
    : "Provable Testnet sem chave",
);
try {
  const { status, body } = await makeProveRelay(env).pubkey();
  if (status !== 200 || !body.public_key || !body.key_id) {
    console.error("Chave temporária indisponível. HTTP", status);
    process.exitCode = 1;
  } else
    console.log(
      "Chave temporária recebida. Não houve assinatura, prova ou envio.",
    );
} catch {
  console.error("Conexão com o serviço de provas indisponível.");
  process.exitCode = 1;
}
