import {
  SUPERCDN_BASE_URL,
  BROWSER_USER_AGENT,
  FALLBACK_SERVER_KEY,
  buildHlsProxyPath,
  warmInitialHlsStream,
  type AudioLanguagePreference,
  type SubtitleTrackItem,
} from './hlsEngine.js';
import {
  STREAMBETTER_PUBLIC_KEY,
  checkSuperFlixCatalogAvailable,
  getStreamBetterCatalogIndex,
  getStreamBetterTitleMeta,
  probeStreamBetterAvailable,
} from './catalogAvailability.js';
import { isMovieCinemaOnly } from './cinemaFilter.js';
import {
  renderStatusHtml,
  renderDirectVideoHtml,
  type PlayerMediaMeta,
} from './playerHtml.js';

export interface SuperCdnResolvedEntry {
  kind: 'redirect' | 'html';
  available: boolean;
  resolvedChannel: 1 | 2 | 3;
  url?: string;
  html?: string;
  masterHlsUrl?: string;
  embedOrigin?: string;
  directMediaUrl?: string;
  subtitleTracks?: SubtitleTrackItem[];
  transientError?: boolean;
  expiresAt: number;
}

export interface ChannelAvailabilityReport {
  availableChannels: Array<1 | 2 | 3>;
  recommendedChannel: 1 | 2 | 3 | null;
  channels: {
    1: boolean;
    2: boolean;
    3: boolean;
  };
  channelUrls?: {
    2?: string;
    3?: string;
  };
  transient?: boolean;
}

interface ResolvedProviderOption {
  videoId: string;
  url: string;
  captionUrl: string | null;
  host: string;
  isDublado: boolean;
}

interface TitleProvidersMap {
  slot1Dublado: ResolvedProviderOption | null;
  slot1Original: ResolvedProviderOption | null;
  slot1Fallback: ResolvedProviderOption | null;
  slot1AlternateFallback: ResolvedProviderOption | null;
  slot2Url: string;
  slot3Url: string;
  hasExplicitSuperFlix: boolean;
  hasExplicitStreamBetter: boolean;
  expiresAt: number;
}

const superCdnStreamCache = new Map<string, SuperCdnResolvedEntry>();
const SUPERCDN_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const inFlightChannelResolves = new Map<string, Promise<SuperCdnResolvedEntry>>();

const titleProvidersCache = new Map<string, TitleProvidersMap>();
const TITLE_PROVIDERS_TTL_MS = 3 * 60 * 1000; // 3 minutes
const inFlightTitleProviders = new Map<string, Promise<TitleProvidersMap>>();

const availabilityCache = new Map<
  string,
  { report: ChannelAvailabilityReport; expiresAt: number }
>();
const inFlightAvailability = new Map<string, Promise<ChannelAvailabilityReport>>();
const AVAILABILITY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function encodePackerBase(num: number, radix: number): string {
  const prefix = num < radix ? '' : encodePackerBase(Math.floor(num / radix), radix);
  const rem = num % radix;
  const char = rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
  return prefix + char;
}

function unpackDeanEdwards(html: string): string {
  const match = html.match(
    /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('((?:\\.|[^'\\])*)',\s*(\d+),\s*(\d+),\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/
  );
  if (!match) return '';
  let payload = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  const radix = Number(match[2]);
  let count = Number(match[3]);
  const symtab = match[4].split('|');
  if (!radix || !count || symtab.length === 0) return '';

  const dict: Record<string, string> = {};
  while (count--) {
    const token = encodePackerBase(count, radix);
    dict[token] = symtab[count] || token;
  }

  payload = payload.replace(/\b\w+\b/g, (word) => dict[word] ?? word);
  return payload;
}

function extractCookieHeader(headers: Headers): string {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawCookies: string[] =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : headers.get('set-cookie')
      ? [headers.get('set-cookie') as string]
      : [];

  return rawCookies
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

function decodeSuperCdnVideoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
    if (/^https?:\/\//i.test(decoded)) return decoded;
    if (decoded.startsWith('//')) return `https:${decoded}`;
  } catch {
    // ignore invalid base64
  }
  return trimmed;
}

function isNativeCdnProvider(url: string, host: string): boolean {
  if (/\.(m3u8|mp4)(\?|$)/i.test(url)) return true;
  return (
    host.includes('vaiquecol') ||
    host.includes('plenoflu') ||
    host.includes('fireplayer') ||
    host.includes('firevideoplayer')
  );
}

function isSuperFlixProvider(host: string): boolean {
  return host.includes('superflix');
}

function isStreamBetterProvider(host: string): boolean {
  return host.includes('streambetter');
}

let cachedSuperCdnCookie: { cookie: string; expiresAt: number } | null = null;
let inFlightCookieFetch: Promise<string> | null = null;
let superCdnHostDownUntil = 0;
let superCdnConsecutiveFailures = 0;
const SUPERCDN_HOST_COOLDOWN_MS = 15 * 1000;
const SUPERCDN_PROBE_TIMEOUT_MS = 4500;

function markSuperCdnSuccess(): void {
  superCdnConsecutiveFailures = 0;
  superCdnHostDownUntil = 0;
}

function markSuperCdnTransportFailure(): void {
  superCdnConsecutiveFailures += 1;
  if (superCdnConsecutiveFailures >= 3) {
    superCdnHostDownUntil = Date.now() + SUPERCDN_HOST_COOLDOWN_MS;
  }
}

async function getSuperCdnCookie(): Promise<string> {
  if (superCdnHostDownUntil > Date.now()) {
    return '';
  }
  if (cachedSuperCdnCookie && cachedSuperCdnCookie.expiresAt > Date.now()) {
    return cachedSuperCdnCookie.cookie;
  }
  if (inFlightCookieFetch) {
    return inFlightCookieFetch;
  }

  inFlightCookieFetch = (async () => {
    try {
      const res = await fetch(`${SUPERCDN_BASE_URL}/`, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(SUPERCDN_PROBE_TIMEOUT_MS),
      });
      const cookie = extractCookieHeader(res.headers);
      if (cookie) {
        cachedSuperCdnCookie = {
          cookie,
          expiresAt: Date.now() + 30 * 60 * 1000,
        };
        markSuperCdnSuccess();
        return cookie;
      }
    } catch {
      markSuperCdnTransportFailure();
    }
    return '';
  })();

  try {
    return await inFlightCookieFetch;
  } finally {
    inFlightCookieFetch = null;
  }
}

