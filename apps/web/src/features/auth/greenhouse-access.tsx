import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { Dashboard } from '../dashboard/dashboard';
import { SignIn } from './sign-in';

export function GreenhouseAccess({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, updatedSession) => {
      setSession(updatedSession);
    });
    return () => subscription.unsubscribe();
  }, [client]);

  async function signOut() {
    setError('');
    setSigningOut(true);
    try {
      const result = await client.auth.signOut({ scope: 'local' });
      if (result.error) throw result.error;
    } catch {
      setError('Could not sign out. Try again.');
    } finally {
      setSigningOut(false);
    }
  }

  if (session === undefined) return <p role="status">Checking your session…</p>;
  if (!session) return <SignIn client={client} />;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-stone-600">{session.user.email}</span>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="rounded-md border border-stone-300 px-3 py-2 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-800">
          {error}
        </p>
      )}
      <Dashboard
        key={session.user.id}
        client={client}
        token={session.access_token}
      />
    </>
  );
}
