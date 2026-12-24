// Ethereum USDC -> Aleo USDCx through Circle xReserve + Aleo bridge V2 (test_usdcx_bridge_v2.aleo / usdcx_bridge_v2.aleo).
// Source: https://docs.aleo.org/build/common-uses/usdcx_bridge (checked 2026-12-21).
// - depositToRemote(uint256 value, uint32 remoteDomain, bytes32 remoteRecipient, address localToken, uint256 maxFee, bytes hookData)
//   on the xReserve contract, after USDC.approve(xReserve, value). remoteDomain = 10002 (Aleo). maxFee commonly 100000 (0.10 USDC).
// - hookData = 65 bytes. Flag 0 = public balance (0x00 + 64 zeros), flag 1 = private record (0x01 + 64 zeros),
//   flag 2 = shielded wrapper (0x02 + commitment[32] + 32 zeros; recipient = wrapper; user must call private_mint).
// - Flags 0 and 1: Aleo's courtesy backend executes the mint automatically once Circle attests.
// - Attestation: GET https://xreserve-api[-testnet].circle.com/v1/attestations?txHash=<sourceTx> (or /{messageHash}).
// - Privacy: with flag 1 the Aleo recipient is hidden on Aleo but VISIBLE in the Ethereum deposit. Rota uses flag 1 to the
//   TREASURY/bridge-hot address (not the user's), then pays the user privately on Aleo => user address never touches Ethereum.
// Burn side (Aleo -> Ethereum, rebalance): burn_public(native_domain 0 = Ethereum, native_recipient = 12 zero bytes + 20 addr bytes).
//   WARNING (docs): a wrongly padded recipient burns USDCx with no recovery. Use ethAddressToAleoArray and check the round trip.
import { bech32m } from "@scure/base";
export const XRESERVE = {
  sepolia: { chainId: 11155111, xreserve: "0x008888878f94C0d87defdf0B07f46B93C1934442", usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    attest: "https://xreserve-api-testnet.circle.com", bridge: "test_usdcx_bridge_v2.aleo" },

  arc_testnet: { chainId: 5042002, xreserve: "0x008888878f94C0d87defdf0B07f46B93C1934442", usdc: "0x3600000000000000000000000000000000000000",
    attest: "https://xreserve-api-testnet.circle.com", bridge: "test_usdcx_bridge_v2.aleo" },

} as const;
export type BridgeNet = keyof typeof XRESERVE;
export const ALEO_DOMAIN = 10002, DEFAULT_MAX_FEE = 100_000n;
export const DEPOSIT_SIG = "depositToRemote(uint256,uint32,bytes32,address,uint256,bytes)";

// Docs §14: bech32m decode -> fromWords -> 32 bytes -> hex.
export function aleoAddressToBytes32(aleo: string): `0x${string}` {
  const d = bech32m.decode(aleo as `aleo1${string}`, 1023); if (d.prefix !== "aleo") throw new Error("not an Aleo address");
  const b = Uint8Array.from(bech32m.fromWords(d.words)); if (b.length !== 32) throw new Error("bad length");
  return `0x${[...b].map(x => x.toString(16).padStart(2, "0")).join("")}`;
}
export const bytes32ToAleoAddress = (hex: string) =>
  bech32m.encode("aleo", bech32m.toWords(Uint8Array.from(hex.replace(/^0x/, "").match(/../g)!.map(h => parseInt(h, 16)))), 1023);
export function hookData(flag: 0 | 1 = 1): `0x${string}` { return `0x${flag.toString(16).padStart(2, "0")}${"00".repeat(64)}`; }
export function ethAddressToAleoArray(eth: string): string {
  const h = eth.toLowerCase().replace(/^0x/, ""); if (!/^[0-9a-f]{40}$/.test(h)) throw new Error("bad EVM address");
  const bytes = [...Array(12).fill(0), ...h.match(/../g)!.map(x => parseInt(x, 16))];
  return `[${bytes.map(b => `${b}u8`).join(", ")}]`;
}
// The two EVM calls to send from the bridge wallet (it received USDC from Pods). Encoded with viem when signing.
export function depositCalls(net: keyof typeof XRESERVE, aleoRecipient: string, amountMicro: bigint, flag: 0 | 1 = 1, maxFee = DEFAULT_MAX_FEE) {
  const n = XRESERVE[net]; const recipient = aleoAddressToBytes32(aleoRecipient);
  if (bytes32ToAleoAddress(recipient) !== aleoRecipient) throw new Error("round-trip do endereço Aleo falhou");
  return [
    { to: n.usdc, signature: "approve(address,uint256)", args: [n.xreserve, amountMicro] },
    { to: n.xreserve, signature: DEPOSIT_SIG, args: [amountMicro, ALEO_DOMAIN, recipient, n.usdc, maxFee, hookData(flag)] },
  ] as const;
}
export async function attestationByTx(net: keyof typeof XRESERVE, txHash: string) {
  const r = await fetch(`${XRESERVE[net].attest}/v1/attestations?txHash=${txHash}`); return r.ok ? r.json() : null;
}
