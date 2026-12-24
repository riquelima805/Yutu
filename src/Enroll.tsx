import { loadCore, ModuleIssue, loadedPercent } from "./wallet/core";
import { useSyncExternalStore } from "react";
import { LockKeyhole } from "lucide-react";
import { t } from "./language";
import { Vault, isValidPin } from "./wallet/keystore";

export function deviceVault(mode: string, id: string) {
  const prefix = "yutu:" + mode + ":" + id + ":";
  return new Vault({
    getItem: (k) => localStorage.getItem(prefix + k),
    setItem: (k, v) => {
      localStorage.setItem(prefix + k, v);
      if (localStorage.getItem(prefix + k) !== v) throw Error("storage");
    },
    removeItem: (k) => localStorage.removeItem(prefix + k),
  });
}
export class SetupError extends Error {}
export const storageText = () =>
  t(
    "Não foi possível salvar neste aparelho. Use HTTPS e permita o armazenamento do site.",
    "Use HTTPS and enable site storage.",
    "Usa HTTPS y permite el almacenamiento.",
  );
export const sdk = async () => {
  await loadCore();
  return import("@provablehq/sdk/testnet.js");
};
const subscribe = (f: () => void) => {
  window.addEventListener("wallet-load", f);
  return () => window.removeEventListener("wallet-load", f);
};
export function WalletProgress() {
  const pct = useSyncExternalStore(subscribe, loadedPercent);
  if (!pct) return null;
  return (
    <small className="load297" role="status">
      {pct === 100
        ? t(
            "Módulo Aleo carregado",
            "Aleo module loaded",
            "Módulo Aleo cargado",
          )
        : pct === 96
          ? t(
              "Preparando a carteira…",
              "Preparing wallet…",
              "Preparando billetera…",
            )
          : t("Carregando carteira", "Loading wallet", "Cargando billetera") +
            " · " +
            pct +
            "%"}
    </small>
  );
}
function diagnostic(e: unknown) {
  const code =
    e instanceof ModuleIssue
      ? e.message
      : e instanceof RangeError
        ? "MEMORY"
        : "SDK";
  const message =
    code === "HTTPS"
      ? t(
          "Abra o site por HTTPS.",
          "Open the site over HTTPS.",
          "Abre el sitio por HTTPS.",
        )
      : code === "CSP"
        ? t(
            "A política do site ou navegador bloqueou WebAssembly.",
            "WebAssembly was blocked by site or browser policy.",
            "La política de seguridad bloqueó WebAssembly.",
          )
        : ["MEMORY", "WASM", "COMPILE"].includes(code)
          ? t(
              "O navegador não conseguiu iniciar WebAssembly. Tente uma versão atual do Chrome ou Firefox.",
              "WebAssembly could not start. Try an updated Chrome or Firefox.",
              "No se pudo iniciar WebAssembly. Prueba Chrome o Firefox actualizado.",
            )
          : code === "SDK"
            ? t(
                "Falha ao iniciar a carteira. Recarregue a página sem apagar os dados.",
                "Wallet initialization failed. Reload without clearing site data.",
                "Recarga la página sin borrar datos.",
              )
            : code === "TIME" || code === "FETCH"
              ? t(
                  "O carregamento parou. Tente novamente sem fechar esta página.",
                  "Loading stopped. Retry without closing this page.",
                  "La carga se detuvo. Inténtalo de nuevo.",
                )
              : t(
                  "A hospedagem não entregou o módulo esperado. Confira a publicação da pasta dist.",
                  "The server did not deliver the expected module. Check the dist deployment.",
                  "El servidor no entregó el módulo esperado. Revisa la publicación de dist.",
                );
  return new SetupError(message + " [ALEO-" + code + "]");
}
export async function walletSDK() {
  let timer = 0;
  const stalled = new Promise<never>((_, reject) => {
    let last = loadedPercent(),
      at = Date.now();
    timer = window.setInterval(() => {
      if (last !== loadedPercent()) {
        last = loadedPercent();
        at = Date.now();
      }
      if (Date.now() - at > 65000)
        reject(new ModuleIssue(last === 100 ? "SDK" : "TIME"));
    }, 1000);
  });
  try {
    return await Promise.race([sdk(), stalled]);
  } catch (e) {
    throw diagnostic(e);
  } finally {
    clearInterval(timer);
  }
}
export function checkPin(pin: string, again: string) {
  if (!isValidPin(pin) || pin !== again)
    throw new SetupError(
      t(
        "Digite o mesmo PIN de 6 números nos dois campos.",
        "Enter the same six-digit PIN twice.",
        "Repite el mismo PIN de 6 números.",
      ),
    );
}
export async function openAccount(key: string) {
  const { Account } = await walletSDK();
  try {
    return key ? new Account({ privateKey: key }) : new Account();
  } catch {
    if (!key) throw diagnostic(new ModuleIssue("SDK"));
    throw new SetupError(
      t(
        "Chave de recuperação inválida. Use a chave privada Aleo completa, começando com APrivateKey1.",
        "Enter your full Aleo private key starting with APrivateKey1.",
        "Usa la clave privada completa que empieza con APrivateKey1.",
      ),
    );
  }
}
export function PinFields() {
  return (
    <>
      <div className="pin296">
        <label>
          PIN
          <span className="input19">
            <LockKeyhole />
            <input
              name="pin"
              type="password"
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder={t("6 números", "6 digits", "6 números")}
              autoComplete="new-password"
            />
          </span>
        </label>
        <label>
          {t("Repetir PIN", "Repeat PIN", "Repetir PIN")}
          <span className="input19">
            <input
              name="again"
              type="password"
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="••••••"
              autoComplete="new-password"
            />
          </span>
        </label>
      </div>
      <small>
        {t(
          "O PIN protege seu saldo neste aparelho. Guarde uma cópia de recuperação em Conta antes de trocar de celular.",
          "Your PIN protects your balance here. Save a backup in Account before changing devices.",
          "El PIN protege tu saldo aquí. Guarda una copia en Cuenta antes de cambiar de teléfono.",
        )}
      </small>
      <details
        className="import296"
        onToggle={(e) => {
          const input = e.currentTarget.querySelector("input")!;
          input.required = e.currentTarget.open;
          if (!e.currentTarget.open) input.value = "";
        }}
      >
        <summary>
          {t(
            "Já tenho uma carteira Aleo",
            "I have an Aleo wallet",
            "Ya tengo una billetera Aleo",
          )}
        </summary>
        <label>
          {t(
            "Chave privada de teste",
            "Test private key",
            "Clave privada de prueba",
          )}
          <span className="input19">
            <input
              type="password"
              autoComplete="off"
              name="key"
              placeholder="APrivateKey1…"
            />
          </span>
        </label>
        <small>
          {t(
            "Use apenas uma chave de teste. Ela fica neste aparelho.",
            "Test keys only. Stored on this device.",
            "Solo claves de prueba. Se guarda en este dispositivo.",
          )}
        </small>
      </details>
    </>
  );
}
