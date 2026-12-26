import type { SupabaseClient } from '@supabase/supabase-js';
import { watchRealtime } from '../../lib/watch-realtime';

export function watchDashboard(
  client: SupabaseClient,
  greenhouseId: string,
  refresh: () => void,
  setLive: (live: boolean) => void,
) {
  return watchRealtime(
    client,
    `dashboard:${greenhouseId}`,
    refresh,
    (channel, invalidate) => {
      channel
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'device_latest' },
          invalidate,
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'device_latest' },
          invalidate,
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'devices',
            filter: `greenhouse_id=eq.${greenhouseId}`,
          },
          invalidate,
        );
    },
    setLive,
  );
}
