"use client";

import { useEffect, useState } from "react";

type InvitationStatus = "pending" | "signed" | "expired" | "revoked";

interface Invitation {
  id: string;
  name: string;
  email: string;
  contractNumber: number | string;
  status: InvitationStatus;
  createdAt: number | string;
  expiresAt: number | string;
  signedAt: number | string | null;
}

interface InvitationPage {
  items: Invitation[];
  nextCursor: string | null;
}

const endpoint = "/api/contract-invitations";
const unconfirmedCreation = "Não foi possível confirmar a criação. Atualize a lista e confira o histórico antes de gerar outro convite.";
const invitationStatuses: Record<InvitationStatus, { label: string; color: string }> = {
  pending: { label: "Pendente", color: "bg-amber-100 text-amber-900" },
  signed: { label: "Assinado", color: "bg-emerald-100 text-emerald-900" },
  expired: { label: "Expirado", color: "bg-zinc-100 text-zinc-700" },
  revoked: { label: "Revogado", color: "bg-red-100 text-red-900" },
};
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const actionStyle = "rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-800 enabled:hover:bg-zinc-100 disabled:opacity-50";

function invitationUrl(id: string) {
  return new URL("/assinar/" + encodeURIComponent(id), window.location.origin).href;
}

async function postInvitation(payload: FormData) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(endpoint, { method: "POST", body: payload }).catch(() => null);
    if (response && response.status !== 502 && response.status !== 504) return response;
  }

  throw new Error(unconfirmedCreation);
}

function InvitationDate({ value }: { value: number | string }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Data indisponível";
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>;
}

