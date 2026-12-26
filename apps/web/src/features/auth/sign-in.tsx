import type { SupabaseClient } from '@supabase/supabase-js';
import { useState } from 'react';
import type { FormEvent } from 'react';

export function SignIn({ client }: { client: SupabaseClient }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError('');

    try {
      const result = await client.auth.signInWithPassword({
        email: String(fields.get('email')).trim(),
        password: String(fields.get('password')),
      });

      if (result.error) {
        setError(
          result.error.code === 'invalid_credentials'
            ? 'Check your email and password.'
            : 'Sign-in is temporarily unavailable. Try again.',
        );
      }
    } catch {
      setError('Sign-in is temporarily unavailable. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="max-w-md rounded-xl border border-stone-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Sign in</h2>
      <form className="mt-5 grid gap-4" onSubmit={submit}>
        <label className="grid gap-1 text-sm font-medium">
          Email
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            className="rounded-md border border-stone-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="rounded-md border border-stone-300 px-3 py-2"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-800">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-emerald-900 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
