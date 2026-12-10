import { supabase } from './supabase';
import { LOVEFLIX_PRESET_AVATARS } from '../utils/avatars';

export interface SavedMediaEntry {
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

export interface PlaybackProgressSlot {
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
}

export interface HistoryEntry extends SavedMediaEntry {
  visitedAt: string;
  interactionType: 'viewed' | 'continuing' | 'completed';
  trackedSeason?: number;
  trackedEpisode?: number;
  trackedEpisodeTitle?: string;
  playbackProgress?: PlaybackProgressSlot | null;
}

export interface ProfileListMeta {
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

export interface UserProfileConfig {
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

export interface ProfileDataBucket {
  profile: UserProfileConfig;
  myList: SavedMediaEntry[];
  favorites: SavedMediaEntry[];
  watchLater: SavedMediaEntry[];
  watched: SavedMediaEntry[];
  history: HistoryEntry[];
  recentSearches: string[];
  listMeta?: ProfileListMeta;
}

export interface CloudAccountSnapshot {
  version: 1;
  accountId: string;
  updatedAtMs: number;
  profiles: Record<string, ProfileDataBucket>;
  deletedProfiles: Record<string, number>;
}

const USER_ACCOUNTS_TABLE = 'user_account_data';
const MAX_PROFILES_PER_ACCOUNT = 4;
const MAX_LIST_ITEMS = 120;
const MAX_HISTORY_ITEMS = 80;
const MAX_SEARCH_ITEMS = 20;
const MAX_REMOVED_ITEMS = 60;
const MAX_METADATA_BYTES = 5200;

let supabaseTableAvailable: boolean | null = null;

export function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

function mergeRemovedMaps(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> {
  const merged = new Map<string, number>();
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [k, ts] of Object.entries(src)) {
      if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;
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
  listA: SavedMediaEntry[],
  listB: SavedMediaEntry[],
  removedMap: Record<string, number>
): SavedMediaEntry[] {
  const byKey = new Map<string, SavedMediaEntry>();
  for (const item of [...listA, ...listB]) {
    if (!item || !item.id) continue;
    const key = `${item.media_type}:${item.id}`;
    const addedMs = parseIsoMs(item.addedAt);
    const removedAt = removedMap[key] || 0;
    if (removedAt >= addedMs) continue;

    const existing = byKey.get(key);
    if (!existing || addedMs > parseIsoMs(existing.addedAt)) {
      byKey.set(key, item);
    } else if (existing && !existing.backdrop_path && item.backdrop_path) {
      byKey.set(key, { ...existing, backdrop_path: item.backdrop_path });
    }
  }
  return Array.from(byKey.values())
    .sort((x, y) => parseIsoMs(y.addedAt) - parseIsoMs(x.addedAt))
    .slice(0, MAX_LIST_ITEMS);
}

function mergeHistoryLists(
  histA: HistoryEntry[],
  histB: HistoryEntry[],
  clearedAtMs: number,
  removedMap: Record<string, number>
): HistoryEntry[] {
  const byKey = new Map<string, HistoryEntry>();
  for (const item of [...histA, ...histB]) {
    if (!item || !item.id) continue;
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

export function mergeCloudAccountSnapshots(
  a: CloudAccountSnapshot | null,
  b: CloudAccountSnapshot | null,
  accountId: string
): CloudAccountSnapshot {
  const deletedProfiles: Record<string, number> = {};
  for (const src of [a?.deletedProfiles, b?.deletedProfiles]) {
    if (!src) continue;
    for (const [pid, ts] of Object.entries(src)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > (deletedProfiles[pid] || 0)) {
        deletedProfiles[pid] = ts;
      }
    }
  }

  const allIds = new Set<string>([
    ...Object.keys(a?.profiles || {}),
    ...Object.keys(b?.profiles || {}),
  ]);

  const mergedProfiles: Record<string, ProfileDataBucket> = {};
  for (const pid of allIds) {
    const bA = a?.profiles?.[pid];
    const bB = b?.profiles?.[pid];
    if (bA && bA.profile.accountId !== accountId) continue;
    if (bB && bB.profile.accountId !== accountId) continue;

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

    let chosenProfile = updatedB >= updatedA ? bB.profile : bA.profile;
    // Prefer rich custom avatar (data URL) over compact fallback '@0' if metadata came from fallback
    if (
      chosenProfile.avatarSrc === LOVEFLIX_PRESET_AVATARS[0].src &&
      updatedB === updatedA
    ) {
      const other = chosenProfile === bB.profile ? bA.profile : bB.profile;
      if (other.avatarSrc && other.avatarSrc.startsWith('data:image/')) {
        chosenProfile = { ...chosenProfile, avatarSrc: other.avatarSrc };
      }
    }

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
      myList: mergeSavedMediaLists(bA.myList || [], bB.myList || [], removedMyList),
      favorites: mergeSavedMediaLists(bA.favorites || [], bB.favorites || [], removedFavorites),
      watchLater: mergeSavedMediaLists(bA.watchLater || [], bB.watchLater || [], removedWatchLater),
      watched: mergeSavedMediaLists(bA.watched || [], bB.watched || [], removedWatched),
      history: mergeHistoryLists(
        bA.history || [],
        bB.history || [],
        historyClearedAtMs,
        removedHistory
      ),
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

  const ordered = Object.entries(mergedProfiles).sort(([, x], [, y]) => {
    if (Boolean(x.profile.isPrimary) !== Boolean(y.profile.isPrimary)) {
      return x.profile.isPrimary ? -1 : 1;
    }
    return parseIsoMs(x.profile.createdAt) - parseIsoMs(y.profile.createdAt);
  });

  return {
    version: 1,
    accountId,
    updatedAtMs: Math.max(a?.updatedAtMs || 0, b?.updatedAtMs || 0, Date.now()),
    profiles: Object.fromEntries(ordered.slice(0, MAX_PROFILES_PER_ACCOUNT)),
    deletedProfiles,
  };
}

// =========================================================================
// COMPACT SUPABASE AUTH user_metadata FALLBACK (STRICTLY <= 5.2 KB)
// Guarantees profiles & recent watch history sync across all devices even
// if SQL tables haven't been migrated or server storage is ephemeral.
// =========================================================================

interface CompactMediaTuple {
  i: number;
  m: 'm' | 't';
  t?: string;
  p?: string | null;
  v?: number;
  ts: number; // epoch seconds
  it?: 'v' | 'c' | 'd';
  s?: number;
  e?: number;
}

interface CompactProfileNode {
  i: string;
  n: string;
  a: string;
  m?: 1;
  l?: string;
  ah?: 0;
  cc?: 1;
  ap?: 'v' | 'r';
  al?: 'o';
  sp?: 'w' | 'o';
  pq?: string;
  fg?: number[];
  ca?: number;
  ua?: number;
  hc?: number;
  h?: CompactMediaTuple[];
  w?: CompactMediaTuple[];
  ml?: CompactMediaTuple[];
  fv?: CompactMediaTuple[];
  wl?: CompactMediaTuple[];
  rs?: string[];
}

interface CompactMetadataPayload {
  v: 1;
  u: number;
  d?: Array<[string, number]>;
  p: CompactProfileNode[];
}

function compactAvatarForMetadata(avatarSrc: string): string {
  const presetIdx = LOVEFLIX_PRESET_AVATARS.findIndex((p) => p.src === avatarSrc);
  if (presetIdx >= 0) return `@${presetIdx}`;
  if (/^https?:\/\//i.test(avatarSrc) && avatarSrc.length <= 140) {
    return avatarSrc;
  }
  return '@0';
}

function expandAvatarFromMetadata(raw: string): string {
  if (typeof raw === 'string' && raw.startsWith('@')) {
    const idx = Number(raw.slice(1));
    if (Number.isInteger(idx) && idx >= 0 && idx < LOVEFLIX_PRESET_AVATARS.length) {
      return LOVEFLIX_PRESET_AVATARS[idx].src;
    }
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw;
  }
  return LOVEFLIX_PRESET_AVATARS[0].src;
}

function toCompactTuple(
  item: SavedMediaEntry | HistoryEntry,
  isHistory: boolean
): CompactMediaTuple {
  const hist = item as HistoryEntry;
  const tsMs = isHistory ? parseIsoMs(hist.visitedAt) : parseIsoMs(item.addedAt);
  const title = (item.title || item.name || item.original_title || item.original_name || '').slice(
    0,
    56
  );
  const tuple: CompactMediaTuple = {
    i: item.id,
    m: item.media_type === 'tv' ? 't' : 'm',
    ...(title ? { t: title } : {}),
    ...(item.poster_path ? { p: item.poster_path } : {}),
    ...(typeof item.vote_average === 'number' && item.vote_average > 0
      ? { v: Math.round(item.vote_average * 10) / 10 }
      : {}),
    ts: Math.max(1, Math.floor((tsMs || Date.now()) / 1000)),
  };
  if (isHistory) {
    tuple.it =
      hist.interactionType === 'completed'
        ? 'd'
        : hist.interactionType === 'continuing'
        ? 'c'
        : 'v';
    if (typeof hist.trackedSeason === 'number' && hist.trackedSeason > 0) {
      tuple.s = hist.trackedSeason;
    }
    if (typeof hist.trackedEpisode === 'number' && hist.trackedEpisode > 0) {
      tuple.e = hist.trackedEpisode;
    }
  }
  return tuple;
}

function fromCompactTuple(tuple: CompactMediaTuple, isHistory: false): SavedMediaEntry;
function fromCompactTuple(tuple: CompactMediaTuple, isHistory: true): HistoryEntry;
function fromCompactTuple(
  tuple: CompactMediaTuple,
  isHistory: boolean
): SavedMediaEntry | HistoryEntry {
  const media_type = tuple.m === 't' ? 'tv' : 'movie';
  const iso = new Date((tuple.ts || 1) * 1000).toISOString();
  const base: SavedMediaEntry = {
    id: tuple.i,
    media_type,
    ...(media_type === 'movie'
      ? { title: tuple.t || `Título #${tuple.i}` }
      : { name: tuple.t || `Série #${tuple.i}` }),
    poster_path: tuple.p ?? null,
    backdrop_path: null,
    ...(typeof tuple.v === 'number' ? { vote_average: tuple.v } : {}),
    addedAt: iso,
  };
  if (!isHistory) return base;
  return {
    ...base,
    visitedAt: iso,
    interactionType:
      tuple.it === 'd' ? 'completed' : tuple.it === 'c' ? 'continuing' : 'viewed',
    ...(typeof tuple.s === 'number' ? { trackedSeason: tuple.s } : {}),
    ...(typeof tuple.e === 'number' ? { trackedEpisode: tuple.e } : {}),
  };
}

export function encodeCompactMetadataSync(snapshot: CloudAccountSnapshot): string | null {
  const orderedBuckets = Object.values(snapshot.profiles)
    .filter((b) => b.profile.accountId === snapshot.accountId)
    .sort((x, y) => {
      if (Boolean(x.profile.isPrimary) !== Boolean(y.profile.isPrimary)) {
        return x.profile.isPrimary ? -1 : 1;
      }
      return parseIsoMs(x.profile.createdAt) - parseIsoMs(y.profile.createdAt);
    })
    .slice(0, MAX_PROFILES_PER_ACCOUNT);

  const deletedPairs = Object.entries(snapshot.deletedProfiles || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, ts]) => [id, Math.floor(ts / 1000)] as [string, number]);

  const nodes: CompactProfileNode[] = orderedBuckets.map((b) => {
    const p = b.profile;
    const node: CompactProfileNode = {
      i: p.id,
      n: p.name.slice(0, 36),
      a: compactAvatarForMetadata(p.avatarSrc),
      ...(p.isPrimary ? { m: 1 } : {}),
      ...(p.preferredLanguage && p.preferredLanguage !== 'pt-BR'
        ? { l: p.preferredLanguage }
        : {}),
      ...(p.autoplayHero === false ? { ah: 0 } : {}),
      ...(p.compactCards ? { cc: 1 } : {}),
      ...(p.accentPreset === 'vivid'
        ? { ap: 'v' }
        : p.accentPreset === 'ruby'
        ? { ap: 'r' }
        : {}),
      ...(p.audioLanguage === 'original' ? { al: 'o' } : {}),
      ...(p.subtitlePreference === 'always'
        ? { sp: 'w' }
        : p.subtitlePreference === 'off'
        ? { sp: 'o' }
        : {}),
      ...(p.playbackQuality && p.playbackQuality !== 'auto'
        ? { pq: p.playbackQuality }
        : {}),
      ...(p.favoriteGenreIds?.length ? { fg: p.favoriteGenreIds.slice(0, 6) } : {}),
      ...(p.createdAt ? { ca: Math.floor(parseIsoMs(p.createdAt) / 1000) } : {}),
      ...(b.listMeta?.profileUpdatedAtMs
        ? { ua: Math.floor(b.listMeta.profileUpdatedAtMs / 1000) }
        : {}),
      ...(b.listMeta?.historyClearedAtMs
        ? { hc: Math.floor(b.listMeta.historyClearedAtMs / 1000) }
        : {}),
    };
    return node;
  });

  const payload: CompactMetadataPayload = {
    v: 1,
    u: Math.floor((snapshot.updatedAtMs || Date.now()) / 1000),
    ...(deletedPairs.length ? { d: deletedPairs } : {}),
    p: nodes,
  };

  let best = JSON.stringify(payload);
  if (best.length > MAX_METADATA_BYTES) {
    return null;
  }

  // Round-robin pack items into each profile up to MAX_METADATA_BYTES
  type ListField = 'h' | 'w' | 'ml' | 'fv' | 'wl';
  const queues: Array<{
    nodeIdx: number;
    field: ListField;
    items: CompactMediaTuple[];
  }> = [];

  for (let idx = 0; idx < orderedBuckets.length; idx++) {
    const b = orderedBuckets[idx];
    if (b.history.length > 0) {
      queues.push({
        nodeIdx: idx,
        field: 'h',
        items: b.history.slice(0, 20).map((it) => toCompactTuple(it, true)),
      });
    }
    if (b.watched.length > 0) {
      queues.push({
        nodeIdx: idx,
        field: 'w',
        items: b.watched.slice(0, 15).map((it) => toCompactTuple(it, false)),
      });
    }
    if (b.myList.length > 0) {
      queues.push({
        nodeIdx: idx,
        field: 'ml',
        items: b.myList.slice(0, 15).map((it) => toCompactTuple(it, false)),
      });
    }
    if (b.favorites.length > 0) {
      queues.push({
        nodeIdx: idx,
        field: 'fv',
        items: b.favorites.slice(0, 15).map((it) => toCompactTuple(it, false)),
      });
    }
    if (b.watchLater.length > 0) {
      queues.push({
        nodeIdx: idx,
        field: 'wl',
        items: b.watchLater.slice(0, 15).map((it) => toCompactTuple(it, false)),
      });
    }
  }

  let progress = true;
  let cursor = 0;
  while (progress) {
    progress = false;
    for (const q of queues) {
      if (cursor >= q.items.length) continue;
      const node = nodes[q.nodeIdx];
      const arr = node[q.field] || [];
      arr.push(q.items[cursor]);
      node[q.field] = arr;
      const candidate = JSON.stringify(payload);
      if (candidate.length <= MAX_METADATA_BYTES) {
        best = candidate;
        progress = true;
      } else {
        arr.pop();
        if (arr.length === 0) delete node[q.field];
      }
    }
    cursor += 1;
  }

  return best;
}

export function decodeCompactMetadataSync(
  raw: unknown,
  accountId: string
): CloudAccountSnapshot | null {
  if (!raw || !accountId) return null;
  try {
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as CompactMetadataPayload;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.p)) return null;

    const deletedProfiles: Record<string, number> = {};
    if (Array.isArray(parsed.d)) {
      for (const pair of parsed.d) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'number') {
          deletedProfiles[pair[0]] = pair[1] * 1000;
        }
      }
    }

