import { useSyncExternalStore } from "react";
import { makeSession } from "./wallet/session";
import { stopProver } from "./wallet/prover";
import { t } from "./language";
export const session = makeSession(
  Date.now,
  () => document.hidden,
  stopProver,
  true,
);
export function closeWallet() {
  session.lock();
  document
    .querySelectorAll<HTMLInputElement>("input[type=password]")
    .forEach((el) => {
      el.value = "";
    });
}
window.addEventListener("pagehide", closeWallet);
document.addEventListener("freeze", closeWallet);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) closeWallet();
});
window.addEventListener("storage", (e) => {
  if (!e.key || e.key.startsWith("yutu:")) closeWallet();
});
export function useOpen(id: string) {
  return useSyncExternalStore(session.subscribe, () => session.valid(id));
}
export function WalletAccess({ scope }: { scope: string }) {
  const open = useOpen(scope);
  return open ? (
    <div className="lock293">
      <small>
        {t(
          "Carteira desbloqueada",
          "Wallet unlocked",
          "Billetera desbloqueada",
        )}
      </small>
      <button type="button" onClick={closeWallet} className="light">
        {t("Bloquear", "Lock", "Bloquear")}
      </button>
    </div>
  ) : (
    <label>
      PIN
      <input
        name="pin"
        required
        pattern="[0-9]{6}"
        inputMode="numeric"
        type="password"
        autoComplete="off"
      />
      <small>
        {t(
          "Desbloqueia até sair do aplicativo.",
          "Unlocks until you leave the app.",
          "Desbloquea hasta salir de la app.",
        )}
      </small>
    </label>
  );
}
