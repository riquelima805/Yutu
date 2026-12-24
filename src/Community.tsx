import { useState, useRef } from "react";
import { Bell, Star, Store, X, ChevronDown } from "lucide-react";
import { t, date, money, lang } from "./language";
type Action = (a: string, p: Record<string, unknown>) => Promise<unknown>;
export type Social = {
  notices: {
    id: number;
    seen: number;
    linked?: number;
    title: string;
    at: number;
    kind: string;
  }[];
  earnings?: {
    month: number;
    total: number;
    guide: number;
    hotel: number;
    bookings: number;
  };
  profile?: { city: string; bio: string };
};
export function Inbox({
  onWallet,
  onProtocol,
  rows,
  labels,
  act,
  busy,
}: {
  onWallet: () => void;
  onProtocol: (notice: number) => void;
  rows: Social["notices"];
  labels: Record<string, string>;
  act: Action;
  busy: boolean;
}) {
  const bell = useRef<HTMLButtonElement>(null);
  const [open, toggle] = useState(false);
  const unread = rows.filter((n) => !n.seen).length;
  const name = t("Notificações", "Notifications", "Notificaciones");
  return (
    <div
      className="inbox20"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          toggle(false);
          bell.current?.focus();
        }
      }}
    >
      <button
        ref={bell}
        aria-controls={open ? "updates24" : undefined}
        className="bell20"
        aria-expanded={open}
        aria-label={name + " · " + unread}
        onClick={() => toggle(!open)}
      >
        {open ? <X size={19} /> : <Bell size={19} />}
        {unread > 0 && <i />}
      </button>
      {open && (
        <section id="updates24" aria-label={name} className="news20">
          <h2>{name}</h2>
          {unread > 0 && (
            <button
              disabled={busy}
              className="light"
              onClick={() => act("read", { last: rows[0].id })}
            >
              {t(
                "Marcar todas como lidas",
                "Mark all as read",
                "Marcar todas como leídas",
              )}
            </button>
          )}
          {!rows.length && (
            <p>
              {t(
                "Ainda não há novidades.",
                "No updates yet.",
                "Aún no hay novedades.",
              )}
            </p>
          )}
          {rows.map((n) => (
            <div className="note20" key={n.id}>
              <strong>
                {!n.seen && (
                  <>
                    <span aria-hidden="true">● </span>
                    <span className="sr24">
                      {t("Não lida", "Unread", "Sin leer")} ·{" "}
                    </span>
                  </>
                )}
                {labels[n.kind] || n.kind}
              </strong>
              <div>{n.title}</div>
              <small>{date(n.at)}</small>
              {!!n.linked && (
                <button
                  className="walletlink24"
                  disabled={busy}
                  onClick={() => {
                    toggle(false);
                    onProtocol(n.id);
                  }}
                >
                  {t("Abrir protocolo", "Open ticket", "Abrir solicitud")} →
                </button>
              )}
              {/^(deposit|withdraw)_/.test(n.kind) && (
                <button
                  className="walletlink24"
                  disabled={busy}
                  onClick={() => {
                    toggle(false);
                    onWallet();
                  }}
                >
                  {t("Ver saldo", "View balance", "Ver saldo")}{" "}
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
export function Panel({
  children,
  tours,
  data,
  business,
  act,
}: {
  children: import("react").ReactNode;
  tours: import("./Trips").Tour[];
  data: Social & { aleo?: boolean };
  business: string;
  act: Action;
}) {
  const e = data.earnings,
    p = data.profile;
  const [msg, set] = useState("");
  const own = tours.filter((o) => o.mine);
  const future = own
    .flatMap((o) => o.slots)
    .filter((s) => s.starts > Date.now());
  if (!e) return null;
  return (
    <>
      <section className="net20">
        <small>
          {t("PAINEL DO PARCEIRO", "PARTNER DASHBOARD", "PANEL DEL SOCIO")}
        </small>
        <h1>{business}</h1>
        <div className="counts298">
          <span>
            {t("Passeios", "Tours", "Paseos")} <b>{own.length}</b>
          </span>
          <span>
            {t("Próximas saídas", "Upcoming departures", "Próximas salidas")}{" "}
            <b>{future.length}</b>
          </span>
        </div>
        {(!data.aleo || e.total > 0) && (
          <>
            <div>
              {t("Repasses do mês", "Monthly payouts", "Pagos del mes")}
            </div>
            <strong>{money(e.month)}</strong>
            <details>
              <summary>
                {t("Total acumulado", "All-time payouts", "Total acumulado")}{" "}
                <b>{money(e.total)}</b>
                <ChevronDown size={16} />
              </summary>
              <p>
                {e.bookings}{" "}
                {t(
                  e.bookings === 1
                    ? "reserva com repasse"
                    : "reservas com repasse",
                  e.bookings === 1 ? "settled booking" : "settled bookings",
                  e.bookings === 1
                    ? "reserva liquidada"
                    : "reservas liquidadas",
                )}
              </p>
              <p>
                {t("Guia", "Guide", "Guía")} · {money(e.guide)}
                <br />
                {t("Parceiro", "Partner", "Socio")} · {money(e.hotel)}
              </p>
              <p>
                {t(
                  "Somente créditos de repasses em reais. Mês pelo horário de Brasília.",
                  "BRL settlement credits only. Month in Brasília time.",
                  "Solo pagos en reales. Mes según la hora de Brasilia.",
                )}
              </p>
            </details>
          </>
        )}
      </section>
      {children}
      <details className="new profile20">
        <summary>
          <Store size={18} />
          {t("Perfil comercial", "Business profile", "Perfil comercial")}
        </summary>
        <form
          key={JSON.stringify(p)}
          onChange={() => set("")}
          onSubmit={async (ev) => {
            ev.preventDefault();
            const fields = Object.fromEntries(new FormData(ev.currentTarget));
            set("");
            if (await act("profile", fields))
              set(
                t(
                  "Perfil publicado.",
                  "Profile published.",
                  "Perfil publicado.",
                ),
              );
          }}
        >
          <p>
            {t(
              "Visível nos seus passeios. Evite dados pessoais.",
              "Visible on your tours. Avoid personal data.",
              "Visible en tus paseos. Evita datos personales.",
            )}
          </p>
          <label>
            {t("Cidade", "City", "Ciudad")}
            <input name="city" defaultValue={p?.city} required maxLength={60} />
          </label>
          <label>
            {t("Sobre o negócio", "About the business", "Sobre el negocio")}
            <textarea
              name="bio"
              required
              rows={4}
              defaultValue={p?.bio}
              maxLength={240}
            />
          </label>
          <button type="submit">
            {t("Publicar perfil", "Publish profile", "Publicar perfil")}
          </button>
          {p && (
            <button
              type="button"
              className="light"
              onClick={async () => {
                if (
                  confirm(
                    t(
                      "Remover cidade e descrição?",
                      "Remove city and description?",
                      "¿Eliminar ciudad y descripción?",
                    ),
                  ) &&
                  (await act("profile", { clear: true }))
                )
                  set(
                    t(
                      "Perfil removido.",
                      "Profile removed.",
                      "Perfil eliminado.",
                    ),
                  );
              }}
            >
              {t("Remover perfil", "Remove profile", "Eliminar perfil")}
            </button>
          )}
          <div role="status">{msg}</div>
        </form>
      </details>
    </>
  );
}
export function Stars({
  stars,
  votes,
}: {
  stars?: number | null;
  votes?: number | null;
}) {
  if (!votes || !stars) return null;
  return (
    <span className="stars20">
      ★ {stars.toLocaleString(lang, { minimumFractionDigits: 1 })} · {votes}{" "}
      {t(
        votes === 1 ? "avaliação" : "avaliações",
        votes === 1 ? "review" : "reviews",
        votes === 1 ? "valoración" : "valoraciones",
      )}
    </span>
  );
}
export function Rate({
  id,
  score,
  act,
}: {
  id: string;
  score?: number;
  act: Action;
}) {
  const [n, pick] = useState(0);
  if (score)
    return (
      <p className="stars20">
        {t("Sua nota", "Your rating", "Tu nota")} · {score}/5 ★
      </p>
    );
  return (
    <div className="rate20">
      <b>
        {t("Como foi o passeio?", "How was your trip?", "¿Cómo fue el paseo?")}
      </b>
      <div>
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            aria-label={i + "/5"}
            aria-pressed={n === i}
            onClick={() => pick(i)}
          >
            <Star size={22} fill={i <= n ? "currentColor" : "none"} />
          </button>
        ))}
      </div>
      <small>
        {t(
          "Envio único. A média e a quantidade de notas ficam públicas no catálogo.",
          "Submit once. The average and count appear in the catalog.",
          "Un envío. El promedio y el total aparecen en el catálogo.",
        )}
      </small>
      <button disabled={!n} onClick={() => act("rate", { id, score: n })}>
        {t("Enviar nota", "Submit rating", "Enviar nota")}
      </button>
    </div>
  );
}
