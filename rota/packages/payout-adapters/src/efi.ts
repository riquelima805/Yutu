// Efí (ex-Gerencianet) Pix adapter: outgoing Pix to a key or paying a Pix copia-e-cola.
// Docs: https://dev.efipay.com.br/docs/api-pix/credenciais and .../envio-pagamento-pix (checked 2026-12-21).
// - Base: homolog https://pix-h.api.efipay.com.br
// - mTLS with the .p12 certificate on EVERY call, incl. POST /oauth/token (Basic client_id:client_secret, grant_type=client_credentials)
// - PUT /v3/gn/pix/:idEnvio  {valor:"12.34", pagador:{chave, infoPagador}, favorecido:{chave}}   (idempotent per idEnvio)
// - PUT /v2/gn/pix/:idEnvio/qrcode  {pagador:{chave, infoPagador}, pixCopiaECola}
// - GET /v2/gn/pix/enviados/id-envio/:idEnvio -> status EM_PROCESSAMENTO | REALIZADO | NAO_REALIZADO
// - Needs scopes pix.send / gn.qrcodes.pay and a webhook registered on the PAYER key (Efí posts the final status there).
// - Homolog: R$0,01–10,00 confirmed via webhook; 10,01–20,00 rejected via webhook; >20,00 rejected on request.
import https from "node:https"; import fs from "node:fs"; import crypto from "node:crypto";
import type { PayoutProvider, PayoutStatus } from "./index.ts";

export interface EfiConfig { clientId: string; clientSecret: string; certPath: string; certPassphrase?: string; payerKey: string; env: "homolog"; infoPagador?: string }
export const EFI_BASE = { homolog: "https://pix-h.api.efipay.com.br" } as const;
export const efiStatus = (s: string): PayoutStatus => s === "REALIZADO" ? "paid" : s === "NAO_REALIZADO" ? "failed" : "pending";
export const centsToValor = (c: bigint) => { if (c <= 0n) throw new Error("valor inválido"); return `${c / 100n}.${String(c % 100n).padStart(2, "0")}`; };
// idEnvio: Efí accepts [a-zA-Z0-9] up to 35 chars. Derive it deterministically from our order id => retries are idempotent.
export const idEnvioFor = (orderId: string) => crypto.createHash("sha256").update(orderId).digest("hex").slice(0, 35);

export function efiConfigFromEnv(env = process.env): EfiConfig | null {
  if (env.EFI_ENV!=="homolog"||!env.EFI_CLIENT_ID || !env.EFI_CLIENT_SECRET || !env.EFI_CERT_PATH || !env.EFI_PIX_KEY) return null;
  return { clientId: env.EFI_CLIENT_ID, clientSecret: env.EFI_CLIENT_SECRET, certPath: env.EFI_CERT_PATH, certPassphrase: env.EFI_CERT_PASSPHRASE ?? "",
    payerKey: env.EFI_PIX_KEY, env: "homolog", infoPagador: env.EFI_INFO_PAGADOR ?? "Rota" };
}

type Req = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;

export class EfiPix implements PayoutProvider {
  name = "efi-pix"; private token?: { v: string; exp: number }; private req: Req;
  private cfg: EfiConfig; 
  // amount for create_payout is BRL CENTS (the treasury converts USDCx -> BRL with the locked quote).
  constructor(cfg: EfiConfig, transport?: Req) {
    if(cfg.env!=="homolog")throw Error("Somente homologação");this.cfg=cfg; this.req = transport ?? this.httpsReq;
  }
  private httpsReq: Req = (method, path, body, headers = {}) => new Promise((ok, ko) => {
    const u = new URL(EFI_BASE[this.cfg.env] + path); const data = body === undefined ? undefined : JSON.stringify(body);
    const cert = fs.readFileSync(this.cfg.certPath); const isPem = this.cfg.certPath.endsWith(".pem");
    const r = https.request({ method, hostname: u.hostname, path: u.pathname + u.search,
      ...(isPem ? { cert, key: cert } : { pfx: cert, passphrase: this.cfg.certPassphrase }),
      headers: { "content-type": "application/json", ...(data ? { "content-length": Buffer.byteLength(data) } : {}), ...headers } }, res => {
      let s = ""; res.on("data", c => s += c); res.on("end", () => { let j: any = s; try { j = JSON.parse(s); } catch {} ok({ status: res.statusCode ?? 0, json: j }); });
    });
    r.on("error", ko); r.setTimeout(20000, () => r.destroy(new Error("efí timeout"))); if (data) r.write(data); r.end();
  });
  private async auth(): Promise<string> {
    if (this.token && Date.now() < this.token.exp) return this.token.v;
    const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString("base64");
    const r = await this.req("POST", "/oauth/token", { grant_type: "client_credentials" }, { authorization: `Basic ${basic}` });
    if (r.status !== 200 || !r.json?.access_token) throw new Error(`efí oauth ${r.status}`);
    this.token = { v: r.json.access_token, exp: Date.now() + (Number(r.json.expires_in ?? 3600) - 60) * 1000 }; return this.token.v;
  }
  private async call(method: string, path: string, body?: unknown) {
    const r = await this.req(method, path, body, { authorization: `Bearer ${await this.auth()}` });
    if (r.status >= 400) { const v = r.json?.violacoes?.[0]?.razao ?? r.json?.mensagem ?? r.json?.detail ?? ""; throw Object.assign(new Error(`efí ${r.status} ${v}`), { status: r.status, body: r.json }); }
    return r.json;
  }
  async checkSandboxAuth(){if(this.cfg.env!=="homolog")throw Error("Sandbox only");await this.auth()}
  async sandboxCall(method: string, path:string, body?:unknown){
    if(this.cfg.env!=="homolog")throw Error("Sandbox only");
    return this.call(method,path,body);
  }
  // destination: a Pix key, or a full copia-e-cola (starts with "000201") => pays the QR.
  async create_payout(order_id: string, amount_brl_cents: bigint, destination: string) {
    const id = idEnvioFor(order_id); const pagador = { chave: this.cfg.payerKey, infoPagador: this.cfg.infoPagador };
    try {
      if (destination.startsWith("000201")) await this.call("PUT", `/v2/gn/pix/${id}/qrcode`, { pagador, pixCopiaECola: destination });
      else await this.call("PUT", `/v3/gn/pix/${id}`, { valor: centsToValor(amount_brl_cents), pagador, favorecido: { chave: destination } });
    } catch (e: any) { if (e.status !== 409) throw e; } // 409 = idEnvio already used: same order, already sent. Status tells the truth.
    return { id };
  }
  async status(id: string): Promise<PayoutStatus> {
    try { return efiStatus((await this.call("GET", `/v2/gn/pix/enviados/id-envio/${id}`)).status); }
    catch (e: any) { if (e.status === 404) return "pending"; throw e; }
  }
}
// Efí webhook body for sent Pix: { pix: [{ endToEndId, valor, status, gnExtras: { idEnvio } , ... }] }. Returns [idEnvio, status] pairs.
export function parseEfiWebhook(body: any): Array<{ id: string; status: PayoutStatus; e2e?: string }> {
  return (body?.pix ?? []).map((p: any) => ({ id: p.gnExtras?.idEnvio ?? p.idEnvio, status: efiStatus(p.status ?? ""), e2e: p.endToEndId })).filter((x: any) => x.id);
}
