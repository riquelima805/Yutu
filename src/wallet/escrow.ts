// Pedaço 5: the traveler's remaining steps on booking_escrow_r6.aleo, signed in the app and proved by the DPS.
//   confirm_and_release(id, amount, split, salt, at_height)   FUNDED/OPERATOR_CONFIRMED -> RELEASED (3-way split)
//   cancel_booking(id, amount, salt)                          FUNDED, before deadline_cancel -> REFUNDED (100%)
//   cancel_late(id, amount, penalty_bps, split, salt)         FUNDED, deadline_cancel <= h < deadline_confirm -> CANCELLED_LATE
//   open_dispute(id, salt)                                    FUNDED before deadline_confirm, or OPERATOR_CONFIRMED in the contest window -> DISPUTED
//   claim_refund(id, amount, refund_bps, salt)                RESOLVED, refund not yet paid -> traveler gets refund_bps
// The salt is travelerSalt() (derived from the key, pedaço 4b). The Split (recipients + salt) is the operator's
// secret: the offer QR must carry it for confirm_and_release and cancel_late; without it those two are unavailable
// (release still happens permissionlessly by the keeper after deadline_confirm).
// Rules mirror the finalize asserts in contracts/booking_escrow/src/main.leo, so the app refuses what the chain would reject.

import { ESCROW_PROGRAM, readBooking, travelerSalt, isFieldId, type OnchainBooking, type SaltStore } from "./booking.ts";
import { proveAndSend, type Http, type FeeMode, type PayResult } from "./pay.ts";
import type { Fetcher } from "./balance.ts";

export type Split = { r1: string; r2: string; r3: string; bps1: number; bps2: number; bps3: number; salt: string };
export type Action = "confirm_and_release" | "cancel_booking" | "cancel_late" | "open_dispute" | "claim_refund";
export const ACTION_LABEL: Record<Action, string> = {
  confirm_and_release: "Confirmar passeio e liberar",
  cancel_booking: "Cancelar (reembolso total)",
  cancel_late: "Cancelar com multa",
  open_dispute: "Abrir disputa",
  claim_refund: "Receber reembolso",
};
// status the app expects after each action
// claim_refund keeps status 8 (RESOLVED) and flips resolutions[id].traveler_paid; the UI does not wait on status for it.
export const NEXT_STATUS: Record<Action, number> = { confirm_and_release: 3, cancel_booking: 4, cancel_late: 7, open_dispute: 5, claim_refund: 8 };

export function isSplit(x: unknown): x is Split {
  const s = x as Split;
  return !!s && ["r1", "r2", "r3"].every((k) => typeof (s as any)[k] === "string" && /^aleo1[a-z0-9]{58}$/.test((s as any)[k])) &&
    ["bps1", "bps2", "bps3"].every((k) => Number.isInteger((s as any)[k]) && (s as any)[k] >= 0 && (s as any)[k] <= 10000) &&
    s.bps1 + s.bps2 + s.bps3 === 10000 && typeof s.salt === "string" && isFieldId(s.salt);
}

export const splitLiteral = (s: Split) =>
  `{ r1: ${s.r1}, r2: ${s.r2}, r3: ${s.r3}, bps1: ${s.bps1}u16, bps2: ${s.bps2}u16, bps3: ${s.bps3}u16, salt: ${s.salt} }`;