async function resolveAllTitleProviders(params: {
  type: 'movie' | 'tvshow';
  imdb: string;
  tmdbId?: string;
  season: string;
  episode: string;
}): Promise<TitleProvidersMap> {
  const { type, tmdbId, season, episode } = params;
  let imdb = (params.imdb || '').trim();
  if (!/^tt\d{4,12}$/i.test(imdb) && tmdbId) {
    imdb = await resolveTmdbImdbId(type === 'tvshow' ? 'tv' : 'movie', tmdbId);
  }
  const hasValidImdb = /^tt\d{4,12}$/i.test(imdb);
  const mapKey = `${type}:${imdb || 'noimdb'}:${season}:${episode}:${tmdbId || ''}`;
  const cached = titleProvidersCache.get(mapKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const inflight = inFlightTitleProviders.get(mapKey);
  if (inflight) return inflight;

  const work = (async (): Promise<TitleProvidersMap> => {
    let html = '';
    let cookieHeader = '';
    let pageOk = false;
    const superCdnPageUrl =
      type === 'movie'
        ? `${SUPERCDN_BASE_URL}/movie/${imdb}`
        : `${SUPERCDN_BASE_URL}/tvshow/${imdb}/${season}/${episode}`;

    if (hasValidImdb && superCdnHostDownUntil <= Date.now()) {
      try {
        const cachedCookie =
          (cachedSuperCdnCookie && cachedSuperCdnCookie.expiresAt > Date.now()
            ? cachedSuperCdnCookie.cookie
            : '') || (await getSuperCdnCookie());
        let pageRes = await fetch(superCdnPageUrl, {
          method: 'GET',
          headers: {
            Referer: `${SUPERCDN_BASE_URL}/`,
            'User-Agent': BROWSER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
            ...(cachedCookie ? { Cookie: cachedCookie } : {}),
          },
          signal: AbortSignal.timeout(SUPERCDN_PROBE_TIMEOUT_MS),
        });

        let activeCookie = cachedCookie;
        if (pageRes.status === 401 || pageRes.status === 403) {
          cachedSuperCdnCookie = null;
          const freshCookie = await getSuperCdnCookie();
          if (freshCookie) {
            activeCookie = freshCookie;
            pageRes = await fetch(superCdnPageUrl, {
              method: 'GET',
              headers: {
                Referer: `${SUPERCDN_BASE_URL}/`,
                'User-Agent': BROWSER_USER_AGENT,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
                Cookie: freshCookie,
              },
              signal: AbortSignal.timeout(SUPERCDN_PROBE_TIMEOUT_MS),
            });
          }
        }

        pageOk = pageRes.ok;
        const respCookies = extractCookieHeader(pageRes.headers);
        cookieHeader = respCookies || activeCookie;
        html = pageRes.ok ? await pageRes.text() : '';
        markSuperCdnSuccess();
      } catch {
        pageOk = false;
        markSuperCdnTransportFailure();
      }
    }

    const candidates: Array<{
      videoId: string;
      isDublado: boolean;
      directUrl?: string;
      directCaptionUrl?: string | null;
    }> = [];
    const seenIds = new Set<string>();
    const pushCandidate = (
      idRaw: string,
      isDublado: boolean,
      directUrl?: string,
      directCaptionUrl?: string | null
    ) => {
      const id = idRaw.trim();
      const isValidId = id.startsWith('dyn:') || /^\d+$/.test(id) || Boolean(directUrl);
      if (id && isValidId && !seenIds.has(id)) {
        seenIds.add(id);
        candidates.push({
          videoId: id,
          isDublado,
          ...(directUrl ? { directUrl } : {}),
          ...(directCaptionUrl !== undefined ? { directCaptionUrl } : {}),
        });
      }
    };

    const playerToken =
      html.match(/player_token\s*:\s*['"]([^'"]+)['"]/i)?.[1] ||
      html.match(/TVSHOW_TOKEN\s*=\s*['"]([^'"]+)['"]/i)?.[1] ||
      '';

    if (pageOk && html) {
      const groupRegex =
        /<div[^>]*class="[^"]*players_select_items[^"]*"[^>]*data-target="(\d+)"[^>]*>([\s\S]*?)(?=<div[^>]*class="[^"]*players_select_items|<div[^>]*class="[^"]*player_footer|<script|$)/gi;
      const dubGroups: string[] = [];
      const subGroups: string[] = [];

      for (const gMatch of html.matchAll(groupRegex)) {
        if (gMatch[1] === '1') dubGroups.push(gMatch[2]);
        else subGroups.push(gMatch[2]);
      }

      const itemRegex =
        /<div[^>]*class="[^"]*player_select_item[^"]*"[^>]*data-id="([^"]+)"|<div[^>]*data-id="([^"]+)"[^>]*class="[^"]*player_select_item[^"]*"/gi;

      for (const block of dubGroups) {
        for (const m of block.matchAll(itemRegex)) {
          pushCandidate(m[1] || m[2] || '', true);
        }
      }
      for (const block of subGroups) {
        for (const m of block.matchAll(itemRegex)) {
          pushCandidate(m[1] || m[2] || '', false);
        }
      }
      for (const m of html.matchAll(itemRegex)) {
        pushCandidate(m[1] || m[2] || '', true);
      }
      for (const m of html.matchAll(/data-id="([^"]+)"/gi)) {
        const rawId = m[1];
        if (rawId && (rawId.startsWith('dyn:') || /^\d+$/.test(rawId))) {
          pushCandidate(rawId, true);
        }
      }

      if (candidates.length === 0 && type === 'tvshow') {
        let episodeContentId = '';
        const directEpMatch = html.match(/DIRECT_EPISODE_ID\s*=\s*['"]?(\d+)['"]?/i);
        if (directEpMatch && Number(directEpMatch[1]) > 0) {
          episodeContentId = directEpMatch[1];
        } else {
          const epMatches = [
            ...html.matchAll(
              /data-epi-num="(\d+)"[^>]*data-contentid="(\d+)"|data-contentid="(\d+)"[^>]*data-epi-num="(\d+)"/gi
            ),
          ];
          const exactEp = epMatches.find(
            (m) => (m[1] && m[1] === episode) || (m[4] && m[4] === episode)
          );
          if (exactEp) {
            episodeContentId = exactEp[2] || exactEp[3] || '';
          } else {
            const anyContentId = html.match(/data-contentid="(\d+)"/i);
            if (anyContentId) episodeContentId = anyContentId[1];
          }
        }

        if (episodeContentId) {
          try {
            const optBody = new URLSearchParams({
              action: 'getOptions',
              contentid: episodeContentId,
              ...(playerToken ? { player_token: playerToken } : {}),
            });
            const optRes = await fetch(`${SUPERCDN_BASE_URL}/api`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Referer: superCdnPageUrl,
                Origin: SUPERCDN_BASE_URL,
                'X-Requested-With': 'XMLHttpRequest',
                'User-Agent': BROWSER_USER_AGENT,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
              },
              body: optBody.toString(),
              signal: AbortSignal.timeout(6500),
            });

            if (optRes.ok) {
              const optText = await optRes.text();
              const optJson = JSON.parse(optText) as {
                errors?: string | number;
                data?: {
                  options?: Array<{
                    ID: number | string;
                    type?: string | number;
                    url?: string;
                    caption_url?: string | null;
                  }>;
                };
              };
              const rawOptions = optJson?.data?.options || [];
              const dublado = rawOptions.filter((o) => String(o.type) === '1');
              const legendado = rawOptions.filter((o) => String(o.type) !== '1');
              for (const opt of dublado) {
                pushCandidate(String(opt.ID || opt.url || ''), true, opt.url, opt.caption_url ?? null);
              }
              for (const opt of legendado) {
                pushCandidate(String(opt.ID || opt.url || ''), false, opt.url, opt.caption_url ?? null);
              }
            }
          } catch {
            // ignore options lookup error
          }
        }
      }
    }

    const resolvedOptions = (
      await Promise.all(
        candidates.slice(0, 8).map(async (cand): Promise<ResolvedProviderOption | null> => {
          try {
            if (cand.directUrl) {
              const decodedDirect = decodeSuperCdnVideoUrl(cand.directUrl);
              if (decodedDirect && /^https?:\/\//i.test(decodedDirect)) {
                const directHost = new URL(decodedDirect).hostname.toLowerCase();
                return {
                  videoId: cand.videoId,
                  url: decodedDirect,
                  captionUrl: cand.directCaptionUrl || null,
                  host: directHost,
                  isDublado: cand.isDublado,
                };
              }
            }

            const playerBody = new URLSearchParams({
              action: 'getPlayer',
              video_id: cand.videoId,
              ...(playerToken ? { player_token: playerToken } : {}),
            });
            const playerRes = await fetch(`${SUPERCDN_BASE_URL}/api`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Referer: superCdnPageUrl,
                Origin: SUPERCDN_BASE_URL,
                'X-Requested-With': 'XMLHttpRequest',
                'User-Agent': BROWSER_USER_AGENT,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
              },
              body: playerBody.toString(),
              signal: AbortSignal.timeout(6500),
            });
            if (!playerRes.ok) return null;
            const rawBody = await playerRes.text();
            const playerJson = JSON.parse(rawBody) as {
              errors?: string | number;
              data?: { video_url?: string; video_caption_url?: string | null };
            };
            const rawVideoUrl = playerJson?.data?.video_url;
            if (!rawVideoUrl) return null;
            const decoded = decodeSuperCdnVideoUrl(rawVideoUrl);
            if (!decoded || !/^https?:\/\//i.test(decoded)) return null;
            const host = new URL(decoded).hostname.toLowerCase();
            return {
              videoId: cand.videoId,
              url: decoded,
              captionUrl: playerJson.data?.video_caption_url || null,
              host,
              isDublado: cand.isDublado,
            };
          } catch {
            return null;
          }
        })
      )
    ).filter((item): item is ResolvedProviderOption => item !== null);

    // Deterministic Channel Assignment:
    // Canal 1 -> Native SuperCDN / FirePlayer HLS (separate Dublado and Original options)
    const nativeOptions = resolvedOptions.filter((o) => isNativeCdnProvider(o.url, o.host));
    const slot1Dublado = nativeOptions.find((o) => o.isDublado) || null;
    const slot1Original = nativeOptions.find((o) => !o.isDublado) || null;
    let slot1Fallback: ResolvedProviderOption | null = null;
    let slot1AlternateFallback: ResolvedProviderOption | null = null;
    if (type === 'movie' && (hasValidImdb || tmdbId)) {
      if (!slot1Dublado && !slot1Original) {
        const movieRef = hasValidImdb ? imdb : tmdbId;
        slot1Fallback = {
          videoId: 'fallback-vaiquecol',
          url: `https://vaiquecol.com/embed2/${movieRef}`,
          captionUrl: null,
          host: 'vaiquecol.com',
          isDublado: true,
        };
      }
      if (hasValidImdb && tmdbId && tmdbId !== imdb) {
        const primaryUrl = slot1Dublado?.url || slot1Original?.url || '';
        const altRef = primaryUrl.includes(tmdbId) && !primaryUrl.includes(imdb) ? imdb : tmdbId;
        slot1AlternateFallback = {
          videoId: 'fallback-vaiquecol-alt',
          url: `https://vaiquecol.com/embed2/${altRef}`,
          captionUrl: null,
          host: 'vaiquecol.com',
          isDublado: true,
        };
      }
    } else if (type === 'tvshow' && (tmdbId || hasValidImdb)) {
      if (!slot1Dublado && !slot1Original) {
        const seriesRef = tmdbId || imdb;
        slot1Fallback = {
          videoId: 'fallback-vaiquecol',
          url: `https://vaiquecol.com/embed2/${seriesRef}-${season}-${episode}`,
          captionUrl: null,
          host: 'vaiquecol.com',
          isDublado: true,
        };
      }
      if (tmdbId && hasValidImdb && imdb !== tmdbId) {
        const primaryUrl = slot1Dublado?.url || slot1Original?.url || '';
        const altRef = primaryUrl.includes(imdb) && !primaryUrl.includes(tmdbId) ? tmdbId : imdb;
        slot1AlternateFallback = {
          videoId: 'fallback-vaiquecol-alt',
          url: `https://vaiquecol.com/embed2/${altRef}-${season}-${episode}`,
          captionUrl: null,
          host: 'vaiquecol.com',
          isDublado: true,
        };
      }
    }

    // Canal 2 -> Always SuperFlix
    const superFlixOption = resolvedOptions.find((o) => isSuperFlixProvider(o.host));
    let slot2Url = superFlixOption?.url || '';
    if (!slot2Url) {
      if (type === 'movie') {
        const movieRef = hasValidImdb ? imdb : tmdbId || '';
        if (movieRef) {
          slot2Url = `https://superflixapi.boats/filme/${movieRef}#noEpList`;
        }
      } else if (tmdbId) {
        slot2Url = `https://superflixapi.boats/serie/${tmdbId}/${season}/${episode}#noEpList`;
      }
    }

    // Canal 3 -> Always StreamBetter (or distinct 3rd-party provider if different)
    const streamBetterOption = resolvedOptions.find((o) => isStreamBetterProvider(o.host));
    const otherThirdPartyOption = resolvedOptions.find(
      (o) =>
        !isNativeCdnProvider(o.url, o.host) &&
        !isSuperFlixProvider(o.host) &&
        o.url !== slot2Url
    );
    let slot3Url = streamBetterOption?.url || otherThirdPartyOption?.url || '';
    if (!slot3Url) {
      if (type === 'movie') {
        const movieRef = tmdbId || (hasValidImdb ? imdb : '');
        if (movieRef) {
          slot3Url = `https://streambetter.lol/filme/${movieRef}?key=${STREAMBETTER_PUBLIC_KEY}`;
        }
      } else if (tmdbId) {
        slot3Url = `https://streambetter.lol/serie/${tmdbId}/${season}/${episode}?key=${STREAMBETTER_PUBLIC_KEY}`;
      }
    }

    const hasFullResolution = !hasValidImdb || pageOk;
    const mapped: TitleProvidersMap = {
      slot1Dublado,
      slot1Original,
      slot1Fallback,
      slot1AlternateFallback,
      slot2Url,
      slot3Url,
      hasExplicitSuperFlix: Boolean(superFlixOption),
      hasExplicitStreamBetter: Boolean(streamBetterOption || otherThirdPartyOption),
      expiresAt: Date.now() + (hasFullResolution ? TITLE_PROVIDERS_TTL_MS : 15 * 1000),
    };
    titleProvidersCache.set(mapKey, mapped);
    return mapped;
  })();

  inFlightTitleProviders.set(mapKey, work);
  try {
    return await work;
  } finally {
    inFlightTitleProviders.delete(mapKey);
  }
}

