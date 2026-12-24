import { useLayoutEffect, useRef, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  RotateCcw,
  TriangleAlert,
  ArrowUpRight,
  ScanQrCode,
  LoaderCircle,
  ExternalLink,
} from "lucide-react";
import { date, money, t } from "./language";
import { tokens, equivalent } from "./quote";
import type { Out } from "./SendFunds";

type Entry = Out["history"][number];
export default function TransferPage({
  order,
  entry,
  submitted,
  recipient,
  rate,
  fee,
  busy,
  blocked,
  message,
  close,
  submit,
}: {
  order: Omit<Entry, "created" | "state">;
  entry?: Entry;
  submitted: boolean;
  recipient?: string;
  rate?: number;
  fee: Out["fee"];
  busy: boolean;
  blocked: boolean;
  message: string;
  close: () => void;
  submit: (e: FormEvent<HTMLFormElement>) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const state = entry?.state;
  const pix = order.kind === "pix";
  const receipt = submitted || !!entry;
  const ok = pix ? state === "paid" : state === "accepted";
  const refund = state === "refunded";
  const error =
    state === "review" ||
    state === "rejected" ||
    (!entry && submitted && !busy);
  const returning =
    state === "refund" || state === "returning" || state === "sentback";
  const working = busy && !receipt;
  const heading = working
    ? t("Preparando envio", "Preparing transfer", "Preparando envío")
    : !receipt
      ? pix
        ? t("Confirmar Pix", "Review Pix", "Confirmar Pix")
        : t("Revisar USDCx", "Review USDCx", "Revisar USDCx")
      : ok
        ? pix
          ? t("Pix confirmado", "Pix confirmed", "Pix confirmado")
          : t("Envio confirmado", "Transfer confirmed", "Envío confirmado")
        : refund
          ? t("USDCx devolvido", "USDCx returned", "USDCx devuelto")
          : returning
            ? t(
                "Devolução em andamento",
                "Returning funds",
                "Devolución en curso",
              )
            : state === "rejected"
              ? t("Envio recusado", "Transfer rejected", "Envío rechazado")
              : error
                ? t(
                    "Confirmação pendente",
                    "Awaiting confirmation",
                    "Confirmación pendiente",
                  )
                : pix
                  ? t(
                      "Pix em processamento",
                      "Processing Pix",
                      "Procesando Pix",
                    )
                  : t(
                      "Envio em processamento",
                      "Processing transfer",
                      "Procesando envío",
                    );
  const Symbol = working
    ? LoaderCircle
    : !receipt
      ? pix
        ? ScanQrCode
        : ArrowUpRight
      : ok
        ? Check
        : error
          ? TriangleAlert
          : returning || refund
            ? RotateCcw
            : Clock3;
  const value =
    pix && order.cents
      ? money(order.cents)
      : tokens(BigInt(order.units)) + " USDCx";
  const detail = working
    ? message
    : !receipt
      ? blocked
        ? t(
            "Os dados mudaram. Volte e revise antes de enviar.",
            "Details changed. Go back and review.",
            "Los datos cambiaron. Vuelve a revisar.",
          )
        : message
      : ok || refund
        ? null
        : state === "rejected"
          ? t(
              "Consulte o histórico de envios.",
              "Check your transfer history.",
              "Consulta el historial.",
            )
          : t(
              "Acompanhe em Últimos envios. Não repita a operação.",
              "Track in Recent transfers. Don't send again.",
              "Consulta Últimos envíos. No repitas la operación.",
            );
  useLayoutEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [receipt, heading]);
  return (
    <dialog
      className="transfer16"
      ref={dialog}
      aria-labelledby="head16"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!receipt && !busy && !blocked) submit(e);
        }}
      >
        <div className="top16">
          {!receipt && !busy && (
            <button
              type="button"
              className="edit16"
              aria-label={t(
                "Voltar e editar",
                "Back to edit",
                "Volver y editar",
              )}
              onClick={close}
            >
              <ArrowLeft size={21} />
            </button>
          )}
          <span>{pix ? "Pix" : "USDCx"}</span>
          <small>{t("Teste", "Test", "Prueba")}</small>
        </div>
        <div className={"hero16 " + (error ? "amber" : ok ? "success" : "")}>
          <span>
            <Symbol
              size={31}
              strokeWidth={2.2}
              className={working ? "spin16" : ""}
            />
          </span>
          <h1 id="head16" aria-live="polite">
            {heading}
          </h1>
          <strong>{value}</strong>
          {pix ? (
            <b>{tokens(BigInt(order.units))} USDCx</b>
          ) : !receipt && rate ? (
            <b>≈ {equivalent(BigInt(order.units), rate)}</b>
          ) : null}
        </div>
        <dl>
          {pix && recipient && (
            <div>
              <dt>{t("Nome no QR", "Name on QR", "Nombre del QR")}</dt>
              <dd>
                <bdi>{recipient}</bdi>
              </dd>
            </div>
          )}
          <div>
            <dt>
              {pix
                ? t("Chave Pix", "Pix key", "Clave Pix")
                : t("Endereço Aleo", "Aleo address", "Dirección Aleo")}
            </dt>
            <dd dir="ltr">{order.dest}</dd>
          </div>
          {!receipt && pix && rate && (
            <div>
              <dt>{t("Cotação", "Rate", "Cotización")}</dt>
              <dd>1 USDCx = {money(rate)}</dd>
            </div>
          )}
          {!receipt && (
            <div>
              <dt>{t("Taxa de rede", "Network fee", "Tarifa de red")}</dt>
              <dd>
                {fee === "public"
                  ? t(
                      "Variável em ALEO",
                      "Variable in ALEO",
                      "Variable en ALEO",
                    )
                  : t("Patrocinada", "Sponsored", "Patrocinada")}
              </dd>
            </div>
          )}
          {entry && (
            <div>
              <dt>{t("Solicitado em", "Requested", "Solicitado")}</dt>
              <dd>{date(entry.created)}</dd>
            </div>
          )}
          {receipt && (
            <div>
              <dt>{t("Pedido", "Order", "Pedido")}</dt>
              <dd>#{order.id.slice(-8)}</dd>
            </div>
          )}
        </dl>
        {entry &&
          [entry.tx, entry.refund].map((id) =>
            id && /^at1[a-z0-9]{58}$/.test(id) ? (
              <a
                key={id}
                href={"https://testnet.explorer.provable.com/transaction/" + id}
                target="_blank"
                rel="noreferrer"
              >
                {id === entry.refund
                  ? t("Ver devolução", "View refund", "Ver devolución")
                  : t(
                      "Ver transferência",
                      "View transfer",
                      "Ver transferencia",
                    )}{" "}
                <ExternalLink size={14} />
              </a>
            ) : null,
          )}
        {detail && (
          <p className="info16" role="status">
            {detail}
          </p>
        )}
        <footer>
          <p>
            {pix && !receipt
              ? t(
                  "Sem dinheiro real. O USDCx é debitado antes do Pix.",
                  "Test funds only. USDCx is debited before Pix.",
                  "Sin dinero real. USDCx se descuenta antes del Pix.",
                )
              : t(
                  "Operação de teste, sem dinheiro real.",
                  "Test only. No real money.",
                  "Prueba sin dinero real.",
                )}
          </p>
          {receipt ? (
            <button type="button" disabled={busy} onClick={close}>
              {t("Voltar ao saldo", "Back to balance", "Volver al saldo")}
            </button>
          ) : (
            <button type="submit" disabled={busy || blocked}>
              {busy
                ? t("Aguarde…", "Please wait…", "Espera…")
                : t(
                    "Confirmar envio",
                    "Confirm transfer",
                    "Confirmar envío",
                  )}{" "}
              {!busy && <ArrowRight size={19} />}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
