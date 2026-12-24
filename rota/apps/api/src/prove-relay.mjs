// Testnet DPS. The browser seals the authorization for the one-time key.
// No account secret or plaintext authorization is sent to this relay.
export function makeProveRelay(
  env = process.env,
  transport = fetch,
  now = Date.now,
) {
  const base = "https://api.provable.com/prove/testnet";
  const apiKey = env.PROVABLE_API_KEY?.trim();
  const auth = apiKey ? { "x-api-key": apiKey } : {};
  const cookies = new Map();
  const options = { redirect: "error", cache: "no-store" };
  return {
    config: () => ({
      enabled: true,
      fee: env.PROVABLE_FEE_MASTER === "1" ? "feemaster" : "public",
    }),
    async pubkey() {
      const r = await transport(base + "/pubkey", {
        ...options,
        headers: { ...auth },
        signal: AbortSignal.timeout(20000),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.public_key || !body?.key_id)
        return {
          status: r.ok ? 502 : r.status,
          body: { error: "Prova indisponível" },
        };
      const values = r.headers.getSetCookie?.() ?? [
        r.headers.get("set-cookie"),
      ];
      const cookie = values
        .filter(Boolean)
        .map((x) => x.split(";")[0])
        .join("; ");
      for (const [id, item] of cookies)
        if (item.expires <= now()) cookies.delete(id);
      if (cookie) cookies.set(body.key_id, { cookie, expires: now() + 180000 });
      if (cookies.size > 200) cookies.delete(cookies.keys().next().value);
      return {
        status: r.status,
        body: { key_id: body.key_id, public_key: body.public_key },
      };
    },
    async submit({ key_id, ciphertext, kind }) {
      if (
        typeof key_id !== "string" ||
        typeof ciphertext !== "string" ||
        !ciphertext ||
        ciphertext.length > 4000000
      )
        return { status: 400, body: { error: "Pedido inválido" } };
      const item = cookies.get(key_id);
      cookies.delete(key_id);
      const cookie = item && item.expires > now() ? item.cookie : null;
      // SDK 0.13.2 serializes bytes. Use the compatible encrypted endpoint exactly once.
      const endpoint =
        kind === "request" ? "/prove/request" : "/prove/authorization";
      const r = await transport(base + endpoint, {
        ...options,
        method: "POST",
        headers: {
          ...auth,
          "Content-Type": "application/json",
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify({ key_id, ciphertext }),
        signal: AbortSignal.timeout(180000),
      });
      return {
        status: r.status,
        body: await r.json().catch(() => ({ error: "Resposta inválida" })),
      };
    },
  };
}
