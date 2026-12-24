// Freeze-list non-inclusion proof ([MerkleProof; 2]) computed LOCALLY with the SDK's SealanceMerkleTree,
// following docs.aleo.org/build/sdk/guides/transfers/private_stablecoin_transfers.
// The traveler's address never leaves the device; only the public tree is fetched.
import { SealanceMerkleTree } from "@provablehq/sdk/testnet.js";
const API = "https://api.explorer.provable.com/v2";
export const FREEZELIST = { USDCx: "test_usdcx_freezelist.aleo", USAD: "test_usad_freezelist.aleo" };

export async function fetchTree(token = "USDCx", net = "testnet") {
  const r = await fetch(`${API}/${net}/programs/${FREEZELIST[token]}/compliance/freeze-list`);
  if (!r.ok) throw new Error(`freeze-list ${r.status}`); return r.json();
}
export async function onchainRoot(token = "USDCx", net = "testnet") {
  const r = await fetch(`${API}/${net}/program/${FREEZELIST[token]}/mapping/freeze_list_root/1u8`);
  return r.ok ? String(await r.json()).replace(/"/g, "") : null;
}
export function exclusionProof(treeStrings, address) {
  const s = new SealanceMerkleTree();
  const tree = s.convertTreeToBigInt(treeStrings);
  const [l, r] = s.getLeafIndices(tree, address);
  const proof = s.formatMerkleProof([s.getSiblingPath(tree, l, 16), s.getSiblingPath(tree, r, 16)]);
  return { proof, root: `${tree[tree.length - 1]}field` };
}
// Proof is reusable until the root changes.
export async function proofFor(address, token = "USDCx") {
  const tree = await fetchTree(token); const p = exclusionProof(tree, address);
  const chain = await onchainRoot(token);
  return { ...p, fresh: chain !== null && chain === p.root };
}
if (typeof process !== "undefined" && process.argv && import.meta.url === `file://${process.argv[1]}`) {
  const r = await proofFor(process.argv[2] ?? "aleo1p00zrhtp8rg0ddvu0k9p438xkzvtpde8m0yf4v36npu56ynvaggqlhfevq");
  console.log(r.root, "fresh:", r.fresh); console.log(String(r.proof).slice(0, 300));
}
