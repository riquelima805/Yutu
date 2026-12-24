import { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Eye,
  EyeOff,
  MapPin,
  QrCode,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { t, date, money } from "./language";
import {
  upcoming,
  movements,
  type Journey,
  type Movement,
} from "./traveler.ts";
export function Start({
  name,
  rows,
  open,
  labels,
}: {
  name: string;
  rows: Journey[];
  open: (id: string, pass: boolean) => void;
  labels: Record<string, string>;
}) {
  const trips = upcoming(rows, Date.now()),
    next = trips[0],
    pass = !!next?.voucher && next.state === "paid";
  return (
    <>
      <div className="hello21">
        <small>
          {t("BEM-VINDO A BORDO", "WELCOME ABOARD", "BIENVENIDO A BORDO")}
        </small>
        <h1>
          {t("Olá", "Hi", "Hola")}, {name.trim().split(/\s+/)[0]}!
        </h1>
      </div>
      {next && (
        <section className="sail21">
          {next.trip?.photo && <img alt="" src={next.trip.photo} />}
          <small>{t("Próximo passeio", "Next trip", "Próximo paseo")}</small>
          <h2>{next.title}</h2>
          <p>
            <CalendarDays size={15} />
            {date(next.starts)}
          </p>
          {next.trip && (
            <p>
              <MapPin size={15} />
              {next.trip.meeting}
            </p>
          )}
          <div className="status21">
            {labels[next.state]}
            {next.state === "reserved" &&
              next.trip &&
              " · " +
                t("Pague até ", "Pay by ", "Paga antes de ") +
                date(next.trip.until)}
          </div>
          <button onClick={() => open(next.id, pass)}>
            {pass ? <QrCode size={19} /> : <ArrowRight size={19} />}
            {pass
              ? t("Mostrar voucher", "Show voucher", "Ver voucher")
              : next.state === "reserved"
                ? t("Revisar pagamento", "Review payment", "Revisar pago")
                : t("Ver reserva", "View booking", "Ver reserva")}
          </button>
        </section>
      )}
      {trips.length > 1 && (
        <button className="more21" onClick={() => open("", false)}>
          {t(
            "Ver próximas reservas",
            "See upcoming bookings",
            "Ver próximas reservas",
          )}{" "}
          · {trips.length}
          <ArrowRight size={16} />
        </button>
      )}
    </>
  );
}
export function Balance({
  value,
  hidden,
  hide,
}: {
  value: number;
  hidden: boolean;
  hide: (value: boolean) => void;
}) {
  return (
    <div className="balance21">
      <div>
        {t(
          "Saldo disponível · teste",
          "Available test balance",
          "Saldo disponible · prueba",
        )}
        <button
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
      <strong>{hidden ? "R$ •••••" : money(value)}</strong>
    </div>
  );
}
export function Statement({
  entries,
  labels,
  jobs,
  bookings,
}: {
  entries: Movement[];
  labels: Record<string, string>;
  jobs: Movement[];
  bookings: Journey[];
}) {
  const [filter, select] = useState("all");
  const list = movements(entries, filter);
  const names = new Map(bookings.map((b) => [b.id, b.title])),
    refs = new Map(jobs.map((j) => [j.id, j.ref]));
  return (
    <section className="statement21">
      <h2>{t("Extrato", "Activity", "Movimientos")}</h2>
      <div className="chips">
        {Object.entries({
          all: t("Tudo", "All", "Todo"),
          in: t("Entradas", "Credits", "Ingresos"),
          out: t("Saídas", "Debits", "Salidas"),
        }).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => select(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {list.length === 0 && (
        <p>
          {t(
            "Nenhum lançamento neste filtro.",
            "No matching transactions.",
            "Sin movimientos en este filtro.",
          )}
        </p>
      )}
      {list.map((e) => {
        const title = e.ref && names.get(refs.get(e.ref) || e.ref);
        return (
          <article key={e.id} className={e.amount > 0 ? "plus21" : "minus21"}>
            {e.amount > 0 ? (
              <ArrowDownLeft size={18} />
            ) : (
              <ArrowUpRight size={18} />
            )}
            <div>
              {labels[e.kind] ?? e.kind}
              {title && <small>{title}</small>}
              <small>{date(e.at)}</small>
            </div>
            <b>
              {e.amount > 0 ? "+" : "−"}
              {money(Math.abs(e.amount))}
            </b>
          </article>
        );
      })}
    </section>
  );
}