function pickSlot1Option(
  providers: TitleProvidersMap,
  audioPref: AudioLanguagePreference
): ResolvedProviderOption | null {
  if (audioPref === 'original') {
    return providers.slot1Original || providers.slot1Dublado || providers.slot1Fallback;
  }
  return providers.slot1Dublado || providers.slot1Original || providers.slot1Fallback;
}

export async function resolveSuperCdnChannel(params: {
  type: 'movie' | 'tvshow';
  imdb: string;
  tmdbId?: string;
  season: string;
  episode: string;
  channel: 1 | 2 | 3;
  warmOnly?: boolean;
  audioPref?: AudioLanguagePreference;
  meta?: PlayerMediaMeta;
}): Promise<SuperCdnResolvedEntry> {
  const { type, tmdbId, season, episode, channel, warmOnly, meta } = params;
  let imdb = (params.imdb || '').trim();
  if (!/^tt\d{4,12}$/i.test(imdb) && tmdbId) {
    imdb = await resolveTmdbImdbId(type === 'tvshow' ? 'tv' : 'movie', tmdbId);
  }
  const audioPref: AudioLanguagePreference = params.audioPref === 'original' ? 'original' : 'pt';
  const cacheKey = `${type}:${imdb || 'noimdb'}:${tmdbId || ''}:${season}:${episode}:${channel}:${
    channel === 1 ? audioPref : 'pt'
  }`;
  const cached = superCdnStreamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (warmOnly && cached.masterHlsUrl && cached.embedOrigin) {
      await warmInitialHlsStream(cached.masterHlsUrl, cached.embedOrigin, true, audioPref);
    }
    if (!warmOnly && cached.available && cached.kind === 'html') {
      if (cached.directMediaUrl) {
        let safeDirectUrl = cached.directMediaUrl;
        try {
          const directOrigin = new URL(cached.directMediaUrl).origin;
          safeDirectUrl = /\.m3u8(\?|$)/i.test(cached.directMediaUrl)
            ? buildHlsProxyPath(cached.directMediaUrl, directOrigin, 'manifest', audioPref)
            : buildHlsProxyPath(cached.directMediaUrl, directOrigin, 'media');
        } catch {}
        return {
          ...cached,
          html: renderDirectVideoHtml(
            safeDirectUrl,
            cached.subtitleTracks || [],
            null,
            meta,
            { channel: 1 }
          ),
        };
      }
      if (cached.masterHlsUrl && cached.embedOrigin) {
        const proxiedMasterPath = buildHlsProxyPath(
          cached.masterHlsUrl,
          cached.embedOrigin,
          'manifest',
          audioPref
        );
        return {
          ...cached,
          html: renderDirectVideoHtml(
            proxiedMasterPath,
            cached.subtitleTracks || [],
            null,
            meta,
            { channel: 1 }
          ),
        };
      }
    }
    return cached;
  }

  const inflight = inFlightChannelResolves.get(cacheKey);
  if (inflight && !warmOnly) {
    return inflight;
  }

  const task = (async (): Promise<SuperCdnResolvedEntry> => {
    if (type === 'movie' && tmdbId) {
      const isCinemaExclusive = await isMovieCinemaOnly(tmdbId);
      if (isCinemaExclusive) {
        return {
          kind: 'html',
          available: false,
          resolvedChannel: channel,
          html: renderStatusHtml(
            'Exclusivo nos Cinemas 🎬',
            'Este filme ainda está em exibição exclusiva nos cinemas e não foi lançado em plataformas digitais. A Love Flix disponibilizará o filme automaticamente em alta definição assim que o lançamento oficial for liberado.'
          ),
          expiresAt: Date.now() + 60 * 1000,
        };
      }
    }

    const providers = await resolveAllTitleProviders({
      type,
      imdb,
      tmdbId,
      season,
      episode,
    });

    if (channel === 2) {
      const [sfCatalog, episodeReleased] = await Promise.all([
        providers.hasExplicitSuperFlix
          ? Promise.resolve(true as const)
          : checkSuperFlixCatalogAvailable({ type, tmdbId, imdb }),
        type === 'tvshow' && tmdbId && !providers.hasExplicitSuperFlix
          ? verifyTmdbEpisodeAvailability(tmdbId, season, episode)
          : Promise.resolve(true as const),
      ]);

      if (!providers.slot2Url || sfCatalog === false || episodeReleased === false) {
        return {
          kind: 'html',
          available: false,
          resolvedChannel: 2,
          html: renderStatusHtml(
            'Canal 2 indisponível para este título',
            'Selecione outro canal disponível no topo do reprodutor para iniciar a transmissão.'
          ),
          expiresAt: Date.now() + 30 * 1000,
        };
      }
      const entry: SuperCdnResolvedEntry = {
        kind: 'redirect',
        available: true,
        resolvedChannel: 2,
        url: providers.slot2Url,
        expiresAt: Date.now() + SUPERCDN_CACHE_TTL_MS,
      };
      superCdnStreamCache.set(cacheKey, entry);
      return entry;
    }

    if (channel === 3) {
      const sbOk = providers.hasExplicitStreamBetter
        ? true
        : await verifyStreamBetterExactAvailability({
            type,
            tmdbId,
            season,
            episode,
            slot3Url: providers.slot3Url,
          });

      if (!providers.slot3Url || !sbOk) {
        return {
          kind: 'html',
          available: false,
          resolvedChannel: 3,
          html: renderStatusHtml(
            'Canal 3 indisponível para este título',
            'Selecione outro canal disponível no topo do reprodutor para iniciar a transmissão.'
          ),
          expiresAt: Date.now() + 30 * 1000,
        };
      }
      const entry: SuperCdnResolvedEntry = {
        kind: 'redirect',
        available: true,
        resolvedChannel: 3,
        url: providers.slot3Url,
        expiresAt: Date.now() + SUPERCDN_CACHE_TTL_MS,
      };
      superCdnStreamCache.set(cacheKey, entry);
      return entry;
    }

    // Channel 1 — Native SuperCDN / FirePlayer HLS
    const slot1 = pickSlot1Option(providers, audioPref);
    if (!slot1 || !slot1.url) {
      return {
        kind: 'html',
        available: false,
        resolvedChannel: 1,
        html: renderStatusHtml(
          'Canal 1 indisponível para este título',
          'Toque em outro canal disponível no topo da tela para assistir imediatamente.'
        ),
        expiresAt: Date.now() + 30 * 1000,
      };
    }

    const resolvedStreamUrl = slot1.url;
    const resolvedCaptionUrl = slot1.captionUrl;

    if (/\.(m3u8|mp4)(\?|$)/i.test(resolvedStreamUrl)) {
      let streamOrigin = SUPERCDN_BASE_URL;
      try {
        streamOrigin = new URL(resolvedStreamUrl).origin;
      } catch {}
      const proxiedDirectUrl = /\.m3u8(\?|$)/i.test(resolvedStreamUrl)
        ? buildHlsProxyPath(resolvedStreamUrl, streamOrigin, 'manifest', audioPref)
        : buildHlsProxyPath(resolvedStreamUrl, streamOrigin, 'media');
      let proxiedCaptionUrl = resolvedCaptionUrl;
      if (resolvedCaptionUrl && /^https?:\/\//i.test(resolvedCaptionUrl)) {
        try {
          const capOrigin = new URL(resolvedCaptionUrl).origin;
          proxiedCaptionUrl = buildHlsProxyPath(resolvedCaptionUrl, capOrigin, 'subtitle');
        } catch {}
      }
      const captionTracks: SubtitleTrackItem[] =
        proxiedCaptionUrl
          ? [{ label: 'Português', lang: 'pt', src: proxiedCaptionUrl }]
          : [];
      const entry: SuperCdnResolvedEntry = {
        kind: 'html',
        available: true,
        resolvedChannel: 1,
        html: renderDirectVideoHtml(proxiedDirectUrl, captionTracks, null, meta, { channel: 1 }),
        directMediaUrl: resolvedStreamUrl,
        subtitleTracks: captionTracks,
        expiresAt: Date.now() + SUPERCDN_CACHE_TTL_MS,
      };
      superCdnStreamCache.set(cacheKey, entry);
      return entry;
    }

    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(resolvedStreamUrl);
    } catch {
      parsedUrl = null;
    }
    const parsedHost = parsedUrl ? parsedUrl.hostname.toLowerCase() : '';

    if (parsedUrl && (parsedHost.includes('vaiquecol') || parsedHost.includes('plenoflu'))) {
      const candidateEmbedUrls = [resolvedStreamUrl];
      if (
        parsedHost.includes('vaiquecol') &&
        providers.slot1AlternateFallback?.url &&
        providers.slot1AlternateFallback.url !== resolvedStreamUrl
      ) {
        candidateEmbedUrls.push(providers.slot1AlternateFallback.url);
      }

      let lastDeterministicUnavailable = false;
      for (const candidateEmbedUrl of candidateEmbedUrls) {
        const candidateParsed = new URL(candidateEmbedUrl);
        const embedOrigin = candidateParsed.origin;
        let embedRes: Response | null = null;
        let deterministicUnavailable = false;

        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            embedRes = await fetch(candidateEmbedUrl, {
              method: 'GET',
              headers: {
                Referer: `${SUPERCDN_BASE_URL}/`,
                'User-Agent': BROWSER_USER_AGENT,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              },
              signal: AbortSignal.timeout(4800),
            });
            if (embedRes.ok || embedRes.status === 404 || embedRes.status === 410) {
              break;
            }
            if (attempt === 0 && (embedRes.status >= 500 || embedRes.status === 429)) {
              await new Promise((r) => setTimeout(r, 180));
              continue;
            }
            break;
          } catch {
            embedRes = null;
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 180));
            }
          }
        }

        if (embedRes && (embedRes.status === 404 || embedRes.status === 410)) {
          deterministicUnavailable = true;
        }

        if (embedRes && embedRes.ok && embedRes.status === 200) {
          const embedCookies = extractCookieHeader(embedRes.headers);
          const embedHtml = await embedRes.text();

          const isUnavailableEmbedHtml =
            embedHtml.includes('404 Not Found') ||
            embedHtml.includes('The requested URL was not found on this server') ||
            embedHtml.includes('ErrorDocument to handle the request') ||
            embedHtml.includes('Acesso proibido') ||
            /<title>\s*Desculpas\s*<\/title>/i.test(embedHtml) ||
            /o\s+v[ií]deo\s+que\s+voc[eê]\s+procura\s+n[aã]o\s+est[aá]\s+dispon[ií]vel/i.test(
              embedHtml
            );

          if (isUnavailableEmbedHtml) {
            deterministicUnavailable = true;
          } else {
            const unpacked = unpackDeanEdwards(embedHtml);
            const fpHashMatch =
              unpacked.match(/FirePlayer\(\s*["']([a-f0-9]{32})["']/i) ||
              embedHtml.match(/FirePlayer\(\s*["']([a-f0-9]{32})["']/i) ||
              embedHtml.match(/\|([a-f0-9]{32})\|/i);

            const fireHash = fpHashMatch?.[1] || '';

            const subtitleTracks: SubtitleTrackItem[] = [];
            if (unpacked) {
              const tracksSection = unpacked.match(/"tracks"\s*:\s*(\[[\s\S]*?\])/);
              if (tracksSection?.[1]) {
                try {
                  const parsedTracks = JSON.parse(tracksSection[1]) as Array<{
                    file?: string;
                    label?: string;
                    language?: string;
                  }>;
                  const prioritized = parsedTracks
                    .filter((tr) => Boolean(tr?.file))
                    .map((tr) => {
                      const meta = `${tr.language || ''} ${tr.label || ''}`.toLowerCase();
                      const isPt =
                        meta.includes('por') ||
                        meta.includes('pt') ||
                        meta.includes('portug') ||
                        meta.includes('brasil');
                      const isEn = meta.includes('eng') || meta.includes('english');
                      const isEs =
                        meta.includes('spa') || meta.includes('spanish') || meta.includes('espan');
                      return { tr, isPt, isEn, isEs };
                    })
                    .filter((item) => item.isPt || item.isEn || item.isEs)
                    .sort((a, b) => Number(b.isPt) - Number(a.isPt));

                  for (const { tr, isPt, isEn } of prioritized) {
                    if (!tr.file) continue;
                    const absSub = new URL(tr.file, candidateEmbedUrl).toString();
                    subtitleTracks.push({
                      label: isPt ? 'Português' : isEn ? 'Inglês' : tr.label || 'Espanhol',
                      lang: isPt ? 'pt' : isEn ? 'en' : 'es',
                      src: buildHlsProxyPath(absSub, embedOrigin, 'subtitle'),
                      isDefault: false,
                    });
                  }
                } catch {
                  // ignore malformed tracks
                }
              }
            }

            if (!fireHash) {
              deterministicUnavailable = true;
            } else {
              for (let vAttempt = 0; vAttempt < 2; vAttempt++) {
                try {
                  const videoApiRes = await fetch(
                    `${embedOrigin}/player/index.php?data=${fireHash}&do=getVideo`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                        Referer: candidateEmbedUrl,
                        Origin: embedOrigin,
                        'X-Requested-With': 'XMLHttpRequest',
                        'User-Agent': BROWSER_USER_AGENT,
                        ...(embedCookies ? { Cookie: embedCookies } : {}),
                      },
                      body: new URLSearchParams({
                        hash: fireHash,
                        r: `${SUPERCDN_BASE_URL}/`,
                      }).toString(),
                      signal: AbortSignal.timeout(5500),
                    }
                  );

                  if (videoApiRes.ok) {
                    const rawVideoBody = await videoApiRes.text();
                    let videoJson: {
                      videoSource?: string;
                      securedLink?: string;
                      videoImage?: string;
                    } | null = null;
                    try {
                      videoJson = JSON.parse(rawVideoBody);
                    } catch {
                      videoJson = null;
                    }

                    const masterHlsUrl = (videoJson?.videoSource || videoJson?.securedLink || '').trim();
                    if (masterHlsUrl && /^https?:\/\//i.test(masterHlsUrl)) {
                      const proxiedMasterPath = buildHlsProxyPath(
                        masterHlsUrl,
                        embedOrigin,
                        'manifest',
                        audioPref
                      );
                      const playerHtml = renderDirectVideoHtml(
                        proxiedMasterPath,
                        subtitleTracks,
                        null,
                        meta,
                        { channel: 1 }
                      );
                      const entry: SuperCdnResolvedEntry = {
                        kind: 'html',
                        available: true,
                        resolvedChannel: 1,
                        html: playerHtml,
                        masterHlsUrl,
                        embedOrigin,
                        subtitleTracks,
                        expiresAt: Date.now() + SUPERCDN_CACHE_TTL_MS,
                      };
                      superCdnStreamCache.set(cacheKey, entry);

                      if (warmOnly) {
                        await warmInitialHlsStream(masterHlsUrl, embedOrigin, true, audioPref);
                      } else {
                        void warmInitialHlsStream(masterHlsUrl, embedOrigin, false, audioPref);
                      }

                      return entry;
                    }
                    deterministicUnavailable = true;
                    break;
                  }
                  if (vAttempt === 0 && (videoApiRes.status >= 500 || videoApiRes.status === 429)) {
                    await new Promise((r) => setTimeout(r, 180));
                    continue;
                  }
                  break;
                } catch {
                  if (vAttempt === 0) {
                    await new Promise((r) => setTimeout(r, 180));
                  }
                }
              }
            }
          }
        }

        lastDeterministicUnavailable = deterministicUnavailable;
        if (!deterministicUnavailable) {
          break;
        }
      }

      const deadVaiquecolEntry: SuperCdnResolvedEntry = {
        kind: 'html',
        available: false,
        resolvedChannel: 1,
        transientError: !lastDeterministicUnavailable,
        html: renderStatusHtml(
          'Canal 1 indisponível para este título',
          'Selecione outro canal disponível no topo do reprodutor para iniciar a transmissão.'
        ),
        expiresAt: Date.now() + (lastDeterministicUnavailable ? 60 * 1000 : 10 * 1000),
      };
      if (lastDeterministicUnavailable) {
        superCdnStreamCache.set(cacheKey, deadVaiquecolEntry);
      }
      return deadVaiquecolEntry;
    }

    let isReachable = true;
    try {
      const probeRes = await fetch(resolvedStreamUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: '*/*',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (probeRes.status === 404 || probeRes.status === 410) {
        isReachable = false;
      }
    } catch {
      // optimistic on transient timeout
    }

    if (!isReachable) {
      const deadEntry: SuperCdnResolvedEntry = {
        kind: 'html',
        available: false,
        resolvedChannel: 1,
        html: renderStatusHtml(
          'Canal 1 indisponível para este título',
          'Selecione outro canal disponível no topo do reprodutor para iniciar a transmissão.'
        ),
        expiresAt: Date.now() + 60 * 1000,
      };
      superCdnStreamCache.set(cacheKey, deadEntry);
      return deadEntry;
    }

    const entry: SuperCdnResolvedEntry = {
      kind: 'redirect',
      available: true,
      resolvedChannel: 1,
      url: resolvedStreamUrl,
      expiresAt: Date.now() + SUPERCDN_CACHE_TTL_MS,
    };
    superCdnStreamCache.set(cacheKey, entry);
    return entry;
  })();

  inFlightChannelResolves.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightChannelResolves.delete(cacheKey);
  }
}

