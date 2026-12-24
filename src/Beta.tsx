import { DockIcon } from "./DockIcon";
import {
  ArrowLeft,
  Headphones,
  UsersRound,
  History,
  LockKeyhole,
  MessagesSquare,
  ChevronRight,
  ChartColumn,
  Inbox as Tray,
} from "lucide-react";
import { closeWallet, session, useOpen } from "./WalletAccess";
import { PixTopup, type Ramp } from "./PixTopup";
import { Allocation, allocation } from "./Allocation";
import { Payouts } from "./Equivalent";
import {
  Protocol,
  Privacy,
  Review,
  Team,
  messages,
  type AccessData,
} from "./Access";
import { Support, PersonalCopy } from "./Support";

import { Help } from "./Help";
import { SendFunds, type Out } from "./SendFunds";
import { Start } from "./Traveler";
import { Inbox, Panel, Rate, type Social } from "./Community";
import { policy } from "./Policy";
import { Welcome, Brand, Languages, type Stage } from "./Welcome";
import "./yutu.css";
import "./mobile.css";
import {
  QrCode as QR297,
  Tickets,
  ChevronDown,
  Fingerprint,
} from "lucide-react";
import { t, date, money } from "./language";
import { Explore, Manage, type Tour } from "./Trips";
import { Network, Terms, type Chain } from "./Network";
import {
  WalletProgress,
  PinFields,
  deviceVault,
  SetupError,
  checkPin,
  openAccount,
  sdk,
  storageText,
} from "./Enroll";
import { useEffect, useState, useRef, type FormEvent } from "react";
import QRCode from "qrcode";
import { scan } from "./Scan";
import { Compass, Store } from "lucide-react";
const labels: Record<string, string> = {
  ...messages,
  grantstaff: t("Acesso concedido", "Access granted", "Acceso concedido"),
  revokestaff: t("Acesso revogado", "Access revoked", "Acceso revocado"),
  approve: t("Parceiro aprovado", "Partner approved", "Socio aprobado"),
  reject: t(
    "Inscrição recusada",
    "Application declined",
    "Solicitud rechazada",
  ),
  suspend: t("Parceiro suspenso", "Partner suspended", "Socio suspendido"),
  restore: t("Parceiro reativado", "Partner reactivated", "Socio reactivado"),

  admitted: t("Check-in confirmado", "Checked in", "Entrada confirmada"),

  expired: t("Prazo encerrado", "Expired", "Vencida"),
  deposit: t("Depósito Pix", "Pix deposit", "Depósito Pix"),
  latefund: t(
    "Pagamento fora do prazo · solicite devolução",
    "Late payment · request refund",
    "Pago tardío · pide reembolso",
  ),
  draft: t(
    "Aguardando publicação",
    "Awaiting publication",
    "Pendiente de publicación",
  ),
  resolved: t(
    "Disputa decidida · conferir repasses",
    "Decision issued · check payouts",
    "Disputa resuelta · revisar pagos",
  ),
  settled: t("Disputa liquidada", "Dispute settled", "Disputa liquidada"),
  suspended: t("Suspenso", "Suspended", "Suspendido"),
  release: t("Repasse", "Settlement", "Liquidación"),
  open: t("QR disponível", "QR ready", "QR disponible"),
  reserved: t("Aguardando pagamento", "Awaiting payment", "Pendiente de pago"),
  paid: t("Em garantia", "Held", "En garantía"),
  performed: t(
    "Aguardando aceite",
    "Awaiting acceptance",
    "Pendiente de aceptación",
  ),
  released: t("Valor distribuído", "Settled", "Importe repartido"),
  paying: t("Pagamento pendente", "Payment pending", "Pago pendiente"),
  refunding: t("Reembolso pendente", "Refund pending", "Reembolso pendiente"),
  refund_failed: t(
    "Falha no reembolso · revisão necessária",
    "Refund failed · review needed",
    "Error de reembolso · en revisión",
  ),
  refunded: t("Reembolsada", "Refunded", "Reembolsada"),
  cancelled: t("Cancelada", "Cancelled", "Cancelada"),
  disputed: t("Em análise", "Under review", "En revisión"),
  releasing: t(
    "Repasse pendente",
    "Settlement pending",
    "Liquidación pendiente",
  ),
  withdraw: t("Retirada", "Withdrawal", "Retiro"),
  credit: t("Crédito de teste", "Test credit", "Crédito de prueba"),
  pay: t("Pagamento", "Payment", "Pago"),
  guide: t("Guia", "Guide", "Guía"),
  hotel: t("Parceiro", "Partner", "Socio"),
  returned: t("Saldo restituído", "Balance restored", "Saldo devuelto"),
  refund: t("Reembolso", "Refund", "Reembolso"),
  pending: t("Pendente", "Pending", "Pendiente"),
  done: t("Concluído", "Completed", "Completado"),
  failed: t("Falhou", "Failed", "Falló"),
  rejected: t("Recusado", "Rejected", "Rechazado"),
  approved: t("Aprovado", "Approved", "Aprobado"),
};
type Offer = {
  chain?: Chain;
  id: string;
  title: string;
  amount: number;
  starts: number;
  seller: string;
};
type Booking = Offer & {
  score?: number;
  voucher?: string;
  checked?: number;
  trip?: {
    active: number;
    adults: number;
    children: number;
    meeting: string;
    photo: string;
    duration: number;
    until: number;
  };
  state: string;
  buyer: boolean;
  merchant: boolean;
  hotel: boolean;
};
type Data = Social &
  AccessData & {
    out?: Out;
    catalog: Tour[];
    ramp?: Ramp;

    aleo?: boolean;
    aleoRate?: number;
    rateDate?: string;
    mailReady?: boolean;
    canSign?: boolean;
    canBook?: boolean;
    dashboard?: Dashboard;
    mode: string;
    user?: {
      verified: boolean;
      address?: string;
      id: string;
      name: string;
      email: string;
      partner: string;
      admin: number;
      staff: boolean;
      business: string;
    };

    bookings: Booking[];
    pending: { id: string; name: string; email: string; business: string }[];
  };
