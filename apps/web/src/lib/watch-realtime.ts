import type {
  RealtimeChannel,
  RealtimeSystemPayload,
  SupabaseClient,
} from '@supabase/supabase-js';

export function watchRealtime(
  client: SupabaseClient,
  topic: string,
  refresh: () => void,
  register: (channel: RealtimeChannel, invalidate: () => void) => void,
  setLive?: (live: boolean) => void,
) {
  let active = true;
  let timer: number | undefined;

  function scheduleRefresh() {
    if (!active || timer !== undefined) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      refresh();
    }, 500);
  }

  // Realtime uses the signed-in client's token and table RLS. Changes invalidate
  // the current query so the API remains the source of displayed data.
  const channel = client.channel(`${topic}:${crypto.randomUUID()}`);
  register(channel, scheduleRefresh);
  channel
    .on('system', {}, (event: RealtimeSystemPayload) => {
      if (!active || event.extension !== 'postgres_changes') return;
      setLive?.(event.status === 'ok');
      if (event.status === 'ok') scheduleRefresh();
    })
    .subscribe((status) => {
      if (active && status !== 'SUBSCRIBED') setLive?.(false);
    });

  const fallback = window.setInterval(scheduleRefresh, 15_000);
  window.addEventListener('online', scheduleRefresh);

  return () => {
    active = false;
    window.clearInterval(fallback);
    window.clearTimeout(timer);
    window.removeEventListener('online', scheduleRefresh);
    void client.removeChannel(channel).catch(() => undefined);
  };
}
