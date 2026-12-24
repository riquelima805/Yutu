// Circle CCTP V2: move USDC Base -> ARC (or Ethereum -> ARC) by burn-and-mint. Script, no contract of ours.
// Arc docs (docs.arc.io/arc/references/contract-addresses): ARC CCTP domain 26, TokenMessengerV2 0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d,
// MessageTransmitterV2 0x81D40F21F12A8F0E3252Bccb954D722d4c464B64 (CCTP V2 uses the same addresses on every EVM chain).
// CCTP V2 signature (developers.circle.com/cctp/references/contract-interfaces, checked 2026-12-21): depositForBurn(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient,
//   address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold). 2000 = standard (no fee), 1000 = fast (small fee).
// Attestation: GET https://iris-api.circle.com/v2/messages/{srcDomain}?transactionHash=0x... -> messages[0].{message, attestation, status:"complete"}
// Then on ARC: MessageTransmitterV2.receiveMessage(bytes message, bytes attestation).
export const CCTP = {
domain:{base:6,arc:26},iris:{testnet:"https://iris-api-sandbox.circle.com"},
  // Testnet (developers.circle.com/cctp/references/contract-addresses, checked 2026-12-21): different V2 addresses and USDC tokens.
  testnet: { tokenMessenger: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA", messageTransmitter: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
    usdc: { ethereum: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", base: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" } },
} as const;
export type CctpNet="testnet";
const addrs=(net:CctpNet)=>{if(net!=="testnet") throw Error("Testnet only");return CCTP.testnet};
const usdcOn = (src: string, net: CctpNet) => (addrs(net).usdc as Record<string, string>)[src] ?? (() => { throw new Error(`USDC ${src} ${net} sem endereço`); })();
export type CctpSource="base";
const evmTo32 = (a: string) => `0x${"0".repeat(24)}${a.toLowerCase().replace(/^0x/, "")}` as `0x${string}`;
export function burnCalls(src: CctpSource, amountMicro: bigint, arcRecipient: string, fast = false, maxFee = 0n, net: CctpNet = "testnet") {
  const a = addrs(net), usdc = usdcOn(src, net);
  return [
    { to: usdc, signature: "approve(address,uint256)", args: [a.tokenMessenger, amountMicro] },
    { to: a.tokenMessenger, signature: "depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)",
      args: [amountMicro, CCTP.domain.arc, evmTo32(arcRecipient), usdc, `0x${"0".repeat(64)}`, maxFee, fast ? 1000 : 2000] },
  ] as const;
}
export async function cctpMessage(src: CctpSource, txHash: string, net: CctpNet = "testnet") {
  const r = await fetch(`${CCTP.iris[net]}/v2/messages/${CCTP.domain[src]}?transactionHash=${txHash}`);
  const m = r.ok ? (await r.json()).messages?.[0] : null; return m?.status === "complete" ? { message: m.message, attestation: m.attestation } : null;
}
export const receiveCall = (m: { message: string; attestation: string }, net: CctpNet = "testnet") =>
  ({ to: addrs(net).messageTransmitter, signature: "receiveMessage(bytes,bytes)", args: [m.message, m.attestation] }) as const;

