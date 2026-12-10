import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const DEFAULT_PUBLIC_SUPABASE_URL = 'https://umginlxnunahennujkan.supabase.co';
const DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_VaynvvfK5jIQ4ZJhwFU_fA_uUKYBO5D';

const USER_ACCOUNTS_TABLE = 'user_account_data';
const MAX_PROFILES_PER_ACCOUNT = 4;
const MAX_LIST_ITEMS = 120;
const MAX_HISTORY_ITEMS = 80;
const MAX_SEARCH_ITEMS = 20;
const MAX_REMOVED_ITEMS = 60;

export interface ServerSavedMediaEntry {
  id: number;
  media_type: 'movie' | 'tv';
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  origin_country?: string[];
  original_language?: string;
  addedAt: string;
}

export interface ServerHistoryEntry extends ServerSavedMediaEntry {
  visitedAt: string;
  interactionType: 'viewed' | 'continuing' | 'completed';
  trackedSeason?: number;
  trackedEpisode?: number;
  trackedEpisodeTitle?: string;
  playbackProgress?: {
    positionSeconds: number;
    durationSeconds: number;
    updatedAt: string;
  } | null;
}

export interface ServerProfileListMeta {
  profileUpdatedAtMs?: number;
  myListUpdatedAtMs?: number;
  favoritesUpdatedAtMs?: number;
  watchLaterUpdatedAtMs?: number;
  watchedUpdatedAtMs?: number;
  historyUpdatedAtMs?: number;
  historyClearedAtMs?: number;
  recentSearchesUpdatedAtMs?: number;
  recentSearchesClearedAtMs?: number;
  removedMyList?: Record<string, number>;
  removedFavorites?: Record<string, number>;
  removedWatchLater?: Record<string, number>;
  removedWatched?: Record<string, number>;
  removedHistory?: Record<string, number>;
}

export interface ServerProfileConfig {
  id: string;
  accountId: string;
  name: string;
  avatarSrc: string;
  isPrimary?: boolean;
  createdAt?: string;
  favoriteGenreIds: number[];
  preferredLanguage: string;
  autoplayHero: boolean;
  compactCards: boolean;
  accentPreset: 'classic' | 'vivid' | 'ruby';
  audioLanguage?: 'pt' | 'original';
  subtitlePreference?: 'auto' | 'always' | 'off';
  playbackQuality?: 'auto' | '1080p' | '720p' | '480p' | '360p' | 'saver';
  notificationsEnabled?: boolean;
  themeAppearance?: 'dark' | 'contrast';
  recommendationStyle?: 'history' | 'trending' | 'new';
  contentRatingFilter?: 'all' | '16' | 'family';
  phone?: string;
  email?: string;
  maskedPassword?: string;
  paymentMethod?: string;
  subscriptionPlan?: string;
}

export interface ServerProfileBucket {
  profile: ServerProfileConfig;
  myList: ServerSavedMediaEntry[];
  favorites: ServerSavedMediaEntry[];
  watchLater: ServerSavedMediaEntry[];
  watched: ServerSavedMediaEntry[];
  history: ServerHistoryEntry[];
  recentSearches: string[];
  listMeta?: ServerProfileListMeta;
}

export interface ServerAccountSnapshot {
  version: 1;
  accountId: string;
  updatedAtMs: number;
  profiles: Record<string, ServerProfileBucket>;
  deletedProfiles: Record<string, number>;
}

