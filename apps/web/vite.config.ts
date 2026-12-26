import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { z } from 'zod';

const apiBaseUrlSchema = z
  .url({ protocol: /^https?$/ })
  .refine(
    (value) =>
      URL.canParse(value) && new URL(value).origin === value.replace(/\/$/, ''),
    'Expected an HTTP(S) origin',
  )
  .default('http://127.0.0.1:3000');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), [
    'VITE_API_BASE_URL',
    'VITE_SUPABASE_',
    'VITE_PORTFOLIO_DEMO',
  ]);
  const demo = env.VITE_PORTFOLIO_DEMO === 'true';
  const result = apiBaseUrlSchema.safeParse(
    demo ? undefined : env.VITE_API_BASE_URL,
  );

  if (!result.success) {
    throw new Error(
      'Invalid web environment. VITE_API_BASE_URL must be an HTTP(S) origin.',
    );
  }

  const authResult = z
    .object({
      VITE_SUPABASE_URL: supabaseUrlSchema.optional(),
      VITE_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKeySchema.optional(),
    })
    .refine(
      (values) =>
        Boolean(values.VITE_SUPABASE_URL) ===
        Boolean(values.VITE_SUPABASE_PUBLISHABLE_KEY),
      {
        path: ['VITE_SUPABASE_PUBLISHABLE_KEY'],
        message: 'Set both Supabase variables together',
      },
    )
    .safeParse(demo ? {} : env);

  if (!authResult.success) {
    const details = authResult.error.issues.map(
      ({ path, message }) => `${path.join('.')}: ${message}`,
    );
    throw new Error(`Invalid web environment. ${details.join('. ')}`);
  }

  return {
    plugins: [react(), tailwindcss()],
    envPrefix: [],
    define: {
      'import.meta.env.VITE_PORTFOLIO_DEMO': JSON.stringify(demo),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(result.data),
      'import.meta.env.VITE_SUPABASE_URL':
        JSON.stringify(authResult.data.VITE_SUPABASE_URL) ?? 'undefined',
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':
        JSON.stringify(authResult.data.VITE_SUPABASE_PUBLISHABLE_KEY) ??
        'undefined',
    },
    server: { host: 'localhost', port: 5173, strictPort: true },
    preview: { host: 'localhost', port: 5173, strictPort: true },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: 'supabase', test: /[/\\]@supabase[/\\]/ }],
          },
        },
      },
    },
  };
});
import {
  supabasePublishableKeySchema,
  supabaseUrlSchema,
} from '@smartfarm/contracts';
