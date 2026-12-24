# Yutu

**Demo:** https://yotoo.site

Yutu é um app web para reservar passeios e experiências, com pagamento em **USDCx** na rede **Aleo**. O viajante reserva, o valor fica protegido em um contrato de escrow e é dividido entre os parceiros e a plataforma.

> A demo atual roda em **testnet**, sem dinheiro real.

## Telas

<p align="center">
  <img src="1000169021.png" width="240" alt="Tela inicial">
  <img src="1000169022.png" width="240" alt="Reservas">
  <img src="1000169023.png" width="240" alt="Saldo em reais e USDCx">
</p>

## O que o app faz

- Parceiros pedem acesso, e um administrador aprova.
- Reserva paga em USDCx e guardada no contrato.
- O preço inclui 10% de taxa da plataforma.

## Rampa: como o saldo entra

A rampa leva USDC até a carteira do usuário como USDCx privado:

```
Fiat
  → USDC (Base)
  → Circle CCTP → Arc
  → Circle xReserve → USDCx na tesouraria Aleo
  → transferência privada → carteira do usuário
```

Ela roda em um processo separado e só conclui o pedido depois da confirmação na rede.

No uso real, a entrada é **somente pela Pods** (`PIX_RAMP=pods`): o usuário paga por Pix e recebe USDCx.

O modo `pool` existe apenas para testes. Ele usa uma reserva de USDC de teste, para endereços autorizados.

## Fiat e USDCx: como é o pagamento

**Entrada (Pix → USDCx):** o usuário informa o valor em reais e paga por Pix. A Pods confirma o pagamento e a rampa entrega o USDCx na carteira.

**Reserva (USDCx):** o passeio é pago em USDCx, direto para o escrow na Aleo.

**Saída (USDCx → Pix):** feita pela Efí (`PIX_OUT=efi` e `npm run pix`):

1. O usuário envia USDCx privado para a tesouraria de saída.
2. O servidor confere o valor recebido na rede.
3. A Efí envia o Pix.
4. Se o Pix não for realizado, o USDCx é devolvido.

Na demo, a entrada e a saída usam os ambientes de teste.

## Como rodar

Requisitos: **Node.js 24**.

```bash
git clone https://github.com/riquelima805/Yutu.git
cd Yutu
npm ci
cp .env.example .env   # preencha antes de iniciar
npm run build
npm start              # porta 4000
```

Em outro terminal, se for usar a rampa:

```bash
npm run ramp
```

### Principais variáveis do `.env`

| Variável | Para que serve |
|---|---|
| `ORIGIN` | Endereço público com HTTPS |
| `SMTP_*` | Envio do código de cadastro |
| `PROVABLE_API_KEY`, `PROVABLE_CONSUMER_ID` | Provas delegadas na Aleo |
| `TEST_PLATFORM_ADDRESS`, `TEST_ARBITER_COMMITMENT` | Contrato de reservas |
| `PIX_RAMP`, `POOL_ADDRESSES` | Modo da rampa e quem pode usar |
| `BRIDGE_EVM_*`, `TREASURY_*` | Carteiras de teste da ponte |

## Produção

Use HTTPS. O Node escuta apenas em `127.0.0.1:4000`, então coloque um proxy (por exemplo, Nginx) na frente. Preserve a pasta `data/`, onde fica o banco.

## Testes

```bash
npm test
npm run test:wallet
```