    const profiles: Record<string, ProfileDataBucket> = {};
    for (const node of parsed.p) {
      if (!node || typeof node.i !== 'string' || !node.i.trim()) continue;
      const pid = node.i.trim();
      const createdAtMs = (node.ca || parsed.u || Math.floor(Date.now() / 1000)) * 1000;
      const profile: UserProfileConfig = {
        id: pid,
        accountId,
        name: (node.n || 'Perfil').trim() || 'Perfil',
        avatarSrc: expandAvatarFromMetadata(node.a),
        isPrimary: node.m === 1,
        createdAt: new Date(createdAtMs).toISOString(),
        favoriteGenreIds: Array.isArray(node.fg) && node.fg.length ? node.fg : [28, 878, 53, 18],
        preferredLanguage: node.l || 'pt-BR',
        autoplayHero: node.ah !== 0,
        compactCards: node.cc === 1,
        accentPreset: node.ap === 'v' ? 'vivid' : node.ap === 'r' ? 'ruby' : 'classic',
        ...(node.al === 'o' ? { audioLanguage: 'original' as const } : {}),
        ...(node.sp === 'w'
          ? { subtitlePreference: 'always' as const }
          : node.sp === 'o'
          ? { subtitlePreference: 'off' as const }
          : {}),
        ...(node.pq
          ? {
              playbackQuality: node.pq as UserProfileConfig['playbackQuality'],
            }
          : {}),
      };

      const history = Array.isArray(node.h)
        ? node.h.map((t) => fromCompactTuple(t, true))
        : [];
      const watched = Array.isArray(node.w)
        ? node.w.map((t) => fromCompactTuple(t, false))
        : [];
      const myList = Array.isArray(node.ml)
        ? node.ml.map((t) => fromCompactTuple(t, false))
        : [];
      const favorites = Array.isArray(node.fv)
        ? node.fv.map((t) => fromCompactTuple(t, false))
        : [];
      const watchLater = Array.isArray(node.wl)
        ? node.wl.map((t) => fromCompactTuple(t, false))
        : [];

      profiles[pid] = {
        profile,
        myList,
        favorites,
        watchLater,
        watched,
        history,
        recentSearches: Array.isArray(node.rs) ? node.rs : [],
        listMeta: {
          profileUpdatedAtMs: (node.ua || node.ca || parsed.u || 0) * 1000,
          ...(node.hc ? { historyClearedAtMs: node.hc * 1000 } : {}),
        },
      };
    }

