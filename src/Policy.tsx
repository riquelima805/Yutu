import { FileText } from "lucide-react";
import { t } from "./language";
export function policy() {
  return (
    <details>
      <summary>
        <FileText className="policyIcon297" size={19} />
        {t(
          "Termos e privacidade",
          "Terms and privacy",
          "Términos y privacidad",
        )}{" "}
      </summary>
      <p>
        {t(
          "Administradores podem consultar operações e tentativas por referência parcial. O servidor registra consultas e pedidos de resumo. Em Conta → Meus dados, baixe um resumo pessoal. Acompanhe pedidos em Minha privacidade.",
          "Admins may check operations and attempts by partial reference. Searches and summary requests are logged. Download your summary in Account → My data. Track requests under My privacy.",
          "Los administradores pueden consultar operaciones e intentos por referencia parcial. Se registran consultas y solicitudes de resumen. Descarga el resumen en Cuenta → Mis datos. Consulta tus solicitudes en Mi privacidad.",
        )}
      </p>
      <p>
        {t(
          "Na recarga de teste, o servidor guarda pedido, carteira e transações. Ao ativar o depósito Pix, a Pods recebe CPF e e-mail gerados para teste e um endereço EVM de teste. O Yutu guarda o vínculo da conta com o perfil, a carteira e o estado da verificação. Ao depositar, a Pods recebe também o valor e a referência do perfil. O saldo vem da reserva de teste da Yutu. O servidor guarda revisões, códigos internos, contas, valores e horários. O histórico inclui tentativas de consulta e notificações de pagamento. O leitor processa imagens Pix no aparelho. Não use dados reais.",
          "Test top-ups store orders, wallets and transactions. For Pix activation, Pods receives a generated test CPF and email and a test wallet address. Yutu stores the account link to the profile, wallet and review status. Deposits also share the amount and profile ID with Pods. Yutu supplies the test funds. The server stores transfer reviews, internal codes, accounts, amounts and timestamps. History includes status checks and payment notices. Pix images are read locally. Use test data only.",
          "Las recargas de prueba guardan pedido, billetera y transacciones. Al activar Pix, Pods recibe un CPF y un correo generados para la prueba y una dirección de prueba. Yutu vincula la cuenta al perfil, la billetera y el estado. Al depositar, Pods recibe el importe y la referencia del perfil. Yutu aporta el saldo de prueba. El servidor guarda revisiones, códigos internos, cuentas, importes y fechas. El historial incluye consultas y avisos de pago. Las imágenes Pix se leen en el dispositivo. Usa datos ficticios.",
        )}
      </p>
      <p>
        {t(
          "Ambiente de testes. Use dados fictícios. Nenhum Pix, dinheiro, criptoativo ou passeio real. O preço inclui 10% da Yutu. A cotação é informada antes de reservar. O valor em reais usa a referência USD/BRL do BCB, sem conversão. O PIN desbloqueia a carteira enquanto o app permanece aberto em primeiro plano. Cada operação exige confirmação. O saldo privado pode ser parcial. A rede Aleo usa prazos por bloco, pode liberar após o prazo e registra valores e estados públicos. A Provable recebe consultas e provas. No envio, a Yutu registra destino, valor e hash. A Efí recebe a chave e o valor do Pix de homologação após o pagamento em USDCx à tesouraria.",
          "Testing only. Use fictional data. No real tours, cash, Pix or crypto. Price includes the 10% Yutu fee. BRL estimates use the BCB USD/BRL reference. Unlock lasts while the app stays in the foreground. Confirm each operation. No conversion or cash-out. Private balance may be partial. Aleo uses block deadlines, allows release after expiry and publishes amounts and states. Provable receives queries and proofs. Yutu stores the destination, amount and hash. Efí receives the test Pix key and amount after USDCx reaches treasury.",
          "Solo pruebas. Usa datos ficticios. Sin tours, dinero, Pix ni cripto reales. El precio incluye la comisión del 10% de Yutu. La estimación usa la referencia USD/BRL del BCB. El desbloqueo dura mientras la app está en primer plano. Confirma cada operación. Sin conversión ni retiro. El saldo privado puede ser parcial. Aleo usa plazos por bloques, permite liberar tras el plazo y publica montos y estados. Provable recibe consultas y pruebas. Yutu guarda destino, valor y hash. Efí recibe la clave Pix y el valor cuando llega USDCx a tesorería.",
        )}
      </p>
      <p>
        {t(
          "Para reservas em reais, antes do início, cancele sem multa com reembolso integral ao saldo de teste. Depois, peça revisão antes de liberar. A liberação encerra a reserva no beta.",
          "For BRL bookings, cancel before the start for a full test balance refund. Afterwards request review before release. Release closes the beta booking.",
          "En reservas en reales, cancela antes del inicio con reembolso total al saldo de prueba. Después pide revisión antes de liberar. La liberación cierra la reserva del beta.",
        )}
      </p>
      <p>
        {t(
          "As fotos e os dados da experiência ficam visíveis no catálogo. Publique apenas imagens autorizadas e sem dados pessoais. Compartilhe o voucher apenas com o operador. O servidor registra o horário da entrada e a conta que validou o grupo.",
          "Experience details and photos appear in the catalog. Use authorized images without personal information. Share vouchers only with the operator. The server records check-in time and the validating account.",
          "Las fotos y datos aparecen en el catálogo. Usa imágenes autorizadas sin datos personales. Comparte el voucher solo con el operador. El servidor registra la hora y la cuenta que validó el grupo.",
        )}
      </p>
      <p>
        {t(
          "O perfil comercial é público no catálogo. A nota fica ligada à reserva e aparece no catálogo apenas na média e na contagem. As notificações ficam na conta. O e-mail é usado para acesso e recuperação. Ao criar a conta, o app gera uma carteira de teste ou importa a que você escolher. O servidor registra o endereço público vinculado. A chave privada fica protegida pelo PIN neste navegador. Salve o backup em Conta antes de trocar de aparelho ou apagar dados. O e-mail recupera o acesso à conta, mas não recupera a chave. O serviço de e-mail processa o endereço e o código. O servidor guarda conta, aceite, favoritos, pedidos, extrato e ações até a limpeza manual do beta. Administradores revisam solicitações e disputas. O código revela a oferta a quem o recebe. A sessão usa cookie por 12 horas. O idioma fica neste aparelho. Em Conta → Minha privacidade, peça acesso, correção ou exclusão. A transferência de atendimento entre administradores é registrada. Pedidos, esclarecimentos e respostas ficam até a limpeza manual, sem prazo automático. Atendentes consultam valores, horários e estados pelo final do pedido. As consultas são registradas.",
          "Business profiles are public in the catalog. Ratings are linked to bookings. Only averages and counts are shown publicly. Notices are stored in your account. Email is used for access and recovery. Signup generates or imports a test wallet. The server stores its public address. The PIN protects the private key in this browser. Back it up in Account before switching devices or clearing data. Email cannot recover the key. The mail service processes your address and code. The server retains accounts, acceptance, favorites, orders, ledger and actions until manual beta cleanup. Admins review applications and disputes. Anyone with a code can view the offer. Session cookie lasts 12 hours. Language stays on device. Request access, correction or deletion under Account → My privacy. Reviewer transfers are logged. Tickets, clarifications and replies remain until manual cleanup. Staff can look up amounts, times and status by request ending. Searches are logged.",
          "El perfil comercial es público en el catálogo. Las notas se vinculan a la reserva y solo se publica el promedio y el total. Los avisos se guardan en la cuenta. El correo se usa para acceso y recuperación. El registro genera o importa una billetera de prueba. El servidor guarda la dirección pública. El PIN protege la clave privada en este navegador. Guárdala en Cuenta antes de cambiar de dispositivo o borrar datos. El correo no recupera la clave. El servicio de correo procesa tu dirección y código. El servidor guarda cuenta, aceptación, favoritos, pedidos, movimientos y acciones hasta la limpieza manual. Administradores revisan solicitudes y disputas. El código permite ver la oferta. Cookie de sesión de 12 horas. Idioma local. Solicita acceso, corrección o eliminación en Cuenta → Mi privacidad. Se registran las transferencias entre administradores. Solicitudes, aclaraciones y respuestas permanecen hasta la limpieza manual. Los agentes consultan importes, horas y estados por final del pedido. Las búsquedas quedan registradas.",
        )}
      </p>
    </details>
  );
}