export type Resolution = { refund_bps: number; traveler_paid: boolean };
export function parseResolution(raw: unknown): Resolution | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw);
  const m = s.match(/refund_bps:\s*(\d+)u16/);
  return m ? { refund_bps: Number(m[1]), traveler_paid: /traveler_paid:\s*true/.test(s) } : null;
}
export async function readResolution(f: Fetcher, id: string): Promise<Resolution | null> {
  const r = await f(`/program/${ESCROW_PROGRAM}/mapping/resolutions/${id}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`resolução: HTTP ${r.status}`);
  return parseResolution(await r.json());
}

export type Ctx = { booking: OnchainBooking; height: number; split?: Split; resolution?: Resolution | null; operatorConfirmedAt?: number };

// Margin in blocks between building and landing.
const M = 5;

// null = allowed; otherwise the reason. Same order of checks as the contract.
export function why(a: Action, c: Ctx): string | null {
  const b = c.booking, h = c.height;
  switch (a) {
    case "confirm_and_release":
      if (b.status !== 2 && b.status !== 6) return "Reserva não está paga";
      if (!c.split) return "A cobrança não trouxe a divisão; a liberação automática acontece depois do prazo";
      return null;
    case "cancel_booking":
      if (b.status !== 2) return "Só reservas pagas e ainda não confirmadas";
      if (h + M >= b.deadline_cancel) return "Prazo de cancelamento grátis passou";
      return null;
    case "cancel_late":
      if (b.status !== 2) return "Só reservas pagas e ainda não confirmadas";
      if (h < b.deadline_cancel) return "Ainda dentro do cancelamento grátis";
      if (h + M >= b.deadline_confirm) return "Prazo para cancelar passou";
      if (!c.split) return "A cobrança não trouxe a divisão da multa";
      return null;
    case "open_dispute":
      if (b.status === 2) return h + M < b.deadline_confirm ? null : "Prazo para abrir disputa passou";
      if (b.status === 6) {
        const at = c.operatorConfirmedAt || b.operator_confirmed_at;
        return at && h + M < at + b.contest_window ? null : "Janela de contestação passou";
      }
      return "Reserva não permite disputa agora";
    case "claim_refund":
      if (b.status !== 8) return "Disputa ainda não resolvida";
      if (!c.resolution) return "Resolução não encontrada na rede";
      if (c.resolution.traveler_paid) return "Reembolso já recebido";
      if (c.resolution.refund_bps === 0) return "A resolução não prevê reembolso";
      return null;
  }
}

export function inputs(a: Action, id: string, c: Ctx, salt: string): string[] {
  const amt = `${c.booking.amount}u128`;
  switch (a) {
    case "confirm_and_release":
      return [id, amt, splitLiteral(c.split!), salt, `${c.height}u32`]; // at_height: contract accepts h - at <= 1000
    case "cancel_booking":
      return [id, amt, salt];
    case "cancel_late":
      return [id, amt, `${c.booking.penalty_bps}u16`, splitLiteral(c.split!), salt];
    case "open_dispute":
      return [id, salt];
    case "claim_refund":
      return [id, amt, `${c.resolution!.refund_bps}u16`, salt];
  }
}

// What the traveler gets back, in micro USDCx (shown before confirming).
export function refundOf(a: Action, c: Ctx): bigint {
  const amt = c.booking.amount;
  if (a === "cancel_booking") return amt;
  if (a === "cancel_late") return amt - (amt * BigInt(c.booking.penalty_bps)) / 10000n;
  if (a === "claim_refund" && c.resolution) return (amt * BigInt(c.resolution.refund_bps)) / 10000n;
  return 0n;
}

export type EscrowDeps = {
  http: Http;
  fetcher: Fetcher;
  buildEncrypted(o: { privateKey: string; inputs: string[]; fee: FeeMode; publicKey: string; program?: string; fn?: string }): Promise<string>;
  salts?: SaltStore;
};

// Reads the chain right before signing, checks, signs and sends one action.
export async function runAction(
  d: EscrowDeps,
  o: { action: Action; id: string; privateKey: string; pin?: string; fee: FeeMode; split?: Split; operatorConfirmedAt?: number },
): Promise<PayResult & { ctx: Ctx }> {
  if (!isFieldId(o.id)) throw new Error("Código da reserva inválido");
  const [booking, h, resolution] = await Promise.all([
    readBooking(d.fetcher, o.id),
    d.fetcher("/block/height/latest").then((r) => r.json()).then(Number),
    o.action === "claim_refund" ? readResolution(d.fetcher, o.id) : Promise.resolve(undefined),
  ]);
  if (!booking) throw new Error("Reserva não encontrada na rede");
  const ctx: Ctx = { booking, height: h, split: o.split, resolution, operatorConfirmedAt: o.operatorConfirmedAt };
  const no = why(o.action, ctx);
  if (no) throw new Error(no);
  const salt = await travelerSalt({ privateKey: o.privateKey, bookingId: o.id, pin: o.pin, salts: d.salts });
  const r = await proveAndSend({
    http: d.http,
    build: (publicKey) =>
      d.buildEncrypted({ privateKey: o.privateKey, inputs: inputs(o.action, o.id, ctx, salt), fee: o.fee, publicKey, program: ESCROW_PROGRAM, fn: o.action }),
  });
  return { ...r, ctx };
}

export async function waitStatus(f: Fetcher, id: string, want: number, o: { tries?: number; every?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let last: OnchainBooking | null = null;
  for (let i = 0; i < (o.tries ?? 60); i++) {
    last = await readBooking(f, id);
    if (last && last.status === want) return last;
    await sleep(o.every ?? 5000);
  }
  return last;
}
