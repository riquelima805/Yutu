import { PixIdentity } from "./PixIdentity";
import { t, date, money } from "./language";
import { units } from "./pixRead";
import { format } from "./Receipts";
import { createPortal } from "react-dom";
import {
  CircleCheck,
  ArrowDownToLine,
  ChevronRight,
  Clock3,
  X,
} from "lucide-react";
import { useRef, useEffect, useState } from "react";
export type Ramp = {
  deliveries?: string[];
  live: boolean;
  pods?: boolean;
  kyc?: string;
  pool?: { rate?: number; date?: string; maxCents?: number };
  order?: {
    id: string;
    stage: string;
    created: number;
    reviewing?: number;
    outcome?: string;
    cents: number;
    pooled?: number;
    units?: number;
    code?: string;
    expires?: number;
    delivery?: string;
  };
};
export function PixTopup({
  ramp,
  address,
  act,
  disabled,
  hidden,
  Share,
}: {
  ramp?: Ramp;
  address: string;
  act: (a: string, p: Record<string, unknown>) => Promise<unknown>;
  disabled: boolean;
  hidden: boolean;
  Share: (props: { code: string }) => React.ReactElement;
}) {
  const [err, error] = useState(false);
  const o = ramp?.order;
  const done = o?.stage === "done",
    closed = o?.stage === "closed",
    active = o && !done && !closed;
  const waiting = !!(
    o?.stage === "pods_wait" &&
    o.expires &&
    o.expires > Date.now()
  );
  const steps = [
    t("Pedido criado", "Request received", "Pedido creado"),
    o?.pooled && !o.stage.startsWith("pods_") && !o.outcome
      ? t("Valor reservado", "Amount reserved", "Importe reservado")
      : t("Confirmação do Pix", "Pix confirmation", "Confirmación del Pix"),
    t("Preparando o saldo", "Preparing funds", "Preparando saldo"),
    t("Entrega na carteira", "Wallet delivery", "Entrega en la billetera"),
  ];
  const step = !o
    ? 0
    : done
      ? 4
      : ["quote", "pods_quote"].includes(o.stage)
        ? 0
        : ["pix", "pods_wait", "pods_confirm", "pods_check"].includes(o.stage)
          ? 1
          : ["sent", "treasury"].includes(o.stage)
            ? 3
            : 2;
  const delayed = !!o && Date.now() - o.created > 15 * 60000;
  const description =
    waiting && hidden
      ? t(
          "Mostre o saldo para conferir e confirmar.",
          "Show your balance to review and confirm.",
          "Muestra el saldo para revisar y confirmar.",
        )
      : done
        ? t(
            "Depósito concluído. Confira o saldo na carteira.",
            "Deposit complete. Check your wallet balance.",
            "Depósito completado. Consulta tu saldo.",
          )
        : closed
          ? o?.outcome === "refunded"
            ? t(
                "Pix de teste devolvido.",
                "Test Pix refunded.",
                "Pix de prueba devuelto.",
              )
            : o?.outcome === "expired"
              ? t(
                  "O prazo para confirmar terminou.",
                  "Confirmation expired.",
                  "El plazo terminó.",
                )
              : t(
                  "Depósito não concluído. Nenhum saldo foi adicionado.",
                  "Deposit unsuccessful. No funds added.",
                  "Depósito no completado. Sin crédito.",
                )
          : waiting
            ? t(
                "Confirme o Pix de teste abaixo. Não envie dinheiro.",
                "Confirm test Pix below. Do not send money.",
                "Confirma el Pix de prueba. No envíes dinero.",
              )
            : o?.code
              ? t(
                  "Use somente o ambiente de teste.",
                  "Test environment only.",
                  "Solo pruebas.",
                )
              : o?.stage === "sent"
                ? t(
                    "Aguardando confirmação da entrega na carteira.",
                    "Waiting for wallet confirmation.",
                    "Esperando confirmación en la billetera.",
                  )
                : delayed || (o?.reviewing && Date.now() - o.created > 300000)
                  ? t(
                      "Está levando mais tempo. Não repita o depósito. Guarde o número do pedido para o suporte.",
                      "Taking longer. Don’t deposit again. Keep your order number for support.",
                      "Está tardando más. No repitas el depósito. Guarda el número para soporte.",
                    )
                  : t(
                      "Pode levar alguns minutos. Acompanhe aqui sem repetir o depósito.",
                      "This may take a few minutes. Check here without depositing again.",
                      "Puede tardar unos minutos. Sigue aquí sin repetir el depósito.",
                    );
  const sheet = useRef<HTMLDialogElement>(null);
  const last = useRef(o?.stage);
  useEffect(() => {
    const previous = last.current;
    last.current = o?.stage;
    if (
      (previous === "pods_wait" &&
        ["pods_confirm", "pods_check"].includes(o?.stage ?? "")) ||
      (o?.stage === "base" && previous !== "base" && o.pooled && !o.outcome)
    ) {
      sheet.current?.close();
    }
  }, [o?.stage, o?.pooled, o?.outcome]);
  const open = () => {
    const el = sheet.current;
    if (el && !el.open) {
      el.showModal();
      el.scrollTop = 0;
    }
  };
  const needsAction = waiting || !!o?.code;
  const compact = done
    ? t("Depósito concluído", "Deposit complete", "Depósito completado")
    : o?.stage === "sent"
      ? t("Confirmando depósito", "Confirming deposit", "Confirmando depósito")
      : needsAction
        ? t("Confirmar Pix", "Confirm Pix", "Confirmar Pix")
        : delayed
          ? t(
              "Depósito em análise",
              "Deposit under review",
              "Depósito en revisión",
            )
          : t(
              "Depósito em processamento",
              "Processing deposit",
              "Depósito en proceso",
            );
  return (
    <>
      <button
        className="depositShortcut"
        type="button"
        aria-haspopup="dialog"
        onClick={open}
      >
        <ArrowDownToLine aria-hidden size={20} />
        {t("Depositar", "Deposit", "Depositar")}
      </button>
      {(active || done) && (
        <button
          className="depositStatus"
          data-action={needsAction}
          type="button"
          aria-haspopup="dialog"
          onClick={open}
        >
          {done ? (
            <CircleCheck aria-hidden size={17} />
          ) : (
            <Clock3 aria-hidden size={16} />
          )}
          <span aria-live="polite">{compact}</span>
          <ChevronRight aria-hidden size={17} />
        </button>
      )}
      {createPortal(
        <dialog
          ref={sheet}
          className="mobile297 depositDialog"
          aria-labelledby="depositTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) sheet.current?.close();
          }}
        >
          <section className="deposits2911">
            <div className="depositHeading">
              <h3 id="depositTitle">
                {active
                  ? t("Seu depósito", "Your deposit", "Tu depósito")
                  : ramp?.pods || ramp?.live
                    ? t(
                        "Depositar por Pix",
                        "Deposit via Pix",
                        "Depositar por Pix",
                      )
                    : t("Depositar", "Deposit", "Depositar")}
              </h3>
              <button
                type="button"
                aria-label={t("Fechar", "Close", "Cerrar")}
                onClick={() => sheet.current?.close()}
              >
                <X size={19} />
              </button>
            </div>
            {hidden && !active && (
              <p>
                {t(
                  "Mostre o saldo para fazer um depósito.",
                  "Show the balance to deposit.",
                  "Muestra el saldo para depositar.",
                )}
              </p>
            )}
            {o && (
              <div className="progress2911">
                {!hidden && (
                  <div className="sum2911">
                    {!!o.cents && <strong>{money(o.cents)}</strong>}
                    {!!o.units && !closed && (
                      <span>
                        {!done && "≥ "}
                        {format(o.units)}
                      </span>
                    )}
                  </div>
                )}
                {active && (
                  <ol>
                    {steps.map((label, i) => (
                      <li
                        key={i}
                        aria-current={i === step ? "step" : undefined}
                        className={i < step ? "passed" : ""}
                      >
                        <span>{i < step ? "✓" : i + 1}</span>
                        {label}
                      </li>
                    ))}
                  </ol>
                )}
                <p role="status">{description}</p>
                {waiting && !hidden && (
                  <>
                    <small>
                      {t("Válido até", "Valid until", "Válido hasta")}{" "}
                      {date(o.expires!)}
                    </small>
                    <button
                      disabled={disabled}
                      onClick={() => act("podspay", { id: o.id })}
                    >
                      {t(
                        "Confirmar Pix de teste",
                        "Confirm test Pix",
                        "Confirmar Pix de prueba",
                      )}
                    </button>
                  </>
                )}
                <details>
                  <summary>
                    {t(
                      "Detalhes do pedido",
                      "Order details",
                      "Detalles del pedido",
                    )}
                  </summary>
                  <small>
                    #{o.id.slice(-8)} · {date(o.created)}
                  </small>
                  {o.delivery && (
                    <small style={{ overflowWrap: "anywhere" }}>
                      {o.delivery}
                    </small>
                  )}
                </details>
                {o.code &&
                  o.expires &&
                  o.expires > Date.now() &&
                  !hidden &&
                  ramp?.live && (
                    <>
                      <small>
                        {t(
                          "Somente no ambiente de teste. Não envie reais. Validade",
                          "Test only. Do not send money. Expires",
                          "Solo prueba. No envíes dinero. Vence",
                        )}{" "}
                        · {date(o.expires)}
                      </small>
                      <Share code={o.code} />
                    </>
                  )}
              </div>
            )}
            {hidden ? null : !active &&
              ramp?.pods &&
              ramp.kyc !== "approved" ? (
              <PixIdentity
                status={ramp.kyc || "unavailable"}
                disabled={disabled}
                start={() => void act("podskyc", { address, consent: true })}
              />
            ) : ramp?.pool ? (
              !active && (
                <BaseDeposit
                  pods={!!ramp.pods}
                  pool={ramp.pool}
                  address={address}
                  disabled={disabled || hidden}
                  previous={o?.id ?? null}
                  act={act}
                />
              )
            ) : active ? null : !ramp?.live &&
              o?.cents === 0 ? null : !ramp?.live ? (
              <small>
                {t(
                  "Pix de teste indisponível",
                  "Test Pix unavailable",
                  "Pix de prueba no disponible",
                )}
              </small>
            ) : (
              !active && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    try {
                      const amount = units(
                        String(new FormData(e.currentTarget).get("value")),
                        2,
                      );
                      if (amount < 500 || amount > 10000) throw Error();
                      error(false);
                      void act("topup", {
                        amount,
                        address,
                        previous: o?.id ?? null,
                      });
                    } catch {
                      error(true);
                    }
                  }}
                >
                  <label>
                    {t("Valor de teste", "Test amount", "Importe de prueba")}{" "}
                    (R$ 5 – 100)
                    <input
                      required
                      inputMode="decimal"
                      name="value"
                      placeholder="50,00"
                    />
                  </label>
                  {err && <small role="alert">R$ 5,00 – R$ 100,00</small>}
                  <small>
                    {t(
                      "Valor mínimo após até 0,10 USDC da ponte. Você recebe todo o valor que chegar. A recarga não reserva vagas.",
                      "Minimum after up to 0.10 USDC bridge fee. You receive the full mint. No seats held.",
                      "Mínimo tras hasta 0,10 USDC del puente. Recibes el monto completo. No reserva plazas.",
                    )}
                  </small>
                  <button disabled={disabled}>
                    {t(
                      "Cotar Pix de teste",
                      "Quote test Pix",
                      "Cotizar Pix de prueba",
                    )}
                  </button>
                </form>
              )
            )}
          </section>
        </dialog>,
        document.body,
      )}
    </>
  );
}
function BaseDeposit({
  pods,
  pool,
  address,
  act,
  previous,
  disabled,
}: {
  pods: boolean;
  pool: NonNullable<Ramp["pool"]>;
  address: string;
  previous: string | null;
  disabled: boolean;
  act: (a: string, p: Record<string, unknown>) => Promise<unknown>;
}) {
  const [value, setValue] = useState("");
  const { rate, date: day, maxCents = 0 } = pool;
  if (!rate || !day)
    return (
      <small>
        {t(
          "Depósitos temporariamente indisponíveis.",
          "Deposits temporarily unavailable.",
          "Depósitos temporalmente no disponibles.",
        )}
      </small>
    );
  const minimum = pods ? 1000 : 500;
  if (maxCents < minimum)
    return (
      <small>
        {t(
          "Sem limite disponível para nova recarga.",
          "No top-up limit available.",
          "Sin límite para otra recarga.",
        )}
      </small>
    );
  let amount = 0;
  try {
    amount = units(value, 2);
  } catch {}
  const gross = Math.ceil((amount * 1e6) / rate),
    valid =
      amount >= minimum &&
      amount <= maxCents &&
      gross > 100000 &&
      gross <= 100000000;

  const confirmText = pods
    ? t("Solicitar Pix de teste", "Request test Pix", "Solicitar Pix de prueba")
    : t(
        "Confirmar depósito de teste",
        "Confirm test deposit",
        "Confirmar depósito de prueba",
      );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          disabled ||
          !valid ||
          (!pods &&
            !window.confirm(
              [
                confirmText,
                money(amount),
                format(gross - 100000) + " – " + format(gross),
                address,
              ].join("\n"),
            ))
        )
          return;
        await act("topup", {
          source: pods ? "pods" : "base-pool-v1",
          amount,
          gross,
          rate,
          date: day,
          address,
          previous,
        });
      }}
    >
      <small>
        {t(
          "Teste sem dinheiro real. Não faça um Pix no banco.",
          "Test only. Do not pay through your bank.",
          "Solo prueba. No pagues en tu banco.",
        )}
      </small>
      <label>
        {t("Valor em reais", "Value in BRL", "Valor en reales")}
        <input
          required
          inputMode="decimal"
          placeholder="15,00"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={disabled}
        />
      </label>
      <small>
        {money(minimum)} – {money(maxCents)} <br />1 USDCx ≈ {money(rate)}
      </small>
      {valid && !disabled && (
        <div className="method29">
          <b>
            {format(gross - 100000)} – {format(gross)}
          </b>
          <small>
            {t(
              "Estimativa após taxa de até 0,10 USDC.",
              "Includes a fee of up to 0.10 USDC.",
              "Incluye una comisión de hasta 0,10 USDC.",
            )}
          </small>
        </div>
      )}
      <button disabled={disabled || !valid}>{confirmText}</button>
    </form>
  );
}
