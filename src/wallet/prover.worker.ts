// Pedaço 4b: builds and encrypts proving requests off the main thread, so the screen does not freeze
// for the ~6–13 s that authorizing transfer_private / fund_booking takes. The private key arrives in
// one message, is used for one request and is not kept.
import { sdkBuildEncrypted } from "./pay.ts";

type Req = { id: number; args: Parameters<typeof sdkBuildEncrypted>[0] };

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, args } = e.data;
  try {
    const ciphertext = await sdkBuildEncrypted(args);
    (self as unknown as Worker).postMessage({ id, ciphertext });
  } catch (x) {
    (self as unknown as Worker).postMessage({ id, error: x instanceof Error ? x.message : String(x) });
  } finally {
    args.privateKey = "";
  }
};
