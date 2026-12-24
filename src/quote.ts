// Units are micro-USDCx and BRL cents. Round only after multiplying.
export function equivalent(units: bigint, rate: number) {
  if (units < 0n || !Number.isSafeInteger(rate) || rate < 1)
    throw Error("Invalid quote");
  const cents = (units * BigInt(rate) + 500000n) / 1000000n;
  return (
    "R$ " +
    (cents / 100n).toLocaleString("pt-BR") +
    "," +
    (cents % 100n).toString().padStart(2, "0")
  );
}
export function tokens(units: bigint) {
  return (
    (units / 1000000n).toLocaleString("pt-BR") +
    "," +
    (units % 1000000n).toString().padStart(6, "0")
  );
}