function getSupabaseConfig(): { url: string; anonKey: string; serviceRoleKey: string } {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    DEFAULT_PUBLIC_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

function createAuthVerifierClient(): SupabaseClient | null {
  const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
  const key = serviceRoleKey || anonKey;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function createUserScopedDbClient(accessToken: string): SupabaseClient | null {
  const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
  if (!url || (!anonKey && !serviceRoleKey)) return null;
  if (serviceRoleKey) {
    return createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

async function authenticateBearerUser(
  req: Request
): Promise<{ user: User; token: string } | null> {
  const authorization = req.header('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;

  const client = createAuthVerifierClient();
  if (!client) return null;

  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    return { user: data.user, token };
  } catch {
    return null;
  }
}

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

function sanitizeAvatar(raw: unknown): string {
  if (typeof raw !== 'string') return '/assets/aistudio/avatar_1.png';
  const trimmed = raw.trim();
  if (!trimmed) return '/assets/aistudio/avatar_1.png';
  if (trimmed.startsWith('data:image/')) {
    return trimmed.slice(0, 48_000);
  }
  return trimmed.slice(0, 400);
}

function sanitizeMediaEntry(raw: unknown): ServerSavedMediaEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = Number(obj.id);
  const media_type = obj.media_type === 'tv' ? 'tv' : obj.media_type === 'movie' ? 'movie' : null;
  if (!Number.isInteger(id) || id <= 0 || !media_type) return null;

  return {
    id,
    media_type,
    ...(typeof obj.title === 'string' ? { title: obj.title.slice(0, 200) } : {}),
    ...(typeof obj.name === 'string' ? { name: obj.name.slice(0, 200) } : {}),
    ...(typeof obj.original_title === 'string'
      ? { original_title: obj.original_title.slice(0, 200) }
      : {}),
    ...(typeof obj.original_name === 'string'
      ? { original_name: obj.original_name.slice(0, 200) }
      : {}),
    poster_path: typeof obj.poster_path === 'string' ? obj.poster_path.slice(0, 200) : null,
    backdrop_path: typeof obj.backdrop_path === 'string' ? obj.backdrop_path.slice(0, 200) : null,
    ...(typeof obj.release_date === 'string'
      ? { release_date: obj.release_date.slice(0, 32) }
      : {}),
    ...(typeof obj.first_air_date === 'string'
      ? { first_air_date: obj.first_air_date.slice(0, 32) }
      : {}),
    ...(typeof obj.vote_average === 'number' && Number.isFinite(obj.vote_average)
      ? { vote_average: obj.vote_average }
      : {}),
    ...(Array.isArray(obj.genre_ids)
      ? {
          genre_ids: obj.genre_ids
            .map((g) => Number(g))
            .filter((g) => Number.isInteger(g) && g > 0)
            .slice(0, 10),
        }
      : {}),
    ...(Array.isArray(obj.origin_country)
      ? {
          origin_country: obj.origin_country
            .filter((c): c is string => typeof c === 'string')
            .map((c) => c.slice(0, 8))
            .slice(0, 6),
        }
      : {}),
    ...(typeof obj.original_language === 'string'
      ? { original_language: obj.original_language.slice(0, 12) }
      : {}),
    addedAt:
      typeof obj.addedAt === 'string' && parseIsoMs(obj.addedAt) > 0
        ? obj.addedAt
        : new Date().toISOString(),
  };
}

function sanitizeHistoryEntry(raw: unknown): ServerHistoryEntry | null {
  const base = sanitizeMediaEntry(raw);
  if (!base) return null;
  const obj = raw as Record<string, unknown>;
  const interactionType =
    obj.interactionType === 'completed' || obj.interactionType === 'continuing'
      ? obj.interactionType
      : 'viewed';
  const visitedAt =
    typeof obj.visitedAt === 'string' && parseIsoMs(obj.visitedAt) > 0
      ? obj.visitedAt
      : base.addedAt;

  const entry: ServerHistoryEntry = {
    ...base,
    visitedAt,
    interactionType,
  };

  if (typeof obj.trackedSeason === 'number' && Number.isFinite(obj.trackedSeason)) {
    entry.trackedSeason = obj.trackedSeason;
  }
  if (typeof obj.trackedEpisode === 'number' && Number.isFinite(obj.trackedEpisode)) {
    entry.trackedEpisode = obj.trackedEpisode;
  }
  if (typeof obj.trackedEpisodeTitle === 'string' && obj.trackedEpisodeTitle.trim()) {
    entry.trackedEpisodeTitle = obj.trackedEpisodeTitle.slice(0, 160);
  }
  if (obj.playbackProgress && typeof obj.playbackProgress === 'object') {
    const pp = obj.playbackProgress as Record<string, unknown>;
    const pos = Number(pp.positionSeconds);
    const dur = Number(pp.durationSeconds);
    if (Number.isFinite(pos) && Number.isFinite(dur) && pos >= 0 && dur >= 0) {
      entry.playbackProgress = {
        positionSeconds: pos,
        durationSeconds: dur,
        updatedAt:
          typeof pp.updatedAt === 'string' && parseIsoMs(pp.updatedAt) > 0
            ? pp.updatedAt
            : visitedAt,
      };
    }
  }
  return entry;
}

function sanitizeRemovedMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([k, v]) => /^(movie|tv):\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v))
    .map(([k, v]) => [k, Number(v)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_REMOVED_ITEMS);
  return Object.fromEntries(entries);
}

function sanitizeListMeta(raw: unknown): ServerProfileListMeta {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

  return {
    ...(num(obj.profileUpdatedAtMs) !== undefined
      ? { profileUpdatedAtMs: num(obj.profileUpdatedAtMs) }
      : {}),
    ...(num(obj.myListUpdatedAtMs) !== undefined
      ? { myListUpdatedAtMs: num(obj.myListUpdatedAtMs) }
      : {}),
    ...(num(obj.favoritesUpdatedAtMs) !== undefined
      ? { favoritesUpdatedAtMs: num(obj.favoritesUpdatedAtMs) }
      : {}),
    ...(num(obj.watchLaterUpdatedAtMs) !== undefined
      ? { watchLaterUpdatedAtMs: num(obj.watchLaterUpdatedAtMs) }
      : {}),
    ...(num(obj.watchedUpdatedAtMs) !== undefined
      ? { watchedUpdatedAtMs: num(obj.watchedUpdatedAtMs) }
      : {}),
    ...(num(obj.historyUpdatedAtMs) !== undefined
      ? { historyUpdatedAtMs: num(obj.historyUpdatedAtMs) }
      : {}),
    ...(num(obj.historyClearedAtMs) !== undefined
      ? { historyClearedAtMs: num(obj.historyClearedAtMs) }
      : {}),
    ...(num(obj.recentSearchesUpdatedAtMs) !== undefined
      ? { recentSearchesUpdatedAtMs: num(obj.recentSearchesUpdatedAtMs) }
      : {}),
    ...(num(obj.recentSearchesClearedAtMs) !== undefined
      ? { recentSearchesClearedAtMs: num(obj.recentSearchesClearedAtMs) }
      : {}),
    removedMyList: sanitizeRemovedMap(obj.removedMyList),
    removedFavorites: sanitizeRemovedMap(obj.removedFavorites),
    removedWatchLater: sanitizeRemovedMap(obj.removedWatchLater),
    removedWatched: sanitizeRemovedMap(obj.removedWatched),
    removedHistory: sanitizeRemovedMap(obj.removedHistory),
  };
}

function sanitizeAccountSnapshot(
  raw: unknown,
  accountId: string
): ServerAccountSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawProfiles =
    obj.profiles && typeof obj.profiles === 'object'
      ? (obj.profiles as Record<string, unknown>)
      : {};

  const profiles: Record<string, ServerProfileBucket> = {};
  for (const [key, rawBucket] of Object.entries(rawProfiles)) {
    if (!rawBucket || typeof rawBucket !== 'object') continue;
    const b = rawBucket as Record<string, unknown>;
    if (!b.profile || typeof b.profile !== 'object') continue;
    const p = b.profile as Record<string, unknown>;
    const pid = (typeof p.id === 'string' && p.id.trim() ? p.id.trim() : key).slice(0, 120);
    if (!pid) continue;
    if (typeof p.accountId === 'string' && p.accountId !== accountId) continue;

    const profile: ServerProfileConfig = {
      id: pid,
      accountId,
      name:
        typeof p.name === 'string' && p.name.trim()
          ? p.name.trim().slice(0, 48)
          : 'Perfil',
      avatarSrc: sanitizeAvatar(p.avatarSrc),
      isPrimary: Boolean(p.isPrimary),
      createdAt:
        typeof p.createdAt === 'string' && parseIsoMs(p.createdAt) > 0
          ? p.createdAt
          : new Date().toISOString(),
      favoriteGenreIds: Array.isArray(p.favoriteGenreIds)
        ? p.favoriteGenreIds
            .map((g) => Number(g))
            .filter((g) => Number.isInteger(g) && g > 0)
            .slice(0, 12)
        : [28, 878, 53, 18],
      preferredLanguage:
        typeof p.preferredLanguage === 'string' ? p.preferredLanguage.slice(0, 16) : 'pt-BR',
      autoplayHero: p.autoplayHero !== false,
      compactCards: Boolean(p.compactCards),
      accentPreset:
        p.accentPreset === 'vivid' || p.accentPreset === 'ruby' ? p.accentPreset : 'classic',
      ...(p.audioLanguage === 'original' || p.audioLanguage === 'pt'
        ? { audioLanguage: p.audioLanguage }
        : {}),
      ...(p.subtitlePreference === 'always' ||
      p.subtitlePreference === 'off' ||
      p.subtitlePreference === 'auto'
        ? { subtitlePreference: p.subtitlePreference }
        : {}),
      ...(p.playbackQuality === 'auto' ||
      p.playbackQuality === '1080p' ||
      p.playbackQuality === '720p' ||
      p.playbackQuality === '480p' ||
      p.playbackQuality === '360p' ||
      p.playbackQuality === 'saver'
        ? { playbackQuality: p.playbackQuality }
        : {}),
      ...(typeof p.notificationsEnabled === 'boolean'
        ? { notificationsEnabled: p.notificationsEnabled }
        : {}),
      ...(p.themeAppearance === 'dark' || p.themeAppearance === 'contrast'
        ? { themeAppearance: p.themeAppearance }
        : {}),
      ...(p.recommendationStyle === 'history' ||
      p.recommendationStyle === 'trending' ||
      p.recommendationStyle === 'new'
        ? { recommendationStyle: p.recommendationStyle }
        : {}),
      ...(p.contentRatingFilter === 'all' ||
      p.contentRatingFilter === '16' ||
      p.contentRatingFilter === 'family'
        ? { contentRatingFilter: p.contentRatingFilter }
        : {}),
    };

    const mapList = (arr: unknown): ServerSavedMediaEntry[] =>
      Array.isArray(arr)
        ? arr
            .map(sanitizeMediaEntry)
            .filter((x): x is ServerSavedMediaEntry => x !== null)
            .slice(0, MAX_LIST_ITEMS)
        : [];

    const history = Array.isArray(b.history)
      ? b.history
          .map(sanitizeHistoryEntry)
          .filter((x): x is ServerHistoryEntry => x !== null)
          .slice(0, MAX_HISTORY_ITEMS)
      : [];

    const recentSearches = Array.isArray(b.recentSearches)
      ? b.recentSearches
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 80))
          .slice(0, MAX_SEARCH_ITEMS)
      : [];

    profiles[pid] = {
      profile,
      myList: mapList(b.myList),
      favorites: mapList(b.favorites),
      watchLater: mapList(b.watchLater),
      watched: mapList(b.watched),
      history,
      recentSearches,
      listMeta: sanitizeListMeta(b.listMeta),
    };
  }

  const deletedProfiles: Record<string, number> = {};
  if (obj.deletedProfiles && typeof obj.deletedProfiles === 'object') {
    for (const [pid, ts] of Object.entries(obj.deletedProfiles as Record<string, unknown>)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && pid.length <= 120) {
        deletedProfiles[pid] = ts;
      }
    }
  }

  return {
    version: 1,
    accountId,
    updatedAtMs:
      typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs)
        ? obj.updatedAtMs
        : Date.now(),
    profiles,
    deletedProfiles,
  };
}

