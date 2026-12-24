// Off-ramp adapters. The fintech never holds BRL; a licensed partner converts and pays Pix.
export interface Quote { amount_stable: bigint; currency: string; amount_fiat_cents: bigint; expires_at: string }
export type PayoutStatus = "pending" | "paid" | "failed";
export interface PayoutProvider {
  readonly name: string; 
  
  create_payout(operator_ref: string, amount: bigint, destination: string): Promise<{ id: string }>;
  status(id: string): Promise<PayoutStatus>;
}
