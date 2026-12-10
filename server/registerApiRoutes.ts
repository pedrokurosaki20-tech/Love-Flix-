import type { Express, Request, Response } from 'express';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import {
  FALLBACK_SERVER_KEY,
  BROWSER_USER_AGENT,
  verifyHlsProxySignature,
  fetchUpstreamWithRetry,
  getOrFetchRewrittenManifest,
  inferSegmentContentType,
  getOrFetchCachedSegment,
  triggerServerReadAhead,
  type SubtitleTrackItem,
} from './hlsEngine.js';
import { discoverCuratedDoramas } from './catalogAvailability.js';
import {
  renderStatusHtml,
  renderDirectVideoHtml,
  type PlayerMediaMeta,
} from './playerHtml.js';
import {
  checkTitleChannelAvailability,
  checkTvSearchAvailability,
  resolveStreamWithFallback,
} from './supercdnResolver.js';
import { registerExternalBridgeRoutes } from './externalRoomBridge.js';
import {
  getCinemaFilterState,
  isMovieCinemaOnly,
  isMovieExcludedFromPlatform,
} from './cinemaFilter.js';
import { registerAccountSecurityRoutes } from './accountSecurity.js';
import { registerAuthHandoffRoutes } from './authHandoff.js';
import { registerUserDataRoutes } from './userDataStore.js';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

interface CacheEntry {
  status: number;
  data: unknown;
  expiresAt: number;
}

const tmdbServerCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 600;

