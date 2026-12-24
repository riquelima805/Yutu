export type Journey = {
  id: string;
  title: string;
  state: string;
  starts: number;
  buyer: boolean;
  voucher?: string;
  checked?: number;
  trip?: { photo?: string; meeting: string; duration: number; until: number };
  chain?: unknown;
};
export type Movement = {
  id: string;
  kind: string;
  at: number;
  amount: number;
  ref?: string;
};
export function upcoming(rows: Journey[], now: number) {
  return rows
    .filter((b) => {
      if (!b.buyer || (b.chain && !b.trip) || b.checked) return false;
      if (b.state === "reserved" || b.state === "draft")
        return Math.min(b.starts, b.trip?.until ?? Infinity) > now;
      if (b.state === "paying") return b.starts > now;
      return (
        b.state === "paid" &&
        (b.starts > now ||
          (!!b.voucher && b.starts + (b.trip?.duration ?? 240) * 60000 > now))
      );
    })
    .sort((a, b) => a.starts - b.starts);
}
export function movements(entries: Movement[], filter: string) {
  return entries.filter((e) =>
    filter === "in" ? e.amount > 0 : filter === "out" ? e.amount < 0 : true,
  );
}
