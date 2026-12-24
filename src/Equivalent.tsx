import { RefreshCw, Eye, EyeOff, ArrowDownLeft } from "lucide-react";
import { date, money, t } from "./language";
import { equivalent, tokens } from "./quote";
import type { Chain } from "./Network";
export type Snapshot = {
  privateMicro: bigint;
};
export function Equivalent({
  rate,
  hidden,
  hide,
  snapshot,
  partial,
  loading,
  canRead,
  incomplete,
}: {
  rate?: number;
  hidden: boolean;
  hide: (v: boolean) => void;
  partial?: bigint;
  loading?: boolean;
  canRead: boolean;
  incomplete: boolean;
  snapshot?: Snapshot;
}) {
  const units = snapshot ? snapshot.privateMicro : partial;
  return (
    <div className="wallet29">
      <div>
        <span>
          {t(
            "Saldo privado em reais",
            "Private balance in BRL",
            "Saldo privado en reales",
          )}
        </span>
        <div className="walletActions18">
          {canRead && (
            <button
              type="submit"
              value="scan"
              disabled={loading}
              aria-label={t(
                "Atualizar saldo",
                "Refresh balance",
                "Actualizar saldo",
              )}
              aria-busy={loading}
            >
              <RefreshCw size={18} className={loading ? "spin16" : ""} />
            </button>
          )}
          <button
            type="button"
            aria-label={
              hidden
                ? t("Mostrar saldo", "Show balance", "Mostrar saldo")
                : t("Ocultar saldo", "Hide balance", "Ocultar saldo")
            }
            onClick={() => hide(!hidden)}
          >
            {hidden ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>
      </div>
      <strong>
        {hidden
          ? "R$ •••••"
          : units === undefined
            ? loading
              ? "…"
              : "R$ —"
            : rate
              ? equivalent(units, rate)
              : "R$ —"}
      </strong>
      <b>{hidden ? "••••" : units === undefined ? "—" : tokens(units)} USDCx</b>
      {!hidden && partial !== undefined && !snapshot ? (
        <small role="status">
          {t("Saldo parcial", "Partial balance", "Saldo parcial")}
        </small>
      ) : incomplete && canRead ? (
        <small role="status">
          {t(
            "Saldo indisponível. Toque em ↻.",
            "Balance unavailable. Tap ↻.",
            "Saldo no disponible. Toca ↻.",
          )}
        </small>
      ) : null}
      <small>
        {rate
          ? "1 USDCx = " + money(rate)
          : t(
              "Cotação indisponível",
              "Rate unavailable",
              "Cotización no disponible",
            )}
      </small>
    </div>
  );
}
type Row = { title: string; id: string; chain?: Chain };
export function Payouts({
  rows,
  hidden = false,
}: {
  rows: Row[];
  hidden?: boolean;
}) {
  const paid = rows.filter(
    (r) => r.chain?.payout !== undefined && r.chain.status === 3,
  );
  if (!paid.length) return null;
  return (
    <section className="payout29">
      <h3>{t("Repasses em USDCx", "USDCx payouts", "Pagos en USDCx")}</h3>
      <small>
        {t(
          "Equivalente pela cotação de cada reserva. Consulte a carteira para conferir o saldo atual.",
          "At each booking’s rate. Check your wallet for the current balance.",
          "Según la tasa de cada reserva. Consulta tu billetera para ver el saldo actual.",
        )}
      </small>
      {paid.map((r) => {
        const c = r.chain!,
          units = BigInt(c.payout!),
          at = c.history.find((e) => e.status === 3)?.at;
        return (
          <div key={r.id}>
            <ArrowDownLeft aria-hidden size={21} />
            <div>
              <b>{r.title}</b>
              <small>
                #{r.id.slice(-8)} {at && " · " + date(at)}
              </small>
              <strong>{hidden ? "R$ •••••" : equivalent(units, c.rate)}</strong>
              <small>
                {hidden ? "••••" : tokens(units)} USDCx · {money(c.rate)} /
                USDCx
              </small>
            </div>
          </div>
        );
      })}
    </section>
  );
}