async function api(action: string, p: object = {}) {
  const controller = new AbortController();
  const limited = [
    "signupchallenge",
    "register",
    "challenge",
    "link",
    "view",
    "login",
    "verify",
  ].includes(action);
  const timer = limited
    ? window.setTimeout(() => controller.abort(), 30000)
    : undefined;
  try {
    const r = await fetch("/api/" + action, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
    });
    if (!r.ok) throw r.status;
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}
function Ticket({ o }: { o: Offer }) {
  return (
    <>
      <h3>{o.title}</h3>
      <small>{date(o.starts)}</small>
      <h2>{money(o.amount)}</h2>
      {o.chain ? (
        <Terms c={o.chain} t={t} />
      ) : (
        <small>
          {t(
            "Taxa Yutu de 10% incluída",
            "Includes 10% Yutu fee",
            "Incluye 10% de Yutu",
          )}
        </small>
      )}
    </>
  );
}
function Share({ code }: { code: string }) {
  const [src, set] = useState("");
  useEffect(() => {
    let current = true;
    set("");
    QRCode.toDataURL(code, { width: 260 })
      .then((s) => {
        if (current) set(s);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [code]);
  return (
    <div className="share">
      {src && (
        <img
          src={src}
          alt="QR"
          onLoad={(e) => {
            if (e.currentTarget.closest(".pass18[open]"))
              e.currentTarget.scrollIntoView({ block: "center" });
          }}
        />
      )}
      {code.startsWith("aleo1") ? (
        <textarea
          className="address298"
          aria-label={t("Endereço Aleo", "Aleo address", "Dirección Aleo")}
          rows={3}
          readOnly
          value={code}
          onFocus={(e) => e.target.select()}
        />
      ) : (
        <input readOnly value={code} onFocus={(e) => e.target.select()} />
      )}
      <button
        onClick={(e) => {
          const el = e.currentTarget;
          if (!navigator.clipboard) {
            (el.previousElementSibling as HTMLInputElement).select();
            return;
          }
          navigator.clipboard
            .writeText(code)
            .then(() => (el.textContent = t("Copiado", "Copied", "Copiado")))
            .catch(() =>
              (el.previousElementSibling as HTMLInputElement)?.select(),
            );
        }}
      >
        {code.startsWith("aleo1")
          ? t("Copiar endereço", "Copy address", "Copiar dirección")
          : t("Copiar código", "Copy code", "Copiar código")}
      </button>
    </div>
  );
}
const amountInput = (
  <label>
    {t("Valor", "Amount", "Importe")} (R$)
    <input
      name="amount"
      required
      inputMode="decimal"
      pattern="[0-9]+([,.][0-9]{1,2})?"
      placeholder="150,00"
    />
  </label>
);
const errors: Record<number, string> = {
  400: t(
    "Revise os dados, o valor e a data.",
    "Check details, price and date.",
    "Revisa datos, precio y fecha.",
  ),
  401: t(
    "Confira seu acesso.",
    "Check your credentials.",
    "Verifica tu acceso.",
  ),
  403: t("Ação não autorizada.", "Access denied.", "Acceso denegado."),
  404: t(
    "Código inválido, usado ou expirado.",
    "Invalid, used or expired code.",
    "Código inválido, usado o vencido.",
  ),
  409: t(
    "Conta já existente ou operação indisponível. Atualize os dados.",
    "Account exists or action unavailable. Refresh.",
    "Cuenta existente u operación no disponible. Actualiza.",
  ),
  422: t("Saldo insuficiente.", "Insufficient balance.", "Saldo insuficiente."),
  503: t(
    "Serviço indisponível. Tente mais tarde.",
    "Service unavailable. Try later.",
    "Servicio no disponible. Inténtalo más tarde.",
  ),
  429: t("Aguarde um minuto.", "Wait a minute.", "Espera un minuto."),
};
type Dashboard = {
  stats: {
    users: number;
    bookings: number;
    volume: number;
    fees: number;
    waiting: number;
  };
  partners: { id: string; business: string; partner: string }[];

  log: { actor: string; action: string; at: number }[];
};
const areas = {
  partners: [Store, t("Parceiros", "Partners", "Socios")],
  disputes: [MessagesSquare, t("Disputas", "Disputes", "Disputas")],
  support: [Headphones, t("Atendimento", "Support", "Soporte")],
  privacy: [LockKeyhole, t("Privacidade", "Privacy", "Privacidad")],
  team: [UsersRound, t("Equipe", "Team", "Equipo")],
  log: [History, t("Histórico", "Activity", "Historial")],
  stats: [ChartColumn, t("Visão geral", "Overview", "Resumen")],
} as const;
type Area = keyof typeof areas;
function NoItems({ text }: { text: string }) {
  return (
    <div className="opsEmpty">
      <Tray size={26} />
      {text}
    </div>
  );
}
function Control({
  area,
  choose,
  counts,
  data,
  uid,
  act,
}: {
  area: Area | null;
  choose: (a: Area) => void;
  counts: Partial<Record<Area, number>>;
  data: Dashboard;
  uid: string;
  act: (name: string, p: Record<string, unknown>) => void;
}) {
  const s = data.stats;
  if (!area)
    return (
      <>
        <button className="overview13" onClick={() => choose("stats")}>
          <span>
            <ChartColumn size={17} />
            {areas.stats[1]}
            <ChevronRight size={18} />
          </span>
          <span>
            <span>
              <b>{s.users}</b>
              {t("Contas", "Accounts", "Cuentas")}
            </span>
            <span>
              <b>{s.bookings}</b>
              {t("Reservas", "Bookings", "Reservas")}
            </span>
          </span>
        </button>
        <div className="opsGrid">
          {(Object.keys(areas) as Area[])
            .filter((key) => key !== "stats")
            .map((key) => {
              const [Icon, title] = areas[key];
              const n = counts[key];
              return (
                <button key={key} onClick={() => choose(key)}>
                  <Icon size={22} />
                  {!!n && <small>{n}</small>}
                  <span>
                    {title}
                    <ChevronRight size={15} />
                  </span>
                </button>
              );
            })}
        </div>
      </>
    );
  if (area === "stats")
    return (
      <section className="opsBox">
        <div className="metrics">
          {[
            [t("Contas", "Accounts", "Cuentas"), s.users],
            [
              t("Reservas criadas", "Bookings created", "Reservas creadas"),
              s.bookings,
            ],
            [
              t("Repasses brutos", "Gross released", "Total liberado"),
              money(s.volume),
            ],
            [t("Taxas Yutu", "Yutu fees", "Comisiones Yutu"), money(s.fees)],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
        <p>
          {t(
            "Operações pendentes",
            "Pending operations",
            "Operaciones pendientes",
          )}{" "}
          · {s.waiting}
        </p>
        <small>
          {t(
            "Valores em reais do histórico local. Repasses em USDCx ficam fora destes totais.",
            "Local BRL totals exclude USDCx payouts.",
            "Los totales locales en reales excluyen pagos en USDCx.",
          )}
        </small>
      </section>
    );
  if (area === "partners")
    return data.partners.length ? (
      <section className="opsBox">
        <h3>
          {t(
            "Parceiros cadastrados",
            "Registered partners",
            "Socios registrados",
          )}
        </h3>
        {data.partners.map((p) => {
          const on = p.partner === "approved",
            label = on
              ? t("Suspender", "Suspend", "Suspender")
              : t("Reativar", "Reactivate", "Reactivar");
          return (
            <article key={p.id}>
              <div>
                {p.business}
                <br />
                <small>
                  {labels[p.partner]} · #{p.id.slice(-8)}
                </small>
              </div>
              <button
                className="light compact"
                disabled={p.id === uid}
                onClick={() => {
                  if (confirm(label + " · " + p.business + "?"))
                    act(on ? "suspend" : "restore", { id: p.id });
                }}
              >
                {label}
              </button>
            </article>
          );
        })}
      </section>
    ) : null;
  if (area === "log")
    return !data.log.length ? (
      <NoItems
        text={t(
          "Nenhuma ação registrada.",
          "No activity yet.",
          "Sin acciones registradas.",
        )}
      />
    ) : (
      <section className="opsBox">
        {data.log.map((l, i) => (
          <article key={i}>
            <b>
              {l.action === "support"
                ? t(
                    "Consulta de suporte",
                    "Support search",
                    "Consulta de soporte",
                  )
                : l.action === "exportdata"
                  ? t(
                      "Resumo solicitado",
                      "Summary requested",
                      "Resumen solicitado",
                    )
                  : (labels[l.action] ?? l.action)}
            </b>
            <small>
              #{l.actor} · {date(l.at)}
            </small>
          </article>
        ))}
      </section>
    );
  return null;
}
function Access({
  user,
  mailReady,
  back,
  refresh,
}: {
  user?: Data["user"];
  mailReady?: boolean;
  back: () => void;
  refresh: () => Promise<void>;
}) {
  const [email, write] = useState(user?.email || ""),
    [sent, mark] = useState(false),
    [msg, report] = useState(""),
    [busy, lock] = useState(false);
  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const p = Object.fromEntries(new FormData(e.currentTarget));
    lock(true);
    report("");
    try {
      await api(
        user ? (sent ? "verify" : "sendcode") : sent ? "reset" : "forgot",
        { ...p, email, expectedUser: user?.id },
      );
      if (!sent) mark(true);
      else if (user) await refresh();
      else {
        alert(
          t(
            "Senha atualizada. Entre novamente.",
            "Password changed. Sign in again.",
            "Contraseña actualizada. Vuelve a entrar.",
          ),
        );
        back();
      }
    } catch (x) {
      report(
        x === 503
          ? t(
              "Envio indisponível. Confira o SMTP.",
              "Email unavailable. Check SMTP.",
              "Envío no disponible. Revisa SMTP.",
            )
          : x === 429
            ? errors[429]
            : t(
                "Verifique o código ou solicite outro.",
                "Check the code or request another one.",
                "Verifica el código o solicita otro.",
              ),
      );
    } finally {
      lock(false);
    }
  }
  return (
    <form onSubmit={run}>
      <h2>
        {user
          ? t("Confirmar e-mail", "Verify email", "Confirmar correo")
          : t("Recuperar acesso", "Reset password", "Recuperar acceso")}
      </h2>
      <label>
        Email
        <input
          type="email"
          value={email}
          readOnly={!!user || sent}
          required
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {!mailReady && (
        <p>
          {t(
            "Envio de e-mail indisponível.",
            "Email unavailable.",
            "Correo no disponible.",
          )}
        </p>
      )}
      {sent && (
        <>
          <p>
            {t(
              "Se a conta existir, use o código de 8 dígitos em até 10 minutos.",
              "If the account exists, enter the 8-digit code within 10 minutes.",
              "Si existe la cuenta, usa el código de 8 dígitos en 10 minutos.",
            )}
          </p>
          <label>
            {t("Código", "Code", "Código")}
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{8}"
              autoComplete="one-time-code"
              required
            />
          </label>
          {!user && (
            <label>
              {t(
                "Nova senha · mínimo 12 caracteres",
                "New password · 12 characters minimum",
                "Nueva contraseña · mínimo 12 caracteres",
              )}
              <input
                type="password"
                autoComplete="new-password"
                name="password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
          )}
        </>
      )}
      {msg && <p role="alert">{msg}</p>}
      <button type="submit" disabled={busy || (!sent && !mailReady)}>
        {sent
          ? t("Confirmar", "Confirm", "Confirmar")
          : t("Solicitar código", "Request code", "Solicitar código")}
      </button>
      {sent && (
        <button
          disabled={busy || !mailReady}
          className="light"
          type="button"
          onClick={() => {
            mark(false);
            report("");
          }}
        >
          {t("Pedir outro código", "Request another code", "Pedir otro código")}
        </button>
      )}
      <button type="button" disabled={busy} className="light" onClick={back}>
        {t("Voltar", "Go back", "Volver")}
      </button>
    </form>
  );
}
function LinkedWallet({
  uid,
  mode,
  address,
  refresh,
  inline = false,
}: {
  inline?: boolean;
  uid: string;
  mode: string;
  address?: string;
  refresh: () => Promise<void>;
}) {
  const vault = deviceVault(mode, uid);
  const status = vault.status(),
    has = status.kind !== "none",
    local =
      status.kind === "ready" || status.kind === "locked-out"
        ? status.address
        : "";
  const [secret, reveal] = useState(""),
    [busy, lock] = useState(false),
    [msg, report] = useState("");
  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => reveal(""), 60000);
    const hide = () => {
      if (document.hidden) reveal("");
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [secret]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form),
      pin = String(f.get("pin")),
      key = String(f.get("key") || "").trim();
    if (!has && (address || form.querySelector(".import296[open]")) && !key) {
      report(
        t(
          "Informe sua chave de recuperação.",
          "Enter your recovery key.",
          "Escribe tu clave.",
        ),
      );
      return;
    }
    form.reset();
    lock(true);
    report("");
    reveal("");
    try {
      if (!has) checkPin(pin, String(f.get("again")));
      const pk = has ? await vault.unlock(pin) : key;
      const account = await openAccount(pk);
      try {
        const addr = account.toString();
        if ((address && address !== addr) || (local && local !== addr))
          throw new SetupError(
            t(
              "A chave não corresponde ao endereço desta conta.",
              "Key does not match this account.",
              "La clave no corresponde a esta cuenta.",
            ),
          );
        if (!has) {
          try {
            await vault.create(
              account.privateKey().to_string(),
              pin,
              addr,
              !!key,
            );
          } catch {
            throw new SetupError(storageText());
          }
        }
        if (!address) {
          try {
            const { message } = await api("challenge", { expectedUser: uid });
            const signature = account
              .sign(new TextEncoder().encode(message))
              .to_string();
            await api("link", { expectedUser: uid, address: addr, signature });
          } catch (e) {
            if (!has && key && e === 409) vault.wipe();
            throw e;
          }
        }
        if (!address || !has) {
          await refresh();
          return;
        }
        if (
          !document.hidden &&
          form.isConnected &&
          form.closest("details")?.open
        )
          reveal(account.privateKey().to_string());
      } finally {
        account.destroy();
      }
    } catch (x) {
      report(
        x instanceof SetupError
          ? x.message
          : x === 409
            ? t(
                "Carteira já vinculada ou prazo encerrado.",
                "Already linked or expired.",
                "Vínculo existente o vencido.",
              )
            : t(
                "Confira o PIN e a conexão. Se o tempo esgotou, tente novamente.",
                "Check PIN and connection, then retry.",
                "Revisa el PIN y la conexión.",
              ),
      );
    } finally {
      lock(false);
    }
  }
  return (
    <details
      className="wallet"
      open={inline || undefined}
      onToggle={(e) => {
        if (!e.currentTarget.open) reveal("");
      }}
    >
      <summary>
        {!inline && <Fingerprint size={19} />}
        {inline
          ? t("Proteção do saldo", "Balance security", "Protección del saldo")
          : t(
              "Segurança e backup",
              "Security and backup",
              "Seguridad y copia",
            )}{" "}
      </summary>
      {!inline && has && (
        <button type="button" className="light" onClick={closeWallet}>
          {t("Bloquear carteira", "Lock wallet", "Bloquear billetera")}
        </button>
      )}
      <p>
        {t(
          "Use apenas chaves de teste. O PIN e a chave ficam neste aparelho. A senha da Yutu não recupera a carteira.",
          "Only use test keys. PIN and key stay on this device. Resetting your password cannot restore the wallet.",
          "Usa solo claves de prueba. Vincular no transfiere fondos. Los pagos de prueba requieren otra firma. PIN y clave quedan en el dispositivo. La contraseña no recupera la billetera.",
        )}
      </p>
      {(address || local) && (
        <>
          <strong>
            {address
              ? t("Vinculada", "Linked", "Vinculada")
              : t("Somente local", "Local only", "Solo local")}
          </strong>
          <p>{address || local}</p>
        </>
      )}
      {status.kind === "ready" && !status.backedUp && (
        <p>
          {t(
            "Backup pendente. Salve a chave antes de sair.",
            "Backup pending. Save your key before leaving.",
            "Copia pendiente. Guarda la clave antes de salir.",
          )}
        </p>
      )}
      {secret ? (
        <>
          <p>
            {t(
              "Guarde em segurança. Não compartilhe. Visível por 60 segundos.",
              "Store securely. Do not share. Visible for 60 seconds.",
              "Guárdala en un lugar seguro. No la compartas. Visible por 60 segundos.",
            )}
          </p>
          <code className="backup">{secret}</code>
          <button
            onClick={() => {
              vault.markBackedUp();
              reveal("");
            }}
          >
            {t("Guardei o backup", "Backup saved", "Guardé la copia")}
          </button>
          <button className="light" onClick={() => reveal("")}>
            {t("Ocultar", "Hide", "Ocultar")}
          </button>
        </>
      ) : (
        <form onSubmit={submit} autoComplete="off">
          {!address && !has ? (
            <PinFields />
          ) : (
            <>
              {!has && (
                <label>
                  {t(
                    "Chave de recuperação",
                    "Recovery key",
                    "Clave de recuperación",
                  )}
                  <input
                    type="password"
                    name="key"
                    required
                    autoComplete="off"
                    placeholder="APrivateKey1…"
                  />
                </label>
              )}
              <label>
                PIN · 6
                <input
                  type="password"
                  name="pin"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="new-password"
                  required
                />
              </label>
              {!has && (
                <label>
                  {t("Repetir PIN", "Repeat PIN", "Repetir PIN")}
                  <input
                    type="password"
                    name="again"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    autoComplete="new-password"
                    required
                  />
                </label>
              )}
            </>
          )}
          {busy && <WalletProgress />}
          {msg && <p role="alert">{msg}</p>}
          <button disabled={busy}>
            {busy
              ? "…"
              : !address
                ? t("Continuar", "Continue", "Continuar")
                : has
                  ? t("Ver backup", "Show backup", "Ver copia")
                  : t("Restaurar", "Restore", "Restaurar")}
          </button>
        </form>
      )}
    </details>
  );
}

export default function Beta() {
  const [area, setArea] = useState<Area | null>(null);
  const [stage, setStage] = useState<Stage>("welcome");
  useEffect(() => {
    const warm = () => void sdk().catch(() => {});
    warm();
    window.addEventListener("online", warm);
    return () => window.removeEventListener("online", warm);
  }, []);
  function change(next: Stage) {
    if (next === "welcome" && d?.user && !d.user.verified) {
      act("logout");
      return;
    }
    if (next !== stage)
      window.history.pushState(
        { screen: next },
        "",
        next === "welcome" ? "/" : "#" + next,
      );
    setStage(next);
    err("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const pop = () => {
      const screen = location.hash.slice(1);
      setStage(
        screen === "signup" || screen === "login" || screen === "recover"
          ? screen
          : "welcome",
      );
      err("");
    };
    window.addEventListener("popstate", pop);
    pop();
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const [mask, hideBalance] = useState(false);
  const focusTrip = useRef<{ id: string; pass: boolean } | undefined>(
    undefined,
  );
  const previous = useRef<Data | undefined>(undefined);
  const [stale, setStale] = useState(false);

  const [history, archive] = useState(false);

  const [d, set] = useState<Data>(),
    [page, go] = useState(0),
    [error, err] = useState(""),
    [busy, lock] = useState(false),
    [offer, show] = useState<Offer>(),
    [code, write] = useState("");
  useEffect(() => {
    window.scrollTo(0, 0);
    const target = focusTrip.current;
    queuePage.current = 0;
    focusTrip.current = undefined;
    if (page === 1 && target?.id) {
      const item = document.getElementById("trip-" + target.id);
      const voucher = item?.querySelector<HTMLDetailsElement>(".pass18");
      if (target.pass && voucher) {
        voucher.open = true;
        voucher.querySelector("summary")?.focus();
      } else item?.focus();
      item?.scrollIntoView({ block: "start" });
    }
  }, [page]);
  const queuePage = useRef(0),
    requestPage = useRef(0);
  const [protocol, selectProtocol] = useState<{
    uid: string;
    id?: string;
    notice?: number;
  }>();

  const seq = useRef(0);
  const offline = t(
    "Sem confirmação do servidor. Confira o extrato antes de repetir.",
    "Server unavailable. Check activity before retrying.",
    "Sin confirmación. Consulta los movimientos antes de repetir.",
  );
  async function refresh() {
    const n = ++seq.current;
    try {
      const v = await api("view", {
        queuePage: queuePage.current,
        requestPage: requestPage.current,
      });
      if (n !== seq.current) return;
      if (v.network !== "testnet" || v.mode !== "sandbox")
        throw Error("Aleo Testnet required");
      const prior = previous.current;
      previous.current = v;
      queuePage.current = v.queuePage ?? 0;
      requestPage.current = v.requestPage ?? 0;
      if (
        (v.user?.address !== prior?.user?.address &&
          !session.valid(
            "yutu:" + v.mode + ":" + v.user?.id + ":" + v.user?.address,
          )) ||
        v.user?.id !== prior?.user?.id
      )
        closeWallet();
      if (v.user?.id !== prior?.user?.id) {
        selectProtocol(undefined);
        requestPage.current = 0;

        focusTrip.current = undefined;
        archive(false);
        go(0);
        show(undefined);
        write("");
      }
      if (v.user?.verified && location.hash) {
        window.history.replaceState(null, "", "/");
        setStage("welcome");
      }

      setStale(false);
      set(v);
      err((e) => (e === offline ? "" : e));
    } catch {
      if (n === seq.current) {
        setStale(true);
        selectProtocol(undefined);
        err(offline);
      }
    }
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    const online = () => void refresh();
    const disconnected = () => {
      setStale(true);
      selectProtocol(undefined);
      err(offline);
    };
    window.addEventListener("online", online);
    window.addEventListener("focus", online);
    window.addEventListener("offline", disconnected);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", online);
      window.removeEventListener("focus", online);
      window.removeEventListener("offline", disconnected);
    };
  }, [d?.user?.id]);
  async function act(
    a: string,
    p: Record<string, unknown> = {},
    form?: HTMLFormElement,
  ) {
    if (a === "logout") closeWallet();
    if (busy) return;
    lock(true);

    err("");
    try {
      if (a === "register") {
        const pin = String(p.pin ?? ""),
          key = String(p.key ?? "").trim();
        checkPin(pin, String(p.again ?? ""));
        if (form?.querySelector(".import296[open]") && !key)
          throw new SetupError(
            t(
              "Informe sua chave ou feche a opção de importar.",
              "Enter your key or close the import option.",
              "Ingresa la clave o cierra la opción de importar.",
            ),
          );
        const account = await openAccount(key);
        try {
          if (!form?.isConnected || document.hidden)
            throw new SetupError(
              t(
                "Volte ao cadastro e tente de novo.",
                "Please retry signup.",
                "Reintenta el registro.",
              ),
            );
          const { id, message } = await api("signupchallenge", {
            email: p.email,
          });
          if (!form.isConnected || document.hidden)
            throw new SetupError(
              t(
                "Tente novamente com o app aberto.",
                "Retry with the app open.",
                "Reintenta con la aplicación abierta.",
              ),
            );
          const address = account.toString();
          const vault = deviceVault("sandbox", id);
          try {
            await vault.create(
              account.privateKey().to_string(),
              pin,
              address,
              !!key,
            );
          } catch {
            throw new SetupError(storageText());
          }
          const signature = account
            .sign(new TextEncoder().encode(message))
            .to_string();
          try {
            await api("register", {
              name: p.name,
              email: p.email,
              password: p.password,
              accepted: p.accepted,
              signupId: id,
              address,
              signature,
            });
          } catch (e) {
            if (typeof e === "number" && [400, 403, 409, 429, 503].includes(e))
              vault.wipe();
            throw e;
          }
          form.reset();
          await refresh();
          if (previous.current?.user?.id === id && !document.hidden)
            await session
              .access("yutu:sandbox:" + id + ":" + address, () =>
                vault.unlock(pin),
              )
              .catch(() => {});
          return;
        } finally {
          account.destroy();
        }
      }
      const r = await api(a, { ...p, expectedUser: d?.user?.id });

      if (a === "preview") {
        show(r);
        document.querySelector(".qr18")?.removeAttribute("open");
      } else {
        if (a === "privacyrequest") requestPage.current = 0;
        form?.reset();
        if (a === "claim" || a === "reserve") {
          archive(false);
          show(undefined);
          write("");
          go(1);
          window.scrollTo(0, 0);
        }

        if (a === "logout") {
          setStage("welcome");
          window.history.replaceState(null, "", "/");
          set(undefined);
        }
        await refresh();
      }
      return r;
    } catch (e) {
      if (a === "register") {
        if (!(e instanceof SetupError) && typeof e !== "number")
          await refresh();
        err(
          e instanceof SetupError
            ? e.message
            : e === 409
              ? t(
                  "E-mail ou carteira já vinculados, ou cadastro expirado. Confira os dados e tente entrar.",
                  "Email or wallet already used, or signup expired. Try signing in.",
                  "Correo o billetera en uso, o registro vencido. Intenta entrar.",
                )
              : errors[Number(e)] || offline,
        );
        window.scrollTo(0, 0);
        return;
      }
      if (
        [
          "grantstaff",
          "revokestaff",
          "privacyrequest",
          "privacyreview",
          "transferprivacy",
          "clarifyprivacy",
          "withdrawprivacy",
        ].includes(a)
      ) {
        await refresh();
        err(
          e === 429
            ? t(
                "Aguarde um minuto para tentar de novo.",
                "Wait a minute to retry.",
                "Espera un minuto.",
              )
            : a === "privacyrequest" && e === 403
              ? t(
                  "Confira a senha e a conta ativa.",
                  "Check password and active account.",
                  "Revisa la contraseña y la cuenta activa.",
                )
              : t(
                  "Ação não concluída. Confira os dados, permissões e situação atual.",
                  "Action incomplete. Check details, permissions and current status.",
                  "Acción incompleta. Revisa los datos, permisos y estado.",
                ),
        );
        return;
      }

      if (a === "checkin") {
        err(
          e === 422
            ? t(
                "Fora do horário de entrada.",
                "Outside the check-in window.",
                "Fuera del horario de entrada.",
              )
            : t(
                "Voucher inválido, já usado ou de outro operador.",
                "Invalid, used or wrong operator voucher.",
                "Voucher inválido, usado o de otro operador.",
              ),
        );
        return;
      }
      if (
        a === "reserve" &&
        p.chain &&
        [409, 422, 403, 503, 500].includes(Number(e))
      ) {
        await refresh();
        err(
          t(
            "Confira carteiras, cotação, disponibilidade e conexão. Veja Reservas antes de tentar de novo.",
            "Check wallets, quote, availability and connection. Check bookings before retrying.",
            "Revisa billeteras, tasa, plazas y conexión. Consulta las reservas antes de repetir.",
          ),
        );
        return;
      }
      if (a === "podskyc") {
        await refresh();
        err(
          t(
            "Confira a verificação em Depositar.",
            "Check verification under Deposit.",
            "Consulta la verificación en Depositar.",
          ),
        );
        return;
      }
      if (a === "topup" || a === "podspay") {
        await refresh();
        err(
          t(
            "Confira a cotação, o limite e o último pedido em Saldo antes de repetir.",
            "Check the rate, limit and last deposit before retrying.",
            "Consulta la tasa, el límite y el último depósito antes de repetir.",
          ),
        );
        return;
      }
      if (a === "reserve" && e === 409) {
        await refresh();
        err(
          t(
            "Confira as vagas e suas reservas. A saída pode ter esgotado ou já estar reservada.",
            "Check availability and your bookings. This slot may be full or already booked.",
            "Consulta las plazas y tus reservas. Puede estar lleno o ya reservado.",
          ),
        );
        return;
      }
      err(
        a === "create" && p.chain && e === 422
          ? t(
              "Vincule as carteiras de quem vai receber.",
              "Link recipient wallets.",
              "Vincula las billeteras de los destinatarios.",
            )
          : errors[Number(e)] || offline,
      );
    } finally {
      lock(false);
    }
  }
  function submit(a: string) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const f = e.currentTarget,
        p: Record<string, unknown> = Object.fromEntries(new FormData(f));
      if (p.accepted) p.accepted = true;
      if (p.amount)
        p.amount = Math.round(Number(String(p.amount).replace(",", ".")) * 100);
      if (a === "create")
        Object.assign(p, allocation(new FormData(f)), { chain: true });
      if (p.starts) p.starts = Date.parse(p.starts + "-03:00");
      act(a, p, f);
    };
  }
  const u = d?.user,
    hasDesk = !!(u?.admin || u?.staff),
    partner = u?.partner === "approved";
  useEffect(() => {
    if (!u?.verified) return;
    const back = (e: PopStateEvent) => {
      setArea(
        u.admin &&
          e.state?.uid === u.id &&
          e.state?.tab === 5 &&
          Object.prototype.hasOwnProperty.call(areas, e.state?.area)
          ? e.state.area
          : null,
      );
      window.scrollTo(0, 0);
      const tab = e.state?.uid === u.id ? e.state?.tab : 0;
      go(
        [0, 1, 2, 3, ...(partner ? [4] : []), ...(hasDesk ? [5] : [])].includes(
          tab,
        )
          ? tab
          : 0,
      );
      archive(false);
      err("");
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [u?.id, u?.verified, partner, u?.admin, hasDesk]);
  useEffect(() => {
    if ((page === 4 && !partner) || (page === 5 && !hasDesk)) go(0);
  }, [page, partner, hasDesk]);
  const prefix = "yutu:" + d?.mode + ":";
  const preview = (s: string) => {
    const v = s.trim();
    if (!v.startsWith(prefix)) {
      err(errors[404]);
      return;
    }
    act("preview", { id: v.slice(prefix.length) });
  };
  const tabs = [
    t("Início", "Home", "Inicio"),
    t("Reservas", "Bookings", "Reservas"),
    t("Saldo", "Balance", "Saldo"),
    t("Conta", "Account", "Cuenta"),
    t("Parceiro", "Partner", "Socio"),
    u?.admin ? "Admin" : t("Suporte", "Support", "Soporte"),
  ];
  const list =
    d?.bookings?.filter((b) =>
      page === 1
        ? b.buyer &&
          history ===
            [
              "cancelled",
              "expired",
              "released",
              "refunded",
              "settled",
            ].includes(b.state)
        : page === 4
          ? b.merchant || b.hotel
          : !b.buyer &&
            !b.merchant &&
            !b.hotel &&
            ["disputed", "refund_failed"].includes(b.state),
    ) || [];
  if (page === 1 && !history) list.sort((a, b) => a.starts - b.starts);
  const scope15 = "yutu:" + d?.mode + ":" + u?.id + ":" + u?.address;
  const open15 = useOpen(scope15);
  if (!d && !error)
    return (
      <main className="splash15">
        <Brand />
      </main>
    );
  if (!u?.verified) {
    const screen = u ? "verify" : stage;
    return (
      <Welcome
        mailReady={!!d?.mailReady}
        key={screen}
        stage={screen}
        busy={busy || !d}
        change={change}
        submit={submit(stage === "signup" ? "register" : "login")}
        policy={policy()}
        notice={error ? <div role="alert">{error}</div> : null}
        environment={
          !d
            ? t("Conectando…", "Connecting…", "Conectando…")
            : t("sem dinheiro real", "no real money", "sin dinero real")
        }
      >
        {d && (
          <Access
            user={u}
            mailReady={d.mailReady}
            back={() => (u ? act("logout") : change("login"))}
            refresh={refresh}
          />
        )}
      </Welcome>
    );
  }
  if (!d) return null;
  if (!u.address)
    return (
      <main>
        <header>
          <Brand />
          <Languages />
        </header>
        <section>
          <h2>
            {t("Proteja seu saldo", "Protect your balance", "Protege tu saldo")}
          </h2>
          <p>
            {t(
              "Sua conta é de uma versão anterior. Defina um PIN uma única vez ou use o PIN que já tem neste aparelho.",
              "Complete the one-time PIN setup for this older account.",
              "Completa la configuración del PIN de esta cuenta anterior.",
            )}
          </p>
          <LinkedWallet
            inline
            uid={u.id}
            key={u.id}
            mode={d.mode}
            refresh={refresh}
          />
          <button className="light" onClick={() => act("logout")}>
            {t("Sair", "Sign out", "Salir")}
          </button>
        </section>
      </main>
    );
  const choose = (next: Area) => {
    window.history.pushState({ tab: 5, uid: u.id, area: next }, "", "/");
    setArea(next);
    window.scrollTo(0, 0);
  };
  const backDesk = () => {
    if (window.history.state?.area) window.history.back();
    else setArea(null);
  };
  const localStatus = deviceVault(d.mode, u.id).status();
  if (
    (localStatus.kind === "ready" || localStatus.kind === "locked-out") &&
    localStatus.address === u.address &&
    !open15
  )
    return (
      <Unlock15
        key={scope15}
        scope={scope15}
        unlock={(pin) => deviceVault(d.mode, u.id).unlock(pin)}
        logout={() => void act("logout")}
      />
    );
  const depositCard = (
    <>
      {" "}
      {d.aleo &&
        u.address &&
        d.ramp &&
        (d.ramp.live || d.ramp.order || d.ramp.pool) && (
          <PixTopup
            ramp={d.ramp}
            address={u.address}
            act={act}
            disabled={busy || stale}
            hidden={mask}
            Share={Share}
          />
        )}
    </>
  );
  return (
    <main className={`mobile297 tab297-${page}`}>
      <header>
        <Brand />
        <Inbox
          key={u.id + "-" + page}
          onProtocol={(notice) => selectProtocol({ uid: u.id, notice })}
          onWallet={() => {
            window.history.pushState({ tab: 2, uid: u.id }, "", "/");
            go(2);
            window.scrollTo(0, 0);
          }}
          rows={d.notices}
          labels={labels}
          busy={busy}
          act={act}
        />
        <Languages />
      </header>
      {error && (
        <div role="alert" className="error24">
          {error}
          {!stale && (
            <button
              aria-label={t("Fechar aviso", "Dismiss", "Cerrar aviso")}
              onClick={() => err("")}
            >
              ×
            </button>
          )}
        </div>
      )}
      {protocol?.uid === u.id && !stale && (
        <Protocol
          key={protocol.id ?? protocol.notice}
          close={() => selectProtocol(undefined)}
          act={act}
          load={(version) =>
            api("privacydetail", {
              id: protocol.id,
              notice: protocol.notice,
              expectedUser: u.id,
              version,
            })
          }
        />
      )}
      <fieldset disabled={busy || stale}>
        {u && (
          <>
            <nav>
              {tabs.map((name, i) => {
                return (
                  (i < 4 || (i === 4 && partner) || (i === 5 && hasDesk)) && (
                    <button
                      key={i}
                      aria-current={page === i ? "page" : undefined}
                      className={page === i ? "active" : ""}
                      onClick={() => {
                        if (i === 5 && page === 5 && area) {
                          backDesk();
                          return;
                        }
                        if (i !== page)
                          window.history.pushState(
                            { tab: i, uid: u.id },
                            "",
                            "/",
                          );
                        setArea(null);
                        go(i);
                        window.scrollTo(0, 0);
                        if (i === 1) archive(false);
                        err("");
                      }}
                    >
                      <DockIcon index={i} admin={!!u.admin} />
                      <span className="dockLabel17">{name}</span>
                    </button>
                  )
                );
              })}
            </nav>
            {page === 0 ? (
              <>
                <Explore
                  settlement={{
                    canBook: !!d.canBook,
                    rate: d.aleoRate,
                    rateDate: d.rateDate,
                    linked: !!u.address,
                  }}
                  key={u.id}
                  tours={d.catalog}
                  act={act}
                  top={
                    <>
                      <Start
                        name={u.name}
                        rows={d.bookings}
                        labels={labels}
                        open={(id, pass) => {
                          focusTrip.current = { id, pass };
                          archive(false);
                          go(1);
                        }}
                      />
                      <details className="new qr18">
                        <summary>
                          <QR297 size={19} />
                          {t(
                            "Reservar com QR",
                            "Book by QR",
                            "Reservar con QR",
                          )}
                        </summary>
                        <label>
                          {t(
                            "Cole o código do parceiro",
                            "Paste partner code",
                            "Pega el código del socio",
                          )}
                          <input
                            value={code}
                            placeholder={prefix + "…"}
                            onChange={(e) => {
                              write(e.target.value);
                              show(undefined);
                            }}
                          />
                        </label>
                        <button disabled={!code} onClick={() => preview(code)}>
                          {t(
                            "Consultar cobrança",
                            "Review offer",
                            "Ver oferta",
                          )}
                        </button>
                        <label className="upload">
                          {t(
                            "Ler foto do QR",
                            "Scan QR image",
                            "Leer foto del QR",
                          )}
                          <input
                            hidden
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                show(undefined);
                                try {
                                  const s = await scan(f);
                                  write(s);
                                  preview(s);
                                } catch {
                                  err(errors[404]);
                                }
                              }
                            }}
                          />
                        </label>
                      </details>
                      {offer && (
                        <section>
                          <Ticket o={offer} />
                          <p>
                            {offer.seller} ·{" "}
                            {offer.chain
                              ? "USDCx"
                              : t(
                                  "Cancelamento gratuito até o início",
                                  "Free cancellation before start",
                                  "Cancelación gratis antes del inicio",
                                )}
                          </p>
                          <button
                            disabled={!u.address || !d.canSign || !offer.chain}
                            onClick={() => act("claim", { id: offer.id })}
                          >
                            {t(
                              "Reservar e revisar",
                              "Reserve and review",
                              "Reservar y revisar",
                            )}
                          </button>
                        </section>
                      )}
                    </>
                  }
                />
              </>
            ) : (
              page !== 4 && page !== 5 && <h1>{tabs[page]}</h1>
            )}
            {page === 3 && (
              <section className="profile297">
                <details className="identity297">
                  <summary>
                    <span>{u.name.trim().slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong>{u.name}</strong>
                      <small>
                        {t(
                          "Dados da conta",
                          "Account details",
                          "Datos de cuenta",
                        )}
                      </small>
                    </div>
                    <ChevronDown size={18} />
                  </summary>
                  <p>{u.email}</p>
                  <label>
                    ID
                    <input
                      readOnly
                      value={u.id}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                </details>{" "}
                <LinkedWallet
                  key={u.id}
                  mode={d.mode}
                  uid={u.id}
                  address={u.address}
                  refresh={refresh}
                />
                <details className="business297" open={u.partner === "pending"}>
                  <summary>
                    <Store size={19} />
                    {t("Área do parceiro", "Partner area", "Área de socios")}
                  </summary>{" "}
                  <p>
                    {u.business} {labels[u.partner]}
                  </p>
                  {["none", "rejected"].includes(u.partner) && (
                    <form onSubmit={submit("apply")}>
                      <label>
                        {t(
                          "Nome comercial",
                          "Business name",
                          "Nombre comercial",
                        )}
                        <input required name="business" maxLength={80} />
                      </label>
                      <button>
                        {t(
                          "Quero ser parceiro",
                          "Apply as partner",
                          "Quiero ser socio",
                        )}
                      </button>
                    </form>
                  )}
                </details>
                {!stale && (
                  <Privacy
                    key={"privacy" + u.id}
                    act={act}
                    items={d.requests}
                    open={(id) => selectProtocol({ uid: u.id, id })}
                    activeKinds={d.activeKinds}
                    page={d.requestPage}
                    total={d.requestTotal}
                    change={(page) => {
                      requestPage.current = page;
                      void refresh();
                    }}
                  />
                )}
                <PersonalCopy
                  key={u.id}
                  request={() => api("exportdata", { expectedUser: u.id })}
                />
                <Help />
                {policy()}
                <button className="light" onClick={() => act("logout")}>
                  {t("Sair", "Sign out", "Salir")}
                </button>
              </section>
            )}

            {page === 5 && hasDesk && (
              <>
                {!!u.admin && area ? (
                  <div className="opsTitle">
                    <button
                      onClick={backDesk}
                      aria-label={t("Voltar", "Back", "Volver")}
                    >
                      <ArrowLeft size={20} />
                    </button>
                    <h1>{areas[area][1]}</h1>
                  </div>
                ) : (
                  <h1>
                    {u.admin
                      ? t("Administração", "Administration", "Administración")
                      : areas.support[1]}
                  </h1>
                )}
                {!stale && (!u.admin || area === "support") && (
                  <Support
                    key={"desk" + u.id + u.admin}
                    expanded
                    restricted={!u.admin}
                    search={(q) => api("support", { ...q, expectedUser: u.id })}
                  />
                )}
                {!!u.admin && !stale && area === "team" && d.team && (
                  <Team key={"team" + u.id} team={d.team} act={act} />
                )}
                {!!u.admin &&
                  !stale &&
                  area === "privacy" &&
                  d.privacyQueue &&
                  (!d.queueTotal ? (
                    <NoItems
                      text={t(
                        "Nenhum pedido em aberto.",
                        "No open requests.",
                        "No hay solicitudes abiertas.",
                      )}
                    />
                  ) : (
                    <Review
                      key={"review" + u.id}
                      items={d.privacyQueue}
                      open={(id) => selectProtocol({ uid: u.id, id })}
                      page={d.queuePage}
                      total={d.queueTotal}
                      change={(page) => {
                        queuePage.current = page;
                        void refresh();
                      }}
                      act={act}
                    />
                  ))}
                {!!u.admin && !stale && area === "partners" && (
                  <>
                    {d.pending.length > 0 ? (
                      <h3 className="pending13">
                        {t(
                          "Aguardando aprovação",
                          "Awaiting approval",
                          "Por aprobar",
                        )}{" "}
                        · {d.pending.length}
                      </h3>
                    ) : !d.dashboard?.partners.length ? (
                      <NoItems
                        text={t(
                          "Nenhum parceiro cadastrado.",
                          "No partners yet.",
                          "Sin socios registrados.",
                        )}
                      />
                    ) : null}
                    {d.pending.map((p) => (
                      <section key={p.id}>
                        <h3>{p.business}</h3>
                        <p>
                          {p.name} · {p.email}
                        </p>
                        <button
                          disabled={p.id === u.id}
                          onClick={() => act("approve", { id: p.id })}
                        >
                          {t("Aprovar", "Approve", "Aprobar")}
                        </button>
                        <button
                          className="light"
                          onClick={() => act("reject", { id: p.id })}
                        >
                          {t("Recusar", "Reject", "Rechazar")}
                        </button>
                      </section>
                    ))}
                  </>
                )}
                {!!u.admin && !stale && d.dashboard && (
                  <Control
                    area={area}
                    choose={choose}
                    counts={{
                      privacy: d.queueTotal,
                      partners: d.pending.length,
                      disputes: list.length,
                    }}
                    data={d.dashboard}
                    uid={u.id}
                    act={act}
                  />
                )}
              </>
            )}
            {page === 4 && partner && (
              <>
                <Panel
                  key={u.id}
                  data={d}
                  business={u.business}
                  tours={d.catalog}
                  act={act}
                >
                  <Manage key={u.id} tours={d.catalog} act={act} scan={scan} />
                </Panel>
                <Payouts rows={d.bookings} hidden={mask} />
              </>
            )}
            {page === 4 && partner && !d.canBook && (
              <p>
                {t(
                  "Novas cobranças indisponíveis.",
                  "New charges unavailable.",
                  "Nuevos cobros no disponibles.",
                )}
              </p>
            )}
            {page === 4 && partner && d.canBook && (
              <details className="new">
                <summary>
                  <QR297 size={19} />{" "}
                  {t("Nova cobrança", "New offer", "Nuevo cobro")}
                </summary>
                <form onSubmit={submit("create")}>
                  <label>
                    {t("Passeio", "Tour", "Excursión")}
                    <input required name="title" maxLength={80} />
                  </label>
                  <label>
                    {t("Início", "Start", "Inicio")} · Brasília
                    <input required type="datetime-local" name="starts" />
                  </label>
                  {amountInput}
                  <Allocation />

                  <button>
                    {t(
                      "Gerar QR em USDCx",
                      "Create USDCx QR",
                      "Crear QR en USDCx",
                    )}
                  </button>
                </form>
              </details>
            )}
            {page === 1 && (
              <div className="chips">
                <button aria-pressed={!history} onClick={() => archive(false)}>
                  {t("Em andamento", "Active", "En curso")}
                </button>
                <button aria-pressed={history} onClick={() => archive(true)}>
                  {t("Histórico", "History", "Historial")}
                </button>
              </div>
            )}
            {page === 4 && partner && list.length > 0 && (
              <h2 className="heading298">
                {t("Reservas", "Bookings", "Reservas")}
              </h2>
            )}
            {(page === 1 ||
              page === 4 ||
              (page === 5 && !!u.admin && !stale && area === "disputes")) &&
              (!list.length ? (
                page === 1 ? (
                  <div className="empty297 trips297">
                    <span>
                      <Tickets size={36} strokeWidth={1.6} />
                    </span>
                    <h2>
                      {history
                        ? t(
                            "Sem reservas anteriores",
                            "No past bookings",
                            "Sin reservas anteriores",
                          )
                        : t(
                            "Nenhuma reserva ativa",
                            "No active bookings",
                            "Sin reservas activas",
                          )}
                    </h2>
                    <p>
                      {history
                        ? t(
                            "Suas reservas encerradas aparecerão aqui.",
                            "Completed bookings will appear here.",
                            "Aquí verás tus reservas anteriores.",
                          )
                        : t(
                            "Quando reservar um passeio, veja aqui os detalhes e o QR de embarque.",
                            "Once you book, find trip details and your boarding QR here.",
                            "Al reservar, verás los detalles y el QR de embarque aquí.",
                          )}
                    </p>
                    <button
                      onClick={() => {
                        window.history.pushState(
                          { tab: 0, uid: u.id },
                          "",
                          "/",
                        );
                        go(0);
                        window.scrollTo(0, 0);
                      }}
                    >
                      <Compass size={18} />
                      {t(
                        "Explorar passeios",
                        "Explore tours",
                        "Explorar paseos",
                      )}
                    </button>
                  </div>
                ) : page === 4 ? null : (
                  <NoItems
                    text={t(
                      "Nenhuma disputa em aberto.",
                      "No open disputes.",
                      "Sin disputas abiertas.",
                    )}
                  />
                )
              ) : (
                list.map((b) => {
                  const s = b.state,
                    past = Date.now() >= b.starts;

                  return (
                    <section key={b.id} id={"trip-" + b.id} tabIndex={-1}>
                      {b.trip && (
                        <img className="cover18" alt="" src={b.trip.photo} />
                      )}
                      <strong>{labels[s]}</strong>
                      <Ticket o={b} />
                      {b.trip && b.checked && b.buyer && s === "released" && (
                        <Rate id={b.id} score={b.score} act={act} />
                      )}
                      {b.trip && (
                        <div>
                          <p>
                            {b.trip.adults}{" "}
                            {t("adulto(s)", "adult(s)", "adulto(s)")} ·{" "}
                            {b.trip.children}{" "}
                            {t("criança(s)", "child(ren)", "niño(s)")} ·{" "}
                            {b.trip.duration} min
                          </p>
                          <b>{b.trip.meeting}</b>
                          {(s === "reserved" || s === "draft") && (
                            <p>
                              {t("Pague até", "Pay by", "Paga antes de")}{" "}
                              {date(b.trip.until)}
                            </p>
                          )}
                        </div>
                      )}
                      {b.checked && (
                        <p className="stamp">✓ Check-in · {date(b.checked)}</p>
                      )}
                      {b.voucher && (
                        <details
                          className="pass18"
                          onToggle={(e) => {
                            if (e.currentTarget.open)
                              e.currentTarget
                                .querySelector("img")
                                ?.scrollIntoView({ block: "center" });
                          }}
                        >
                          <summary>
                            {t(
                              "Mostrar voucher",
                              "Show voucher",
                              "Ver voucher",
                            )}
                          </summary>
                          <p>
                            {t(
                              "Apresente na chegada. Válido uma vez para todo o grupo.",
                              "Show on arrival. One use for the whole group.",
                              "Presenta al llegar. Un solo uso para todo el grupo.",
                            )}
                          </p>
                          <Share code={b.voucher} />
                        </details>
                      )}

                      <p>
                        {b.seller} · #{b.id.slice(-8)}
                      </p>
                      {page === 4 && b.merchant && s === "open" && !past && (
                        <Share code={prefix + b.id} />
                      )}
                      {b.buyer &&
                        b.chain &&
                        b.trip?.active &&
                        ["draft", "reserved"].includes(s) &&
                        (d.ramp?.live ||
                          (d.ramp?.pods && d.ramp.pool?.rate)) && (
                          <button className="light" onClick={() => go(2)}>
                            {t(
                              "Depositar por Pix · o prazo da reserva continua",
                              "Buy USDCx with Pix · no hold extension",
                              "Comprar USDCx con Pix · no extiende la reserva",
                            )}
                          </button>
                        )}
                      {b.trip &&
                      !b.trip.active &&
                      ["draft", "reserved"].includes(s) ? (
                        <p role="status">
                          {t(
                            "Vendas pausadas pelo parceiro. Pagamento indisponível.",
                            "Sales paused. Payment unavailable.",
                            "Ventas pausadas. Pago no disponible.",
                          )}
                        </p>
                      ) : b.chain ? (
                        <Network
                          deliveries={d.ramp?.deliveries}
                          key={u.id + b.id}
                          chain={b.chain}
                          checked={!!b.checked}
                          until={b.trip?.until}
                          id={b.id}
                          state={s}
                          past={past}
                          uid={u.id}
                          mode={d.mode}
                          address={u.address || ""}
                          api={api}
                          t={t}
                          refresh={refresh}
                        />
                      ) : null}
                    </section>
                  );
                })
              ))}
            {page === 2 && (
              <>
                {d.aleo && u.address && (
                  <section className="funds297">
                    <Network
                      deliveries={d.ramp?.deliveries}
                      key={u.id + u.address}
                      rate={d.aleoRate}
                      hidden={mask}
                      hide={hideBalance}
                      uid={u.id}
                      mode={d.mode}
                      address={u.address}
                      api={api}
                      t={t}
                      refresh={refresh}
                    />
                  </section>
                )}
                {localStatus.kind === "none" && (
                  <details className="restore297" open={!u.address}>
                    <summary>
                      <Fingerprint size={20} />
                      {t(
                        "Recupere o acesso neste aparelho",
                        "Restore access here",
                        "Recupera el acceso aquí",
                      )}
                    </summary>
                    <LinkedWallet
                      inline
                      uid={u.id}
                      mode={d.mode}
                      address={u.address}
                      refresh={refresh}
                    />
                  </details>
                )}

                {d.aleo && u.address && d.out && (
                  <SendFunds
                    deposit={depositCard}
                    key={u.id + u.address}
                    uid={u.id}
                    address={u.address}
                    rate={d.aleoRate}
                    mode={d.mode}
                    out={d.out}
                    api={api}
                    refresh={refresh}
                    deliveries={d.ramp?.deliveries}
                    hidden={mask}
                    Share={Share}
                  />
                )}
                {localStatus.kind === "ready" && !localStatus.backedUp && (
                  <button className="light backup298" onClick={() => go(3)}>
                    {t(
                      "Salvar backup em Conta",
                      "Save a backup in Account",
                      "Guardar copia en Cuenta",
                    )}
                  </button>
                )}
                {!d.out && depositCard}
                <Payouts rows={d.bookings} hidden={mask} />
              </>
            )}
          </>
        )}
      </fieldset>
    </main>
  );
}

