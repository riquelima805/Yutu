import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Globe2,
  Mail,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { PinFields, WalletProgress } from "./Enroll";
import { lang, t } from "./language";
export type Stage = "welcome" | "login" | "signup" | "recover" | "verify";
export function Languages() {
  return (
    <label className="languages">
      <Globe2 size={16} />
      <select
        aria-label={t("Idioma", "Language", "Idioma")}
        value={lang}
        onChange={(e) => {
          localStorage.setItem("yutu-idioma", e.target.value);
          location.reload();
        }}
      >
        <option value="pt">PT</option>
        <option value="en">EN</option>
        <option value="es">ES</option>
      </select>
    </label>
  );
}
export function Brand() {
  return (
    <strong className="brand19" aria-label="Yutu">
      Yutu
    </strong>
  );
}
export function Welcome({
  stage,
  change,
  children,
  submit,
  policy,
  notice,
  environment,
  busy,
  mailReady,
}: {
  stage: Stage;
  change: (next: Stage) => void;
  children?: ReactNode;
  submit: (e: FormEvent<HTMLFormElement>) => void;
  policy?: ReactNode;
  notice?: ReactNode;
  environment: string;
  busy: boolean;
  mailReady: boolean;
}) {
  const [show, reveal] = useState(false);
  const first = stage === "welcome",
    signup = stage === "signup";
  const enter = t("Entrar", "Sign in", "Entrar"),
    create = t("Criar conta", "Create account", "Crear cuenta");
  return (
    <main className={"access19 " + (first ? "welcome19" : "form19")}>
      <div className="scene19" aria-hidden="true">
        <div className="sea19" />
        <svg
          className="route19"
          viewBox="0 0 400 160"
          preserveAspectRatio="none"
          fill="none"
        >
          <path
            d="M-10 40C70 8 84 139 200 93 S298 6 349 42 S325 89 310 54 S370 8 425 21"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray="4 7"
          />
          <circle cx="200" cy="93" r="9" fill="currentColor" opacity=".22" />
          <circle cx="200" cy="93" r="4.2" fill="currentColor" />
        </svg>
      </div>
      <header>
        {first ? (
          <Brand />
        ) : (
          <button
            type="button"
            className="back19"
            aria-label={t("Voltar", "Back", "Volver")}
            onClick={() => change(stage === "recover" ? "login" : "welcome")}
          >
            <ArrowLeft size={21} />
          </button>
        )}
        {!first && <Brand />}
        <Languages />
      </header>
      {first ? (
        <div className="intro19">
          <h1>
            {t("Seu próximo", "Your next", "Tu próximo")}
            <br />
            {t("passeio", "tour", "paseo")}{" "}
            <em>{t("começa aqui.", "starts here.", "empieza aquí.")}</em>
          </h1>
          <p>
            {t(
              "Descubra experiências locais, reserve seu lugar e leve o voucher no celular.",
              "Find local experiences, book your spot and keep your voucher on your phone.",
              "Descubre experiencias locales, reserva tu lugar y lleva el voucher en tu celular.",
            )}
          </p>
          <div className="entryActions">
            <button
              disabled={busy}
              className="mint19"
              onClick={() => change("login")}
            >
              {enter}
              <ArrowRight size={20} />
            </button>
            <button
              disabled={busy || !mailReady}
              className="outline19"
              onClick={() => change("signup")}
            >
              {create}
            </button>
          </div>
          {notice}
          {!mailReady && !busy && (
            <small>
              {t(
                "Cadastro e recuperação indisponíveis. Contas verificadas podem entrar.",
                "Registration and recovery unavailable. Verified accounts can sign in.",
                "Registro y recuperación no disponibles. Las cuentas verificadas pueden entrar.",
              )}
            </small>
          )}
        </div>
      ) : (
        <div className="sheet19">
          <fieldset disabled={busy}>
            {notice}
            {!mailReady && !busy && (
              <small>
                {t(
                  "Cadastro e recuperação indisponíveis. Contas verificadas podem entrar.",
                  "Registration and recovery unavailable. Verified accounts can sign in.",
                  "Registro y recuperación no disponibles. Las cuentas verificadas pueden entrar.",
                )}
              </small>
            )}
            {stage === "login" || signup ? (
              <form key={stage} onSubmit={submit}>
                <h1>
                  {signup
                    ? t(
                        "Crie sua conta",
                        "Create your account",
                        "Crea tu cuenta",
                      )
                    : t(
                        "Boas-vindas de volta",
                        "Welcome back",
                        "Te damos la bienvenida",
                      )}
                </h1>
                <p>
                  {signup
                    ? t(
                        "Uma conta para viajar e oferecer passeios.",
                        "One account for travelers and partners.",
                        "Una cuenta para viajar y ofrecer paseos.",
                      )
                    : t(
                        "Entre com o e-mail da sua conta Yutu.",
                        "Sign in with your Yutu email.",
                        "Entra con el correo de tu cuenta Yutu.",
                      )}
                </p>
                {signup && (
                  <label>
                    {t("Nome", "Name", "Nombre")}
                    <span className="input19">
                      <UserRound />
                      <input
                        name="name"
                        placeholder={t("Seu nome", "Your name", "Tu nombre")}
                        required
                        maxLength={50}
                        autoComplete="name"
                      />
                    </span>
                  </label>
                )}
                <label>
                  {t("E-mail", "Email", "Correo electrónico")}
                  <span className="input19">
                    <Mail />
                    <input
                      required
                      name="email"
                      placeholder={t(
                        "voce@exemplo.com",
                        "you@example.com",
                        "tu@ejemplo.com",
                      )}
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                    />
                  </span>
                </label>
                <label htmlFor="account-password">
                  {t("Senha", "Password", "Contraseña")}
                </label>
                <span className="input19">
                  <LockKeyhole />
                  <input
                    id="account-password"
                    name="password"
                    placeholder={
                      signup
                        ? t(
                            "Mínimo de 12 caracteres",
                            "At least 12 characters",
                            "Mínimo 12 caracteres",
                          )
                        : t("Sua senha", "Your password", "Tu contraseña")
                    }
                    type={show ? "text" : "password"}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete={signup ? "new-password" : "current-password"}
                  />
                  <button
                    type="button"
                    className="eye19"
                    aria-label={
                      show
                        ? t(
                            "Ocultar senha",
                            "Hide password",
                            "Ocultar contraseña",
                          )
                        : t(
                            "Mostrar senha",
                            "Show password",
                            "Mostrar contraseña",
                          )
                    }
                    onClick={() => reveal(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </span>
                {!signup && (
                  <button
                    type="button"
                    className="plain19 forgot19"
                    disabled={!mailReady}
                    onClick={() => change("recover")}
                  >
                    {t(
                      "Esqueci minha senha",
                      "Forgot password",
                      "Olvidé mi contraseña",
                    )}
                  </button>
                )}
                {signup && (
                  <>
                    <PinFields />
                    <WalletProgress />
                    {policy}
                    <label className="agree19">
                      <input name="accepted" type="checkbox" required />
                      {t(
                        "Aceito os termos do beta",
                        "I accept the beta terms",
                        "Acepto los términos del beta",
                      )}
                    </label>
                  </>
                )}
                <button type="submit" disabled={signup && !mailReady}>
                  {busy
                    ? signup
                      ? t(
                          "Protegendo sua conta…",
                          "Securing account…",
                          "Protegiendo tu cuenta…",
                        )
                      : t("Aguarde…", "Please wait…", "Espera…")
                    : signup
                      ? create
                      : enter}
                </button>
                <div className="switch19">
                  {signup
                    ? t(
                        "Já tem uma conta?",
                        "Have an account?",
                        "¿Ya tienes cuenta?",
                      )
                    : t(
                        "Ainda não tem conta?",
                        "New here?",
                        "¿No tienes cuenta?",
                      )}{" "}
                  <button
                    className="plain19"
                    type="button"
                    disabled={!signup && !mailReady}
                    onClick={() => change(signup ? "login" : "signup")}
                  >
                    {signup ? enter : create}
                  </button>
                </div>
              </form>
            ) : (
              children
            )}
          </fieldset>
          <small className="env19">{environment}</small>
        </div>
      )}
    </main>
  );
}
