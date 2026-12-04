import Image from "next/image";
import { hasContractAccess, isContractAccessConfigured } from "@/lib/contractAccess";
import ContractEditor from "./contract-editor";
import { closeContractSession, openContractSession } from "./contract-access-actions";

export default async function Home({ searchParams }: { searchParams: Promise<{ acesso?: string }> }) {
  if (await hasContractAccess()) {
    return (
      <ContractEditor signOut={
        <form action={closeContractSession}>
          <button type="submit" className="cursor-pointer font-semibold text-brand-black underline underline-offset-2">Sair</button>
        </form>
      } />
    );
  }

  const { acesso } = await searchParams;
  const isConfigured = isContractAccessConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-4 py-12">
      <section aria-labelledby="contract-access-title" className="w-full max-w-md rounded-2xl border border-zinc-200 border-t-4 border-t-brand-yellow bg-white p-6 shadow-sm sm:p-9">
        <Image src="/protectrastreamento.png" alt="Protect Rastreamento" width={180} height={48} className="mb-6 h-10 w-auto" />
        <h1 id="contract-access-title" className="text-2xl font-extrabold text-brand-black">Acesso ao gerador de contratos</h1>
        <p className="mt-2 text-sm text-zinc-600">Acesso exclusivo para a equipe da Protect Rastreamento.</p>
        {isConfigured ? (
          <form action={openContractSession} className="mt-6 space-y-4">
            <div>
              <label htmlFor="contract-password" className="mb-1.5 block text-sm font-semibold text-brand-black">Senha de acesso</label>
              <input
                id="contract-password"
                name="password"
                type="password"
                placeholder="Digite sua senha"
                autoComplete="current-password"
                maxLength={512}
                aria-invalid={acesso === "negado"}
                aria-describedby={acesso === "negado" ? "contract-access-error" : undefined}
                required
                className="w-full rounded-md border border-zinc-300 px-3 py-2.5 text-brand-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-black"
              />
              {acesso === "negado" && <p id="contract-access-error" role="alert" className="mt-2 text-sm text-rose-700">Senha incorreta.</p>}
            </div>
            <button type="submit" className="w-full cursor-pointer rounded-md bg-brand-yellow px-4 py-2.5 text-sm font-bold text-brand-black hover:bg-brand-yellow-dark">Entrar</button>
          </form>
        ) : (
          <p className="mt-6 text-sm font-semibold text-zinc-700">Acesso indisponível. Procure a equipe responsável.</p>
        )}
      </section>
    </main>
  );
}