    return {
      version: 1,
      accountId,
      updatedAtMs: (parsed.u || Math.floor(Date.now() / 1000)) * 1000,
      profiles,
      deletedProfiles,
    };
  } catch {
    return null;
  }
}

async function fetchServerAccountSnapshot(
  accessToken: string,
  accountId: string
): Promise<CloudAccountSnapshot | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch('/api/account/user-data', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; state?: CloudAccountSnapshot | null };
    if (data?.ok && data.state && data.state.accountId === accountId) {
      return data.state;
    }
  } catch {
    // ignore offline/transient network error
  }
  return null;
}

async function fetchSupabaseTableSnapshot(
  accountId: string
): Promise<CloudAccountSnapshot | null> {
  if (!supabase || supabaseTableAvailable === false) return null;
  try {
    const { data, error } = await supabase
      .from(USER_ACCOUNTS_TABLE)
      .select('state')
      .eq('user_id', accountId)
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
    const state = data?.state as CloudAccountSnapshot | undefined;
    if (state && state.accountId === accountId) {
      return state;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchCloudAccountState(params: {
  accountId: string;
  accessToken: string;
  userMetadata?: Record<string, unknown>;
}): Promise<CloudAccountSnapshot | null> {
  const { accountId, accessToken, userMetadata } = params;
  const metaSnap = decodeCompactMetadataSync(userMetadata?.lf_sync_v1, accountId);

  const [serverRes, tableRes] = await Promise.allSettled([
    fetchServerAccountSnapshot(accessToken, accountId),
    fetchSupabaseTableSnapshot(accountId),
  ]);

  const serverSnap = serverRes.status === 'fulfilled' ? serverRes.value : null;
  const tableSnap = tableRes.status === 'fulfilled' ? tableRes.value : null;

  const sources = [metaSnap, serverSnap, tableSnap].filter(
    (s): s is CloudAccountSnapshot => Boolean(s)
  );
  if (sources.length === 0) return null;

  let acc: CloudAccountSnapshot | null = null;
  for (const src of sources) {
    acc = acc ? mergeCloudAccountSnapshots(acc, src, accountId) : src;
  }
  return acc;
}

export async function pushCloudAccountState(params: {
  accessToken: string;
  snapshot: CloudAccountSnapshot;
  keepalive?: boolean;
  syncMetadata?: boolean;
  lastMetadataJson?: string | null;
}): Promise<{
  mergedSnapshot: CloudAccountSnapshot | null;
  syncedMetadataJson: string | null;
}> {
  const { accessToken, snapshot, keepalive = false, syncMetadata = true, lastMetadataJson } = params;

  let mergedSnapshot: CloudAccountSnapshot | null = null;
  if (accessToken) {
    try {
      const res = await fetch('/api/account/user-data', {
        method: 'PUT',
        keepalive,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ state: snapshot }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          state?: CloudAccountSnapshot | null;
        };
        if (data?.ok && data.state) {
          mergedSnapshot = data.state;
        }
      }
    } catch {
      // ignore transient network failure
    }
  }

  const effectiveSnapshot = mergedSnapshot || snapshot;

  if (!keepalive && supabase && supabaseTableAvailable !== false) {
    try {
      const { error } = await supabase.from(USER_ACCOUNTS_TABLE).upsert(
        {
          user_id: snapshot.accountId,
          state: effectiveSnapshot,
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
      } else {
        supabaseTableAvailable = true;
      }
    } catch {
      // ignore
    }
  }

  let syncedMetadataJson: string | null = null;
  if (!keepalive && syncMetadata && supabase) {
    const encoded = encodeCompactMetadataSync(effectiveSnapshot);
    if (encoded && encoded !== lastMetadataJson) {
      try {
        const { error } = await supabase.auth.updateUser({
          data: { lf_sync_v1: encoded },
        });
        if (!error) {
          syncedMetadataJson = encoded;
        }
      } catch {
        // ignore
      }
    }
  }

  return { mergedSnapshot, syncedMetadataJson };
}
