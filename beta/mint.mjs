import { keccak256, toHex } from "viem";
import {
  XRESERVE,
  aleoAddressToBytes32,
} from "../rota/packages/ramp/src/xreserve.ts";
export function validPayload(reply, treasury) {
  const candidates = Array.isArray(reply?.attestations)
    ? reply.attestations
    : [reply?.attestation];
  const matches = new Set(
    candidates.map((a) => checked(a, treasury)).filter(Boolean),
  );
  return matches.size === 1 ? [...matches][0] : undefined;
}
function checked(a, treasury) {
  if (typeof a?.payload !== "string" || typeof a.messageHash !== "string")
    return;
  const p = a.payload.toLowerCase();
  if (
    !/^0x[a-f0-9]{610}$/.test(p) ||
    keccak256(p) !== a.messageHash?.toLowerCase()
  )
    return;
  const bytes = Buffer.from(p.slice(2), "hex");
  if (
    bytes[240] !== 1 ||
    bytes.readUInt32BE(40) !== 10002 ||
    toHex(bytes.subarray(76, 108)) !==
      aleoAddressToBytes32(treasury).toLowerCase() ||
    toHex(bytes.subarray(120, 140)) !== XRESERVE.arc_testnet.usdc.toLowerCase()
  )
    return;
  return p;
}
export function matchesMint(transitions, payload) {
  if (!payload) return false;
  return transitions.some((t) => {
    if (
      t.program !== XRESERVE.arc_testnet.bridge ||
      t.function !== "mint_record"
    )
      return false;
    const input = t.inputs?.[0];
    if (input?.type !== "public" || typeof input.value !== "string")
      return false;
    const values = input.value.replace(/\s/g, "").slice(1, -1).split(",");
    if (
      values.length !== 305 ||
      values.some((v) => !/^\d{1,3}u8$/.test(v) || parseInt(v) > 255)
    )
      return false;
    return toHex(Uint8Array.from(values, (v) => parseInt(v))) === payload;
  });
}
