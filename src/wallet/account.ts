// Aleo account helpers on top of @provablehq/sdk 0.13.2 (testnet build).
// The SDK is imported lazily so the first paint does not wait on the wasm.
// Keys are handled as strings only here; callers must not log or persist the private key
// in clear. Call the returned `done()` to zeroize WASM memory once strings are extracted.

export type NewAccount = {
  privateKey: string; // APrivateKey1…
  viewKey: string; // AViewKey1…
  address: string; // aleo1…
};

async function sdk() {
  return import("@provablehq/sdk/testnet.js");
}

function read(account: { privateKey(): { to_string(): string }; viewKey(): { to_string(): string }; address(): { to_string(): string }; destroy(): void }): NewAccount {
  try {
    return {
      privateKey: account.privateKey().to_string(),
      viewKey: account.viewKey().to_string(),
      address: account.address().to_string(),
    };
  } finally {
    account.destroy();
  }
}

export async function createAccount(): Promise<NewAccount> {
  const { Account } = await sdk();
  return read(new Account());
}

// Throws if the string is not a valid Aleo private key.
export async function importAccount(privateKey: string): Promise<NewAccount> {
  const { Account } = await sdk();
  const trimmed = privateKey.trim();
  if (!trimmed.startsWith("APrivateKey1")) throw new Error("A chave privada começa com APrivateKey1");
  let account;
  try {
    account = new Account({ privateKey: trimmed });
  } catch {
    throw new Error("Chave privada inválida");
  }
  return read(account);
}

export async function isValidAddress(address: string): Promise<boolean> {
  const { Account } = await sdk();
  return Account.isValidAddress(address);
}