/**
 * Stage 2: Real-Time 3-Channel Availability Check + Pre-Warm
 * Checks Canal 1 (SuperCDN HLS), Canal 2 (SuperFlix), and Canal 3 (StreamBetter) in parallel
 * while pre-warming Canal 1 playlists if available.
 */
export async function checkTitleChannelAvailability(params: {
  type: 'movie' | 'tvshow';
  imdb: string;
  tmdbId?: string;
  season: string;
  episode: string;
}): Promise<ChannelAvailabilityReport> {
  const { type, tmdbId, season, episode } = params;
  let imdb = (params.imdb || '').trim();
  if (!/^tt\d{4,12}$/i.test(imdb) && tmdbId) {
    imdb = await resolveTmdbImdbId(type === 'tvshow' ? 'tv' : 'movie', tmdbId);
  }
  const key = `${type}:${imdb || 'noimdb'}:${tmdbId || ''}:${season}:${episode}`;
  const cached = availabilityCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.report;
  }

  const inflight = inFlightAvailability.get(key);
  if (inflight) return inflight;

  const work = (async (): Promise<ChannelAvailabilityReport> => {
    const cinemaCheckPromise =
      type === 'movie' && tmdbId ? isMovieCinemaOnly(tmdbId) : Promise.resolve(false);

    const providersPromise = resolveAllTitleProviders({
      type,
      imdb,
      tmdbId,
      season,
      episode,
    });

    const sfPrePromise = checkSuperFlixCatalogAvailable({ type, tmdbId, imdb });
    const sbIndexPrePromise = getStreamBetterCatalogIndex();
    const episodeReleasedPromise =
      type === 'tvshow' && tmdbId
        ? verifyTmdbEpisodeAvailability(tmdbId, season, episode)
        : Promise.resolve(true as const);

    const isCinemaExclusive = await cinemaCheckPromise;
    if (isCinemaExclusive) {
      return {
        availableChannels: [],
        recommendedChannel: null,
        channels: {
          1: false,
          2: false,
          3: false,
        },
      };
    }

    const providers = await providersPromise;

    const [ch1Entry, sfStatus, sbAvailable, episodeReleased] = await Promise.all([
      providers.slot1Dublado || providers.slot1Original || providers.slot1Fallback
        ? resolveSuperCdnChannel({
            type,
            imdb,
            tmdbId,
            season,
            episode,
            channel: 1,
            warmOnly: false,
          }).catch(() => null)
        : Promise.resolve(null),
      providers.hasExplicitSuperFlix ? Promise.resolve(true as const) : sfPrePromise,
      providers.hasExplicitStreamBetter
        ? Promise.resolve(true)
        : sbIndexPrePromise.then(() =>
            verifyStreamBetterExactAvailability({
              type,
              tmdbId,
              season,
              episode,
              slot3Url: providers.slot3Url,
            })
          ),
      episodeReleasedPromise,
    ]);

    const ch1Ok = Boolean(ch1Entry && ch1Entry.available);
    const ch1HadTransientError =
      !ch1Ok &&
      Boolean(providers.slot1Dublado || providers.slot1Original || providers.slot1Fallback) &&
      (ch1Entry === null || ch1Entry.transientError === true);
    const ch2Ok =
      Boolean(providers.slot2Url) &&
      (providers.hasExplicitSuperFlix || (sfStatus === true && episodeReleased !== false));
    const ch3Ok =
      Boolean(providers.slot3Url) &&
      (providers.hasExplicitStreamBetter || (sbAvailable && episodeReleased !== false));

    const availableChannels: Array<1 | 2 | 3> = [];
    if (ch1Ok) availableChannels.push(1);
    if (ch2Ok) availableChannels.push(2);
    if (ch3Ok) availableChannels.push(3);

    const channelUrls: { 2?: string; 3?: string } = {};
    if (ch2Ok && providers.slot2Url) channelUrls[2] = providers.slot2Url;
    if (ch3Ok && providers.slot3Url) channelUrls[3] = providers.slot3Url;

    const hasTransientError = ch1HadTransientError || (!providers.hasExplicitSuperFlix && sfStatus === 'unknown');
    const report: ChannelAvailabilityReport = {
      availableChannels,
      recommendedChannel: availableChannels[0] ?? null,
      channels: {
        1: ch1Ok,
        2: ch2Ok,
        3: ch3Ok,
      },
      ...(Object.keys(channelUrls).length > 0 ? { channelUrls } : {}),
      ...(hasTransientError ? { transient: true } : {}),
    };

    if (availabilityCache.size > 600) {
      const oldest = availabilityCache.keys().next().value;
      if (oldest) availabilityCache.delete(oldest);
    }
    availabilityCache.set(key, {
      report,
      expiresAt: Date.now() + (hasTransientError ? 15 * 1000 : AVAILABILITY_CACHE_TTL_MS),
    });

    return report;
  })();

  inFlightAvailability.set(key, work);
  try {
    return await work;
  } finally {
    inFlightAvailability.delete(key);
  }
}

