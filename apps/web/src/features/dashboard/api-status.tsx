import { HEALTH_PATH, healthResponseSchema } from '@smartfarm/contracts';
import { useEffect, useState } from 'react';

type Status = 'checking' | 'available' | 'unavailable';

const statusText: Record<Status, string> = {
  checking: 'Checking connection…',
  available: 'API is reachable.',
  unavailable: 'Could not reach the API. Try again.',
};

export function ApiStatus() {
  const [status, setStatus] = useState<Status>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 5000);
    let active = true;

    async function checkHealth() {
      try {
        const url = new URL(HEALTH_PATH, import.meta.env.VITE_API_BASE_URL);
        const response = await fetch(url, { signal: request.signal });

        if (!response.ok) {
          throw new Error(`Health check returned HTTP ${response.status}.`);
        }

        healthResponseSchema.parse(await response.json());

        if (active) {
          setStatus('available');
        }
      } catch {
        if (active) {
          setStatus('unavailable');
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void checkHealth();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
    };
  }, [attempt]);

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-6">
      <h2 className="font-semibold">System status</h2>
      <p role="status" className="mt-2 text-sm text-stone-600">
        {statusText[status]}
      </p>
      <button
        type="button"
        disabled={status === 'checking'}
        onClick={() => {
          setStatus('checking');
          setAttempt((previous) => previous + 1);
        }}
        className="mt-4 rounded-md border border-emerald-800 px-3 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-50"
      >
        Check connection
      </button>
    </section>
  );
}
