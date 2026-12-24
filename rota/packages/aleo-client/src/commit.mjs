// Off-chain computation of the commitments booking_escrow.aleo checks on-chain.
// Leo's BHP256::hash_to_field(value) == BHP256.hash(Plaintext(value).toBitsLe()) (verified against leo run).
import { BHP256, Plaintext, Poseidon4, Field } from "@provablehq/sdk";
const bhp = new BHP256();
export const hashToField = (plaintext) => bhp.hash(Plaintext.fromString(plaintext).toBitsLe()).toString();
export const partyCommitment = (address, salt) => hashToField(`{ who: ${address}, salt: ${salt} }`);
export const splitCommitment = (s) => hashToField(
  `{ r1: ${s.r1}, r2: ${s.r2}, r3: ${s.r3}, bps1: ${s.bps1}u16, bps2: ${s.bps2}u16, bps3: ${s.bps3}u16, salt: ${s.salt} }`);
const p4 = new Poseidon4();
// Merkle node hash used by merkle_tree.aleo (hash.psd4 over [left, right]).
export const psd4 = (l, r) => p4.hash([Field.fromString(l), Field.fromString(r)]).toString();