/**
 * Stage 3: Automatic Channel Fallback
 * Resolves the requested channel; if unavailable for this title/episode, automatically
 * falls back to the next working channel in [1, 2, 3] order so playback never hits a dead end.
 */
export async function resolveStreamWithFallback(params: {
  type: 'movie' | 'tvshow';
  imdb: string;
  tmdbId?: string;
  season: string;
  episode: string;
  channel: 1 | 2 | 3;
  warmOnly?: boolean;
  allowFallback?: boolean;
  audioPref?: AudioLanguagePreference;
  meta?: PlayerMediaMeta;
}): Promise<SuperCdnResolvedEntry> {
  const primary = await resolveSuperCdnChannel(params);
  if (primary.available || params.warmOnly || params.allowFallback === false) {
    return primary;
  }

  const fallbackOrder: Array<1 | 2 | 3> = ([1, 2, 3] as const).filter(
    (c) => c !== params.channel
  );

  for (const altChannel of fallbackOrder) {
    const candidate = await resolveSuperCdnChannel({
      ...params,
      channel: altChannel,
    });
    if (candidate.available) {
      return candidate;
    }
  }

  return {
    kind: 'html',
    available: false,
    resolvedChannel: params.channel,
    html: renderStatusHtml(
      'Conteúdo temporariamente indisponível',
      'Este episódio ou título ainda não está disponível nos servidores de transmissão no momento.'
    ),
    expiresAt: Date.now() + 30 * 1000,
  };
}