function mergeRemovedMaps(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> {
  const merged = new Map<string, number>();
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [k, ts] of Object.entries(src)) {
      const prev = merged.get(k) || 0;
      if (ts > prev) merged.set(k, ts);
    }
  }
  return Object.fromEntries(
    Array.from(merged.entries())
      .sort((x, y) => y[1] - x[1])
      .slice(0, MAX_REMOVED_ITEMS)
  );
}

function mergeSavedMediaLists(
  listA: ServerSavedMediaEntry[],
  listB: ServerSavedMediaEntry[],
  removedMap: Record<string, number>
): ServerSavedMediaEntry[] {
  const byKey = new Map<string, ServerSavedMediaEntry>();
  for (const item of [...listA, ...listB]) {
    const key = `${item.media_type}:${item.id}`;
    const addedMs = parseIsoMs(item.addedAt);
    const removedAt = removedMap[key] || 0;
    if (removedAt >= addedMs) continue;

    const existing = byKey.get(key);
    if (!existing || addedMs > parseIsoMs(existing.addedAt)) {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values())
    .sort((x, y) => parseIsoMs(y.addedAt) - parseIsoMs(x.addedAt))
    .slice(0, MAX_LIST_ITEMS);
}

function mergeHistoryLists(
  histA: ServerHistoryEntry[],
  histB: ServerHistoryEntry[],
  clearedAtMs: number,
  removedMap: Record<string, number>
): ServerHistoryEntry[] {
  const byKey = new Map<string, ServerHistoryEntry>();
  for (const item of [...histA, ...histB]) {
    const key = `${item.media_type}:${item.id}`;
    const visitedMs = parseIsoMs(item.visitedAt);
    if (visitedMs <= clearedAtMs) continue;
    const removedAt = removedMap[key] || 0;
    if (removedAt >= visitedMs) continue;

    const existing = byKey.get(key);
    if (!existing || visitedMs > parseIsoMs(existing.visitedAt)) {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values())
    .sort((x, y) => parseIsoMs(y.visitedAt) - parseIsoMs(x.visitedAt))
    .slice(0, MAX_HISTORY_ITEMS);
}

export function mergeServerAccountSnapshots(
  a: ServerAccountSnapshot | null,
  b: ServerAccountSnapshot | null,
  accountId: string
): ServerAccountSnapshot {
  const deletedProfiles: Record<string, number> = {};
  for (const src of [a?.deletedProfiles, b?.deletedProfiles]) {
    if (!src) continue;
    for (const [pid, ts] of Object.entries(src)) {
      if (ts > (deletedProfiles[pid] || 0)) {
        deletedProfiles[pid] = ts;
      }
    }
  }

  const allIds = new Set<string>([
    ...Object.keys(a?.profiles || {}),
    ...Object.keys(b?.profiles || {}),
  ]);

  const mergedProfiles: Record<string, ServerProfileBucket> = {};
  for (const pid of allIds) {
    const bA = a?.profiles?.[pid];
    const bB = b?.profiles?.[pid];
    const deletedAt = deletedProfiles[pid] || 0;
    const updatedA = bA
      ? Math.max(bA.listMeta?.profileUpdatedAtMs || 0, parseIsoMs(bA.profile.createdAt))
      : 0;
    const updatedB = bB
      ? Math.max(bB.listMeta?.profileUpdatedAtMs || 0, parseIsoMs(bB.profile.createdAt))
      : 0;

    if (deletedAt > 0 && deletedAt >= Math.max(updatedA, updatedB)) {
      continue;
    }

    if (bA && !bB) {
      mergedProfiles[pid] = bA;
      continue;
    }
    if (bB && !bA) {
      mergedProfiles[pid] = bB;
      continue;
    }
    if (!bA || !bB) continue;

    const chosenProfile = updatedB >= updatedA ? bB.profile : bA.profile;
    const removedMyList = mergeRemovedMaps(bA.listMeta?.removedMyList, bB.listMeta?.removedMyList);
    const removedFavorites = mergeRemovedMaps(
      bA.listMeta?.removedFavorites,
      bB.listMeta?.removedFavorites
    );
    const removedWatchLater = mergeRemovedMaps(
      bA.listMeta?.removedWatchLater,
      bB.listMeta?.removedWatchLater
    );
    const removedWatched = mergeRemovedMaps(bA.listMeta?.removedWatched, bB.listMeta?.removedWatched);
    const removedHistory = mergeRemovedMaps(bA.listMeta?.removedHistory, bB.listMeta?.removedHistory);

    const historyClearedAtMs = Math.max(
      bA.listMeta?.historyClearedAtMs || 0,
      bB.listMeta?.historyClearedAtMs || 0
    );

    const searchClearedAtMs = Math.max(
      bA.listMeta?.recentSearchesClearedAtMs || 0,
      bB.listMeta?.recentSearchesClearedAtMs || 0
    );
    const searchUpdatedA = bA.listMeta?.recentSearchesUpdatedAtMs || 0;
    const searchUpdatedB = bB.listMeta?.recentSearchesUpdatedAtMs || 0;

    let mergedSearches: string[];
    if (searchClearedAtMs > Math.max(searchUpdatedA, searchUpdatedB)) {
      mergedSearches = [];
    } else if (searchClearedAtMs > Math.min(searchUpdatedA, searchUpdatedB)) {
      mergedSearches = searchUpdatedB >= searchUpdatedA ? bB.recentSearches : bA.recentSearches;
    } else {
      const seen = new Set<string>();
      mergedSearches = [];
      const first = searchUpdatedB >= searchUpdatedA ? bB.recentSearches : bA.recentSearches;
      const second = searchUpdatedB >= searchUpdatedA ? bA.recentSearches : bB.recentSearches;
      for (const term of [...first, ...second]) {
        const lower = term.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          mergedSearches.push(term);
        }
        if (mergedSearches.length >= MAX_SEARCH_ITEMS) break;
      }
    }

    mergedProfiles[pid] = {
      profile: {
        ...chosenProfile,
        accountId,
      },
      myList: mergeSavedMediaLists(bA.myList, bB.myList, removedMyList),
      favorites: mergeSavedMediaLists(bA.favorites, bB.favorites, removedFavorites),
      watchLater: mergeSavedMediaLists(bA.watchLater, bB.watchLater, removedWatchLater),
      watched: mergeSavedMediaLists(bA.watched, bB.watched, removedWatched),
      history: mergeHistoryLists(bA.history, bB.history, historyClearedAtMs, removedHistory),
      recentSearches: mergedSearches,
      listMeta: {
        profileUpdatedAtMs: Math.max(updatedA, updatedB),
        myListUpdatedAtMs: Math.max(
          bA.listMeta?.myListUpdatedAtMs || 0,
          bB.listMeta?.myListUpdatedAtMs || 0
        ),
        favoritesUpdatedAtMs: Math.max(
          bA.listMeta?.favoritesUpdatedAtMs || 0,
          bB.listMeta?.favoritesUpdatedAtMs || 0
        ),
        watchLaterUpdatedAtMs: Math.max(
          bA.listMeta?.watchLaterUpdatedAtMs || 0,
          bB.listMeta?.watchLaterUpdatedAtMs || 0
        ),
        watchedUpdatedAtMs: Math.max(
          bA.listMeta?.watchedUpdatedAtMs || 0,
          bB.listMeta?.watchedUpdatedAtMs || 0
        ),
        historyUpdatedAtMs: Math.max(
          bA.listMeta?.historyUpdatedAtMs || 0,
          bB.listMeta?.historyUpdatedAtMs || 0
        ),
        historyClearedAtMs,
        recentSearchesUpdatedAtMs: Math.max(searchUpdatedA, searchUpdatedB),
        recentSearchesClearedAtMs: searchClearedAtMs,
        removedMyList,
        removedFavorites,
        removedWatchLater,
        removedWatched,
        removedHistory,
      },
    };
  }

  // Enforce max 4 profiles per account (keep primary + newest)
  const orderedEntries = Object.entries(mergedProfiles).sort(([, x], [, y]) => {
    if (Boolean(x.profile.isPrimary) !== Boolean(y.profile.isPrimary)) {
      return x.profile.isPrimary ? -1 : 1;
    }
    return parseIsoMs(x.profile.createdAt) - parseIsoMs(y.profile.createdAt);
  });

  const cappedProfiles = Object.fromEntries(orderedEntries.slice(0, MAX_PROFILES_PER_ACCOUNT));

  return {
    version: 1,
    accountId,
    updatedAtMs: Math.max(a?.updatedAtMs || 0, b?.updatedAtMs || 0, Date.now()),
    profiles: cappedProfiles,
    deletedProfiles,
  };
}

const memoryAccountStore = new Map<string, ServerAccountSnapshot>();
let diskLoaded = false;
let resolvedStoreFile: string | null = null;
let writeQueue: Promise<void> = Promise.resolve();
let supabaseTableAvailable: boolean | null = null;

function resolveWritableStorePath(): string {
  if (resolvedStoreFile) return resolvedStoreFile;
  const primaryDir = path.resolve(process.cwd(), '.data');
  try {
    fs.mkdirSync(primaryDir, { recursive: true });
    const testPath = path.join(primaryDir, 'loveflix-user-accounts.json');
    if (fs.existsSync(testPath)) {
      fs.accessSync(testPath, fs.constants.R_OK | fs.constants.W_OK);
    } else {
      fs.accessSync(primaryDir, fs.constants.W_OK);
    }
    resolvedStoreFile = testPath;
    return testPath;
  } catch {
    resolvedStoreFile = '/tmp/loveflix-user-accounts.json';
    return resolvedStoreFile;
  }
}

function ensureDiskStoreLoaded(): void {
  if (diskLoaded) return;
  diskLoaded = true;
  try {
    const filePath = resolveWritableStorePath();
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [accountId, snap] of Object.entries(parsed)) {
        const sanitized = sanitizeAccountSnapshot(snap, accountId);
        if (sanitized) {
          memoryAccountStore.set(accountId, sanitized);
        }
      }
    }
  } catch (err) {
    console.warn('Unable to hydrate server user data store from disk:', err);
  }
}

