import { Allocation, allocation } from "./Allocation";
import { Stars } from "./Community";
import { useState, useRef, type FormEvent } from "react";
import {
  Heart,
  SlidersHorizontal,
  Search,
  MapPin,
  Clock,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  ScanLine,
  ImagePlus,
  CalendarDays,
  Users,
} from "lucide-react";
import { t, date, money, lang } from "./language";
type Slot = {
  id: string;
  starts: number;
  confirmed: number;
  remaining: number;
  capacity: number;
};
export type Tour = {
  bps?: number;
  wallets?: number;
  stars?: number | null;
  votes?: number | null;
  city?: string | null;
  bio?: string | null;
  id: string;
  title: string;
  description: string;
  photo: string;
  category: string;
  meeting: string;
  duration: number;
  adult: number;
  child: number;
  seller: string;
  favorite: number;
  mine: boolean;
  own: boolean;
  active: number;
  slots: Slot[];
};
type Run = (
  a: string,
  p: Record<string, unknown>,
  form?: HTMLFormElement,
) => Promise<any>;
const categories: Record<string, string> = {
  sea: t("No mar", "At sea", "En el mar"),
  culture: t("Cultura", "Culture", "Cultura"),
  nature: t("Natureza", "Nature", "Naturaleza"),
  food: t("Gastronomia", "Food", "Gastronomía"),
};
const seats = t("vagas", "spots", "plazas"),
  adult = t("Adultos", "Adults", "Adultos"),
  child = t("Crianças", "Children", "Niños"),
  empty = t("Sem vagas", "Sold out", "Agotado");
