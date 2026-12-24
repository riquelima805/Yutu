// Pix BR Code (EMV MPM) parser + CRC16/CCITT-FALSE check. Pure, no deps.
// Spec: Manual de Padrões para Iniciação do Pix (BCB), anexo BR Code. IDs used: 00, 26 (00 GUI, 01 key, 02 info, 25 url), 52, 53, 54, 58, 59, 60, 62 (05 txid), 63 CRC.
export interface PixQr {
  raw: string; key?: string; url?: string; info?: string; amount_brl_cents?: bigint;
  merchant_name?: string; merchant_city?: string; txid?: string; dynamic: boolean; crc_ok: boolean;
}
export function tlv(s: string): Map<string, string> {
  const m = new Map<string, string>(); let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4));
    if (!Number.isInteger(len)) throw new Error(`BR Code inválido em ${i}`);
    m.set(id, s.slice(i + 4, i + 4 + len)); i += 4 + len;
  }
  return m;
}
export function crc16(s: string): string {
  let c = 0xffff;
  for (const b of new TextEncoder().encode(s)) { c ^= b << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, "0");
}
export function parsePixQr(raw: string): PixQr {
  const s = raw.trim(); const top = tlv(s);
  const gui = top.get("26"); if (!gui) throw new Error("QR sem conta Pix (ID 26)");
  const acc = tlv(gui); if ((acc.get("00") ?? "").toUpperCase() !== "BR.GOV.BCB.PIX") throw new Error("QR não é Pix");
  const crcField = top.get("63") ?? ""; const crc_ok = crcField.toUpperCase() === crc16(s.slice(0, s.length - 4));
  const amt = top.get("54"); const add = top.get("62") ? tlv(top.get("62")!) : new Map();
  return { raw: s, key: acc.get("01"), url: acc.get("25"), info: acc.get("02"),
    amount_brl_cents: amt ? BigInt(Math.round(Number(amt) * 100)) : undefined,
    merchant_name: top.get("59"), merchant_city: top.get("60"), txid: add.get("05"), dynamic: !!acc.get("25"), crc_ok };
}
// Builds a static BR Code (used by the operator "Gerar QR" and by demos).
export function buildPixQr(o: { key: string; amount_brl_cents?: bigint; name: string; city: string; txid?: string }): string {
  const f = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;
  let s = f("00", "01") + f("26", f("00", "BR.GOV.BCB.PIX") + f("01", o.key)) + f("52", "0000") + f("53", "986");
  if (o.amount_brl_cents !== undefined) s += f("54", (Number(o.amount_brl_cents) / 100).toFixed(2));
  s += f("58", "BR") + f("59", o.name.slice(0, 25)) + f("60", o.city.slice(0, 15)) + f("62", f("05", o.txid ?? "***")) + "6304";
  return s + crc16(s);
}