function scheduleDiskPersist(): void {
  writeQueue = writeQueue
    .then(async () => {
      try {
        const filePath = resolveWritableStorePath();
        const dir = path.dirname(filePath);
        await fs.promises.mkdir(dir, { recursive: true });
        const tempPath = `${filePath}.tmp`;
        const payload = JSON.stringify(Object.fromEntries(memoryAccountStore.entries()));
        await fs.promises.writeFile(tempPath, payload, 'utf8');
        await fs.promises.rename(tempPath, filePath);
      } catch (err) {
        console.warn('Unable to persist user data store to disk:', err);
      }
    })
    .catch(() => {});
}

async function readSupabaseTableSnapshot(
  token: string,
  userId: string
): Promise<ServerAccountSnapshot | null> {
  if (supabaseTableAvailable === false) return null;
  const db = createUserScopedDbClient(token);
  if (!db) return null;

  try {
    const { data, error } = await db
      .from(USER_ACCOUNTS_TABLE)
      .select('state')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      if (
        error.code === 'PGRST205' ||
        error.code === '42P01' ||
        /could not find the table|relation .* does not exist/i.test(error.message || '')
      ) {
        supabaseTableAvailable = false;
      }
      return null;
    }

    supabaseTableAvailable = true;
    return data?.state ? sanitizeAccountSnapshot(data.state, userId) : null;
  } catch {
    return null;
  }
}

