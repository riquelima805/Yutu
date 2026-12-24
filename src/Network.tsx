import { WalletAccess, session, useOpen } from "./WalletAccess";
import { checkFee } from "./wallet/fee";
import { useEffect, useRef } from "react";
import { Equivalent, type Snapshot } from "./Equivalent";
import { useState, type FormEvent } from "react";
import { Vault } from "./wallet/keystore.ts";
import {
  scanBalance,
  verifiedDelivery,
  sdkCrypto,
  browserFetcher,
  type Fetcher,
} from "./wallet/balance.ts";
import {
  proveAndSend,
  sdkMerkleProof,
  type Http,
  type FeeMode,
} from "./wallet/pay.ts";
import {
  ESCROW_PROGRAM,
  readBooking,
  fundReadiness,
  fundInputs,
} from "./wallet/booking.ts";
import {
  inputs,
  why,
  readResolution,
  type Split,
  type Action,
} from "./wallet/escrow.ts";
import { buildEncrypted } from "./wallet/prover.ts";
function scopeKey(uid: string, address: string, ids?: string[]) {
  return [uid, address, ...(ids ?? [])].join("|");
}
export type Chain = {
  payout?: number;
  at?: number;
  decision?: { bps: number; traveler: number; providers: number };
  id: string;
  amount: number;
  rate: number;
  rateDate?: string;
  enabled: boolean;
  cancel: number;
  confirm: number;
  window: number;
  status: number;
  fee: FeeMode;
  split?: Split;
  op?: string;
  salt?: string;
  commit?: string;
  arbiter?: string;
  history: { status: number; at: number }[];
  broadcasts: { fn: string; tx: string; at: number }[];
};
type Props = {
  deliveries?: string[];
  checked?: boolean;
  until?: number;
  rate?: number;
  hidden?: boolean;
  hide?: (v: boolean) => void;
  uid: string;
  mode: string;
  address: string;
  id?: string;
  chain?: Chain;
  state?: string;
  past?: boolean;
  t: (pt: string, en: string, es: string) => string;
  api: (a: string, p: object) => Promise<any>;
  refresh: () => Promise<void>;
};
const micro = (n: bigint | number) => (Number(n) / 1e6).toFixed(6);
export function Terms({ c, t }: { c: Chain; t: Props["t"] }) {
  return (
    <div className="terms">
      <b>{micro(c.amount)} USDCx</b>
      <details>
        <summary>
          {t("Taxas e prazos", "Fees and deadlines", "Comisiones y plazos")}
        </summary>
        <small>
          {t(
            "Taxa Yutu de 10% incluída",
            "Includes 10% Yutu fee",
            "Incluye 10% de Yutu",
          )}{" "}
          · R$ {(c.rate / 100).toFixed(2)} / USDCx{" "}
          {c.rateDate && " · BCB " + c.rateDate}
        </small>
        <p>
          {t(
            "Prazos em blocos, independentes do horário do passeio. Pague antes de",
            "Block deadlines independent of tour time. Pay before",
            "Plazos en bloques, independientes del horario. Paga antes de",
          )}{" "}
          #{c.cancel}.{" "}
          {t(
            "Cancelamento sem multa antes da confirmação do guia e do bloco",
            "Free cancellation before guide confirmation and block",
            "Cancelación gratis antes de la confirmación del guía y del bloque",
          )}{" "}
          #{c.confirm}.{" "}
          {t(
            "Após a confirmação do guia, janela de disputa em blocos",
            "Dispute window after guide confirmation in blocks",
            "Ventana de disputa tras confirmación en bloques",
          )}{" "}
          · {c.window}.
        </p>
        <small>
          {t("Taxa de rede", "Network fee", "Tarifa de red")} ·{" "}
          {c.fee === "public"
            ? t(
                "créditos públicos variáveis",
                "variable public credits",
                "créditos públicos variables",
              )
            : "Fee Master"}
        </small>
      </details>
    </div>
  );
}
export function Network({
  deliveries,
  checked,
  until,
  rate,
  hidden,
  hide,
  uid,
  mode,
  address,
  id,
  chain: c,
  state,
  past,
  t,
  api,
  refresh,
}: Props) {
  const [busy, lock] = useState(false),
    [msg, report] = useState("");
  const [snapshot, capture] = useState<Snapshot>();
  const [partial, preview] = useState<bigint>();
  const formRef = useRef<HTMLFormElement>(null);
  const scanned = useRef("");
  const revision = useRef(0);
  const scanKey = scopeKey(uid, address, deliveries);

  const timely = !until || Date.now() < until;
  const prefix = "yutu:" + mode + ":" + uid + ":";
  const vault = new Vault({
    getItem: (k) => localStorage.getItem(prefix + k),
    setItem: (k, v) => localStorage.setItem(prefix + k, v),
    removeItem: (k) => localStorage.removeItem(prefix + k),
  });
  const scope = prefix + address,
    unlocked = useOpen(scope);
  useEffect(() => {
    const invalidate = () => {
      scanned.current = "";
      revision.current++;
      preview(undefined);
      capture(undefined);
    };
    if (!unlocked) invalidate();
    window.addEventListener("wallet-spent", invalidate);
    return () => window.removeEventListener("wallet-spent", invalidate);
  }, [unlocked]);
  const status = vault.status();
  useEffect(() => {
    if (c || busy || hidden || !unlocked || scanned.current === scanKey) return;
    const button =
      formRef.current?.querySelector<HTMLButtonElement>("button[value=scan]");
    if (button && !button.disabled) {
      scanned.current = scanKey;
      button.click();
    }
  }, [busy, c, hidden, unlocked, scanKey]);

  const actions: string[] = [];
  if (c?.enabled) {
    if (timely && c.op && state === "draft" && !past)
      actions.push("create_booking");
    if (checked && c.op && state === "paid" && past)
      actions.push("operator_confirm");
    if (timely && c.salt && state === "reserved" && !past)
      actions.push("fund_booking");
    if (c.salt && (state === "paid" || state === "latefund"))
      actions.push("cancel_booking");
    if (checked && c.salt && state === "performed")
      actions.push("confirm_and_release");
    if (c.salt && ["paid", "performed"].includes(state || ""))
      actions.push("open_dispute");
    if (
      c.salt &&
      state === "resolved" &&
      c.decision &&
      !c.decision.traveler &&
      c.decision.bps > 0
    )
      actions.push("claim_refund");
  } else if (!c) actions.push("scan");
  const names: Record<string, string> = {
    scan: t("Consultar saldo", "Check balance", "Consultar saldo"),
    create_booking: t(
      "Publicar reserva",
      "Publish booking",
      "Publicar reserva",
    ),
    fund_booking: t(
      "Pagar em USDCx de teste",
      "Pay in test USDCx",
      "Pagar en USDCx de prueba",
    ),
    operator_confirm: t(
      "Confirmar realização",
      "Confirm tour",
      "Confirmar realización",
    ),
    confirm_and_release: t(
      "Confirmar e liberar",
      "Confirm and release",
      "Confirmar y liberar",
    ),
    cancel_booking: t(
      "Cancelar e reembolsar",
      "Cancel and refund",
      "Cancelar y reembolsar",
    ),
    open_dispute: t("Abrir disputa", "Open dispute", "Abrir disputa"),
    claim_refund: t("Receber reembolso", "Claim refund", "Recibir reembolso"),
  };
  async function sync() {
    lock(true);
    report("");
    try {
      await api("syncchain", { id, expectedUser: uid });
      await refresh();
    } catch {
      report(
        t(
          "Sem confirmação. Confira novamente.",
          "No confirmation. Check again.",
          "Sin confirmación. Vuelve a consultar.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    let fn = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)
      ?.value;
    if (!fn || busy || !actions.includes(fn)) return;
    if (
      c &&
      !confirm(
        names[fn] +
          " · " +
          micro(
            fn === "claim_refund" && c.decision
              ? Math.floor((c.amount * c.decision.bps) / 10000)
              : c.amount,
          ) +
          " USDCx · " +
          t("sem dinheiro real?", "no real money?", "¿sin dinero real?"),
      )
    )
      return;
    const pin = String(new FormData(form).get("pin") ?? "");
    form.reset();
    lock(true);
    report("");

    const epoch = revision.current;
    if (!c) {
      preview(undefined);
      capture(undefined);
      scanned.current = scanKey;
    }
    try {
      const getKey = await session.access(scope, () => vault.unlock(pin));
      const active = () => {
        if (!form.isConnected || epoch !== revision.current)
          throw Error("Closed");
        return getKey();
      };
      const source = browserFetcher();
      const f: Fetcher = async (path) => {
        active();
        return source(path);
      };
      async function scan() {
        const crypto = await sdkCrypto(active());
        try {
          if (!c && deliveries?.[0]) {
            try {
              const amount = await verifiedDelivery(deliveries[0], f, crypto);
              active();
              if (amount > 0n) preview(amount);
            } catch {
              active();
            }
          }
          return (
            await scanBalance({
              fetcher: f,
              crypto,
              address,
              lookback: 2000,
              deliveries,
            })
          ).balance;
        } finally {
          crypto.done();
        }
      }
      if (!c) {
        const b = await scan();
        active();
        preview(undefined);
        capture({ privateMicro: b.privateMicro });
        report("");
        return;
      }
      const height = Number(await (await f("/block/height/latest")).json());
      if (!Number.isSafeInteger(height) || height < 1) throw Error();
      let args: string[];
      if (fn === "create_booking") {
        if (height >= c.cancel) throw Error();
        args = [
          c.id,
          `{ amount: ${c.amount}u128, deadline_cancel: ${c.cancel}u32, deadline_confirm: ${c.confirm}u32, contest_window: ${c.window}u32, penalty_bps: 0u16, split_commitment: ${c.commit}, arbiter_commitment: ${c.arbiter} }`,
          c.op!,
        ];
      } else {
        const booking = await readBooking(f, c.id);
        if (
          !booking ||
          booking.amount !== BigInt(c.amount) ||
          booking.status !== c.status ||
          booking.deadline_cancel !== c.cancel ||
          booking.deadline_confirm !== c.confirm ||
          booking.penalty_bps !== 0
        )
          throw Error();
        if (fn === "fund_booking") {
          const b = await scan();
          const ready = fundReadiness({
            booking,
            height: b.height,
            tokens: b.tokens,
            privateTotal: b.privateMicro,
            credits: b.creditsMicro,
            config: { enabled: true, fee: c.fee },
          });
          if (!ready.ok) {
            report(ready.reason);
            return;
          }
          args = fundInputs(
            c.id,
            booking.amount,
            ready.record.plaintext,
            await sdkMerkleProof(address),
            c.salt!,
          );
        } else if (fn === "operator_confirm") args = [c.id, c.op!];
        else {
          if (fn === "cancel_booking" && height >= c.cancel) fn = "cancel_late";
          const ctx = {
            booking,
            height,
            split: ["confirm_and_release", "cancel_late"].includes(fn)
              ? (await api("splitinputs", { expectedUser: uid, id })).split
              : undefined,
            resolution:
              fn === "claim_refund" ? await readResolution(f, c.id) : undefined,
          };
          if (
            fn === "claim_refund" &&
            ctx.resolution?.refund_bps !== c.decision?.bps
          )
            throw Error();
          const reason = why(fn as Action, ctx);
          if (reason) {
            report(reason);
            return;
          }
          args = inputs(fn as Action, c.id, ctx, c.salt!);
        }
      }
      active();
      const needed = await checkFee(c.fee, address, ESCROW_PROGRAM, fn);
      if (needed) {
        report(
          t(
            "Saldo de ALEO insuficiente. Taxa estimada",
            "Insufficient ALEO. Estimated fee",
            "ALEO insuficiente. Tarifa estimada",
          ) +
            " · " +
            micro(needed) +
            " ALEO",
        );
        return;
      }
      active();
      report(
        t("Assinando no aparelho…", "Signing locally…", "Firmando localmente…"),
      );
      const http: Http = async (path, init) => {
        active();
        const body = await api(path.endsWith("pubkey") ? "pubkey" : "submit", {
          ...JSON.parse(init?.body || "{}"),
          id,
          fn,
          expectedUser: uid,
        });
        return { status: 200, json: async () => body };
      };
      await proveAndSend({
        http,
        build: (publicKey) =>
          buildEncrypted({
            privateKey: active(),
            inputs: args,
            publicKey,
            fee: c.fee,
            program: ESCROW_PROGRAM,
            fn,
          }),
      });
      report(
        t(
          "Enviada. Confirme o estado na rede antes de repetir.",
          "Sent. Check network status before retrying.",
          "Enviada. Verifica la red antes de repetir.",
        ),
      );
      await refresh();
    } catch {
      if (!c) {
        report("incomplete");
        return;
      }
      report(
        t(
          "Operação não confirmada. Confira o PIN, a rede e o estado antes de repetir.",
          "Unconfirmed. Check PIN, network and status before retrying.",
          "Sin confirmar. Revisa PIN, red y estado antes de repetir.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  const canRead =
    status.kind === "ready" && status.address === address && unlocked;
  const controls298 = (
    <>
      {" "}
      <WalletAccess scope={scope} />
      {actions.map((a) => (
        <button disabled={busy} value={a} key={a}>
          {names[a]}
        </button>
      ))}
    </>
  );
  return (
    <div>
      {!c && hide && (
        <form ref={formRef} className="balance18" onSubmit={submit}>
          <Equivalent
            canRead={canRead}
            incomplete={!!msg && !busy}
            rate={rate}
            partial={unlocked ? partial : undefined}
            loading={busy}
            snapshot={unlocked ? snapshot : undefined}
            hidden={!!hidden}
            hide={hide}
          />
        </form>
      )}
      {c && state === "draft" && c.salt && (
        <p>
          {t(
            "Aguarde o guia publicar. Depois volte aqui e assine o pagamento.",
            "Wait for the guide to publish, then return here to sign payment.",
            "Espera la publicación del guía y vuelve aquí para firmar el pago.",
          )}
        </p>
      )}
      {c && state === "paying" && (
        <p role="status">
          {t(
            "Pagamento em verificação. Consulte o contrato antes de qualquer nova tentativa.",
            "Checking payment. Check the contract before retrying.",
            "Pago en revisión. Verifica el contrato antes de repetir.",
          )}
        </p>
      )}
      {c && state === "paid" && c.op && !checked && (
        <p>
          {t(
            "Valide o voucher antes de confirmar a realização.",
            "Check in before confirming the tour.",
            "Valida el pase antes de confirmar.",
          )}
        </p>
      )}
      {c && (
        <>
          <button className="light" disabled={busy} onClick={sync}>
            {t("Consultar contrato", "Check contract", "Consultar contrato")}
          </button>
          {!!c.at && (
            <small>
              {t(
                "Última leitura do contrato",
                "Last contract read",
                "Última lectura del contrato",
              )}{" "}
              · {new Date(c.at).toLocaleString()}
            </small>
          )}
          {c.broadcasts.some((b) => actions.includes(b.fn)) && (
            <p role="status" className="result23">
              {t(
                "Já houve envio para esta ação. Confira o contrato e o registro da rede antes de repetir.",
                "Previously submitted. Check the contract and network record before retrying.",
                "Ya se envió. Verifica el contrato y el registro antes de repetir.",
              )}
            </p>
          )}
          {c.decision && (
            <p>
              {t("Reembolso", "Refund", "Reembolso")} ·{" "}
              {micro(Math.floor((c.amount * c.decision.bps) / 10000))} USDCx ·{" "}
              {c.decision.traveler
                ? t("Confirmado", "Confirmed", "Confirmado")
                : t("Pendente", "Pending", "Pendiente")}
            </p>
          )}
          <details>
            <summary>
              {t("Registro na rede", "Network record", "Registro de red")}
            </summary>
            <small>
              {ESCROW_PROGRAM} · {c.id}
            </small>
            <p>Yutu · Aleo · {micro(c.amount)} USDCx</p>
            {c.status >= 2 && (
              <button
                className="light"
                onClick={(e) => {
                  const el = e.currentTarget.closest("details")!;
                  el.classList.add("printing");
                  window.print();
                  el.classList.remove("printing");
                }}
              >
                {t("Imprimir registro", "Print record", "Imprimir registro")}
              </button>
            )}
            {c.history.map((h) => (
              <p key={h.status}>
                {
                  [
                    "",
                    "CREATED",
                    "FUNDED",
                    "RELEASED",
                    "REFUNDED",
                    "DISPUTED",
                    "OPERATOR_CONFIRMED",
                    "CANCELLED_LATE",
                    "RESOLVED",
                    "SETTLED",
                  ][h.status]
                }{" "}
                · {new Date(h.at).toLocaleString()}
              </p>
            ))}
            {c.broadcasts.map((b) => (
              <p key={b.tx}>
                {names[b.fn] || b.fn} · {new Date(b.at).toLocaleString()} ·{" "}
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://testnet.explorer.provable.com/transaction/" + b.tx
                  }
                >
                  {b.tx.slice(0, 14)}…
                </a>
              </p>
            ))}
          </details>
        </>
      )}
      {c &&
        actions.length > 0 &&
        status.kind === "ready" &&
        status.address === address && (
          <form onSubmit={submit}>{controls298}</form>
        )}
      {c && msg && <p role="status">{msg}</p>}
    </div>
  );
}
