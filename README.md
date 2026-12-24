# Yutu

**Demo:** https://yotoo.site

Yutu is a web app for booking tours and experiences, paid in **USDCx** on the **Aleo** network. The traveler books, the amount is held in an escrow contract, and it is split between the partners and the platform.

> The current demo runs on **testnet**, with no real money.

## Screens

<p align="center">
  <img src="1000169021.png" width="240" alt="Home screen">
  <img src="1000169022.png" width="240" alt="Bookings">
  <img src="1000169023.png" width="240" alt="Balance in reais and USDCx">
</p>

## What the app does

- Partners request access, and an administrator approves them.
- Bookings are paid in USDCx and held in the contract.
- The price includes a 10% platform fee.

## On-ramp: how funds get in

The on-ramp brings USDC to the user's wallet as private USDCx:

```
Fiat
  → USDC (Base)
  → Circle CCTP → Arc
  → Circle xReserve → USDCx in the Aleo treasury
  → private transfer → user's wallet
```

It runs in a separate process and only completes the order after the network confirms it.

In real use, deposits go **only through Pods** (`PIX_RAMP=pods`): the user pays by Pix and receives USDCx.

The `pool` mode exists only for testing. It uses a test USDC reserve, for authorized addresses.

## Fiat and USDCx: how payment works

**Deposit (Pix → USDCx):** the user enters an amount in reais and pays by Pix. Pods confirms the payment and the on-ramp delivers USDCx to the wallet.

**Booking (USDCx):** the tour is paid in USDCx, directly into the escrow on Aleo.

**Withdrawal (USDCx → Pix):** handled by Efí (`PIX_OUT=efi` and `npm run pix`):

1. The user sends private USDCx to the withdrawal treasury.
2. The server checks the amount received on the network.
3. Efí sends the Pix.
4. If the Pix is not completed, the USDCx is refunded.

In the demo, deposits and withdrawals use the test environments.

## How to run

Requirements: **Node.js 24**.

```bash
git clone https://github.com/riquelima805/Yutu.git
cd Yutu
npm ci
cp .env.example .env   # fill in before starting
npm run build
npm start              # port 4000
```

In another terminal, if you're using the on-ramp:

```bash
npm run ramp
```

### Main `.env` variables

| Variable | Purpose |
|---|---|
| `ORIGIN` | Public address with HTTPS |
| `SMTP_*` | Sends the signup code |
| `PROVABLE_API_KEY`, `PROVABLE_CONSUMER_ID` | Delegated proving on Aleo |
| `TEST_PLATFORM_ADDRESS`, `TEST_ARBITER_COMMITMENT` | Booking contract |
| `PIX_RAMP`, `POOL_ADDRESSES` | On-ramp mode and who can use it |
| `BRIDGE_EVM_*`, `TREASURY_*` | Test bridge wallets |

## Production

Use HTTPS. Node listens only on `127.0.0.1:4000`, so put a proxy (for example, Nginx) in front of it. Keep the `data/` folder, where the database lives.

## Tests

```bash
npm test
npm run test:wallet
```
