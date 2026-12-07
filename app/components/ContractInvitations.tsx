"use client";

import { useEffect, useState } from "react";

type InvitationStatus = "pending" | "signed" | "expired" | "revoked" | "archived";
type InvitationView = "history" | "archived";

interface Invitation {
  id: string;
  name: string;
  email: string;
  contractNumber: number | string;
  status: InvitationStatus;
  createdAt: number | string;
  expiresAt: number | string;
  signedAt: number | string | null;
  archivedAt: string | null;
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
  archived: { label: "Arquivado", color: "bg-zinc-100 text-zinc-700" },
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

interface ContractInvitationsProps {
  blockedReason: string | null;
  prepareInvitation: () => Promise<FormData>;
}

type InvitationAction = "create" | "copy" | "revoke" | "delete" | "download" | null;

export default function ContractInvitations(props: ContractInvitationsProps) {
  const [view, setView] = useState<InvitationView>("history");
  const [action, setAction] = useState<InvitationAction>(null);

  return (
    <section aria-labelledby="contract-invitations-title" className="space-y-4 rounded-xl border border-zinc-200 bg-white p-3.5 sm:p-4">
      <h3 id="contract-invitations-title" className="text-sm font-bold text-zinc-900">Convites para assinatura</h3>
      <div role="group" aria-label="Listas de convites" className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={view === "history"} disabled={action !== null} onClick={() => setView("history")} className={`${actionStyle} aria-pressed:bg-zinc-100`}>Histórico</button>
        <button type="button" aria-pressed={view === "archived"} disabled={action !== null} onClick={() => setView("archived")} className={`${actionStyle} aria-pressed:bg-zinc-100`}>Arquivados</button>
      </div>
      <InvitationList key={view} {...props} view={view} action={action} setAction={setAction} />
    </section>
  );
}

function InvitationList({
  blockedReason,
  prepareInvitation,
  view,
  action,
  setAction,
}: ContractInvitationsProps & {
  view: InvitationView;
  action: InvitationAction;
  setAction: (action: InvitationAction) => void;
}) {
  const [page, setPage] = useState<InvitationPage>({ items: [], nextCursor: null });
  const [request, setRequest] = useState<{ before: string | null }>({ before: null });
  const [settledRequest, setSettledRequest] = useState<typeof request | null>(null);
  const [listError, setListError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sharedLink, setSharedLink] = useState<{ id: string; url: string } | null>(null);
  const isLoading = settledRequest !== request;
  const isArchived = view === "archived";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadInvitations() {
      try {
        const params = new URLSearchParams();
        if (isArchived) params.set("view", "archived");
        if (request.before !== null) params.set("before", request.before);
        const url = params.size ? `${endpoint}?${params}` : endpoint;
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
        if (!signal.aborted) {
          setListError(isArchived
            ? "Não foi possível carregar os arquivados. Tente novamente."
            : "Não foi possível carregar os convites. Tente novamente.");
        }
      } finally {
        if (!signal.aborted) setSettledRequest(request);
      }
    }

    void loadInvitations();
    return () => controller.abort();
  }, [isArchived, request]);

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
    if (action) return;
    const url = invitationUrl(id);
    setAction("copy");
    setNotice("");
    setError("");

    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link do convite copiado.");
    } catch {
      setSharedLink({ id, url });
      setError("O navegador não permitiu a cópia automática. Copie o link no campo acima da lista.");
    } finally {
      setAction(null);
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

  async function deleteInvitation(invitation: Invitation) {
    if (action || isLoading) return;
    const consequence = invitation.signedAt != null
      ? "O link do cliente será fechado e o PDF assinado ficará disponível somente para a Protect em Arquivados."
      : "O convite será excluído permanentemente e o link do cliente será fechado.";
    if (!window.confirm(`Excluir o convite do contrato nº ${invitation.contractNumber}?\n\n${consequence}`)) return;

    setAction("delete");
    setNotice("Excluindo convite…");
    setError("");

    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(invitation.id)}/record`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result?.ok !== true || typeof result.archived !== "boolean") throw new Error();

      setPage(current => ({
        items: current.items.filter(item => item.id !== invitation.id),
        nextCursor: null,
      }));
      setSharedLink(current => current?.id === invitation.id ? null : current);
      setNotice(result.archived
        ? "Convite excluído. O PDF assinado está disponível em Arquivados."
        : "Convite excluído permanentemente.");
      setRequest({ before: null });
    } catch {
      setNotice("");
      setError("Não foi possível confirmar a exclusão. Atualize a lista e confira o convite.");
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
    <>
      {!isArchived && <div className="space-y-2">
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
      </div>}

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
        <h4 className="text-xs font-bold text-zinc-800">{isArchived ? "Contratos arquivados" : "Histórico de convites"}</h4>
        <button type="button" disabled={isLoading || action !== null} onClick={() => setRequest({ before: null })} className={actionStyle}>Atualizar lista</button>
      </div>
      <p role="status" className="text-xs text-zinc-600 empty:sr-only">
        {isLoading
          ? isArchived ? "Carregando arquivados…" : "Carregando convites…"
          : !listError && page.items.length === 0
            ? isArchived ? "Nenhum contrato arquivado." : "Nenhum convite encontrado."
            : ""}
      </p>
      <p role="alert" className="text-xs text-red-700 empty:sr-only">{isLoading ? "" : listError}</p>

      {page.items.length > 0 && (
        <ul aria-busy={isLoading} className="space-y-2">
          {page.items.map(invitation => (
            <li key={invitation.id} className="rounded-lg border border-zinc-200 text-xs">
              <details>
                <summary className="cursor-pointer rounded-lg p-3 text-zinc-600 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-700">
                  <span className="ml-1 font-bold text-zinc-900">{invitation.name}</span>
                  <span className="mx-2">Contrato nº {invitation.contractNumber}</span>
                  <span className={`inline-block rounded px-2 py-1 font-semibold ${invitationStatuses[invitation.status].color}`}>
                    {invitationStatuses[invitation.status].label}
                  </span>
                </summary>
                <div className="space-y-2 border-t border-zinc-200 p-3">
                  <p className="break-words text-zinc-600">{invitation.email}</p>
                  <dl className="space-y-1 text-zinc-600">
                    <div><dt className="inline font-medium">Criação </dt><dd className="inline"><InvitationDate value={invitation.createdAt} /></dd></div>
                    <div><dt className="inline font-medium">Validade </dt><dd className="inline"><InvitationDate value={invitation.expiresAt} /></dd></div>
                    {invitation.signedAt != null && (
                      <div><dt className="inline font-medium">Assinatura </dt><dd className="inline"><InvitationDate value={invitation.signedAt} /></dd></div>
                    )}
                    {invitation.archivedAt != null && (
                      <div><dt className="inline font-medium">Arquivamento </dt><dd className="inline"><InvitationDate value={invitation.archivedAt} /></dd></div>
                    )}
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    {(isArchived || invitation.signedAt != null) && (
                      <button type="button" disabled={isLoading || action !== null} aria-label={`Baixar PDF assinado do contrato nº ${invitation.contractNumber}`} onClick={() => downloadInvitation(invitation)} className={actionStyle}>Baixar PDF assinado</button>
                    )}
                    {!isArchived && (
                      <>
                        {invitation.status === "pending" && (
                          <button type="button" disabled={isLoading || action !== null} aria-label={`Copiar link do contrato nº ${invitation.contractNumber}`} onClick={() => copyInvitation(invitation.id)} className={actionStyle}>Copiar link</button>
                        )}
                        {invitation.status !== "revoked" && (
                          <button type="button" disabled={isLoading || action !== null} aria-label={`Revogar convite do contrato nº ${invitation.contractNumber}`} onClick={() => revokeInvitation(invitation)} className={actionStyle}>Revogar convite</button>
                        )}
                        <button type="button" disabled={isLoading || action !== null} aria-label={`Excluir convite do contrato nº ${invitation.contractNumber}`} onClick={() => deleteInvitation(invitation)} className={`${actionStyle} border-red-200 text-red-700 enabled:hover:bg-red-50`}>Excluir convite</button>
                      </>
                    )}
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor !== null && (
        <button type="button" disabled={isLoading || action !== null} onClick={() => setRequest({ before: page.nextCursor })} className={actionStyle}>Carregar mais convites</button>
      )}
    </>
  );
}
