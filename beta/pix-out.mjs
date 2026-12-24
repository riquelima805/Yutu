import {
  idEnvioFor,
  centsToValor,
} from "../rota/packages/payout-adapters/src/efi.ts";
export async function settle(db, o, d) {
  if (o.kind !== "pix" || o.treasury !== d.treasury || o.dest !== d.destination)
    return;
  const set = (state, fields = {}) => {
    const updated = db
      .prepare(
        "update sends set state=?" +
          Object.keys(fields)
            .map((k) => "," + k + "=?")
            .join("") +
          " where id=? and state=?",
      )
      .run(state, ...Object.values(fields), o.id, o.state);
    if (!updated.changes) throw Error("stale");
  };
  if (o.state === "verify") {
    const record = await d.receipt(o);
    if (!record || record.amount !== BigInt(o.units)) return;
    // Mark before PUT. Following cycles query the same id, never send blindly.
    set("checking");
    await d.efi.create_payout(o.id, BigInt(o.cents), o.dest);
    return;
  }
  if (o.state === "checking") {
    const id = idEnvioFor(o.id);
    const r = await d.efi.sandboxCall(
      "GET",
      "/v2/gn/pix/enviados/id-envio/" + id,
    );
    if (
      r.idEnvio !== id ||
      r.valor !== centsToValor(BigInt(o.cents)) ||
      r.favorecido?.chave !== o.dest ||
      r.devolucoes?.length
    )
      return;
    if (r.status === "REALIZADO" && r.endToEndId)
      set("paid", { external: r.endToEndId });
    if (r.status === "NAO_REALIZADO") set("refund");
    return;
  }
  if (o.state === "refund") {
    const record = await d.receipt(o);
    if (!record || record.amount !== BigInt(o.units)) return;
    set("returning");
    const refund = await d.refund(o.source, record);
    if (!/^at1[a-z0-9]{58}$/.test(refund)) throw Error("unknown refund");
    db.prepare(
      "update sends set state='sentback',refund=? where id=? and state='returning'",
    ).run(refund, o.id);
    return;
  }
  if (o.state === "sentback" && (await d.confirm(o.refund))) set("refunded");
}
