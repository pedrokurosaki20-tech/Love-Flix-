import { createClient } from '@supabase/supabase-js';

const DEFAULT_PUBLIC_SUPABASE_URL = 'https://umginlxnunahennujkan.supabase.co';
const DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_VaynvvfK5jIQ4ZJhwFU_fA_uUKYBO5D';

export function normalizeSupabaseUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/auth\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

const rawEnvUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawEnvKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseUrl =
  normalizeSupabaseUrl(rawEnvUrl) || DEFAULT_PUBLIC_SUPABASE_URL;

export const supabaseAnonKey =
  (rawEnvKey || '').trim() || DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const clonedRequest =
    typeof Request !== 'undefined' && input instanceof Request
      ? input.clone()
      : null;

  try {
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }

    if (
      typeof window !== 'undefined' &&
      supabaseUrl &&
      rawUrl.startsWith(supabaseUrl) &&
      window.location.origin.startsWith('http')
    ) {
      const targetUrl = new URL(rawUrl);
      const proxyUrl = `${window.location.origin}/api/supabase-proxy${targetUrl.pathname}${targetUrl.search}`;

      if (clonedRequest) {
        const headers = new Headers(clonedRequest.headers);
        const bodyBuf =
          clonedRequest.method !== 'GET' && clonedRequest.method !== 'HEAD'
            ? await clonedRequest.arrayBuffer()
            : undefined;
        return await fetch(proxyUrl, {
          method: clonedRequest.method,
          headers,
          body: bodyBuf && bodyBuf.byteLength > 0 ? bodyBuf : undefined,
          signal: init?.signal ?? clonedRequest.signal,
        });
      }

      return await fetch(proxyUrl, init);
    }

    throw error;
  }
};

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        fetch: resilientSupabaseFetch,
      },
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;