const tmdbImdbCache = new Map<string, { imdb: string; expiresAt: number }>();
const tmdbSeasonEpisodesCache = new Map<
  string,
  { episodes: Map<number, string>; expiresAt: number }
>();
const inFlightTmdbSeasons = new Map<string, Promise<Map<number, string> | null>>();
const tvSearchAvailCache = new Map<string, { available: boolean; expiresAt: number }>();
const inFlightTvSearchAvail = new Map<string, Promise<boolean>>();

async function getTmdbSeasonEpisodeDates(
  tmdbId: string,
  season: string
): Promise<Map<number, string> | null> {
  const cleanId = String(tmdbId).replace(/\D/g, '');
  const seasonNum = Number(season);
  if (!cleanId || !Number.isInteger(seasonNum) || seasonNum < 0) return null;

  const key = `${cleanId}:${seasonNum}`;
  const cached = tmdbSeasonEpisodesCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.episodes;
  }

  const inflight = inFlightTmdbSeasons.get(key);
  if (inflight) return inflight;

  const apiKey = process.env.TMDB_API_KEY || FALLBACK_SERVER_KEY;
  if (!apiKey) return null;

  const task = (async (): Promise<Map<number, string> | null> => {
    try {
      const res = await fetch(
        `https://api.themoviedb.org/3/tv/${encodeURIComponent(cleanId)}/season/${seasonNum}?api_key=${encodeURIComponent(apiKey)}&language=pt-BR`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (res.status === 404) {
        const empty = new Map<number, string>();
        tmdbSeasonEpisodesCache.set(key, {
          episodes: empty,
          expiresAt: Date.now() + 15 * 60 * 1000,
        });
        return empty;
      }
      if (!res.ok) return null;
      const json = (await res.json()) as {
        episodes?: Array<{ episode_number?: number; air_date?: string | null }>;
      };
      const map = new Map<number, string>();
      if (Array.isArray(json.episodes)) {
        for (const ep of json.episodes) {
          const num = Number(ep?.episode_number);
          if (Number.isInteger(num) && num > 0) {
            map.set(num, typeof ep.air_date === 'string' ? ep.air_date.slice(0, 10) : '');
          }
        }
      }
      if (tmdbSeasonEpisodesCache.size > 1500) {
        const oldest = tmdbSeasonEpisodesCache.keys().next().value;
        if (oldest) tmdbSeasonEpisodesCache.delete(oldest);
      }
      tmdbSeasonEpisodesCache.set(key, {
        episodes: map,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });
      return map;
    } catch {
      return null;
    } finally {
      inFlightTmdbSeasons.delete(key);
    }
  })();

  inFlightTmdbSeasons.set(key, task);
  return task;
}

