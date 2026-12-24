// Traveler -> treasury: private USDCx transfer (test_usdcx_stablecoin.aleo/transfer_private) for a Pix order.
// Signature checked against docs/reference-programs/test_usdcx_stablecoin.testnet.aleo:
//   transfer_private(r0: address.private, r1: u128.private, r2: Token.record, r3: [MerkleProof; 2].private)
// The sender proves non-inclusion in the freeze list (same proofs as fund_booking, ADR 008 #3).
import { proofFor } from "./merkle.mjs";
export const TOKEN_PROGRAM = "test_usdcx_stablecoin.aleo";
export const transferPrivateInputs = (to, amountMicro, tokenRecord, proof) => [to, `${amountMicro}u128`, tokenRecord, String(proof)];

export async function payTreasury({ privateKey, treasury, amountMicro, tokenRecord, host = "https://api.explorer.provable.com/v2", priorityFee = 0 }) {
  const sdk = await import("@provablehq/sdk/testnet.js");
  const account = new sdk.Account({ privateKey });
  const { proof, fresh } = await proofFor(account.address().to_string()); if(!fresh)throw Error("Stale proof");
  const pm = new sdk.ProgramManager(host, new sdk.AleoKeyProvider(), new sdk.NetworkRecordProvider(account, new sdk.AleoNetworkClient(host)));
  pm.setAccount(account);
  return pm.execute({ programName: TOKEN_PROGRAM, functionName: "transfer_private",
    inputs: transferPrivateInputs(treasury, amountMicro, tokenRecord, proof), priorityFee, privateFee: false });
}