function pruneCache(): void {
  const now = Date.now();
  for (const [key, entry] of tmdbServerCache.entries()) {
    if (entry.expiresAt <= now) {
      tmdbServerCache.delete(key);
    }
  }
  if (tmdbServerCache.size > MAX_CACHE_ENTRIES) {
    const excess = tmdbServerCache.size - MAX_CACHE_ENTRIES;
    let removed = 0;
    for (const key of tmdbServerCache.keys()) {
      tmdbServerCache.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

const TMDB_POSTER_URL_RE =
  /^https:\/\/image\.tmdb\.org\/t\/p\/[a-z0-9_]+\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i;

function readQueryString(val: unknown, maxLen: number): string {
  const raw = Array.isArray(val) ? val[0] : val;
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0]/g, ' ').trim().slice(0, maxLen);
}

function parsePlayerMetaFromQuery(query: Request['query']): PlayerMediaMeta | undefined {
  const title = readQueryString(query.title, 140);
  const subtitle = readQueryString(query.subtitle, 160);
  const rawPoster = readQueryString(query.poster, 240);
  const poster = rawPoster && TMDB_POSTER_URL_RE.test(rawPoster) ? rawPoster : '';
  const duration = readQueryString(query.duration, 32);
  const genres = readQueryString(query.genres, 120);
  const overview = readQueryString(query.overview, 500);

  if (!title && !subtitle && !poster && !duration && !genres && !overview) {
    return undefined;
  }

  return {
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(poster ? { poster } : {}),
    ...(duration ? { duration } : {}),
    ...(genres ? { genres } : {}),
    ...(overview ? { overview } : {}),
  };
}

const ALLOWED_PREFIXES = [
  'trending/',
  'movie/',
  'tv/',
  'discover/',
  'search/',
  'genre/',
  'person/',
  'collection/',
  'configuration',
];

export function registerApiRoutes(app: Express): void {
  // Normalize Vercel rewrite paths if /api prefix was stripped
  app.use((req, res, next) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    if (
      req.url.startsWith('/tmdb/') ||
      req.url.startsWith('/supercdn/') ||
      req.url.startsWith('/bridge/') ||
      req.url.startsWith('/account/contact-verification/') ||
      req.url.startsWith('/account/user-data') ||
      req.url.startsWith('/auth/confirm-handoff/') ||
      req.url.startsWith('/supabase-proxy/') ||
      req.url === '/health' ||
      req.url.startsWith('/health?')
    ) {
      req.url = `/api${req.url}`;
    }
    next();
  });

  registerExternalBridgeRoutes(app);
  registerAccountSecurityRoutes(app);
  registerAuthHandoffRoutes(app);
  registerUserDataRoutes(app);

  app.get('/api/health', (_req: Request, res: Response) => {
    const apiKey = process.env.TMDB_API_KEY || FALLBACK_SERVER_KEY;
    res.json({ ok: true, tmdbConfigured: Boolean(apiKey) });
  });

  app.options('/api/supabase-proxy/*', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'authorization, x-client-info, apikey, content-type, x-supabase-api-version, prefer, range, x-upsert'
    );
    res.status(204).end();
  });

  app.all('/api/supabase-proxy/*', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const rawBaseUrl = (
        process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        'https://umginlxnunahennujkan.supabase.co'
      )
        .trim()
        .replace(/\/rest\/v1\/?$/i, '')
        .replace(/\/auth\/v1\/?$/i, '')
        .replace(/\/+$/, '');

      const rawSubpath = ((req.params as Record<string, string>)[0] || '')
        .replace(/^\/+/, '')
        .replace(/\.\./g, '');

      const allowedPrefixes = ['auth/v1/', 'rest/v1/', 'storage/v1/', 'functions/v1/'];
      if (!allowedPrefixes.some((p) => rawSubpath.startsWith(p))) {
        res.status(400).json({ error: 'Endpoint Supabase não permitido.' });
        return;
      }

      const qIdx = req.originalUrl.indexOf('?');
      const queryPart = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
      const upstreamUrl = `${rawBaseUrl}/${rawSubpath}${queryPart}`;

      const forwardHeaders: Record<string, string> = {};
      const allowedHeaderNames = [
        'apikey',
        'authorization',
        'content-type',
        'accept',
        'prefer',
        'range',
        'x-client-info',
        'x-supabase-api-version',
        'x-upsert',
      ];
      for (const name of allowedHeaderNames) {
        const val = req.headers[name];
        if (typeof val === 'string' && val) {
          forwardHeaders[name] = val;
        }
      }

      let bodyPayload: string | Uint8Array | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        if (Buffer.isBuffer(req.body)) {
          bodyPayload = new Uint8Array(req.body);
        } else if (typeof req.body === 'string') {
          bodyPayload = req.body;
        } else if (req.body && typeof req.body === 'object') {
          const hasKeys = Array.isArray(req.body) || Object.keys(req.body).length > 0;
          const isJsonHeader = (forwardHeaders['content-type'] || '')
            .toLowerCase()
            .includes('application/json');
          if (hasKeys || isJsonHeader) {
            bodyPayload = JSON.stringify(req.body);
          }
        }
      }

      const upstream = await fetch(upstreamUrl, {
        method: req.method,
        headers: forwardHeaders,
        body: bodyPayload as BodyInit | undefined,
        signal: AbortSignal.timeout(12000),
      });

      res.status(upstream.status);
      const passRespHeaders = [
        'content-type',
        'content-range',
        'x-total-count',
        'cache-control',
      ];
      for (const hName of passRespHeaders) {
        const hVal = upstream.headers.get(hName);
        if (hVal) res.setHeader(hName, hVal);
      }

      const rawBuf = Buffer.from(await upstream.arrayBuffer());
      res.end(rawBuf);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Falha ao conectar ao serviço de autenticação.' });
      }
    }
  });

  app.get('/api/tmdb/*', async (req: Request, res: Response) => {
    try {
      const apiKey = process.env.TMDB_API_KEY || FALLBACK_SERVER_KEY;
      if (!apiKey) {
        res.status(500).json({
          error: 'TMDB_API_KEY não configurada no servidor.',
        });
        return;
      }

      const rawSubpath = (req.params as Record<string, string>)[0] || '';
      const cleanPath = rawSubpath.replace(/^\/+/, '').replace(/\.\./g, '');

      const isAllowed = ALLOWED_PREFIXES.some(
        (prefix) => cleanPath === prefix || cleanPath.startsWith(prefix)
      );

      if (!cleanPath || !isAllowed) {
        res.status(400).json({ error: 'Endpoint TMDB inválido ou não permitido.' });
        return;
      }

      const targetUrl = new URL(`${TMDB_BASE_URL}/${cleanPath}`);

      if (!req.query.language) {
        targetUrl.searchParams.set('language', 'pt-BR');
      }

      for (const [key, value] of Object.entries(req.query)) {
        if (key.toLowerCase() === 'api_key') continue;
        if (Array.isArray(value)) {
          targetUrl.searchParams.set(key, String(value[0]));
        } else if (value !== undefined && value !== null && String(value) !== '') {
          targetUrl.searchParams.set(key, String(value));
        }
      }

      if (!targetUrl.searchParams.has('include_adult')) {
        targetUrl.searchParams.set('include_adult', 'false');
      }

      const isSearch = cleanPath.startsWith('search/');
      const cacheKey = `${cleanPath}?${targetUrl.searchParams.toString()}`;

      if (!isSearch) {
        const cached = tmdbServerCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          res.setHeader('X-LoveFlix-Cache', 'HIT');
          res.status(cached.status).json(cached.data);
          return;
        }
      }

      targetUrl.searchParams.set('api_key', apiKey);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      const upstream = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const contentType = upstream.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await upstream.json()
        : { error: await upstream.text() };

      if (upstream.ok) {
        const isPersonSearch = cleanPath.startsWith('search/person');
        const isTvSearch = cleanPath.startsWith('search/tv');
        const isMovieSearch = cleanPath.startsWith('search/movie');
        const isMultiSearch = cleanPath.startsWith('search/multi');

        if (
          !isPersonSearch &&
          (cleanPath.startsWith('search/') ||
            cleanPath.startsWith('movie/now_playing') ||
            cleanPath.startsWith('movie/upcoming') ||
            cleanPath.startsWith('trending/') ||
            cleanPath.startsWith('discover/movie') ||
            cleanPath.startsWith('movie/popular') ||
            cleanPath.startsWith('movie/top_rated'))
        ) {
          try {
            if (
              payload &&
              typeof payload === 'object' &&
              Array.isArray((payload as Record<string, unknown>).results)
            ) {
              const resList = (
                payload as {
                  results: Array<{
                    id: number;
                    release_date?: string;
                    first_air_date?: string;
                    media_type?: string;
                  }>;
                }
              ).results;
              const today = new Date().toISOString().slice(0, 10);

              const visibilityChecks = await Promise.all(
                resList.map(async (item) => {
                  if (!item || !item.id) return false;
                  const resolvedType =
                    item.media_type ||
                    (isTvSearch ? 'tv' : isMovieSearch ? 'movie' : undefined);

                  if (resolvedType === 'person') return true;

                  if (resolvedType === 'tv') {
                    if (isMultiSearch || isTvSearch || cleanPath.startsWith('trending/')) {
                      if (item.first_air_date && item.first_air_date > today) return false;
                      return checkTvSearchAvailability(item.id);
                    }
                    return true;
                  }

                  return !(await isMovieExcludedFromPlatform({
                    id: item.id,
                    release_date: item.release_date,
                    media_type: 'movie',
                  }));
                })
              );

              const filtered: typeof resList = [];
              for (let i = 0; i < resList.length; i++) {
                if (visibilityChecks[i]) {
                  filtered.push(resList[i]);
                }
              }
              (payload as { results: typeof filtered }).results = filtered;
            }
          } catch {
            // ignore
          }
        }

        pruneCache();
        tmdbServerCache.set(cacheKey, {
          status: upstream.status,
          data: payload,
          expiresAt: Date.now() + (isSearch ? 30 * 1000 : CACHE_TTL_MS),
        });
      }

      if (isSearch) {
        res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
      }
      res.setHeader('X-LoveFlix-Cache', 'MISS');
      res.status(upstream.status).json(payload);
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Tempo limite excedido ao consultar a TMDB.'
          : 'Falha de comunicação com o serviço da TMDB.';
      res.status(502).json({ error: message });
    }
  });

  // Stage 0: Intelligent Cinema-Only Verification & Auto-Exclusion Filter
  app.get('/api/supercdn/cinema-filter', async (_req: Request, res: Response) => {
    try {
      const state = await getCinemaFilterState();
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600');
      res.status(200).json({
        ok: true,
        cinemaOnlyIds: Array.from(state.cinemaOnlyIds),
        totalExcluded: state.cinemaOnlyIds.size,
        lastUpdated: state.lastUpdated,
      });
    } catch {
      res.status(200).json({ ok: false, cinemaOnlyIds: [], totalExcluded: 0 });
    }
  });

  app.get('/api/supercdn/cinema-status', async (req: Request, res: Response) => {
    try {
      const tmdbId = String(req.query.tmdbId || '').replace(/\D/g, '');
      if (!tmdbId) {
        res.status(200).json({ ok: true, isCinemaOnly: false });
        return;
      }
      const isCinemaOnly = await isMovieCinemaOnly(tmdbId);
      res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=300');
      res.status(200).json({ ok: true, tmdbId, isCinemaOnly });
    } catch {
      res.status(200).json({ ok: false, tmdbId: req.query.tmdbId, isCinemaOnly: false });
    }
  });

  // Stage 1: Curated Doramas Discovery Endpoint (filters out 0-channel Asian broadcast shows)
  app.get('/api/supercdn/doramas', async (req: Request, res: Response) => {
    try {
      const data = await discoverCuratedDoramas(req.query as Record<string, unknown>);
      if (!data) {
        res.status(502).json({ error: 'Não foi possível consultar o catálogo de doramas.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=900');
      res.status(200).json(data);
    } catch {
      res.status(502).json({ error: 'Falha ao carregar catálogo curado de doramas.' });
    }
  });

  // Stage 2: Real-Time 3-Channel Availability Inspection + Canal 1 Pre-Warm
  app.get('/api/supercdn/availability', async (req: Request, res: Response) => {
    try {
      const rawType = String(req.query.type || 'movie').toLowerCase();
      const type: 'movie' | 'tvshow' =
        rawType === 'tv' || rawType === 'tvshow' ? 'tvshow' : 'movie';
      const imdb = String(req.query.imdb || '').trim();
      const tmdbId = String(req.query.tmdbId || '').replace(/\D/g, '');
      const season = String(Math.max(1, Number(req.query.season) || 1));
      const episode = String(Math.max(1, Number(req.query.episode) || 1));

      if (!/^tt\d{4,12}$/i.test(imdb) && !tmdbId) {
        res.status(200).json({
          ok: true,
          availableChannels: [],
          recommendedChannel: null,
          channels: { 1: false, 2: false, 3: false },
        });
        return;
      }

      const report = await checkTitleChannelAvailability({
        type,
        imdb,
        tmdbId: tmdbId || undefined,
        season,
        episode,
      });

      res.setHeader(
        'Cache-Control',
        report.transient ? 'no-store' : 'public, max-age=120, s-maxage=300'
      );
      res.status(200).json({
        ok: true,
        ...report,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: false,
        availableChannels: [1, 2, 3],
        recommendedChannel: 1,
        channels: { 1: true, 2: true, 3: true },
      });
    }
  });

  // Stage 3: Stream Resolver with Optional IMDb + Automatic Channel Fallback
  app.get('/api/supercdn/stream', async (req: Request, res: Response) => {
    try {
      const rawType = String(req.query.type || 'movie').toLowerCase();
      const type: 'movie' | 'tvshow' =
        rawType === 'tv' || rawType === 'tvshow' ? 'tvshow' : 'movie';
      const imdb = String(req.query.imdb || '').trim();
      const tmdbId = String(req.query.tmdbId || '').replace(/\D/g, '');
      const season = String(Math.max(1, Number(req.query.season) || 1));
      const episode = String(Math.max(1, Number(req.query.episode) || 1));
      const rawChannel = Number(req.query.channel) || 1;
      const channel: 1 | 2 | 3 = rawChannel === 2 ? 2 : rawChannel === 3 ? 3 : 1;
      const warmOnly = req.query.warm === '1';
      const allowFallback =
        req.query.mode === 'json' ||
        req.query.nofallback === '1' ||
        channel === 2 ||
        channel === 3
          ? false
          : req.query.fallback !== '0';
      const audioPref = req.query.audioPref === 'original' ? 'original' : 'pt';

      if (!/^tt\d{4,12}$/i.test(imdb) && !tmdbId) {
        if (warmOnly) {
          res.status(204).end();
          return;
        }
        if (req.query.mode === 'json') {
          res.status(200).json({ ok: false, available: false, resolvedChannel: channel, url: null });
          return;
        }
        res
          .status(400)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(
            renderStatusHtml(
              'Identificador não encontrado',
              'Este título ainda não possui código vinculado para reprodução.'
            )
          );
        return;
      }

      const meta = parsePlayerMetaFromQuery(req.query);

      const resolved = await resolveStreamWithFallback({
        type,
        imdb,
        tmdbId: tmdbId || undefined,
        season,
        episode,
        channel,
        warmOnly,
        allowFallback,
        audioPref,
        meta,
      });

      if (warmOnly) {
        res.status(200).json({
          ok: true,
          kind: resolved.kind,
          available: resolved.available,
          resolvedChannel: resolved.resolvedChannel,
        });
        return;
      }

      if (req.query.mode === 'json') {
        res.status(200).json({
          ok: true,
          kind: resolved.kind,
          available: resolved.available,
          resolvedChannel: resolved.resolvedChannel,
          url: resolved.url || null,
        });
        return;
      }

      if (resolved.kind === 'redirect' && resolved.url) {
        res.redirect(302, resolved.url);
        return;
      }

      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          resolved.html ||
            renderStatusHtml(
              'Canal temporariamente indisponível',
              'Selecione outro canal no topo da tela para continuar assistindo.'
            )
        );
    } catch {
      if (req.query.warm === '1' || req.query.mode === 'json') {
        res.status(200).json({ ok: false, available: false, url: null });
        return;
      }
      res
        .status(502)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderStatusHtml(
            'Falha ao conectar ao servidor de vídeo',
            'Alternando ou tentando outro canal você pode iniciar a reprodução imediatamente.'
          )
        );
    }
  });

  app.get('/api/supercdn/native-player', (req: Request, res: Response) => {
    const rawSrc = typeof req.query.src === 'string' ? req.query.src.trim() : '';
    const isValidNativeSrc =
      rawSrc.startsWith('/__native_stream/') &&
      !rawSrc.startsWith('//') &&
      !/[\r\n\0]/.test(rawSrc);

    if (!isValidNativeSrc) {
      res
        .status(400)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderStatusHtml(
            'Fluxo de vídeo inválido',
            'Selecione outro canal disponível no topo do reprodutor.'
          )
        );
      return;
    }

    const validatedSubs: SubtitleTrackItem[] = [];
    const rawSubs = typeof req.query.subs === 'string' ? req.query.subs : '';
    if (rawSubs && rawSubs.length <= 4096) {
      try {
        const parsed = JSON.parse(rawSubs);
        if (Array.isArray(parsed)) {
          for (const item of parsed.slice(0, 8)) {
            if (!item || typeof item !== 'object') continue;
            const subSrc = typeof item.src === 'string' ? item.src.trim() : '';
            if (
              !subSrc ||
              (!subSrc.startsWith('/__native_stream/') && !subSrc.startsWith('/api/supercdn/')) ||
              subSrc.startsWith('//') ||
              /[\r\n\0]/.test(subSrc)
            ) {
              continue;
            }
            const rawLabel = typeof item.label === 'string' ? item.label.trim() : 'Português';
            const rawLang = typeof item.lang === 'string' ? item.lang.trim() : 'pt';
            validatedSubs.push({
              src: subSrc,
              label: rawLabel.slice(0, 40) || 'Português',
              lang: /^[a-zA-Z0-9_-]{1,12}$/.test(rawLang) ? rawLang : 'pt',
              isDefault: false,
            });
          }
        }
      } catch {
        // ignore invalid subtitle metadata
      }
    }

    const meta = parsePlayerMetaFromQuery(req.query);
    const rawChannel = Number(req.query.channel);
    const channel: 2 | 3 = rawChannel === 3 ? 3 : 2;

    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-store')
      .send(renderDirectVideoHtml(rawSrc, validatedSubs, null, meta, { channel }));
  });

  app.options('/api/supercdn/hls-warm-batch', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.post('/api/supercdn/hls-warm-batch', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const rawUrls: unknown[] = Array.isArray(req.body?.urls) ? req.body.urls : [];
      const validTargets: Array<{ idx: number; targetUrl: string; origin: string }> = [];

      for (let idx = 0; idx < Math.min(rawUrls.length, 32); idx++) {
        const raw = rawUrls[idx];
        if (typeof raw !== 'string' || !raw) continue;
        try {
          const parsed = new URL(raw, 'http://localhost');
          const kind = parsed.searchParams.get('kind') || 'segment';
          const targetUrl = parsed.searchParams.get('u') || '';
          const origin = parsed.searchParams.get('o') || 'https://vaiquecol.com';
          const sig = parsed.searchParams.get('s') || '';
          if (
            kind === 'segment' &&
            targetUrl &&
            /^https?:\/\//i.test(targetUrl) &&
            verifyHlsProxySignature(targetUrl, origin, 'segment', sig)
          ) {
            validTargets.push({ idx, targetUrl, origin });
          }
        } catch {
          // ignore invalid url entry
        }
      }

      if (validTargets.length === 0) {
        res.status(200).json({ ok: true, warmed: [], count: 0 });
        return;
      }

      const warmedIndices: number[] = [];
      const tasks = validTargets.map(async (item) => {
        const seg = await getOrFetchCachedSegment(item.targetUrl, item.origin);
        if (seg) {
          warmedIndices.push(item.idx);
        }
      });

      await Promise.race([
        Promise.allSettled(tasks),
        new Promise((resolve) => setTimeout(resolve, 8200)),
      ]);

      res.status(200).json({ ok: true, warmed: warmedIndices, count: warmedIndices.length });
    } catch {
      res.status(200).json({ ok: false, warmed: [], count: 0 });
    }
  });

  app.options('/api/supercdn/hls-proxy', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.status(204).end();
  });

  app.get('/api/supercdn/hls-proxy', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');
    try {
      const kind = String(req.query.kind || 'segment');
      const targetUrl = String(req.query.u || '');
      const origin = String(req.query.o || 'https://vaiquecol.com');
      const sig = String(req.query.s || '');

      if (
        !targetUrl ||
        !/^https?:\/\//i.test(targetUrl) ||
        (kind !== 'manifest' && kind !== 'segment' && kind !== 'subtitle' && kind !== 'media') ||
        !verifyHlsProxySignature(targetUrl, origin, kind, sig)
      ) {
        res.status(403).end('Forbidden');
        return;
      }

      if (kind === 'manifest') {
        const audioPref = req.query.ap === 'original' ? 'original' : 'pt';
        const manifest = await getOrFetchRewrittenManifest(targetUrl, origin, audioPref);
        if (!manifest) {
          res.status(502).end();
          return;
        }
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader(
          'Cache-Control',
          manifest.isVod ? 'public, max-age=300, s-maxage=1800' : 'public, max-age=60'
        );
        res.send(manifest.body);
        return;
      }

      if (kind === 'subtitle') {
        const upstream = await fetchUpstreamWithRetry(
          targetUrl,
          {
            Origin: origin,
            Referer: `${origin}/`,
            'User-Agent': BROWSER_USER_AGENT,
            Accept: '*/*',
          },
          12000,
          2
        );
        if (!upstream.ok) {
          res.status(upstream.status).end();
          return;
        }
        let subText = await upstream.text();
        if (!subText.trimStart().startsWith('WEBVTT')) {
          subText = `WEBVTT\n\n${subText.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')}`;
        }
        res.status(200);
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.send(subText);
        return;
      }

      if (kind !== 'media') {
        triggerServerReadAhead(targetUrl, origin);

        if (!req.headers.range) {
          const seg = await getOrFetchCachedSegment(targetUrl, origin);
          if (!seg) {
            res.status(502).end();
            return;
          }
          res.status(200);
          res.setHeader('Content-Type', seg.contentType);
          res.setHeader(
            'Cache-Control',
            'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600'
          );
          res.setHeader('Content-Length', String(seg.buffer.byteLength));
          res.end(seg.buffer);
          return;
        }
      }

      const upstreamHeaders: Record<string, string> = {
        Origin: origin,
        Referer: `${origin}/`,
        'User-Agent': BROWSER_USER_AGENT,
        Accept: '*/*',
        ...(req.headers.range ? { Range: String(req.headers.range) } : {}),
      };

      const upstream = await fetchUpstreamWithRetry(targetUrl, upstreamHeaders, 15000, 2);
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      res.status(upstream.status);
      const upstreamCt = upstream.headers.get('content-type') || '';
      res.setHeader(
        'Content-Type',
        kind === 'media'
          ? upstreamCt || (/\.mp4(\?|$)/i.test(targetUrl) ? 'video/mp4' : 'application/octet-stream')
          : inferSegmentContentType(targetUrl, upstreamCt)
      );
      if (kind === 'media') {
        res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      }
      res.setHeader(
        'Cache-Control',
        'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600'
      );

      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502);
          res.end();
        });
        nodeStream.pipe(res);
      } else {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.end(buf);
      }
    } catch {
      if (!res.headersSent) {
        res.status(502);
      }
      res.end();
    }
  });
}
