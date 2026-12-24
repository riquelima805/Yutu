// Signs and sends the EVM legs with the BRIDGE wallet key (server only). viem. No contract of ours: just calls to Circle contracts.
import { createWalletClient, createPublicClient, http, parseAbiItem, encodeFunctionData, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
export const arcTestnet = defineChain({ id: 5042002, name: "Arc Testnet", nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.testnet.arc.io"] } } });
export const CHAINS={base_sepolia:baseSepolia,arc_testnet:arcTestnet} as const;
export type ChainName = keyof typeof CHAINS;
export interface Call { to: string; signature: string; args: readonly unknown[] }
export function encode(c: Call) {
  const abi = parseAbiItem(`function ${c.signature.replace(/\((.*)\)/, (_, a) => `(${a.split(",").filter(Boolean).map((t: string, i: number) => `${t} a${i}`).join(",")})`)}`);
  return encodeFunctionData({ abi: [abi], args: c.args as any });
}
// Sends calls in order, waits each receipt. Arc needs maxFeePerGas >= 20 gwei (docs.arc.io gas-and-fees).
export async function sendCalls(chain: ChainName, calls: readonly Call[], pk = process.env.BRIDGE_EVM_PRIVATE_KEY, rpc?: string) {
  if (!pk) throw new Error("BRIDGE_EVM_PRIVATE_KEY ausente");
  if(chain!=="base_sepolia" && chain!=="arc_testnet") throw Error("Testnet only");
  const c = CHAINS[chain]; const url = rpc ?? process.env[`RPC_${chain.toUpperCase()}`] ?? c.rpcUrls.default.http[0];
  const account = privateKeyToAccount(pk as `0x${string}`);
  const w = createWalletClient({ account, chain: c, transport: http(url) }), p = createPublicClient({ chain: c, transport: http(url) });
  if(await p.getChainId()!==c.id) throw Error("RPC incorreto");
  const isArc = chain.startsWith("arc"); const hashes: string[] = [];
  for (const call of calls) {
    const h = await w.sendTransaction({ to: call.to as `0x${string}`, data: encode(call), ...(isArc ? { maxFeePerGas: 40_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n } : {}) });
    const r = await p.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx falhou ${h}`); hashes.push(h);
  }
  return hashes;
}
