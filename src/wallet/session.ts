// One wallet per tab, fixed lifetime. No PIN or session key is written to storage.
export const SESSION_MS = 120000;
export function makeSession(
  now = Date.now,
  hidden = () => false,
  onLock = () => {},
  foregroundOnly = false,
) {
  let key = "",
    owner = "",
    until = 0,
    epoch = 0,
    timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());
  const lock = () => {
    epoch++;
    clearTimeout(timer);
    key = "";
    owner = "";
    until = 0;
    onLock();
    notify();
  };
  function valid(id: string) {
    return !!key && owner === id && now() < until && !hidden();
  }
  async function access(id: string, unlock: () => Promise<string>) {
    if (hidden() || !id) throw Error("Locked");
    if (!valid(id)) {
      lock();
      const start = epoch;
      const secret = await unlock();
      if (!secret || start !== epoch || hidden()) throw Error("Locked");
      key = secret;
      owner = id;
      until = foregroundOnly ? Infinity : now() + SESSION_MS;
      if (!foregroundOnly) timer = setTimeout(lock, SESSION_MS);
      notify();
    }
    const ticket = epoch;
    return () => {
      if (ticket !== epoch || !valid(id)) throw Error("Locked");
      return key;
    };
  }
  return {
    access,
    valid,
    lock,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
