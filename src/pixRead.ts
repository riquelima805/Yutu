import { crc16 } from "../rota/packages/pix-qr/src/index.ts";
function fields(raw: string) {
  const data = new Map<string, string>();
  for (let i = 0; i < raw.length;) {
    const header = raw.slice(i, i + 4),
      key = header.slice(0, 2),
      size = Number(header.slice(2));
    if (
      !/^\d{4}$/.test(header) ||
      !size ||
      data.has(key) ||
      i + 4 + size > raw.length
    )
      throw Error();
    data.set(key, raw.slice(i + 4, i + 4 + size));
    i += 4 + size;
  }
  return data;
}
export function pixKey(raw: string) {
  const s = raw.trim();
  if (!s.startsWith("000201")) return s;
  const r = readPix(s);
  if (r.dynamic) throw Error("dynamic");
  for (const [tag, value] of fields(s)) {
    if (+tag >= 26 && +tag <= 51) {
      const m = fields(value);
      if (m.get("00")?.toLowerCase() === "br.gov.bcb.pix") return m.get("01")!;
    }
  }
  throw Error();
}
export function readPix(raw: string) {
  const s = raw.trim();
  if (
    s.length > 1024 ||
    !s.startsWith("000201") ||
    !s.endsWith("6304" + crc16(s.slice(0, -4)))
  )
    throw Error();
  const m = fields(s);
  if (m.get("53") !== "986" || m.get("58") !== "BR" || !m.get("59"))
    throw Error();
  const accounts = [...m]
    .filter(([id]) => Number(id) >= 26 && Number(id) <= 51)
    .map(([, v]) => fields(v))
    .filter((v) => v.get("00")?.toLowerCase() === "br.gov.bcb.pix");
  if (accounts.length !== 1) throw Error();
  const a = accounts[0],
    amount = m.get("54");
  if (a.has("25")) return { dynamic: true } as const;
  if (
    !a.has("01") ||
    m.get("01") === "12" ||
    (amount && !/^\d{1,10}(\.\d{1,2})?$/.test(amount))
  )
    throw Error();
  return {
    dynamic: false,
    name: m.get("59"),
    amount: amount ? Math.round(Number(amount) * 100) : undefined,
  } as const;
}
export function units(s: string, digits: number) {
  const [a, b = ""] = s.trim().replace(",", ".").split(".");
  if (!/^\d+([,.]\d+)?$/.test(s.trim()) || b.length > digits) throw Error();
  const n = Number(a + b.padEnd(digits, "0"));
  if (!Number.isSafeInteger(n) || n < 1 || n > 1000000000) throw Error();
  return n;
}
