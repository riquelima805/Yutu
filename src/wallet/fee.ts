import { browserFetcher, parseU } from "./balance.ts";
import type { FeeMode } from "./pay.ts";
export async function checkFee(
  fee: FeeMode,
  address: string,
  programName: string,
  functionName: string,
) {
  if (fee === "feemaster") return null;
  const sdk = await import("@provablehq/sdk/testnet.js");
  const pm = new sdk.ProgramManager(
    "https://api.explorer.provable.com/v2",
    new sdk.AleoKeyProvider(),
    undefined,
  );
  const [cost, res] = await Promise.all([
    pm.estimateExecutionFee({ programName, functionName }),
    browserFetcher()("/program/credits.aleo/mapping/account/" + address),
  ]);
  if (cost <= 0n || ![200, 404].includes(res.status))
    throw Error("fee unavailable");
  const balance = res.status === 404 ? 0n : parseU(await res.json());
  return balance < cost ? cost : null;
}
