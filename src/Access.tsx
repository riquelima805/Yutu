import { ShieldCheck, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t, date } from "./language";
type Ticket = {
  id: string;
  kind: string;
  status: string;
  at: number;
  updated: number;
  assigned?: boolean;
  mine?: boolean;
  history: { kind: string; at: number; body?: string | null }[];
  answer?: string | null;
};
export type AccessData = {
  requests: Row[];
  requestPage: number;
  requestTotal: number;
  activeKinds: string[];
  team?: { uid: string; name: string; at: number }[];
  queuePage: number;
  queueTotal: number;
  privacyQueue?: Row[];
};
type Act = (
  action: string,
  p: Record<string, unknown>,
  form?: HTMLFormElement,
) => Promise<unknown>;
const kinds: Record<string, string> = {
  access: t("Acesso aos dados", "Data access", "Acceso a datos"),
  correct: t("Correção de dados", "Data correction", "Corrección de datos"),
  erase: t("Exclusão de dados", "Data deletion", "Eliminación de datos"),
};
export const messages: Record<string, string> = {
  privacy_assigned: t(
    "Protocolo atribuído a você",
    "Ticket assigned to you",
    "Solicitud asignada a ti",
  ),
  privacy_transferred: t(
    "Responsável alterado",
    "Reviewer changed",
    "Responsable actualizado",
  ),
  grantstaff: t(
    "Acesso ao suporte concedido",
    "Support access granted",
    "Acceso al soporte concedido",
  ),
  revokestaff: t(
    "Acesso ao suporte revogado",
    "Support access revoked",
    "Acceso al soporte revocado",
  ),
  privacy_question: t(
    "Aguardando esclarecimento",
    "Awaiting clarification",
    "Esperando aclaración",
  ),
  privacy_clarified: t(
    "Esclarecimento enviado",
    "Clarification sent",
    "Aclaración enviada",
  ),
  privacy_open: t("Pedido recebido", "Request received", "Solicitud recibida"),
  privacy_review: t("Em análise", "Under review", "En revisión"),
  privacy_replied: t(
    "Resposta disponível",
    "Reply available",
    "Respuesta disponible",
  ),
  privacy_withdrawn: t(
    "Pedido cancelado",
    "Request cancelled",
    "Solicitud cancelada",
  ),
};
function Tickets({
  items,
  act,
  admin = false,
}: {
  items: Ticket[];
  act: Act;
  admin?: boolean;
}) {
  return (
    <div aria-live="polite">
      {items.map(({ id, kind, status, at, history, assigned, mine }) => {
        const recent = history
          .filter((e) => !["review", "transferred"].includes(e.kind))
          .at(-1);
        const waiting = recent?.kind === "question";
        const compose = admin ? mine && !waiting : waiting;
        return (
          <div key={id} className="ticket26">
            <strong>{kinds[kind]}</strong>
            <small>
              #{id.slice(-8)} · {date(at)}
            </small>
            <b>{messages["privacy_" + (waiting ? "question" : status)]}</b>
            {admin && assigned && (
              <small>
                {mine
                  ? t(
                      "Sob sua responsabilidade",
                      "Assigned to you",
                      "Asignado a ti",
                    )
                  : t(
                      "Com outro administrador",
                      "Assigned to another admin",
                      "Con otro administrador",
                    )}
              </small>
            )}
            {recent?.body && <p>{recent.body}</p>}
            {history.length > 0 && (
              <details className="history27">
                <summary>
                  {t("Histórico", "History", "Historial")} · {history.length}
                </summary>
                <ol>
                  {history.map((e, i) => (
                    <li key={i}>
                      <strong>{messages["privacy_" + e.kind]}</strong>
                      <small>{date(e.at)}</small>
                      {e.body && <p>{e.body}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {admin && !assigned && (
              <button
                onClick={() => act("privacyreview", { id, status: "review" })}
              >
                {t("Iniciar análise", "Start review", "Iniciar revisión")}
              </button>
            )}
            {!admin && status === "open" && (
              <button
                className="light"
                onClick={() => {
                  if (
                    confirm(
                      t(
                        "Cancelar este pedido?",
                        "Cancel request?",
                        "¿Cancelar solicitud?",
                      ),
                    )
                  )
                    void act("withdrawprivacy", { id });
                }}
              >
                {t("Cancelar pedido", "Cancel request", "Cancelar solicitud")}
              </button>
            )}
            {compose && (
              <form
                key={history.length}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget,
                    data = new FormData(f);
                  void act(
                    admin ? "privacyreview" : "clarifyprivacy",
                    {
                      id,
                      status: data.get("status"),
                      answer: data.get("answer"),
                      version: history.length,
                    },
                    f,
                  );
                }}
              >
                {admin && (
                  <label>
                    {t("Próxima ação", "Next action", "Próxima acción")}
                    <select name="status">
                      <option value="question">
                        {t(
                          "Pedir esclarecimento",
                          "Ask for clarification",
                          "Pedir aclaración",
                        )}
                      </option>
                      <option value="replied">
                        {t(
                          "Responder e encerrar",
                          "Reply and close",
                          "Responder y cerrar",
                        )}
                      </option>
                    </select>
                  </label>
                )}
                <label>
                  {t(
                    "Mensagem · 10 a 240 caracteres",
                    "Message · 10 to 240 characters",
                    "Mensaje · 10 a 240 caracteres",
                  )}
                  <textarea
                    name="answer"
                    required
                    minLength={10}
                    maxLength={240}
                    aria-describedby={"hint" + id}
                  />
                </label>
                <small id={"hint" + id}>
                  {t(
                    "Não envie senhas, documentos ou dados pessoais.",
                    "Do not send passwords, documents or personal data.",
                    "No envíes contraseñas, documentos ni datos personales.",
                  )}
                </small>
                <button>
                  {t("Enviar mensagem", "Send message", "Enviar mensaje")}
                </button>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
type Row = Omit<Ticket, "history"> & { waiting?: number };
type Open = (id: string) => void;
function Rows({
  items,
  admin = false,
  open,
  act,
}: {
  items: Row[];
  admin?: boolean;
  open: Open;
  act: Act;
}) {
  return (
    <div aria-live="polite">
      {items.map((r) => (
        <div className="ticket26" key={r.id}>
          <strong>{kinds[r.kind]}</strong>
          <small>
            #{r.id.slice(-8)} · {date(r.updated)}
          </small>
          <b>{messages["privacy_" + (r.waiting ? "question" : r.status)]}</b>
          {admin && !r.assigned ? (
            <button
              onClick={() =>
                act("privacyreview", { id: r.id, status: "review" })
              }
            >
              {t("Iniciar análise", "Start review", "Iniciar revisión")}
            </button>
          ) : admin && !r.mine ? (
            <small>
              {t(
                "Com outro administrador",
                "Assigned to another admin",
                "Con otro administrador",
              )}
            </small>
          ) : (
            <button className="light" onClick={() => open(r.id)}>
              {t("Abrir protocolo", "Open ticket", "Abrir solicitud")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
type Paging = { page: number; total: number; change: (n: number) => void };
function Pages({ page, total, change }: Paging) {
  return total > 5 ? (
    <div className="pages27">
      <button
        className="light"
        disabled={!page}
        onClick={() => change(page - 1)}
      >
        {t("Anterior", "Previous", "Anterior")}
      </button>
      <span role="status">
        {page + 1}/{Math.ceil(total / 5)}
      </span>
      <button
        className="light"
        disabled={(page + 1) * 5 >= total}
        onClick={() => change(page + 1)}
      >
        {t("Próxima", "Next", "Siguiente")}
      </button>
    </div>
  ) : null;
}
type Candidate = { id: string; name: string };
export type Detail = Ticket & { candidates: Candidate[] };
export function Protocol({
  load,
  act,
  close,
}: {
  load: (
    version?: number,
  ) => Promise<Detail | { unchanged: true; candidates: Candidate[] }>;
  act: Act;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [row, set] = useState<Detail>(),
    [failed, fail] = useState(false),
    [busy, lock] = useState(false),
    [warning, warn] = useState(false);
  useEffect(() => {
    const box = ref.current!;
    box.showModal();
    return () => box.close();
  }, []);
  useEffect(() => {
    if (busy || failed) return;
    let live = true,
      timer: number;
    async function read(version?: number) {
      try {
        const result = await load(version);
        if (!live) return;
        if ("unchanged" in result)
          set((prev) => prev && { ...prev, candidates: result.candidates });
        else {
          set(result);
          version = result.history.length;
        }
        timer = window.setTimeout(() => read(version), 4000);
      } catch {
        if (live) {
          set(undefined);
          fail(true);
        }
      }
    }
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [busy, failed]);
  async function submit(
    a: string,
    p: Record<string, unknown>,
    form?: HTMLFormElement,
  ) {
    if (busy) return;
    lock(true);
    try {
      const result = await act(a, p, form);
      if (result) close();
      else warn(true);
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="protocol28 access26"
      aria-labelledby="heading28"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="bar28">
        <strong id="heading28">{t("Protocolo", "Ticket", "Solicitud")}</strong>
        <button className="light" disabled={busy} onClick={close}>
          {t("Fechar", "Close", "Cerrar")}
        </button>
      </div>
      {failed ? (
        <p role="alert">
          {t(
            "Protocolo indisponível. Confira a conta, a conexão e o acesso.",
            "Ticket unavailable. Check your account, connection and access.",
            "Solicitud no disponible. Revisa cuenta, conexión y permisos.",
          )}
        </p>
      ) : !row ? (
        <p role="status">{t("Carregando…", "Loading…", "Cargando…")}</p>
      ) : (
        <fieldset disabled={busy}>
          {warning && (
            <p role="alert">
              {t(
                "Envio não confirmado. Confira o histórico antes de repetir.",
                "Unconfirmed. Check history before retrying.",
                "Envío sin confirmar. Revisa el historial antes de repetir.",
              )}
            </p>
          )}
          <Tickets items={[row]} admin={row.mine} act={submit} />
          {row.mine && (
            <details className="handoff28">
              <summary>
                {t(
                  "Transferir atendimento",
                  "Transfer ticket",
                  "Transferir atención",
                )}
              </summary>
              {!row.candidates.length ? (
                <p>
                  {t(
                    "Nenhum outro administrador disponível.",
                    "No other admin available.",
                    "No hay otro administrador disponible.",
                  )}
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const recipient = new FormData(e.currentTarget).get(
                      "recipient",
                    );
                    const chosen = row.candidates.find(
                      (c) => c.id === recipient,
                    );
                    if (
                      chosen &&
                      confirm(
                        t(
                          "Você perderá acesso à conversa. Transferir para ",
                          "You will lose access to this conversation. Transfer to ",
                          "Perderás acceso a esta conversación. ¿Transferir a ",
                        ) +
                          chosen.name +
                          " · #" +
                          chosen.id.slice(-8) +
                          "?",
                      )
                    )
                      void submit("transferprivacy", {
                        id: row.id,
                        recipient,
                        version: row.history.length,
                      });
                  }}
                >
                  <label>
                    {t("Novo responsável", "New reviewer", "Nuevo responsable")}
                    <select required name="recipient" defaultValue="">
                      <option value="" disabled>
                        {t("Selecione", "Select", "Selecciona")}
                      </option>
                      {row.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · #{c.id.slice(-8)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button>
                    {t(
                      "Confirmar transferência",
                      "Confirm transfer",
                      "Confirmar transferencia",
                    )}
                  </button>
                </form>
              )}
            </details>
          )}
          <small>
            {t(
              "Rascunhos são descartados ao fechar ou perder a conexão.",
              "Drafts are discarded on close or disconnection.",
              "Los borradores se descartan al cerrar o perder conexión.",
            )}
          </small>
        </fieldset>
      )}
    </dialog>
  );
}
export function Privacy({
  items,
  act,
  preview = false,
  open: show,
  activeKinds,
  ...pages
}: Paging & {
  items: Row[];
  act: Act;
  preview?: boolean;
  open: Open;
  activeKinds: string[];
}) {
  const [open, set] = useState(preview);
  const available = Object.keys(kinds).filter((k) => !activeKinds.includes(k));
  return (
    <section className="support25 access26">
      <button
        className="open25"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <ShieldCheck size={22} />
        {t("Minha privacidade", "My privacy", "Mi privacidad")}
        <ChevronDown size={19} />
      </button>
      {open && (
        <>
          <p>
            {t(
              "Um administrador analisa o pedido e responde aqui. O envio e a resposta não alteram nem apagam seus dados.",
              "An administrator replies here. Requests and replies do not change or delete your data.",
              "Un administrador responde aquí. La solicitud y la respuesta no cambian ni borran tus datos.",
            )}
          </p>
          <Pages {...pages} />
          <Rows items={items} act={act} open={show} />
          {available.length > 0 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                const data = new FormData(f);
                f.reset();
                void act("privacyrequest", {
                  kind: data.get("kind"),
                  password: data.get("password"),
                });
              }}
            >
              <label>
                {t("Novo pedido", "New request", "Nueva solicitud")}
                <select name="kind">
                  {available.map((k) => (
                    <option key={k} value={k}>
                      {kinds[k]}
                    </option>
                  ))}
                </select>
              </label>
              {!preview && (
                <label>
                  {t(
                    "Confirme sua senha",
                    "Confirm your password",
                    "Confirma tu contraseña",
                  )}
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                    maxLength={128}
                  />
                </label>
              )}
              <button>
                {preview
                  ? "Simular pedido"
                  : t("Enviar pedido", "Send request", "Enviar solicitud")}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
export function Review({
  items,
  act,
  page,
  total,
  change,
  open,
}: Paging & { items: Row[]; act: Act; open: Open }) {
  return (
    <section className="access26">
      <h3>
        {t("Pedidos em aberto", "Open requests", "Solicitudes abiertas")} ·{" "}
        {total}
      </h3>{" "}
      <p>
        {t(
          "Responda pelo protocolo. Somente outro administrador pode revisar seu próprio pedido. Nenhuma alteração é executada aqui.",
          "Reply by ticket. Another admin must review your own request. No data is changed here.",
          "Responde por protocolo. Otro administrador debe revisar tu solicitud. Aquí no se cambian datos.",
        )}
      </p>
      <Pages page={page} total={total} change={change} />
      <Rows admin open={open} items={items} act={act} />
    </section>
  );
}
export function Team({
  team,
  act,
}: {
  team: NonNullable<AccessData["team"]>;
  act: Act;
}) {
  return (
    <section className="access26">
      <h3>
        {t("Atendentes", "Support staff", "Agentes")} · {team.length}
      </h3>{" "}
      <p>
        {t(
          "Atendentes só consultam operações pelo final do pedido.",
          "Lookup by request ending only. Confirm full account ID and verified email.",
          "Solo consulta por final del pedido. Confirma el ID completo de cuenta y el correo verificado.",
        )}
      </p>
      {team.map((m) => (
        <div className="ticket26" key={m.uid}>
          <strong>{m.name}</strong>
          <small>
            #{m.uid.slice(-8)} · {date(m.at)}
          </small>
          <button
            className="light"
            onClick={() => {
              if (
                confirm(
                  t(
                    "Revogar acesso de ",
                    "Revoke access for ",
                    "Revocar acceso de ",
                  ) +
                    m.name +
                    "?",
                )
              )
                void act("revokestaff", { id: m.uid });
            }}
          >
            {t("Revogar acesso", "Revoke access", "Revocar acceso")}
          </button>
        </div>
      ))}
      <details className="invite13">
        <summary>
          {t("Adicionar atendente", "Add support agent", "Agregar agente")}
        </summary>
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget,
              p = Object.fromEntries(new FormData(f));
            if (
              confirm(
                t(
                  "Conceder atendimento a ",
                  "Grant support access to ",
                  "Dar acceso a ",
                ) +
                  p.email +
                  "?",
              )
            )
              void act("grantstaff", p, f);
          }}
        >
          <label>
            {t("ID da conta", "Account ID", "ID de cuenta")}
            <input required name="id" pattern="[a-f0-9]{36}" />
          </label>
          <label>
            E-mail
            <input required name="email" type="email" />
          </label>
          <button>
            {t("Conceder acesso", "Grant access", "Conceder acceso")}
          </button>
        </form>
      </details>
    </section>
  );
}
