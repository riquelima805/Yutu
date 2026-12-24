import { useState } from "react";
import { t } from "./language";
export function Allocation() {
  const [other, toggle] = useState(false),
    [pct, change] = useState("");
  const n = Number(pct.replace(",", "."));
  return (
    <div className="method29">
      <b>
        {t("Seu recebimento", "Your share", "Tu parte")} ·{" "}
        {other && n > 0 && n < 90 ? Number((90 - n).toFixed(2)) : 90}%
      </b>
      <small>
        {t(
          "A Yutu recebe 10% do total.",
          "Yutu receives 10% of the total.",
          "Yutu recibe el 10% del total.",
        )}
      </small>
      <label>
        <input
          type="checkbox"
          name="divide"
          checked={other}
          onChange={(e) => toggle(e.target.checked)}
        />
        {t(
          "Dividir com outro parceiro",
          "Share with another partner",
          "Compartir con otro socio",
        )}
      </label>
      {other && (
        <>
          <label>
            {t(
              "ID do parceiro aprovado",
              "Approved partner ID",
              "ID del socio aprobado",
            )}
            <input required pattern="[a-f0-9]{36}" name="hotel" />
          </label>
          <label>
            {t(
              "Percentual do total para ele",
              "Their percentage of total",
              "Su porcentaje del total",
            )}{" "}
            (%)
            <input
              required
              name="percent"
              inputMode="decimal"
              value={pct}
              onChange={(e) => change(e.target.value)}
              pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
              placeholder="0,01 – 89,99"
            />
          </label>
          {!(n > 0 && n < 90) && (
            <small>
              {t(
                "Informe de 0,01% a 89,99%.",
                "Enter 0.01% to 89.99%.",
                "Indica del 0,01% al 89,99%.",
              )}
            </small>
          )}
        </>
      )}
    </div>
  );
}
export function allocation(f: FormData) {
  const same = !f.has("divide");
  return {
    same,
    bps: same
      ? 0
      : Math.round(Number(String(f.get("percent")).replace(",", ".")) * 100),
  };
}
