"use client";

import { useEffect, useRef, useState } from "react";
import SignatureCanvas from "../../components/SignatureCanvas";

type Stage = "verify" | "ready" | "signed";
type Action =
  | { action: "request-code" }
  | { action: "verify"; code: string }
  | { action: "sign"; signature: string; accepted: true };
type PendingAction = Action["action"] | "download";
type Result = { stage: Stage | "unavailable" } | { error: string };

const control = "inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2.5 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto";
const primary = `${control} bg-brand-yellow text-brand-black enabled:hover:bg-brand-yellow-dark`;
const secondary = `${control} border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-100`;
const busyMessage: Record<PendingAction, string> = {
  "request-code": "Solicitando código…",
  verify: "Validando código…",
  sign: "Enviando assinatura…",
  download: "Preparando PDF assinado…",
};

function signedPdfFilename(disposition: string) {
  const encoded = /(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i.exec(disposition);
  let filename = plain?.[1] ?? plain?.[2];

  if (encoded) {
    try {
      filename = decodeURIComponent(encoded.trim()) || filename;
    } catch {
      // Use filename if filename* contains invalid UTF-8 escapes.
    }
  }

  return filename?.split(/[\\/]/).pop()?.trim() || "contrato-assinado.pdf";
}

async function readResult(response: Response, fallback: string): Promise<Result> {
  if (response.status === 404) return { stage: "unavailable" };

  const data = await response.json().catch(() => null);
  if (typeof data?.error === "string" && data.error.trim()) return { error: data.error };
  if (response.ok && (data?.stage === "verify" || data?.stage === "ready" || data?.stage === "signed")) {
    return { stage: data.stage };
  }

  return { error: fallback };
}

export default function SigningFlow({ endpoint }: { endpoint: string }) {
  const [stage, setStage] = useState<Stage | "loading" | "unavailable" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [error, setError] = useState("");
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState("");
  const [signature, setSignature] = useState("");
  const [accepted, setAccepted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const fallback = "Não foi possível consultar o link. Tente novamente.";

    async function loadStage() {
      let result: Result;
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        result = await readResult(response, fallback);
      } catch {
        result = { error: fallback };
      }

      if (controller.signal.aborted) return;
      if ("error" in result) {
        setError(result.error);
        setStage("failed");
      } else {
        setStage(result.stage);
      }
    }

    void loadStage();
    return () => controller.abort();
  }, [endpoint, attempt]);

  useEffect(() => {
    if (stage === "loading" || !focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus();
  }, [stage]);

  function changeStage(nextStage: Stage | "unavailable") {
    if (nextStage === stage) return;
    focusHeading.current = true;
    setCode("");
    setSignature("");
    setAccepted(false);
    setCodeRequested(false);
    setStage(nextStage);
  }

  function handleExpiredSession() {
    setError("Sua sessão venceu. Solicite um novo código para continuar.");
    changeStage("verify");
  }

  async function send(action: Action) {
    if (pending) return;
    setPending(action.action);
    setError("");

    const fallback = "Não foi possível concluir a solicitação. Tente novamente.";
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });

      if (action.action === "sign" && response.status === 401) {
        handleExpiredSession();
        return;
      }

      const result = await readResult(response, fallback);

      if ("error" in result) {
        setError(result.error);
        return;
      }

      changeStage(result.stage);
      if (action.action === "request-code" && result.stage === "verify") {
        setCode("");
        setCodeRequested(true);
      }
    } catch {
      setError(fallback);
    } finally {
      setPending(null);
    }
  }

  async function downloadSignedPdf() {
    if (pending) return;
    setPending("download");
    setError("");

    const fallback = "Não foi possível baixar o PDF assinado. Tente novamente.";
    try {
      const response = await fetch(`${endpoint}?document=signed`, { cache: "no-store" });
      if (response.status === 401) {
        handleExpiredSession();
        return;
      }
      if (response.status === 404) {
        changeStage("unavailable");
        return;
      }
      if (!response.ok) {
        setError(fallback);
        return;
      }

      const pdf = await response.blob();
      const objectUrl = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = signedPdfFilename(response.headers.get("Content-Disposition") ?? "");
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      }
    } catch {
      setError(fallback);
    } finally {
      setPending(null);
    }
  }

  const title = {
    loading: "Consultando link…",
    unavailable: "Link indisponível",
    failed: "Não foi possível abrir o link",
    verify: "Valide seu código de acesso",
    ready: "Revise e assine o contrato",
    signed: "Contrato assinado",
  }[stage];

  return (
    <section aria-labelledby="signing-title" className="space-y-4 p-5 sm:p-8">
      <h2 id="signing-title" ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>

      <p role="status" className="empty:sr-only rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-800">
        {pending ? busyMessage[pending] : codeRequested && "Código solicitado. Confira as mensagens recebidas."}
      </p>

      {error && <p role="alert" className="wrap-break-word rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {stage === "unavailable" && (
        <p className="text-sm text-zinc-700">Peça um novo link à pessoa que enviou o contrato.</p>
      )}

      {stage === "failed" && (
        <button type="button" className={secondary} onClick={() => {
          focusHeading.current = true;
          setError("");
          setStage("loading");
          setAttempt(attempt + 1);
        }}>
          Tentar novamente
        </button>
      )}

      {stage === "verify" && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (code.trim()) void send({ action: "verify", code: code.trim() });
        }}>
          <fieldset disabled={pending !== null} className="space-y-4">
            <p id="signing-code-help" className="text-sm leading-relaxed text-zinc-700">
              Solicite um código de acesso e digite o código recebido para abrir o contrato.
            </p>
            <div>
              <label htmlFor="signing-code" className="block text-sm font-medium">Código de acesso</label>
              <input
                id="signing-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="signing-code-help"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
                className="mt-2 min-h-11 w-full rounded-lg border border-zinc-400 px-3 font-mono text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="submit" className={primary} disabled={!code.trim()}>Validar código</button>
              <button type="button" className={secondary} onClick={() => void send({ action: "request-code" })}>
                {codeRequested ? "Solicitar novo código" : "Solicitar código"}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {stage === "ready" && (
        <>
          <a href={`${endpoint}?document=original`} target="_blank" rel="noreferrer" className={secondary}>
            Abrir PDF original (nova aba)
          </a>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (signature && accepted) void send({ action: "sign", signature, accepted: true });
          }}>
            <fieldset disabled={pending !== null} className="space-y-4 border-t border-zinc-200 pt-4">
              <legend className="sr-only">Assinatura manuscrita</legend>
              <div inert={pending !== null} className="[&_button]:min-h-11 [&_button]:focus-visible:outline-2 [&_button]:focus-visible:outline-offset-2 [&_canvas]:touch-none [&_.text-zinc-400]:text-zinc-600">
                <SignatureCanvas label="Assinatura" onSave={setSignature} onClear={() => setSignature("")} />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm leading-relaxed text-zinc-800">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.target.checked)}
                  required
                  className="size-5 shrink-0 accent-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                />
                Revisei o PDF original e aceito os termos do contrato.
              </label>
              <button type="submit" className={primary} disabled={!signature || !accepted}>Assinar contrato</button>
            </fieldset>
          </form>
        </>
      )}

      {stage === "signed" && (
        <button type="button" className={primary} disabled={pending !== null} onClick={() => void downloadSignedPdf()}>
          Baixar PDF assinado
        </button>
      )}
    </section>
  );
}