async function writeSupabaseTableSnapshot(
  token: string,
  userId: string,
  snapshot: ServerAccountSnapshot
): Promise<void> {
  if (supabaseTableAvailable === false) return;
  const db = createUserScopedDbClient(token);
  if (!db) return;

  try {
    const { error } = await db.from(USER_ACCOUNTS_TABLE).upsert(
      {
        user_id: userId,
        state: snapshot,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      if (
        error.code === 'PGRST205' ||
        error.code === '42P01' ||
        /could not find the table|relation .* does not exist/i.test(error.message || '')
      ) {
        supabaseTableAvailable = false;
      }
      return;
    }
    supabaseTableAvailable = true;
  } catch {
    // ignore transient db errors; disk + user_metadata still hold state
  }
}

export function registerUserDataRoutes(app: Express): void {
  app.get('/api/account/user-data', async (req: Request, res: Response) => {
    const auth = await authenticateBearerUser(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Autenticação necessária.' });
      return;
    }

    ensureDiskStoreLoaded();
    const userId = auth.user.id;
    const diskSnapshot = memoryAccountStore.get(userId) || null;
    const dbSnapshot = await readSupabaseTableSnapshot(auth.token, userId);

    const hasAny = Boolean(diskSnapshot || dbSnapshot);
    const merged = hasAny ? mergeServerAccountSnapshots(diskSnapshot, dbSnapshot, userId) : null;
    if (merged) {
      memoryAccountStore.set(userId, merged);
      scheduleDiskPersist();
    }

    res.json({ ok: true, state: merged });
  });

  app.put('/api/account/user-data', async (req: Request, res: Response) => {
    const auth = await authenticateBearerUser(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Autenticação necessária.' });
      return;
    }

    ensureDiskStoreLoaded();
    const userId = auth.user.id;
    const incoming = sanitizeAccountSnapshot(req.body?.state ?? req.body, userId);
    if (!incoming) {
      res.status(400).json({ ok: false, error: 'Estrutura de dados inválida.' });
      return;
    }

    const existingDisk = memoryAccountStore.get(userId) || null;
    const existingDb = await readSupabaseTableSnapshot(auth.token, userId);
    const base =
      existingDisk || existingDb
        ? mergeServerAccountSnapshots(existingDisk, existingDb, userId)
        : null;
    const merged = mergeServerAccountSnapshots(base, incoming, userId);

    memoryAccountStore.set(userId, merged);
    scheduleDiskPersist();
    void writeSupabaseTableSnapshot(auth.token, userId, merged);

    res.json({ ok: true, state: merged });
  });
}