function Unlock15({
  scope,
  unlock,
  logout,
}: {
  scope: string;
  unlock: (pin: string) => Promise<string>;
  logout: () => void;
}) {
  const [waiting, wait] = useState(false),
    [failed, fail] = useState(false);
  return (
    <main className="gate15">
      <Brand />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (waiting) return;
          const pin = String(new FormData(form).get("pin") || "");
          form.reset();
          wait(true);
          fail(false);
          try {
            await session.access(scope, () => unlock(pin));
          } catch {
            fail(true);
            form.querySelector("input")?.focus();
          } finally {
            wait(false);
          }
        }}
      >
        <LockKeyhole size={30} />
        <h1>{t("Digite seu PIN", "Enter your PIN", "Ingresa tu PIN")}</h1>
        <input
          autoFocus
          required
          name="pin"
          type="password"
          aria-label="PIN"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          pattern="[0-9]{6}"
          readOnly={waiting}
        />
        {failed && (
          <small role="alert">
            {t(
              "Confira o PIN e tente novamente em instantes.",
              "Check your PIN and try again shortly.",
              "Revisa tu PIN e inténtalo en unos instantes.",
            )}
          </small>
        )}
        <button disabled={waiting}>
          {waiting ? "…" : t("Desbloquear", "Unlock", "Desbloquear")}
        </button>
        <button
          disabled={waiting}
          type="button"
          className="light"
          onClick={logout}
        >
          {t("Sair da conta", "Sign out", "Cerrar sesión")}
        </button>
      </form>
    </main>
  );
}