export default function ContractInvitations({
  blockedReason,
  prepareInvitation,
}: {
  blockedReason: string | null;
  prepareInvitation: () => Promise<FormData>;
}) {
  const [page, setPage] = useState<InvitationPage>({ items: [], nextCursor: null });
  const [request, setRequest] = useState<{ before: string | null }>({ before: null });
  const [settledRequest, setSettledRequest] = useState<typeof request | null>(null);
  const [listError, setListError] = useState("");
  const [action, setAction] = useState<"create" | "revoke" | "download" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sharedLink, setSharedLink] = useState<{ id: string; url: string } | null>(null);
  const isLoading = settledRequest !== request;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadInvitations() {
      try {
        const url = request.before === null
          ? endpoint
          : `${endpoint}?${new URLSearchParams({ before: request.before })}`;
        const response = await fetch(url, { cache: "no-store", signal });
        if (!response.ok) throw new Error();
        const result: InvitationPage = await response.json();
        if (signal.aborted) return;

        setPage(current => ({
          items: request.before === null
            ? result.items
            : [...current.items, ...result.items.filter(item => !current.items.some(existing => existing.id === item.id))],
          nextCursor: result.nextCursor,
        }));
        setSharedLink(current => result.items.some(item => item.id === current?.id && item.status !== "pending") ? null : current);
        setListError("");
      } catch {
        if (!signal.aborted) setListError("Não foi possível carregar os convites. Tente novamente.");
      } finally {
        if (!signal.aborted) setSettledRequest(request);
      }
    }

    void loadInvitations();
    return () => controller.abort();
  }, [request]);

  async function createInvitation() {
    if (blockedReason || action) return;
    setAction("create");
    setNotice("Gerando convite…");
    setError("");

    try {
      const payload = await prepareInvitation();
      const response = await postInvitation(payload);
      const result: { id?: unknown; error?: unknown } | null = response.headers.get("content-type")?.includes("application/json")
        ? await response.json().catch(() => null)
        : null;
      if (!response.ok) {
        const message = typeof result?.error === "string" ? result.error.trim() : "";
        const fallback = response.status === 413
          ? "O PDF excede o limite de tamanho para convites."
          : "Não foi possível criar o convite. Tente novamente.";
        throw new Error(message && message.length <= 240 ? message : fallback);
      }
      const id = result?.id;
      if (typeof id !== "string" || !id.trim()) throw new Error(unconfirmedCreation);

      setSharedLink({ id, url: invitationUrl(id) });
      setNotice("Convite criado. Copie o link para compartilhar com o cliente.");
      setRequest({ before: null });
    } catch (failure) {
      setNotice("");
      setError(failure instanceof Error ? failure.message : "Não foi possível criar o convite.");
    } finally {
      setAction(null);
    }
  }

  async function copyInvitation(id: string) {
    const url = invitationUrl(id);
    setNotice("");
    setError("");

    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link do convite copiado.");
    } catch {
      setSharedLink({ id, url });
      setError("O navegador não permitiu a cópia automática. Copie o link no campo acima da lista.");
    }
  }

  async function revokeInvitation(invitation: Invitation) {
    if (action || !window.confirm(`Revogar o convite do contrato nº ${invitation.contractNumber}? Isso bloqueia o acesso e o download pelo cliente.`)) return;
    setAction("revoke");
    setNotice("Revogando convite…");
    setError("");

    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(invitation.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();

      setPage(current => ({
        ...current,
        items: current.items.map(item => item.id === invitation.id ? { ...item, status: "revoked" } : item),
      }));
      setSharedLink(current => current?.id === invitation.id ? null : current);
      setNotice("Convite revogado.");
    } catch {
      setNotice("");
      setError("Não foi possível revogar o convite. Tente novamente.");
    } finally {
      setAction(null);
    }
  }

  async function downloadInvitation(invitation: Invitation) {
    if (action) return;
    setAction("download");
    setNotice("Baixando contrato assinado…");
    setError("");

    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(invitation.id)}`, { cache: "no-store" });
      if (!response.ok) throw new Error();

      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `Contrato_${invitation.contractNumber}_assinado.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setNotice("Download do contrato assinado iniciado.");
    } catch {
      setNotice("");
      setError("Não foi possível baixar o contrato assinado. Atualize a lista e tente novamente.");
    } finally {
      setAction(null);
    }
  }

  return (
    <section aria-labelledby="contract-invitations-title" className="space-y-4 rounded-xl border border-zinc-200 bg-white p-3.5 sm:p-4">
      <div className="space-y-2">
        <h3 id="contract-invitations-title" className="text-sm font-bold text-zinc-900">Convites para assinatura</h3>
        <p id="create-invitation-help" className="text-xs text-zinc-600">
          {blockedReason ?? "Gere um link para o cliente assinar o contrato à distância."}
        </p>
        <button
          type="button"
          aria-describedby="create-invitation-help"
          disabled={Boolean(blockedReason || action)}
          onClick={createInvitation}
          className="rounded-md bg-brand-yellow px-3 py-2 text-xs font-bold text-brand-black enabled:hover:brightness-95 disabled:opacity-50"
        >
          {action === "create" ? "Gerando link…" : "Gerar link de assinatura"}
        </button>
      </div>

      {sharedLink && (
        <div className="space-y-1 rounded-lg bg-zinc-50 p-3">
          <label htmlFor="contract-invitation-link" className="text-xs font-semibold text-zinc-800">Link do convite</label>
          <div className="flex flex-wrap gap-2">
            <input
              id="contract-invitation-link"
              readOnly
              value={sharedLink.url}
              onFocus={event => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs"
            />
            <button type="button" onClick={() => copyInvitation(sharedLink.id)} disabled={action !== null} className={actionStyle}>Copiar link</button>
          </div>
        </div>
      )}

      <p role="status" className="text-xs text-zinc-700 empty:sr-only">{notice}</p>
      <p role="alert" className="text-xs text-red-700 empty:sr-only">{error}</p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-zinc-800">Histórico de convites</h4>
        <button type="button" disabled={isLoading || action !== null} onClick={() => setRequest({ before: null })} className={actionStyle}>Atualizar lista</button>
      </div>
      <p role="status" className="text-xs text-zinc-600 empty:sr-only">
        {isLoading ? "Carregando convites…" : !listError && page.items.length === 0 ? "Nenhum convite encontrado." : ""}
      </p>
      <p role="alert" className="text-xs text-red-700 empty:sr-only">{isLoading ? "" : listError}</p>

      {page.items.length > 0 && (
        <ul aria-busy={isLoading} className="space-y-2">
          {page.items.map(invitation => (
            <li key={invitation.id} className="space-y-2 rounded-lg border border-zinc-200 p-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <p className="font-bold text-zinc-900">{invitation.name}</p>
                  <p className="text-zinc-600">{invitation.email}</p>
                  <p className="text-zinc-600">Contrato nº {invitation.contractNumber}</p>
                </div>
                <span className={`shrink-0 rounded px-2 py-1 font-semibold ${invitationStatuses[invitation.status].color}`}>
                  {invitationStatuses[invitation.status].label}
                </span>
              </div>
              <dl className="space-y-1 text-zinc-600">
                <div><dt className="inline font-medium">Criação </dt><dd className="inline"><InvitationDate value={invitation.createdAt} /></dd></div>
                <div><dt className="inline font-medium">Validade </dt><dd className="inline"><InvitationDate value={invitation.expiresAt} /></dd></div>
                {invitation.signedAt != null && (
                  <div><dt className="inline font-medium">Assinatura </dt><dd className="inline"><InvitationDate value={invitation.signedAt} /></dd></div>
                )}
              </dl>
              {(invitation.status !== "revoked" || invitation.signedAt != null) && (
                <div className="flex flex-wrap gap-2">
                  {invitation.status === "pending" && (
                    <button type="button" disabled={isLoading || action !== null} aria-label={`Copiar link do contrato nº ${invitation.contractNumber}`} onClick={() => copyInvitation(invitation.id)} className={actionStyle}>Copiar link</button>
                  )}
                  {invitation.signedAt != null && (
                    <button type="button" disabled={isLoading || action !== null} aria-label={`Baixar PDF assinado do contrato nº ${invitation.contractNumber}`} onClick={() => downloadInvitation(invitation)} className={actionStyle}>Baixar PDF assinado</button>
                  )}
                  {invitation.status !== "revoked" && (
                    <button type="button" disabled={isLoading || action !== null} aria-label={`Revogar convite do contrato nº ${invitation.contractNumber}`} onClick={() => revokeInvitation(invitation)} className={actionStyle}>Revogar convite</button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor !== null && (
        <button type="button" disabled={isLoading || action !== null} onClick={() => setRequest({ before: page.nextCursor })} className={actionStyle}>Carregar mais convites</button>
      )}
    </section>
  );
}