async function verifyTmdbEpisodeAvailability(
  tmdbId: string,
  season: string,
  episode: string
): Promise<boolean | 'unknown'> {
  const epNum = Number(episode);
  if (!Number.isInteger(epNum) || epNum <= 0) return false;
  const epMap = await getTmdbSeasonEpisodeDates(tmdbId, season);
  if (!epMap) return 'unknown';
  if (!epMap.has(epNum)) return false;
  const airDate = epMap.get(epNum) || '';
  if (!airDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return airDate <= today;
}

async function verifyStreamBetterExactAvailability(params: {
  type: 'movie' | 'tvshow';
  tmdbId?: string;
  season: string;
  episode: string;
  slot3Url: string;
}): Promise<boolean> {
  if (!params.slot3Url) return false;
  const cleanId = (params.tmdbId || '').replace(/\D/g, '');
  if (!cleanId) {
    return probeStreamBetterAvailable(params.slot3Url, { failOpen: false });
  }

  const sbIndex = await getStreamBetterCatalogIndex();
  if (sbIndex.loadedOk) {
    const inCatalog =
      params.type === 'movie' ? sbIndex.movieIds.has(cleanId) : sbIndex.tvIds.has(cleanId);
    if (!inCatalog) {
      return false;
    }
  }

  if (params.type === 'tvshow') {
    const seasonNum = Number(params.season || 1);
    const meta = await getStreamBetterTitleMeta(cleanId);
    if (meta) {
      if (!meta.exists || !meta.seasons.includes(seasonNum)) {
        return false;
      }
    }
  }

  return probeStreamBetterAvailable(params.slot3Url, { failOpen: false });
}

async function resolveTmdbImdbId(mediaType: 'movie' | 'tv', tmdbId: string): Promise<string> {
  const key = `${mediaType}:${tmdbId}`;
  const cached = tmdbImdbCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.imdb;
  }

  const apiKey = process.env.TMDB_API_KEY || FALLBACK_SERVER_KEY;
  if (!apiKey) return '';

  try {
    const res = await fetch(
      `https://api.themoviedb.org/3/${mediaType}/${encodeURIComponent(tmdbId)}/external_ids?api_key=${encodeURIComponent(apiKey)}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return '';
    const json = (await res.json()) as { imdb_id?: string | null };
    const imdb = json?.imdb_id && /^tt\d{4,12}$/i.test(json.imdb_id) ? json.imdb_id : '';
    if (tmdbImdbCache.size > 2000) {
      const oldest = tmdbImdbCache.keys().next().value;
      if (oldest) tmdbImdbCache.delete(oldest);
    }
    tmdbImdbCache.set(key, { imdb, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return imdb;
  } catch {
    return '';
  }
}

export async function checkMovieChannelOneAvailability(tmdbId: string): Promise<boolean> {
  const cleanId = String(tmdbId).replace(/\D/g, '');
  if (!cleanId) return false;
  const imdb = await resolveTmdbImdbId('movie', cleanId);
  const ch1 = await resolveSuperCdnChannel({
    type: 'movie',
    imdb,
    tmdbId: cleanId,
    season: '1',
    episode: '1',
    channel: 1,
    warmOnly: false,
  }).catch(() => null);
  return Boolean(ch1 && ch1.available);
}

/**
 * Fast 3-channel TV availability check for search & trending filtering:
 * Canal 2 (in-memory SuperFlix catalog) -> Canal 3 (in-memory StreamBetter catalog / live probe) -> Canal 1 (Plenoflu/VaiQueCol).
 * Keeps every series/anime/dorama available in at least 1 of the 3 channels; excludes 0/3 titles.
 */
export async function checkTvSearchAvailability(tmdbId: string | number): Promise<boolean> {
  const cleanId = String(tmdbId).replace(/\D/g, '');
  if (!cleanId) return false;

  const cached = tvSearchAvailCache.get(cleanId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.available;
  }

  const inflight = inFlightTvSearchAvail.get(cleanId);
  if (inflight) return inflight;

  const task = (async (): Promise<boolean> => {
    try {
      // 1. Instant 0ms in-memory check against Canal 2 (SuperFlix) and Canal 3 (StreamBetter)
      const [sfStatus, sbIndex] = await Promise.all([
        checkSuperFlixCatalogAvailable({ type: 'tvshow', tmdbId: cleanId }),
        getStreamBetterCatalogIndex(),
      ]);

      if (sfStatus === true) {
        saveTvSearchAvailCache(cleanId, true);
        return true;
      }

      if (sbIndex.loadedOk) {
        if (sbIndex.tvIds.has(cleanId)) {
          saveTvSearchAvailCache(cleanId, true);
          return true;
        }
      } else {
        // Fallback live probe if StreamBetter index couldn't load
        const sbUrl = `https://streambetter.lol/serie/${cleanId}/1/1?key=${STREAMBETTER_PUBLIC_KEY}`;
        const sbOk = await probeStreamBetterAvailable(sbUrl, { failOpen: false });
        if (sbOk) {
          saveTvSearchAvailCache(cleanId, true);
          return true;
        }
      }

      // 3. Canal 1 (Plenoflu / VaiQueCol) with IMDb ID lookup fallback
      const imdb = await resolveTmdbImdbId('tv', cleanId);
      const ch1 = await resolveSuperCdnChannel({
        type: 'tvshow',
        imdb,
        tmdbId: cleanId,
        season: '1',
        episode: '1',
        channel: 1,
        warmOnly: false,
      }).catch(() => null);

      const available = Boolean(ch1 && ch1.available);
      saveTvSearchAvailCache(cleanId, available);
      return available;
    } catch {
      return false;
    } finally {
      inFlightTvSearchAvail.delete(cleanId);
    }
  })();

  inFlightTvSearchAvail.set(cleanId, task);
  return task;
}

function saveTvSearchAvailCache(tmdbId: string, available: boolean): void {
  if (tvSearchAvailCache.size > 2000) {
    const oldest = tvSearchAvailCache.keys().next().value;
    if (oldest) tvSearchAvailCache.delete(oldest);
  }
  tvSearchAvailCache.set(tmdbId, {
    available,
    expiresAt: Date.now() + (available ? 20 * 60 * 1000 : 5 * 60 * 1000),
  });
}
