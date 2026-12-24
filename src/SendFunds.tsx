import TransferPage from "./TransferPage";
import { session } from "./WalletAccess";
import { checkFee } from "./wallet/fee";
import { TOKEN_PROGRAM } from "./wallet/pay";
import { useRef, useState, type FormEvent, type ComponentType } from "react";
import {
  Banknote,
  ScanQrCode,
  Send,
  QrCode,
  ImageUp,
  ScanLine,
  KeyRound,
} from "lucide-react";
import { t, money, date } from "./language";
import { tokens } from "./quote";
import { flushSync } from "react-dom";
import { CameraScan, scan } from "./Scan";
import { pixKey, readPix, units } from "./pixRead";
import { Vault } from "./wallet/keystore";
import { scanForTransfer, browserFetcher, sdkCrypto } from "./wallet/balance";
import {
  readiness,
  sendToTreasury,
  sdkMerkleProof,
  type FeeMode,
} from "./wallet/pay";
import { buildEncrypted } from "./wallet/prover";
type Order = {
  id: string;
  kind: "aleo" | "pix";
  units: number;
  cents?: number;
  dest: string;
  treasury?: string;
};
export type Out = {
  signing: boolean;
  pix?: { treasury: string; destination: string };
  fee: FeeMode;
  history: (Order & {
    created: number;
    state: string;
    tx?: string;
    refund?: string;
  })[];
};
const sent = t("Aceita na Aleo", "Accepted on Aleo", "Aceptada en Aleo");
const states: Record<string, string> = {
  accepted: sent,
  paid: t("Pix confirmado", "Pix confirmed", "Pix confirmado"),
  review: t(
    "Verificar envio antes de repetir",
    "Check before retrying",
    "Revisar antes de repetir",
  ),
  refunded: t("USDCx devolvido", "USDCx returned", "USDCx devuelto"),
  checking: t("Aguardando Efí", "Awaiting Efí", "Esperando Efí"),
  refund: t("Devolução pendente", "Refund pending", "Devolución pendiente"),
};
export function SendFunds({
  deposit,
  out,
  uid,
  address,
  mode,
  rate,
  api,
  refresh,
  deliveries,
  hidden,
  Share,
}: {
  deposit?: React.ReactNode;
  out: Out;
  uid: string;
  address: string;
  mode: string;
  rate?: number;
  api: (a: string, p: object) => Promise<any>;
  refresh: () => Promise<void>;
  deliveries?: string[];
  hidden: boolean;
  Share: ComponentType<{ code: string }>;
}) {
  const scope = "yutu:" + mode + ":" + uid + ":" + address;
  const [tab, select] = useState(""),
    [method, choose] = useState("key"),
    [dest, write] = useState(""),
    [value, amount] = useState(""),
    [fixed, freeze] = useState(false),
    [recipient, setRecipient] = useState(""),
    [sentId, track] = useState(""),
    [quote, setQuote] = useState<number>(),
    [review, show] = useState<Order>(),
    [msg, note] = useState(""),
    [busy, lock] = useState(false);
  const imageBar = useRef<HTMLDivElement>(null);
  const destination = useRef<HTMLInputElement>(null);
  const image = useRef<HTMLInputElement>(null);
  const pix = tab === "pix",
    pending = out.history.some(
      (o) => !["accepted", "paid", "refunded", "rejected"].includes(o.state),
    );
  const sendPix = t("Enviar Pix", "Send Pix", "Enviar Pix"),
    sendAleo = t("Enviar USDCx", "Send USDCx", "Enviar USDCx");
  function reset() {
    setRecipient("");
    track("");
    setQuote(undefined);
    write("");
    amount("");
    freeze(false);
    show(undefined);
    note("");
    choose("key");
  }
  const beforeCamera = useRef("");
  function openScanner() {
    beforeCamera.current = tab;
    reset();
    select("pix");
    choose("camera");
  }
  function returnToPix() {
    requestAnimationFrame(() =>
      imageBar.current?.scrollIntoView({ block: "start" }),
    );
  }
  function read(raw: string) {
    reset();
    try {
      const qr = readPix(raw);
      if (qr.dynamic) {
        note(
          t(
            "Use um QR Pix estático.",
            "Dynamic QR unavailable in sandbox.",
            "QR dinámico no disponible.",
          ),
        );
        return;
      }
      write(pixKey(raw));
      setRecipient(
        (qr.name || "")
          .replace(
            /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
            "",
          )
          .trim()
          .slice(0, 25),
      );
      if (qr.amount !== undefined) {
        amount((qr.amount / 100).toFixed(2).replace(".", ","));
        freeze(true);
      }
      note(
        t(
          "Chave extraída do QR. Confira antes de enviar.",
          "Check the extracted key.",
          "Revisa la clave leída.",
        ),
      );
    } catch {
      note(t("QR Pix inválido.", "Invalid Pix QR.", "QR Pix inválido."));
    }
  }
  const entry = out.history.find((x) => x.id === (sentId || review?.id));
  const blocked =
    pending ||
    !out.signing ||
    !!(
      review?.kind === "pix" &&
      (!out.pix ||
        !rate ||
        rate !== quote ||
        out.pix.destination !== review.dest ||
        out.pix.treasury !== review.treasury)
    );
  function leave() {
    if (busy) return;
    if (sentId || entry) {
      reset();
      select("");
      window.scrollTo(0, 0);
    } else {
      show(undefined);
      note("");
      returnToPix();
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || pending || sentId || (review && blocked)) return;
    const form = e.currentTarget;
    note("");
    if (!review) {
      setQuote(rate);
      try {
        const n = units(value, pix ? 2 : 6),
          target = dest.trim();
        if (pix) {
          if (!rate || !out.pix || target !== out.pix.destination || n > 2000)
            throw Error();
          show({
            kind: "pix",
            id: crypto.randomUUID(),
            cents: n,
            units: Math.ceil((n * 1e6) / rate),
            dest: target,
            treasury: out.pix.treasury,
          });
        } else {
          if (target === address || !/^aleo1[a-z0-9]{58}$/.test(target))
            throw Error();
          const { Address } = await import("@provablehq/sdk/testnet.js");
          Address.from_string(target).free();
          show({
            kind: "aleo",
            id: crypto.randomUUID(),
            units: n,
            dest: target,
          });
        }
      } catch {
        note(
          pix
            ? t(
                "Confira a chave de teste e o valor até R$ 20.",
                "Check the sandbox key and amount up to R$20.",
                "Revisa la clave de prueba y el valor hasta R$20.",
              )
            : t(
                "Confira o endereço Aleo de outra carteira e o valor.",
                "Check the other Aleo address and amount.",
                "Revisa la otra dirección Aleo y el valor.",
              ),
        );
      }
      return;
    }

    form.reset();
    lock(true);
    const prefix = "yutu:" + mode + ":" + uid + ":";
    const vault = new Vault({
      getItem: (k) => localStorage.getItem(prefix + k),
      setItem: (k, v) => localStorage.setItem(prefix + k, v),
      removeItem: (k) => localStorage.removeItem(prefix + k),
    });
    let submitted = false;
    try {
      const status = vault.status();
      if (status.kind !== "ready" || status.address !== address) throw Error();
      const getKey = await session.access(scope, async () => {
        throw Error("Locked");
      });
      const active = () => {
        if (!form.isConnected) throw Error("Closed");
        return getKey();
      };
      const crypto = await sdkCrypto(active());
      const micro = BigInt(review.units),
        to = review.treasury ?? review.dest;
      note(
        t("Consultando a rede…", "Checking network…", "Consultando la red…"),
      );
      const b = await scanForTransfer(
        {
          address,
          crypto,
          fetcher: (path) => {
            active();
            return browserFetcher()(path);
          },
          deliveries,
        },
        micro,
        out.fee === "feemaster",
      ).finally(() => crypto.done());
      const ready = readiness({
        amount: micro,
        tokens: b.tokens,
        privateTotal: b.privateMicro,
        credits: b.creditsMicro,
        config: { enabled: true, fee: out.fee },
        treasury: to,
      });
      if (!ready.ok) {
        note(ready.reason);
        return;
      }
      active();
      const required = await checkFee(
        out.fee,
        address,
        TOKEN_PROGRAM,
        "transfer_private",
      );
      if (required) {
        note(
          t(
            "Saldo de ALEO insuficiente. Taxa estimada",
            "Insufficient ALEO. Estimated fee",
            "ALEO insuficiente. Tarifa estimada",
          ) +
            " · " +
            tokens(required) +
            " ALEO",
        );
        return;
      }
      active();
      note(
        t("Assinando no aparelho…", "Signing locally…", "Firmando localmente…"),
      );
      await sendToTreasury(
        {
          http: async (path, init) => {
            active();
            const a = path.endsWith("pubkey") ? "sendkey" : "sendsubmit";
            if (a === "sendsubmit") {
              submitted = true;
              track(review!.id);
            }
            const body = await api(a, {
              ...review,
              source: address,
              expectedUser: uid,
              ...JSON.parse(init?.body || "{}"),
            });
            return { status: 200, json: async () => body };
          },
          buildEncrypted: (options) =>
            buildEncrypted({ ...options, privateKey: active() }),
          merkleProof: sdkMerkleProof,
        },
        {
          privateKey: active(),
          address,
          treasury: to,
          amount: micro,
          record: ready.record,
          fee: ready.fee,
        },
      );
      track(review.id);
    } catch {
      note(
        submitted
          ? t(
              "Confira o histórico antes de repetir.",
              "Check history before retrying.",
              "Consulta el historial antes de repetir.",
            )
          : t(
              "Confira a conexão e a carteira vinculada.",
              "Check network and wallet.",
              "Revisa tu conexión y billetera.",
            ),
      );
    } finally {
      if (submitted) window.dispatchEvent(new Event("wallet-spent"));
      await refresh();
      lock(false);
    }
  }
  return (
    <section className="out292">
      {pending ? (
        <small>
          {t(
            "Aguarde a conclusão do envio anterior.",
            "Wait for your previous transfer.",
            "Espera el envío anterior.",
          )}
        </small>
      ) : out.signing && (!out.pix || !rate) ? (
        <small>
          {t(
            "Pix indisponível no momento.",
            "Pix is currently unavailable.",
            "Pix no disponible.",
          )}
        </small>
      ) : (
        !out.signing && (
          <small>
            {t(
              "Envios indisponíveis. Você pode receber USDCx.",
              "Sending unavailable. You can receive USDCx.",
              "Envíos no disponibles. Puedes recibir USDCx.",
            )}
          </small>
        )
      )}
      <fieldset disabled={busy}>
        {!pix && (
          <button
            type="button"
            className="scan299"
            disabled={pending || !out.signing || !out.pix || !rate}
            onClick={openScanner}
          >
            <ScanQrCode size={22} />
            {t("Escanear Pix", "Scan Pix", "Escanear Pix")}
          </button>
        )}
        <div ref={imageBar} className="ways292">
          {[
            ["pix", sendPix],
            ["aleo", sendAleo],
            ["receive", t("Receber", "Receive", "Recibir")],
          ].map(([key, label]) => (
            <button
              type="button"
              key={key}
              disabled={
                key !== "receive" &&
                (pending ||
                  !out.signing ||
                  (key === "pix" && (!out.pix || !rate)))
              }
              aria-pressed={tab === key}
              onClick={() => {
                reset();
                select(tab === key ? "" : key);
                if (tab !== key) {
                  const node = imageBar.current;
                  requestAnimationFrame(() =>
                    node?.scrollIntoView({ block: "start" }),
                  );
                }
              }}
            >
              {key === "receive" ? (
                <QrCode />
              ) : key === "pix" ? (
                <Banknote />
              ) : (
                <Send />
              )}
              {label}
            </button>
          ))}
          {deposit}
        </div>
        {tab === "receive" ? (
          <>
            <div className="receive298">
              <h3>{t("Receber USDCx", "Receive USDCx", "Recibir USDCx")}</h3>
              <small>
                {t(
                  "Somente na rede de testes da Aleo.",
                  "Aleo test network only.",
                  "Solo en la red de prueba Aleo.",
                )}
              </small>
            </div>
            <Share code={address} />
          </>
        ) : (
          tab &&
          out.signing &&
          (!pix || (!!out.pix && !!rate)) &&
          !review &&
          !sentId &&
          !pending && (
            <form onSubmit={submit}>
              <h3>
                {pix
                  ? t(
                      "Como quer pagar?",
                      "How would you like to pay?",
                      "¿Cómo quieres pagar?",
                    )
                  : t("Para quem?", "Who’s receiving it?", "¿Para quién?")}
              </h3>
              <>
                {pix && (
                  <>
                    <div className="ways292">
                      <button
                        type="button"
                        aria-pressed={method === "camera"}
                        onClick={openScanner}
                      >
                        <ScanLine />
                        {t("Escanear", "Scan", "Escanear")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          reset();
                          image.current?.click();
                        }}
                      >
                        <ImageUp />
                        {t("Imagem", "Image", "Imagen")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={method === "key"}
                        onClick={reset}
                      >
                        <KeyRound />
                        {t("Chave Pix", "Pix key", "Clave Pix")}
                      </button>
                    </div>
                    <input
                      hidden
                      type="file"
                      accept="image/*"
                      ref={image}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) {
                          lock(true);
                          try {
                            read(await scan(f));
                          } catch {
                            read("");
                          } finally {
                            lock(false);
                          }
                        }
                      }}
                    />
                    {method === "camera" && (
                      <CameraScan
                        accept={(raw) => {
                          read(raw);
                          returnToPix();
                        }}
                        onClose={() => {
                          reset();
                          select(beforeCamera.current);
                        }}
                        onImage={() => {
                          flushSync(reset);
                          image.current?.click();
                          returnToPix();
                        }}
                        onKey={() => {
                          flushSync(reset);
                          returnToPix();
                          destination.current?.focus({ preventScroll: true });
                        }}
                      />
                    )}
                  </>
                )}
                {method !== "camera" && (
                  <>
                    <label>
                      {pix
                        ? t(
                            "Chave Pix ou Pix Copia e Cola",
                            "Pix key or paste code",
                            "Clave Pix o código",
                          )
                        : t(
                            "Endereço Aleo do destinatário",
                            "Recipient Aleo address",
                            "Dirección Aleo de destino",
                          )}
                      <input
                        required
                        autoComplete="off"
                        spellCheck={false}
                        ref={destination}
                        placeholder={pix ? "Pix" : "aleo1…"}
                        maxLength={pix ? 1024 : 63}
                        value={dest}
                        onChange={(e) => {
                          const s = e.target.value;
                          if (pix && s.trim().startsWith("000201")) read(s);
                          else {
                            setRecipient("");
                            write(s);
                            note("");
                            if (fixed) {
                              freeze(false);
                              amount("");
                            }
                          }
                        }}
                      />
                    </label>
                    <label>
                      {t("Valor", "Amount", "Valor")} · {pix ? "R$" : "USDCx"}
                      <input
                        required
                        inputMode="decimal"
                        placeholder="0,00"
                        value={value}
                        readOnly={fixed}
                        onChange={(e) => amount(e.target.value)}
                      />
                    </label>
                    {pix && (
                      <small>
                        {out.pix
                          ? t(
                              "Somente a chave de teste da Efí. Até R$ 20.",
                              "Test key only. R$20 max.",
                              "Solo clave de prueba. Máximo R$20.",
                            )
                          : t(
                              "Efí indisponível. Nenhum USDCx será debitado.",
                              "Efí unavailable. No debit.",
                              "Efí no disponible. Sin débito.",
                            )}
                      </small>
                    )}
                    <button disabled={pix && !out.pix}>
                      {t("Revisar envio", "Review transfer", "Revisar envío")}
                    </button>
                  </>
                )}
              </>
            </form>
          )
        )}
      </fieldset>
      {(review || entry) && (
        <TransferPage
          key={review?.id || entry?.id}
          order={review ?? entry!}
          entry={entry}
          submitted={!!sentId}
          recipient={review ? recipient : undefined}
          rate={quote}
          fee={out.fee}
          busy={busy}
          blocked={blocked}
          message={msg}
          close={leave}
          submit={submit}
        />
      )}
      {!review && !sentId && msg && <p role="status">{msg}</p>}
      {out.history.length > 0 && (
        <details open={pending}>
          <summary>
            {t("Últimos envios", "Recent transfers", "Últimos envíos")}
          </summary>
          {out.history.map((o) => (
            <div key={o.id}>
              <b>
                {o.kind === "pix" ? "Pix" : "USDCx"} ·{" "}
                {states[o.state] ??
                  t("Em processamento", "Processing", "En proceso")}
              </b>
              <small>
                {date(o.created)}{" "}
                {!hidden && (
                  <>
                    {" "}
                    ·{" "}
                    {o.cents
                      ? money(o.cents)
                      : tokens(BigInt(o.units)) + " USDCx"}{" "}
                    · {o.dest.slice(0, 6)}…{o.dest.slice(-4)}
                  </>
                )}
              </small>
              <button
                type="button"
                className="receipt16"
                disabled={busy}
                onClick={() => {
                  reset();
                  select("");
                  track(o.id);
                }}
              >
                {t("Ver detalhes", "View details", "Ver detalles")}
              </button>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
