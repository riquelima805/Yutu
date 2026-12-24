import { CircleHelp } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "./language";
type Prompt = Event & { prompt: () => Promise<void> };
let offer: Prompt | undefined;
window.addEventListener("appinstalled", () => {
  offer = undefined;
  window.dispatchEvent(new Event("yutuinstall"));
});
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  offer = e as Prompt;
  window.dispatchEvent(new Event("yutuinstall"));
});
export function Help() {
  const [ready, set] = useState(!!offer);
  useEffect(() => {
    const update = () => set(!!offer);
    window.addEventListener("yutuinstall", update);
    return () => window.removeEventListener("yutuinstall", update);
  }, []);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  return (
    <details className="new help22">
      <summary>
        <CircleHelp size={19} />
        {t(
          "Ajuda e instalação",
          "Help and installation",
          "Ayuda e instalación",
        )}
      </summary>
      <h3>{t("Pedido pendente", "Pending request", "Solicitud pendiente")}</h3>
      <p>
        {t(
          "Em Saldo, abra Detalhes do pedido. Se demorar, informe ao suporte a hora e o número do pedido. Não repita a operação nem compartilhe PIN, chave ou QR.",
          "Open Order details in Balance. If delayed, give support the time and order number. Do not repeat or share PIN, key or QR.",
          "En Saldo, abre Detalles del pedido. Si tarda, indica la hora y el número al soporte. No repitas ni compartas PIN, clave o QR.",
        )}
      </p>
      <h3>
        {t("Envio interrompido", "Interrupted transfer", "Envío interrumpido")}
      </h3>
      <p>
        {t(
          "Volte a Saldo. Confira o ID nos comprovantes antes de repetir. Uma revisão ainda aberta pode ser confirmada ou descartada por 15 minutos. A câmera fecha ao trocar de aplicativo.",
          "Return to Balance and check receipt IDs before retrying. Reviews can be confirmed or discarded for 15 minutes. The camera closes when switching apps.",
          "Vuelve a Saldo y revisa los comprobantes antes de repetir. Puedes confirmar o descartar durante 15 minutos. La cámara se cierra al cambiar de aplicación.",
        )}
      </p>
      <h3>
        {t(
          "Yutu na tela inicial",
          "Yutu on your home screen",
          "Yutu en tu pantalla de inicio",
        )}
      </h3>
      {standalone ? (
        <p>
          {t(
            "Aberto como aplicativo.",
            "Running as an app.",
            "Abierto como aplicación.",
          )}
        </p>
      ) : ready ? (
        <button
          onClick={async () => {
            const p = offer;
            offer = undefined;
            set(false);
            try {
              await p?.prompt();
            } catch {}
          }}
        >
          {t("Instalar Yutu", "Install Yutu", "Instalar Yutu")}
        </button>
      ) : (
        <p>
          {t(
            "Abra por HTTPS e procure Instalar ou Adicionar à tela de início no menu do navegador ou em Compartilhar. O app precisa de internet.",
            "Open via HTTPS and look for Install or Add to Home Screen in your browser or Share menu. Internet required.",
            "Abre por HTTPS y busca Instalar o Añadir a inicio en el navegador o en Compartir. Requiere internet.",
          )}
        </p>
      )}
      <h3>
        {t("Reserva e voucher", "Booking and voucher", "Reserva y voucher")}
      </h3>
      <p>
        {t(
          "Reserve pelo catálogo ou QR do parceiro. Revise o total e confirme. Após o pagamento, abra Reservas e mostre o voucher ao guia uma única vez para o grupo.",
          "Book from the catalog or partner QR. Review and confirm. After payment, show the voucher from Bookings once per group.",
          "Reserva por catálogo o QR del socio. Revisa y confirma. Después del pago, muestra el voucher en Reservas una vez por grupo.",
        )}
      </p>
      <h3>
        {t(
          "Cancelar ou pedir revisão",
          "Cancel or request review",
          "Cancelar o pedir revisión",
        )}
      </h3>
      <p>
        {t(
          "Confira na reserva os prazos do contrato Aleo em blocos. Consulte o contrato para verificar a devolução.",
          "Check the Aleo block deadlines and refund status in the contract.",
          "Consulta los plazos en bloques y el reembolso en el contrato Aleo.",
        )}
      </p>
      <h3>{t("Saldo e códigos", "Balance and codes", "Saldo y códigos")}</h3>
      <p>
        {t(
          "Em Receber, copie seu endereço ou compartilhe o QR. Use apenas USDCx da rede de testes da Aleo.",
          "In Receive, copy your address or share the QR. Use USDCx on the Aleo test network only.",
          "En Recibir, copia tu dirección o comparte el QR. Usa solo USDCx de la red de prueba Aleo.",
        )}
      </p>
    </details>
  );
}
