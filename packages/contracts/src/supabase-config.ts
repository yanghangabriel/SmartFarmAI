import { z } from 'zod';

export const supabaseUrlSchema = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.origin === value.replace(/\/$/, '') &&
      (url.protocol === 'https:' ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    );
  }, 'Expected a Supabase HTTPS origin or a loopback HTTP origin');

export const supabasePublishableKeySchema = z
  .string()
  .regex(
    /^sb_publishable_[A-Za-z0-9_-]+$/,
    'Expected a Supabase publishable key',
  );
