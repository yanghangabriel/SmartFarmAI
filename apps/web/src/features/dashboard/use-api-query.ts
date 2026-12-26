import { useEffect, useState } from 'react';
import type { ZodType } from 'zod';
import { requestApi } from '../../lib/api';

type QueryState<T> =
  { data: T; error?: never } | { data?: never; error: string };

export function useApiQuery<T>(
  path: string,
  token: string,
  schema: ZodType<T>,
  watch?: (refresh: () => void) => () => void,
  revision = 0,
) {
  const [result, setResult] = useState<{
    path: string;
    revision: number;
    value: QueryState<T>;
  }>();

  useEffect(() => {
    let active = true;
    let pending = false;
    let current: AbortController | undefined;

    async function load() {
      if (!active) return;
      if (current) {
        pending = true;
        return;
      }
      const controller = new AbortController();
      current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10000);
      try {
        const data = await requestApi(path, token, schema, {
          signal: controller.signal,
        });
        if (active) setResult({ path, revision, value: { data } });
      } catch (failure) {
        if (active)
          setResult({
            path,
            revision,
            value: {
              error:
                failure instanceof Error
                  ? failure.message
                  : 'Could not load greenhouse data.',
            },
          });
      } finally {
        window.clearTimeout(timeout);
        current = undefined;
        if (pending && active) {
          pending = false;
          void load();
        }
      }
    }

    void load();
    const unwatch = watch?.(() => void load());
    return () => {
      active = false;
      current?.abort();
      unwatch?.();
    };
  }, [path, revision, schema, token, watch]);

  return result?.path === path && result.revision === revision
    ? result.value
    : undefined;
}
