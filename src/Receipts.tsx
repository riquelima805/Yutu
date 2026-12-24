import { lang } from "./language";
export const format = (n: number) =>
  (n / 1e6).toLocaleString(lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }) + " USDCx";
