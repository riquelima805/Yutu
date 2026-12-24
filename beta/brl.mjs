// Reference only. Testnet tokens have no redemption quote.
export async function dollarReference(fetcher = fetch, now = Date.now()) {
  const response = await fetcher(
    "https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json",
    { signal: AbortSignal.timeout(12000), redirect: "error" },
  );
  if (!response.ok) throw Error("Consulta ao BCB indisponível");
  const data = await response.json(),
    r = data?.[0];
  if (
    !Array.isArray(data) ||
    data.length !== 1 ||
    !/^\d{2}\/\d{2}\/\d{4}$/.test(r?.data) ||
    !/^\d{1,3}(\.\d{1,8})?$/.test(r?.valor)
  )
    throw Error("Resposta do BCB inválida");
  const iso = r.data.split("/").reverse().join("-");
  const at = Date.parse(iso + "T00:00:00-03:00");
  const cents = Math.round(Number(r.valor) * 100);
  if (
    !Number.isFinite(at) ||
    new Date(at).toISOString().slice(0, 10) !== iso ||
    at > now ||
    now - at > 7 * 86400000 ||
    !cents
  )
    throw Error("Data ou valor inválido do BCB");
  return { date: r.data, cents, at };
}
