import type { Metadata } from "next";
import SigningFlow from "./signing-flow";

export const metadata: Metadata = {
  title: "Assinatura de contrato | Protect Rastreamento",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SigningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return (
    <main className="min-h-dvh bg-zinc-100 px-4 py-8 sm:py-16">
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <header className="border-b-4 border-brand-yellow bg-brand-black px-5 py-6 text-white sm:px-8">
          <p className="text-sm font-semibold text-brand-yellow">Protect Rastreamento</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Assinatura de contrato</h1>
        </header>
        <SigningFlow key={id} endpoint={`/api/assinatura/${encodeURIComponent(id)}`} />
      </div>
    </main>
  );
}
