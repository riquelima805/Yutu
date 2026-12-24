import { FileUser } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import {
  Search,
  Headphones,
  ChevronDown,
  Download,
  CheckCircle2,
  AlertCircle,
  Clock3,
} from "lucide-react";
import { t, date, money, lang } from "./language";
import { format } from "./Receipts";
export type Query = {
  kind: string;
  state: string;
  suffix: string;
  page: number;
};
type EventRow = {
  origin: string;
  operation: string;
  result: string;
  at: number;
  finished: number | null;
};
export type Case = {
  suffix: string;
  at: number;
  asset: string;
  channel: string;
  amount: number;
  state: string;
  issue: number;
  kind: string;
  late: boolean;
  older: boolean;
  history: EventRow[];
};
export type Results = {
  ambiguous?: boolean;
  items: Case[];
  page: number;
  more: boolean;
};
const names: Record<string, string> = {
  deposit: t("Depósito", "Deposit", "Depósito"),
  awaitingPayment: t(
    "Aguardando confirmação",
    "Awaiting confirmation",
    "Esperando confirmación",
  ),
  delivery: t(
    "Entrega na carteira",
    "Wallet delivery",
    "Entrega en la billetera",
  ),
  delivered: t(
    "Entregue na carteira",
    "Delivered to wallet",
    "Entregado en la billetera",
  ),
  closedDeposit: t(
    "Encerrado sem crédito",
    "Closed without credit",
    "Cerrado sin crédito",
  ),
  processingDeposit: t(
    "Preparando o depósito",
    "Preparing deposit",
    "Preparando depósito",
  ),
  withdraw: t("Retirada", "Withdrawal", "Retiro"),
  pay: t("Pagamento", "Payment", "Pago"),
  release: t("Repasse", "Settlement", "Reparto"),
  refund: t("Reembolso", "Refund", "Reembolso"),
  transfer: t("Transferência", "Transfer", "Transferencia"),
  issue: t("Sem confirmação", "Unconfirmed", "Sin confirmar"),
  pending: t("Pendente", "Pending", "Pendiente"),
  done: t("Concluído", "Completed", "Completado"),
  failed: t("Falhou", "Failed", "Falló"),
  initial: t("Inicial", "Initial", "Inicial"),
  automatic: t("Automática", "Automatic", "Automática"),
  manual: t("Manual", "Manual", "Manual"),
  server: t("Servidor", "Server", "Servidor"),
  send: t("Solicitação", "Submission", "Solicitud"),
  lookup: t("Consulta", "Lookup", "Consulta"),
  settle: t("Resultado final", "Final result", "Resultado final"),
  unknown: t(
    "Sem resposta registrada",
    "No response recorded",
    "Sin respuesta registrada",
  ),
  missing: t("Não encontrado", "Not found", "No encontrado"),
  efi: "Efí · Sandbox",
  ledger: t("Extrato de teste", "Test ledger", "Movimientos de prueba"),
  internal: t("Demonstração", "Demo", "Demostración"),
};
const blank = { kind: "", state: "", suffix: "", page: 0 };
export function Support({
  search,
  restricted = false,
  expanded = false,
}: {
  search: (q: Query) => Promise<Results>;
  restricted?: boolean;
  expanded?: boolean;
}) {
  const [open, toggle] = useState(expanded),
    [q, set] = useState(blank),
    [data, update] = useState<Results>(),
    [busy, lock] = useState(false),
    [error, report] = useState<number>(0);
  const seq = useRef(0);
  function clear() {
    seq.current++;
    update(undefined);
    report(0);
    lock(false);
  }
  function change(fields: Partial<Query>) {
    clear();
    set({ ...q, ...fields, page: 0 });
  }
  async function run(page: number) {
    const n = ++seq.current;
    lock(true);
    report(0);
    try {
      const response = await search({ ...q, page });
      if (seq.current === n) update(response);
    } catch (e) {
      if (seq.current === n) {
        report(e === 429 ? 429 : 1);
        update(undefined);
      }
    } finally {
      if (seq.current === n) lock(false);
    }
  }
  return (
    <section className="support25">
      {!expanded && (
        <button
          className="open25"
          aria-expanded={open}
          onClick={() => {
            clear();
            set(blank);
            toggle(!open);
          }}
        >
          <Headphones size={21} />
          {t(
            "Suporte a operações",
            "Operation support",
            "Soporte de operaciones",
          )}
          <ChevronDown size={19} />
        </button>
      )}
      {open && (
        <>
          <div className="read13">
            <Headphones size={21} />
            {t("Somente consulta", "Read only", "Solo consulta")}
          </div>
          <p>
            {restricted
              ? t(
                  "Digite os oito últimos caracteres do pedido para consultar uma operação.",
                  "Read only. Use the last eight characters of the request.",
                  "Usa los ocho últimos caracteres del pedido.",
                )
              : t(
                  "Busque uma operação ou consulte o histórico.",
                  "Find an operation or view history.",
                  "Busca una operación o revisa el historial.",
                )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(0);
            }}
          >
            <label>
              {t("Final do pedido", "Order number ending", "Final del pedido")}
              <input
                name="suffix"
                autoComplete="off"
                value={q.suffix}
                pattern="(?:[a-fA-F0-9]|-){8}"
                maxLength={9}
                required={restricted}
                placeholder={
                  restricted
                    ? t("8 caracteres", "8 characters", "8 caracteres")
                    : t("Opcional", "Optional", "Opcional")
                }
                onChange={(e) =>
                  change({
                    suffix: e.target.value.trim().replace(/^#/, "").slice(0, 8),
                  })
                }
              />
            </label>
            <details className="searchFilters13">
              <summary>
                {t("Filtros", "Filters", "Filtros")}
                {(q.kind || q.state) &&
                  " · " +
                    [q.kind, q.state]
                      .filter(Boolean)
                      .map((x) => names[x])
                      .join(" · ")}
              </summary>
              <div className="filters25">
                <label>
                  {t("Tipo", "Type", "Tipo")}
                  <select
                    value={q.kind}
                    onChange={(e) => change({ kind: e.target.value })}
                  >
                    <option value="">{t("Todos", "All", "Todos")}</option>
                    {[
                      "deposit",
                      "withdraw",
                      "pay",
                      "release",
                      "refund",
                      "transfer",
                    ].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Situação", "Status", "Estado")}
                  <select
                    value={q.state}
                    onChange={(e) => change({ state: e.target.value })}
                  >
                    <option value="">{t("Todas", "All", "Todas")}</option>
                    {["pending", "issue", "done", "failed"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
            <button disabled={busy} className="find25">
              <Search size={17} />
              {busy
                ? t("Buscando…", "Searching…", "Buscando…")
                : t("Consultar", "Search history", "Consultar historial")}
            </button>
          </form>
          {data?.ambiguous && (
            <p role="alert">
              {t(
                "Mais de uma operação tem esse final, mesmo com filtros. Confira horário e valor. Se houver dúvida, interrompa a consulta.",
                "Multiple operations share this ending, even across filters. Check time and amount. Stop if unsure.",
                "Varias operaciones comparten este final. Revisa hora e importe. Si dudas, detén la consulta.",
              )}
            </p>
          )}
          {error !== 0 && (
            <p role="alert">
              {error === 429
                ? t(
                    "Limite de consultas atingido. Aguarde um minuto.",
                    "Search limit reached. Wait a minute.",
                    "Límite de consultas. Espera un minuto.",
                  )
                : t(
                    "Consulta indisponível. Confira o acesso e a conexão.",
                    "Check access and connection.",
                    "Comprueba el acceso y la conexión.",
                  )}
            </p>
          )}
          <div role="status">
            {data &&
              (data.items.length
                ? t(
                    "Resultados nesta página",
                    "Results on this page",
                    "Resultados en esta página",
                  ) +
                  " · " +
                  data.items.length
                : t(
                    "Nenhuma operação encontrada.",
                    "No matching operations.",
                    "Sin resultados.",
                  ))}
          </div>
          {data?.items.map((row, i) => (
            <CaseRow key={[seq.current, i, row.suffix].join("-")} row={row} />
          ))}
          {data && (data.page > 0 || data.more) && (
            <div className="filters25">
              <button
                disabled={busy || !data.page}
                onClick={() => run(data.page - 1)}
              >
                {t("Anterior", "Previous", "Anterior")}
              </button>
              <button
                disabled={busy || !data.more}
                onClick={() => run(data.page + 1)}
              >
                {t("Próxima", "Next", "Siguiente")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
function CaseRow({ row: r }: { row: Case }) {
  const state = r.issue && r.state === "pending" ? "issue" : r.state;
  const Icon =
    state === "done"
      ? CheckCircle2
      : state === "pending"
        ? Clock3
        : AlertCircle;
  return (
    <details className="case25">
      <summary>
        <span>
          {names[r.kind]}
          <b>{r.asset === "BRL" ? money(r.amount) : format(r.amount)}</b>
        </span>
        <small>
          {date(r.at)} · #{r.suffix}
        </small>
        <span>
          <em className={state}>
            <Icon size={14} />
            {names[state]}
          </em>
          <ChevronDown size={18} />
        </span>
      </summary>
      <p>{names[r.channel]}</p>
      {r.late && (
        <p className="late25">
          {t(
            "Crédito registrado depois do prazo do QR.",
            "Credit recorded after the QR deadline.",
            "Crédito registrado después del plazo del QR.",
          )}
        </p>
      )}
      {r.kind === "deposit" && !["ledger", "efi"].includes(r.channel) ? null : r
          .history.length === 0 ? (
        <p>
          {t(
            "Sem tentativas detalhadas registradas.",
            "No attempt details recorded.",
            "Sin intentos detallados.",
          )}
        </p>
      ) : (
        <ol>
          {r.history.map((h, i) => (
            <li key={i}>
              <b>
                {names[h.operation]} · {names[h.result]}
              </b>
              <small>
                {names[h.origin]} ·{" "}
                {new Date(h.at).toLocaleString(lang === "pt" ? "pt-BR" : lang, {
                  dateStyle: "short",
                  timeStyle: "medium",
                  timeZone: "America/Sao_Paulo",
                })}{" "}
                BRT
              </small>
            </li>
          ))}
        </ol>
      )}
      {r.older && (
        <small>
          {t(
            "Mostrando os 20 eventos mais recentes.",
            "Showing the latest 20 events.",
            "Se muestran los últimos 20 eventos.",
          )}
        </small>
      )}
    </details>
  );
}
export function PersonalCopy({ request }: { request: () => Promise<unknown> }) {
  const [msg, set] = useState(""),
    [busy, lock] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function download() {
    lock(true);
    set("");
    try {
      const data = await request();
      if (!active.current) return;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "Yutu-meus-dados.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      set(
        t(
          "Download solicitado.",
          "Download requested.",
          "Descarga solicitada.",
        ),
      );
    } catch {
      set(
        t(
          "Confira a conta e a conexão.",
          "Check your account and connection.",
          "Comprueba tu cuenta y la conexión.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  return (
    <details className="new copy25">
      <summary>
        <FileUser size={19} /> {t("Meus dados", "My data", "Mis datos")}
      </summary>
      <p>
        {t(
          "O resumo JSON inclui cadastro, favoritos, compras em reais, extrato, envios e pedidos de privacidade. Guarde o arquivo em local privado.",
          "This JSON summary includes your profile, favorites, BRL purchases, ledger, transfers and privacy requests. Keep it private.",
          "El resumen JSON incluye perfil, favoritos, compras en reales, movimientos, transferencias y solicitudes de privacidad. Guarda el archivo en privado.",
        )}
      </p>
      <button disabled={busy} onClick={download}>
        <Download size={16} />{" "}
        {t("Baixar resumo", "Download summary", "Descargar resumen")}
      </button>
      <div role="status">{msg}</div>
    </details>
  );
}
