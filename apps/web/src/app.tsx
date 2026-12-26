import { GreenhouseAccess } from './features/auth/greenhouse-access';
import { supabase } from './features/auth/supabase';
import { ApiStatus } from './features/dashboard/api-status';
import { PortfolioDemo } from './features/portfolio/portfolio-demo';

export function App() {
  if (import.meta.env.VITE_PORTFOLIO_DEMO) return <PortfolioDemo />;

  return (
    <div className="min-h-dvh bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto max-w-5xl px-6 py-5 sm:px-10">
          <span className="text-lg font-semibold tracking-tight text-emerald-950">
            SmartFarm AI
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-12 sm:px-10 sm:py-20">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
          Greenhouse monitoring
        </h1>
        <div className="mt-8">
          {supabase ? (
            <GreenhouseAccess client={supabase} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <section className="rounded-xl border border-stone-200 bg-white p-6">
                <h2 className="font-semibold">Sign-in unavailable</h2>
                <p className="mt-2 text-sm text-stone-600">
                  Configure Supabase to sign in and view your greenhouse.
                </p>
              </section>
              <ApiStatus />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