const day = (n: number) => new Date(n - 10800000).toISOString().slice(0, 10);
const local = (s: string) => Date.parse(s + "-03:00");
function Gallery({
  act,
  tours,
  open,
}: {
  tours: Tour[];
  act: Run;
  open: (id: string) => void;
}) {
  return (
    <div className="gallery">
      {tours.map((o) => (
        <div key={o.id} className="tile19">
          <button className="tourCard" onClick={() => open(o.id)}>
            <img src={o.photo} loading="lazy" alt="" />
            <div className="cardCopy">
              <small>
                {categories[o.category]} · {o.duration} min
              </small>
              <h3>{o.title}</h3>
              <p>{o.seller}</p>
              <Stars {...o} />
              <div className="row18">
                <b>{money(o.adult)}</b>
                <small>
                  {o.own
                    ? t("Sua oferta", "Your offer", "Tu oferta")
                    : o.slots.some((s) => s.remaining > 0)
                      ? t("Ver datas", "See dates", "Ver fechas")
                      : empty}
                </small>
              </div>
            </div>
          </button>
          <button
            className="heart19"
            aria-label={t("Favoritar", "Save", "Guardar") + " · " + o.title}
            aria-pressed={!!o.favorite}
            onClick={() => act("favorite", { id: o.id, saved: !o.favorite })}
          >
            <Heart size={20} fill={o.favorite ? "currentColor" : "none"} />
          </button>
        </div>
      ))}
    </div>
  );
}
function Calendar({
  slots,
  chosen,
  pick,
}: {
  slots: Slot[];
  chosen: string;
  pick: (id: string) => void;
}) {
  const [month, move] = useState(day(slots[0].starts).slice(0, 7));
  const first = new Date(month + "-01T12:00:00Z");
  const shift = (i: number) =>
    new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1))
      .toISOString()
      .slice(0, 7);
  const size = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const weekdays = t("D S T Q Q S S", "S M T W T F S", "D L M X J V S").split(
    " ",
  );
  const active = slots.find((s) => s.id === chosen);
  const chosenDay = active ? day(active.starts) : "";
  return (
    <div className="month">
      <div className="row18">
        <button
          type="button"
          aria-label={t("Anterior", "Previous", "Anterior")}
          disabled={month <= day(slots[0].starts).slice(0, 7)}
          onClick={() => move(shift(-1))}
        >
          <ChevronLeft />
        </button>
        <b>
          {first.toLocaleDateString(lang, {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </b>
        <button
          type="button"
          aria-label={t("Próximo", "Next", "Siguiente")}
          disabled={month >= day(slots[slots.length - 1].starts).slice(0, 7)}
          onClick={() => move(shift(1))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="calGrid">
        {weekdays.map((w, i) => (
          <small key={i}>{w}</small>
        ))}
        {Array.from({ length: first.getUTCDay() }, (_, i) => (
          <span key={i} />
        ))}
        {Array.from({ length: size }, (_, i) => {
          const d = month + "-" + String(i + 1).padStart(2, "0"),
            slot = slots.find((s) => day(s.starts) === d && s.remaining);
          return (
            <button
              key={d}
              type="button"
              aria-label={d}
              aria-pressed={chosenDay === d}
              disabled={!slot}
              onClick={() => slot && pick(slot.id)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="times">
        {slots
          .filter((s) => day(s.starts) === chosenDay)
          .map((s) => (
            <button
              type="button"
              disabled={!s.remaining}
              aria-pressed={chosen === s.id}
              key={s.id}
              onClick={() => pick(s.id)}
            >
              {new Date(s.starts - 10800000).toISOString().slice(11, 16)} ·{" "}
              {s.remaining} {seats}
            </button>
          ))}
      </div>
    </div>
  );
}
function Count({
  name,
  value,
  min,
  max,
  set,
  price,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  set: (n: number) => void;
  price: number;
}) {
  return (
    <div className="row18 count">
      <div>
        <b>{name}</b>
        <br />
        <small>{money(price)}</small>
      </div>
      <div className="row18">
        <button
          aria-label={"− " + name}
          disabled={value <= min}
          onClick={() => set(value - 1)}
        >
          <Minus size={18} />
        </button>
        <b>{value}</b>
        <button
          aria-label={"+ " + name}
          disabled={value >= max}
          onClick={() => set(value + 1)}
        >
          <Plus size={18} />
        </button>
      </div>
    </div>
  );
}
type Settlement = {
  canBook: boolean;
  rateDate?: string;
  rate?: number;
  linked: boolean;
};
function Detail({
  settlement,
  o,
  back,
  act,
  pre,
}: {
  settlement: Settlement;
  o: Tour;
  back: () => void;
  act: Run;
  pre: string;
}) {
  const [chosen, pick] = useState(
    o.slots.find((s) => s.remaining && (!pre || day(s.starts) === pre))?.id ||
      "",
  );
  const [a, adults] = useState(1),
    [c, kids] = useState(0);
  const request = useRef(crypto.randomUUID());
  const { rate, linked } = settlement;
  const chain = !!rate;
  const slot = o.slots.find((s) => s.id === chosen),
    max = slot?.remaining || 0,
    total = a * o.adult + c * o.child;
  return (
    <section className="tourDetail">
      <button className="back18" onClick={back}>
        <ChevronLeft />
        {t("Explorar", "Explore", "Explorar")}
      </button>
      <img className="cover18" src={o.photo} alt="" />
      <small>
        {categories[o.category]} · {o.seller}
      </small>
      <h1>{o.title}</h1>
      <Stars {...o} />
      <p>{o.description}</p>
      {o.bio && (
        <details className="host20">
          <summary>
            {o.seller} · {o.city}
          </summary>
          <p>{o.bio}</p>
        </details>
      )}
      <p className="info18">
        <MapPin size={17} />
        {o.meeting}
      </p>
      <p className="info18">
        <Clock size={17} />
        {o.duration} min · Brasília (UTC−3)
      </p>
      {o.slots.length > 0 && (
        <Calendar
          slots={o.slots}
          chosen={chosen}
          pick={(id) => {
            pick(id);
            adults(1);
            kids(0);
          }}
        />
      )}
      {o.own ? (
        <p>
          {t(
            "Esta experiência é sua. Use a área do parceiro.",
            "Your experience. Use the partner area.",
            "Es tu experiencia. Usa el área de socio.",
          )}
        </p>
      ) : max && slot ? (
        <>
          <b>{date(slot.starts)}</b>
          <Count
            name={adult}
            value={a}
            min={1}
            max={max - c}
            set={adults}
            price={o.adult}
          />
          <Count
            name={child}
            value={c}
            min={0}
            max={max - a}
            set={kids}
            price={o.child}
          />
          <div className="row18">
            <b>Total</b>
            <h2>{money(total)}</h2>
          </div>
          {rate && (
            <div className="method29">
              <small>
                {t(
                  "Pagamento sem dinheiro real",
                  "Payment without real money",
                  "Pago sin dinero real",
                )}
              </small>
              {chain && (
                <>
                  <b>
                    {(Math.round((total * 1000000) / rate) / 1000000).toFixed(
                      6,
                    )}{" "}
                    USDCx
                  </b>
                  <small>
                    1 USDCx = {money(rate)} ·{" "}
                    {"USD/BRL · BCB " + settlement.rateDate}
                  </small>
                  <small>
                    {t(
                      "Taxa Yutu de 10% incluída. Aguarde a confirmação do guia e pague em até 15 minutos ou antes da saída.",
                      "Includes 10% Yutu fee. Guide must publish. Sign payment within 15 min or before departure. Cancellation follows contract blocks.",
                      "Incluye 10% de Yutu. El guía debe publicar. Firma en 15 min o antes de salir. Cancelación según bloques del contrato.",
                    )}
                  </small>
                  {!linked ? (
                    <p role="status">
                      {t(
                        "Vincule a carteira em Conta.",
                        "Link a wallet in Account.",
                        "Vincula tu billetera en Cuenta.",
                      )}
                    </p>
                  ) : (
                    !o.wallets && (
                      <p role="status">
                        {t(
                          "O parceiro ainda precisa vincular as carteiras.",
                          "Partner wallets are not linked yet.",
                          "Faltan las billeteras de los socios.",
                        )}
                      </p>
                    )
                  )}
                </>
              )}
            </div>
          )}
          {!settlement.canBook && (
            <small>
              {t(
                "Reservas indisponíveis no momento.",
                "Booking currently unavailable.",
                "Reservas no disponibles.",
              )}
            </small>
          )}
          <button
            disabled={
              !settlement.canBook ||
              !chain ||
              !linked ||
              !o.wallets ||
              a + c > max ||
              total > 10000000
            }
            onClick={() =>
              act("reserve", {
                id: chosen,
                adults: a,
                children: c,
                total,
                chain: true,
                rate,
                request: request.current,
              })
            }
          >
            {t("Reservar com USDCx", "Book with USDCx", "Reservar con USDCx")}
          </button>
        </>
      ) : (
        <p>
          {empty} ·{" "}
          {t(
            "Escolha outra saída",
            "Choose another departure",
            "Elige otra salida",
          )}
        </p>
      )}
    </section>
  );
}
export function Explore({
  settlement,
  tours,
  act,
  top,
}: {
  tours: Tour[];
  act: Run;
  settlement: Settlement;
  top: React.ReactNode;
}) {
  const [q, query] = useState(""),
    [filters, expand] = useState(false),
    [saved, onlySaved] = useState(false),
    [category, filter] = useState(""),
    [when, selectDay] = useState(""),
    [price, limit] = useState(""),
    [selected, open] = useState("");
  const norm = (x: string) =>
    x
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const match = tours.filter(
    (o) =>
      !o.own &&
      (!saved || o.favorite) &&
      o.active &&
      o.slots.length &&
      (!category || o.category === category) &&
      (!price || o.adult <= Number(price) * 100) &&
      (!when || o.slots.some((s) => day(s.starts) === when && s.remaining)) &&
      norm([o.title, o.seller, o.description, o.meeting].join(" ")).includes(
        norm(q.trim()),
      ),
  );
  const current = tours.find((x) => x.id === selected && x.active && !x.own);
  const choose = (id: string) => {
    open(id);
    window.scrollTo(0, 0);
  };
  if (current)
    return (
      <Detail
        settlement={settlement}
        o={current}
        pre={when}
        back={() => choose("")}
        act={act}
      />
    );
  return (
    <div className="explore">
      {top}
      <div className="search21">
        <div className="query">
          <Search size={19} />
          <input
            type="search"
            placeholder={t(
              "Buscar passeio ou parceiro",
              "Search tours or partners",
              "Buscar excursión o socio",
            )}
            value={q}
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <button
          className="filters21"
          aria-label={t("Data e preço", "Date and price", "Fecha y precio")}
          aria-expanded={filters}
          onClick={() => expand(!filters)}
        >
          <SlidersHorizontal size={19} />
          {(price || when) && <b>●</b>}
        </button>
      </div>
      {filters && (
        <div className="fieldPair">
          <label>
            {t("Data", "Date", "Fecha")}
            <input
              type="date"
              min={day(Date.now())}
              value={when}
              onChange={(e) => selectDay(e.target.value)}
            />
          </label>
          <label>
            {t("Máx. por adulto", "Max per adult", "Máx. por adulto")}
            <input
              type="number"
              min="0"
              inputMode="decimal"
              placeholder="R$"
              value={price}
              onChange={(e) => limit(e.target.value)}
            />
          </label>
        </div>
      )}{" "}
      <div className="chips">
        <button aria-pressed={saved} onClick={() => onlySaved(!saved)}>
          <Heart size={14} /> {t("Favoritos", "Saved", "Favoritos")}
        </button>
        {Object.entries({ "": t("Todos", "All", "Todos"), ...categories }).map(
          ([k, v]) => (
            <button
              key={k}
              aria-pressed={k === category}
              onClick={() => filter(k)}
            >
              {v}
            </button>
          ),
        )}
      </div>
      <div className="row18">
        <h2>
          {t("Experiências", "Experiences", "Experiencias")}
          {match.length > 0 && <small> · {match.length}</small>}
        </h2>
        {(q || when || price || category || saved) && (
          <button
            className="clear18"
            onClick={() => {
              onlySaved(false);
              filter("");
              query("");
              selectDay("");
              limit("");
            }}
          >
            {t("Limpar", "Clear", "Limpiar")}
          </button>
        )}
      </div>
      {match.length ? (
        <Gallery act={act} tours={match} open={choose} />
      ) : (
        <div className="empty297">
          <svg
            width="140"
            height="83"
            viewBox="0 0 140 83"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="88" cy="38" r="33" fill="#e0f3ef" />
            <circle cx="99" cy="25" r="10" fill="#ffb56c" />
            <path d="M6 59Q31 25 47 49T85 49Q104 26 134 59" fill="#abdcd2" />
            <g
              stroke="#11535a"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M43 55h52l-10 10H52Z" fill="#19978b" />
              <path d="M68 54V9L44 49H68M74 20V49H92Z" fill="white" />
              <path d="M19 65h99M41 72h32m8 0h12M20 25q6-2 9 4 2-6 8-5m-2-10q4-1 6 3 2-4 6-3" />
            </g>
          </svg>
          <h3>
            {saved
              ? t("Sem favoritos", "No saved tours", "Sin favoritos")
              : t(
                  "Nenhum passeio disponível",
                  "No tours available",
                  "Sin paseos disponibles",
                )}
          </h3>
          <p>
            {saved
              ? t(
                  "Nenhum favorito com estes filtros. Toque no coração de um passeio para salvá-lo.",
                  "No saved trips match. Tap a heart to save a tour.",
                  "Sin favoritos con estos filtros. Toca el corazón para guardar un paseo.",
                )
              : t(
                  "Revise os filtros ou use o código QR do parceiro para reservar.",
                  "No departures. Check filters or use a payment QR.",
                  "Sin salidas. Revisa los filtros o usa un QR de cobro.",
                )}
          </p>
        </div>
      )}
    </div>
  );
}
function SlotFields() {
  return (
    <div className="rowSlot">
      <label>
        {t("Saída · Brasília", "Departure · Brasília", "Salida · Brasilia")}
        <input name="starts" type="datetime-local" required />
      </label>
      <label>
        {seats}
        <input
          type="number"
          name="capacity"
          min={1}
          max={500}
          defaultValue={10}
          required
        />
      </label>
    </div>
  );
}
const slotData = (f: FormData) =>
  f.getAll("starts").map((d, i) => ({
    starts: local(String(d)),
    capacity: Number(f.getAll("capacity")[i]),
  }));
async function jpeg(file: File) {
  if (file.size > 12000000) throw Error();
  const im = await createImageBitmap(file),
    canvas = document.createElement("canvas"),
    s = Math.min(1, 1400 / Math.max(im.width, im.height));
  canvas.width = im.width * s;
  canvas.height = im.height * s;
  canvas.getContext("2d")!.drawImage(im, 0, 0, canvas.width, canvas.height);
  im.close();
  return canvas.toDataURL("image/jpeg", 0.81);
}
export function Manage({
  tours,
  act,
  scan,
}: {
  tours: Tour[];
  act: Run;

  scan: (f: File) => Promise<string>;
}) {
  const [photo, choose] = useState("barco"),
    [rows, count] = useState(1),
    [work, lock] = useState(false),
    [message, report] = useState(""),
    [code, write] = useState(""),
    [checked, accept] = useState("");
  const own = tours.filter((o) => o.mine);
  async function admission(v: string) {
    accept("");
    const r = await act("checkin", { code: v.trim() });
    if (r) {
      accept(
        "✓ Check-in · " +
          r.title +
          " · " +
          date(r.starts) +
          " · " +
          r.count +
          " " +
          t("pessoa(s)", "guest(s)", "persona(s)"),
      );
      write("");
    }
  }
  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form);
    const n = (k: string) =>
      Math.round(Number(String(f.get(k)).replace(",", ".")) * 100);
    const r = await act(
      "publish",
      {
        ...Object.fromEntries(f),
        photo,
        ...allocation(f),
        duration: Number(f.get("duration")),
        adult: n("adult"),
        child: n("child"),
        slots: slotData(f),
      },
      form,
    );
    if (r) {
      count(1);

      choose("barco");
      report("");
      form.closest("details")!.open = false;
      const agenda = document.querySelector<HTMLDetailsElement>(".agenda18");
      if (agenda) {
        agenda.open = true;
        agenda.scrollIntoView({ block: "start" });
      }
    }
  }
  return (
    <>
      {own.length > 0 && (
        <details className="new agenda18">
          <summary>
            <CalendarDays size={18} />
            {t("Minha agenda", "My schedule", "Mi agenda")} · {own.length}
          </summary>
          {own.map((o) => (
            <div className="slot18" key={o.id}>
              <h3>{o.title}</h3>
              <b className={o.active ? "sales298" : "paused298"}>
                {o.active
                  ? t("Vendas abertas", "Sales open", "Ventas abiertas")
                  : t("Vendas pausadas", "Sales paused", "Ventas pausadas")}
              </b>
              <p>
                {t("Sua parte", "Your share", "Tu parte")}{" "}
                {90 - (o.bps ?? 0) / 100}% · Yutu 10%{" "}
                {!!o.bps &&
                  " · " +
                    t("Parceiro", "Partner", "Socio") +
                    " " +
                    o.bps / 100 +
                    "%"}
              </p>
              {o.slots.map((s) => (
                <p key={s.id} className="info18">
                  <Users size={16} />
                  <span>
                    {date(s.starts)}
                    <br />
                    {s.capacity - s.remaining}/{s.capacity}{" "}
                    {t("ocupadas", "occupied", "ocupadas")} · {s.confirmed}{" "}
                    {t("pagas", "paid", "pagadas")} · {s.remaining}{" "}
                    {t("livres", "free", "libres")}
                  </span>
                </p>
              ))}
              <button
                className="light"
                onClick={() =>
                  act("visibility", { id: o.id, active: !o.active })
                }
              >
                {o.active
                  ? t("Pausar vendas", "Pause sales", "Pausar ventas")
                  : t("Retomar vendas", "Resume sales", "Reanudar ventas")}
              </button>
              <details className="schedule298">
                <summary>
                  <Plus size={16} />
                  {t("Nova saída", "New departure", "Nueva salida")}
                </summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = e.currentTarget;
                    act(
                      "schedule",
                      { id: o.id, slots: slotData(new FormData(f)) },
                      f,
                    );
                  }}
                >
                  <SlotFields />
                  <button>
                    {t("Adicionar saída", "Add departure", "Añadir salida")}
                  </button>
                </form>
              </details>
            </div>
          ))}
        </details>
      )}
      <details className="new">
        <summary>
          <ScanLine size={18} /> Check-in
        </summary>
        <p>
          {t(
            "Leia o voucher do grupo uma vez, a partir de 2 horas antes da saída.",
            "Scan the group voucher once, starting 2 hours before departure.",
            "Lee el voucher del grupo una vez, desde 2 horas antes de salir.",
          )}
        </p>
        <label>
          Voucher
          <input
            value={code}
            onChange={(e) => {
              write(e.target.value);
              accept("");
            }}
            placeholder="yutu-pass:…"
          />
        </label>
        <label className="upload">
          {t(
            "Ler foto do voucher",
            "Read voucher photo",
            "Leer foto del voucher",
          )}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                accept("");
                write("");
                try {
                  const value = await scan(f);
                  if (!value) throw Error();
                  write(value);
                } catch {
                  accept(t("QR ilegível", "Unreadable QR", "QR ilegible"));
                }
              }
            }}
          />
        </label>
        <button disabled={!code} onClick={() => admission(code)}>
          {t("Validar entrada", "Check in group", "Validar entrada")}
        </button>
        {checked && <p role="status">{checked}</p>}
      </details>
      <details className="new">
        <summary>
          <Plus size={18} />
          {t("Novo passeio", "Create experience", "Crear experiencia")}
        </summary>
        <form onSubmit={publish}>
          <label>
            {t("Nome do passeio", "Tour name", "Nombre del paseo")}
            <input name="title" maxLength={80} required />
          </label>
          <label>
            {t("Categoria", "Category", "Categoría")}
            <select name="category">
              {Object.entries(categories).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="photos18">
            {["barco", "centro", "paraty"].map((name) => (
              <button
                type="button"
                key={name}
                aria-label={name}
                aria-pressed={photo === name}
                onClick={() => {
                  choose(name);
                  report("");
                }}
              >
                <img src={"/" + name + ".jpg"} alt="" />
              </button>
            ))}
          </div>
          {photo.startsWith("data:") && (
            <img className="cover18" src={photo} alt="" />
          )}
          <label className="upload">
            <ImagePlus size={17} />{" "}
            {t("Usar foto própria", "Use my photo", "Usar foto propia")}
            <input
              hidden
              disabled={work}
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  lock(true);
                  report("");
                  try {
                    choose(await jpeg(f));
                  } catch {
                    report(
                      t(
                        "Foto inválida ou maior que 12 MB",
                        "Invalid photo or over 12 MB",
                        "Foto inválida o mayor de 12 MB",
                      ),
                    );
                  } finally {
                    lock(false);
                  }
                }
              }}
            />
          </label>
          {message && <p>{message}</p>}
          <label>
            {t("Descrição", "Description", "Descripción")}
            <textarea name="description" required maxLength={700} />
          </label>
          <label>
            {t("Ponto de encontro", "Meeting point", "Punto de encuentro")}
            <input name="meeting" required maxLength={120} />
          </label>
          <label>
            {t("Duração", "Duration", "Duración")} (min)
            <input
              type="number"
              name="duration"
              required
              min="15"
              max="1440"
              defaultValue="90"
            />
          </label>
          <div className="fieldPair">
            {["adult", "child"].map((k, i) => (
              <label key={k}>
                {i ? child : adult} (R$)
                <input
                  inputMode="decimal"
                  name={k}
                  pattern="[0-9]+([,.][0-9]{1,2})?"
                  required
                />
              </label>
            ))}
          </div>
          {Array.from({ length: rows }, (_, i) => (
            <SlotFields key={i} />
          ))}
          <div className="row18">
            <button
              type="button"
              className="light"
              disabled={rows >= 30}
              onClick={() => count(rows + 1)}
            >
              ＋ {t("Saída", "Departure", "Salida")}
            </button>
            {rows > 1 && (
              <button
                type="button"
                className="light"
                onClick={() => count(rows - 1)}
              >
                −
              </button>
            )}
          </div>
          <Allocation />
          <button disabled={work || !!message}>
            {t("Publicar passeio", "Publish tour", "Publicar paseo")}
          </button>
        </form>
      </details>
    </>
  );
}
