export const lang = localStorage.getItem("yutu-idioma") || "pt";
export const t = (pt: string, en: string, es: string) =>
  lang === "en" ? en : lang === "es" ? es : pt;
document.documentElement.lang = lang;
export const money = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    n / 100,
  );
export const date = (n: number) =>
  new Date(n).toLocaleString(t("pt-BR", "en-US", "es-ES"), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }) + " BRT";
