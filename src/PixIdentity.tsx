import { ShieldCheck, Clock3, CircleHelp, LockKeyhole } from "lucide-react";
import { t } from "./language";

export function PixIdentity({
  status,
  disabled,
  start,
}: {
  status: string;
  disabled: boolean;
  start: () => void;
}) {
  const first = status === "start",
    retry = status === "retry",
    waiting = ["creating", "queued", "pending"].includes(status);
  const Icon = first ? ShieldCheck : waiting ? Clock3 : CircleHelp;
  return (
    <div className="pixIdentity" role="status">
      <div className="identityIcon">
        <Icon size={32} strokeWidth={1.7} />
      </div>
      <strong>
        {first
          ? t(
              "Ative o Pix de teste",
              "Activate test Pix",
              "Activa Pix de prueba",
            )
          : waiting
            ? t(
                "Verificação em andamento",
                "Verification in progress",
                "Verificación en curso",
              )
            : retry
              ? t(
                  "Consulta interrompida",
                  "Check interrupted",
                  "Consulta interrumpida",
                )
              : status === "unavailable"
                ? t("Pix indisponível", "Pix unavailable", "Pix no disponible")
                : t(
                    "Verificação não concluída",
                    "Verification incomplete",
                    "Verificación incompleta",
                  )}
      </strong>
      <p>
        {first
          ? t(
              "A Pods vai verificar um perfil de teste. Você não precisa enviar documentos ou tirar uma selfie.",
              "Pods will verify a test profile. No documents or selfie needed.",
              "Pods verificará un perfil de prueba. No necesitas documentos ni una selfie.",
            )
          : waiting
            ? t(
                "Pode fechar esta tela. Volte em Depositar para acompanhar.",
                "You can close this screen. Return to Deposit to check progress.",
                "Puedes cerrar esta pantalla. Vuelve a Depositar para ver el progreso.",
              )
            : retry
              ? t(
                  "Consulte a Pods de novo para continuar com o mesmo perfil.",
                  "Check with Pods again to continue with the same profile.",
                  "Consulta a Pods de nuevo para continuar con el mismo perfil.",
                )
              : status === "unavailable"
                ? t(
                    "Tente mais tarde ou confira seu acesso com a equipe.",
                    "Try later or check access with support.",
                    "Inténtalo más tarde o consulta con soporte.",
                  )
                : t(
                    "Fale com a equipe do Yutu para revisar o acesso ao Pix.",
                    "Contact Yutu support to review Pix access.",
                    "Contacta con el equipo de Yutu para revisar tu acceso a Pix.",
                  )}
      </p>
      {first && (
        <div className="identityNote">
          <LockKeyhole size={17} />
          <span>
            {t(
              "Enviamos à Pods apenas CPF e e-mail gerados para o teste e o endereço da carteira de teste.",
              "Only a generated test CPF, a test email and a test wallet address are sent to Pods.",
              "Solo enviamos a Pods un CPF y un correo de prueba generados y la dirección de la billetera de prueba.",
            )}
          </span>
        </div>
      )}
      {(first || retry) && (
        <button type="button" disabled={disabled} onClick={start}>
          {first
            ? t(
                "Verificar com a Pods",
                "Verify with Pods",
                "Verificar con Pods",
              )
            : t("Consultar novamente", "Check again", "Volver a consultar")}
        </button>
      )}
    </div>
  );
}
