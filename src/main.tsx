import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./beta.css";
import App from "./Beta";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() => console.warn("Yutu offline unavailable"));
  });
}
