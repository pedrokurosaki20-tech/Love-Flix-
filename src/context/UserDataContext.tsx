import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { type MediaType, type TMDBMediaItem } from '../types/tmdb';
import { resolveMediaType } from '../services/tmdb';
import { LOVEFLIX_PRESET_AVATARS } from '../utils/avatars';
import { supabase } from '../services/supabase';
import {
  decodeCompactMetadataSync,
  fetchCloudAccountState,
  mergeCloudAccountSnapshots,
  parseIsoMs,
  pushCloudAccountState,
  type CloudAccountSnapshot,
  type HistoryEntry,
  type PlaybackProgressSlot,
  type ProfileDataBucket,
  type SavedMediaEntry,
  type UserProfileConfig,
} from '../services/userCloudSync';

export type {
  SavedMediaEntry,
  PlaybackProgressSlot,
  HistoryEntry,
  UserProfileConfig,
  ProfileDataBucket,
};

interface StoredRootState {
  activeProfileId: string | null;
  isProfileLocked: boolean;
  profiles: Record<string, ProfileDataBucket>;
  deletedProfiles?: Record<string, Record<string, number>>;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatarSrc: string;
  createdAt: string;
  subscriptionPlan: string;
  paymentMethod: string;
}

export function normalizePhone(phone: string): string {
  return (phone || '').replace(/\D/g, '');
}

export interface ToastMessage {
  id: string;
  text: string;
  variant?: 'default' | 'accent';
}

interface UserDataContextValue {
  profile: UserProfileConfig;
  allProfiles: UserProfileConfig[];
  accountProfiles: UserProfileConfig[];
  activeProfileId: string | null;
  isProfileSelected: boolean;
  isProfileSwitcherOpen: boolean;
  setProfileSwitcherOpen: (open: boolean) => void;

  selectProfile: (profileId: string) => void;
  unselectProfile: () => void;
  switchProfile: (profileId: string) => void;
  createNewProfile: (name: string, avatarSrc: string) => void;
  createAccountProfile: (name: string, avatarSrc: string) => { success: boolean; message?: string };
  updateAccountProfile: (profileId: string, updates: { name?: string; avatarSrc?: string }) => { success: boolean; message?: string };
  deleteAccountProfile: (profileId: string) => { success: boolean; message?: string };
  updateProfile: (updates: Partial<UserProfileConfig>) => void;

  // Autenticação & Sincronização de Conta
  isLoggedIn: boolean;
  isAuthReady: boolean;
  isCloudReady: boolean;
  isPasswordRecovery: boolean;
  isConfirmedRedirectTab: boolean;
  dismissConfirmedRedirectTab: () => void;
  pendingEmailConfirmation: {
    email: string;
    name: string;
    token: string;
  } | null;
  clearPendingEmailConfirmation: () => void;
  checkPendingEmailConfirmation: (
    manual?: boolean
  ) => Promise<{ confirmed: boolean; message?: string }>;
  authRedirectNotice: { type: 'success' | 'error'; text: string } | null;
  clearAuthRedirectNotice: () => void;
  currentAccount: UserAccount | null;
  login: (
    email: string,
    pass: string
  ) => Promise<{
    success: boolean;
    message?: string;
    authenticated?: boolean;
    needsEmailConfirmation?: boolean;
    email?: string;
  }>;
  register: (data: {
    name: string;
    email: string;
    password: string;
    phone: string;
    avatarSrc?: string;
  }) => Promise<{
    success: boolean;
    message?: string;
    authenticated?: boolean;
    needsEmailConfirmation?: boolean;
    email?: string;
  }>;
  resendConfirmationEmail: (email: string) => Promise<{ success: boolean; message?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message?: string }>;
  completePasswordRecovery: (newPass: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  changePassword: (oldPass: string, newPass: string) => Promise<{ success: boolean; message?: string }>;
  requestContactChange: (
    kind: 'email' | 'phone',
    target: string
  ) => Promise<{ success: boolean; message?: string; mode?: 'otp' | 'supabase_link' }>;
  verifyContactChange: (
    kind: 'email' | 'phone',
    target: string,
    code: string
  ) => Promise<{ success: boolean; message?: string }>;
  isAuthModalOpen: boolean;
  authModalInitialMode: 'login' | 'register';
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;

  // Avisos de DNS pós-cadastro
  showDnsWelcomePrompt: boolean;
  setShowDnsWelcomePrompt: (show: boolean) => void;
  showDnsThankYouPrompt: boolean;
  setShowDnsThankYouPrompt: (show: boolean) => void;
  isDnsFlowPendingReturn: boolean;
  setIsDnsFlowPendingReturn: (pending: boolean) => void;

  myList: SavedMediaEntry[];
  favorites: SavedMediaEntry[];
  watchLater: SavedMediaEntry[];
  watched: SavedMediaEntry[];
  history: HistoryEntry[];
  continueWatching: HistoryEntry[];
  recentSearches: string[];

  isInMyList: (id: number, mediaType: MediaType) => boolean;
  isFavorite: (id: number, mediaType: MediaType) => boolean;
  isInWatchLater: (id: number, mediaType: MediaType) => boolean;
  isWatched: (id: number, mediaType: MediaType) => boolean;

  toggleMyList: (item: TMDBMediaItem) => void;
  toggleFavorite: (item: TMDBMediaItem) => void;
  toggleWatchLater: (item: TMDBMediaItem) => void;
  toggleWatched: (item: TMDBMediaItem) => void;

  recordHistoryVisit: (
    item: TMDBMediaItem,
    interactionType?: 'viewed' | 'continuing' | 'completed',
    episodeInfo?: { season: number; episode: number; title?: string }
  ) => void;
  removeFromHistory: (id: number, mediaType: MediaType) => void;
  removeFromContinueWatching: (id: number, mediaType: MediaType) => void;
  clearHistory: () => void;

  addRecentSearch: (term: string) => void;
  removeRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;

  exportUserDataJson: () => string;
  importUserDataJson: (rawJson: string) => boolean;

  toasts: ToastMessage[];
  pushToast: (text: string, variant?: 'default' | 'accent') => void;
}

const STORAGE_KEY = 'loveflix_storage_v1';
const ACCOUNTS_STORAGE_KEY = 'loveflix_registered_accounts_v1';
const AUTH_SESSION_KEY = 'loveflix_auth_session_v1';

const DEFAULT_PROFILES: Record<string, ProfileDataBucket> = {
  prof_pedro_principal: {
    profile: {
      id: 'prof_pedro_principal',
      accountId: 'user_pedro',
      name: 'Pedro',
      avatarSrc: LOVEFLIX_PRESET_AVATARS[0].src,
      isPrimary: true,
      favoriteGenreIds: [28, 878, 53, 18],
      preferredLanguage: 'pt-BR',
      autoplayHero: true,
      compactCards: false,
      accentPreset: 'classic',
      phone: '+55 (11) 98765-4321',
      maskedPassword: '••••••••••••',
      paymentMethod: 'Cartão de Crédito final •••• 4242',
      subscriptionPlan: 'Love Flix Premium • 4K Ultra HD',
    },
    myList: [],
    favorites: [],
    watchLater: [],
    watched: [],
    history: [],
    recentSearches: [],
  },
};

function createSavedEntry(item: TMDBMediaItem): SavedMediaEntry {
  const mediaType = resolveMediaType(item, 'movie') === 'tv' ? 'tv' : 'movie';
  return {
    id: item.id,
    media_type: mediaType,
    title: item.title,
    name: item.name,
    original_title: item.original_title,
    original_name: item.original_name,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
    genre_ids: item.genre_ids || item.genres?.map((g) => g.id) || [],
    origin_country: item.origin_country,
    original_language: item.original_language,
    addedAt: new Date().toISOString(),
  };
}

function loadInitialState(): StoredRootState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredRootState;
      if (parsed && parsed.profiles && typeof parsed.profiles === 'object') {
        const migratedProfiles: Record<string, ProfileDataBucket> = {};
        for (const [key, bucket] of Object.entries(parsed.profiles)) {
          if (bucket && bucket.profile) {
            const accId =
              bucket.profile.accountId ||
              (key.startsWith('user_') ? key : 'user_pedro');
            migratedProfiles[key] = {
              ...bucket,
              profile: {
                ...bucket.profile,
                id: bucket.profile.id || key,
                accountId: accId,
                avatarSrc: bucket.profile.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src,
              },
            };
          }
        }
        return {
          activeProfileId: parsed.activeProfileId || null,
          isProfileLocked: false,
          profiles: Object.keys(migratedProfiles).length > 0 ? migratedProfiles : DEFAULT_PROFILES,
          deletedProfiles:
            parsed.deletedProfiles && typeof parsed.deletedProfiles === 'object'
              ? parsed.deletedProfiles
              : {},
        };
      }
    }
  } catch {
    // fallback
  }
  return {
    activeProfileId: null,
    isProfileLocked: false,
    profiles: DEFAULT_PROFILES,
    deletedProfiles: {},
  };
}

interface AuthSessionState {
  isLoggedIn: boolean;
  activeAccountId: string;
  activeProfileId: string | null;
}

const PENDING_CONFIRM_SESSION_KEY = 'loveflix_pending_email_confirm_v1';
const DNS_PENDING_EMAIL_KEY = 'loveflix_dns_welcome_pending_email';
const DNS_SEEN_PREFIX = 'loveflix_dns_seen_v1_';

interface PendingEmailConfirmationInternal {
  email: string;
  password: string;
  name: string;
  token: string;
  createdAt: number;
}

function generateConfirmToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 32);
}

function loadPendingConfirmation(): PendingEmailConfirmationInternal | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CONFIRM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingEmailConfirmationInternal;
    if (
      parsed &&
      parsed.email &&
      parsed.password &&
      parsed.token &&
      Date.now() - (parsed.createdAt || 0) < 30 * 60 * 1000
    ) {
      return parsed;
    }
    sessionStorage.removeItem(PENDING_CONFIRM_SESSION_KEY);
  } catch {
    // ignore storage access issues
  }
  return null;
}

const UserDataContext = createContext<UserDataContextValue | null>(null);

export const UserDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<StoredRootState>(loadInitialState);
  const [isProfileSwitcherOpen, setProfileSwitcherOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Supabase owns credentials and the authenticated session; account secrets never live in localStorage.
  const [authUser, setAuthUser] = useState<SupabaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [hydratedAccountId, setHydratedAccountId] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [isConfirmedRedirectTab, setIsConfirmedRedirectTab] = useState(false);
  const [pendingConfirmationState, setPendingConfirmationState] =
    useState<PendingEmailConfirmationInternal | null>(loadPendingConfirmation);
  const [authRedirectNotice, setAuthRedirectNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    isLoggedIn: false,
    activeAccountId: '',
    activeProfileId: null,
  });
  const [isAuthModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'register'>('login');

  // Estado para os alertas orientativos e de agradecimento da DNS
  const [showDnsWelcomePromptState, setShowDnsWelcomePromptState] = useState<boolean>(false);
  const [showDnsThankYouPrompt, setShowDnsThankYouPrompt] = useState<boolean>(false);
  const [isDnsFlowPendingReturn, setIsDnsFlowPendingReturn] = useState<boolean>(false);

  const stateRef = useRef<StoredRootState>(state);
  stateRef.current = state;
  const authSessionRef = useRef<AuthSessionState>(authSession);
  authSessionRef.current = authSession;
  const accessTokenRef = useRef<string>('');
  const hydratedAccountIdRef = useRef<string | null>(null);
  const hydratingAccountPromiseRef = useRef<{ accountId: string; promise: Promise<void> } | null>(
    null
  );
  const lastSyncedMetadataJsonRef = useRef<string | null>(null);
  const cloudSyncDirtyRef = useRef<boolean>(false);
  const syncPushTimerRef = useRef<number | null>(null);
  const lastFocusPullAtRef = useRef<number>(0);

  const commitState = useCallback(
    (updater: (prev: StoredRootState) => StoredRootState): StoredRootState => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      return next;
    },
    []
  );

  const buildAccountSnapshotFromState = useCallback(
    (rootState: StoredRootState, accountId: string): CloudAccountSnapshot => {
      const accountProfilesMap: Record<string, ProfileDataBucket> = {};
      let maxUpdatedAt = 0;
      for (const [id, bucket] of Object.entries(rootState.profiles)) {
        if (bucket.profile.accountId === accountId) {
          accountProfilesMap[id] = bucket;
          const lm = bucket.listMeta;
          const bucketTs = Math.max(
            parseIsoMs(bucket.profile.createdAt),
            lm?.profileUpdatedAtMs || 0,
            lm?.myListUpdatedAtMs || 0,
            lm?.favoritesUpdatedAtMs || 0,
            lm?.watchLaterUpdatedAtMs || 0,
            lm?.watchedUpdatedAtMs || 0,
            lm?.historyUpdatedAtMs || 0,
            lm?.historyClearedAtMs || 0
          );
          if (bucketTs > maxUpdatedAt) maxUpdatedAt = bucketTs;
        }
      }
      return {
        version: 1,
        accountId,
        updatedAtMs: maxUpdatedAt || Date.now(),
        profiles: accountProfilesMap,
        deletedProfiles: rootState.deletedProfiles?.[accountId] || {},
      };
    },
    []
  );

  const applyMergedAccountSnapshotToState = useCallback(
    (accountId: string, incoming: CloudAccountSnapshot | null) => {
      if (!incoming) return;
      commitState((prev) => {
        const localSnap = buildAccountSnapshotFromState(prev, accountId);
        const merged = mergeCloudAccountSnapshots(localSnap, incoming, accountId);

        const nextProfiles: Record<string, ProfileDataBucket> = {};
        for (const [id, bucket] of Object.entries(prev.profiles)) {
          if (bucket.profile.accountId !== accountId) {
            nextProfiles[id] = bucket;
          }
        }
        for (const [id, bucket] of Object.entries(merged.profiles)) {
          nextProfiles[id] = bucket;
        }

        const nextActiveProfileId =
          prev.activeProfileId && nextProfiles[prev.activeProfileId]
            ? prev.activeProfileId
            : null;

        return {
          ...prev,
          activeProfileId: nextActiveProfileId,
          profiles: nextProfiles,
          deletedProfiles: {
            ...(prev.deletedProfiles || {}),
            [accountId]: merged.deletedProfiles,
          },
        };
      });
    },
    [buildAccountSnapshotFromState, commitState]
  );

  const flushCloudSyncNow = useCallback(
    async (options?: { keepalive?: boolean; force?: boolean; accountId?: string }) => {
      const targetAccountId = options?.accountId || authSessionRef.current.activeAccountId;
      if (!targetAccountId) return;
      if (!options?.force && !cloudSyncDirtyRef.current) return;
      if (hydratedAccountIdRef.current !== targetAccountId && !options?.force) return;

      cloudSyncDirtyRef.current = false;
      const snapshot = buildAccountSnapshotFromState(stateRef.current, targetAccountId);

      const { mergedSnapshot, syncedMetadataJson } = await pushCloudAccountState({
        accessToken: accessTokenRef.current,
        snapshot,
        keepalive: options?.keepalive,
        syncMetadata: !options?.keepalive,
        lastMetadataJson: lastSyncedMetadataJsonRef.current,
      });

      if (syncedMetadataJson) {
        lastSyncedMetadataJsonRef.current = syncedMetadataJson;
      }

      if (mergedSnapshot && !options?.keepalive) {
        const localCount = Object.keys(snapshot.profiles).length;
        const mergedCount = Object.keys(mergedSnapshot.profiles).length;
        if (mergedCount !== localCount || mergedSnapshot.updatedAtMs > snapshot.updatedAtMs) {
          applyMergedAccountSnapshotToState(targetAccountId, mergedSnapshot);
        }
      }
    },
    [applyMergedAccountSnapshotToState, buildAccountSnapshotFromState]
  );

  const scheduleCloudPush = useCallback(
    (delayMs = 400) => {
      cloudSyncDirtyRef.current = true;
      if (syncPushTimerRef.current !== null) {
        window.clearTimeout(syncPushTimerRef.current);
        syncPushTimerRef.current = null;
      }
      if (delayMs <= 0) {
        void flushCloudSyncNow();
        return;
      }
      syncPushTimerRef.current = window.setTimeout(() => {
        syncPushTimerRef.current = null;
        void flushCloudSyncNow();
      }, delayMs);
    },
    [flushCloudSyncNow]
  );

  const currentAccount = useMemo(() => {
    if (!authUser) return null;
    const metadata = authUser.user_metadata || {};
    return {
      id: authUser.id,
      name: typeof metadata.name === 'string' ? metadata.name : 'Love Flix',
      email: authUser.email || '',
      phone:
        authUser.phone ||
        (typeof metadata.phone === 'string' ? metadata.phone : ''),
      avatarSrc:
        typeof metadata.avatarSrc === 'string'
          ? metadata.avatarSrc
          : LOVEFLIX_PRESET_AVATARS[0].src,
      createdAt: authUser.created_at,
      subscriptionPlan: 'Love Flix Premium • 4K Ultra HD',
      paymentMethod: 'Cartão de Crédito final •••• 4242',
    };
  }, [authUser]);

  // Lista dos perfis pertencentes à conta principal ativa (máximo de 4)
  const accountProfiles = useMemo(() => {
    if (!currentAccount) return [];
    return Object.values(state.profiles)
      .filter((b) => b.profile.accountId === currentAccount.id)
      .map((b) => b.profile);
  }, [state.profiles, currentAccount]);

  const isCloudReady =
    !authSession.isLoggedIn || hydratedAccountId === authSession.activeAccountId;

  // Garante que toda conta possui pelo menos um perfil principal (somente após hidratação da nuvem)
  useEffect(() => {
    if (!currentAccount || hydratedAccountId !== currentAccount.id) return;
    const existing = Object.values(state.profiles).filter(
      (b) => b.profile.accountId === currentAccount.id
    );
    if (existing.length === 0) {
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const defaultProfId = `prof_${currentAccount.id}_primary`;
      const initialBucket: ProfileDataBucket = {
        profile: {
          id: defaultProfId,
          accountId: currentAccount.id,
          name: currentAccount.name,
          avatarSrc: currentAccount.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src,
          isPrimary: true,
          createdAt: nowIso,
          favoriteGenreIds: [28, 878, 53, 18],
          preferredLanguage: 'pt-BR',
          autoplayHero: true,
          compactCards: false,
          accentPreset: 'classic',
          phone: currentAccount.phone,
          maskedPassword: '••••••••••••',
          paymentMethod: currentAccount.paymentMethod,
          subscriptionPlan: currentAccount.subscriptionPlan,
        },
        myList: [],
        favorites: [],
        watchLater: [],
        watched: [],
        history: [],
        recentSearches: [],
        listMeta: {
          profileUpdatedAtMs: nowMs,
        },
      };
      commitState((prev) => ({
        ...prev,
        profiles: {
          ...prev.profiles,
          [defaultProfId]: initialBucket,
        },
      }));
      scheduleCloudPush(200);
    }
  }, [commitState, currentAccount, hydratedAccountId, scheduleCloudPush, state.profiles]);

  // Persistência local imediata
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // quota
    }
  }, [state]);

  // Flush pendente ao sair/ocultar a aba e re-sincronização ao voltar ao foco
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (cloudSyncDirtyRef.current && authSession.activeAccountId) {
          void flushCloudSyncNow({ keepalive: true });
        }
        return;
      }
      if (
        document.visibilityState === 'visible' &&
        authSession.isLoggedIn &&
        authSession.activeAccountId &&
        hydratedAccountIdRef.current === authSession.activeAccountId
      ) {
        const now = Date.now();
        if (now - lastFocusPullAtRef.current < 10_000) return;
        lastFocusPullAtRef.current = now;
        void fetchCloudAccountState({
          accountId: authSession.activeAccountId,
          accessToken: accessTokenRef.current,
          userMetadata: authUser?.user_metadata,
        }).then((snap) => {
          if (snap) {
            applyMergedAccountSnapshotToState(authSession.activeAccountId, snap);
          }
        });
      }
    };

    const handlePageHide = () => {
      if (cloudSyncDirtyRef.current && authSession.activeAccountId) {
        void flushCloudSyncNow({ keepalive: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [
    applyMergedAccountSnapshotToState,
    authSession.activeAccountId,
    authSession.isLoggedIn,
    authUser?.user_metadata,
    flushCloudSyncNow,
  ]);

  // Determina se o perfil está ativo e selecionado nesta sessão
  const isProfileSelected = useMemo(() => {
    if (!authSession.isLoggedIn || !authSession.activeProfileId || !currentAccount) {
      return false;
    }
    const bucket = state.profiles[authSession.activeProfileId];
    return Boolean(bucket && bucket.profile.accountId === currentAccount.id);
  }, [authSession.isLoggedIn, authSession.activeProfileId, currentAccount, state.profiles]);

  // Bucket ativo exclusivo do perfil selecionado
  const activeBucket = useMemo<ProfileDataBucket>(() => {
    if (authSession.activeProfileId && state.profiles[authSession.activeProfileId]) {
      const b = state.profiles[authSession.activeProfileId];
      if (currentAccount && b.profile.accountId === currentAccount.id) {
        return b;
      }
    }
    // Fallback seguro caso perfil ainda não tenha sido escolhido
    if (currentAccount) {
      const accProfileBucket = Object.values(state.profiles).find(
        (b) => b.profile.accountId === currentAccount.id
      );
      if (accProfileBucket) return accProfileBucket;
    }
    const firstBucket = Object.values(state.profiles)[0];
    if (firstBucket) return firstBucket;
    return DEFAULT_PROFILES.prof_pedro_principal;
  }, [authSession.activeProfileId, state.profiles, currentAccount]);

  // Sincroniza cores de destaque do perfil ativo
  useEffect(() => {
    const preset = activeBucket.profile.accentPreset;
    const root = document.documentElement;
    if (preset === 'vivid') {
      root.style.setProperty('--brand-primary', '#FF253A');
      root.style.setProperty('--brand-highlight', '#FF4757');
    } else if (preset === 'ruby') {
      root.style.setProperty('--brand-primary', '#C11119');
      root.style.setProperty('--brand-highlight', '#E50914');
    } else {
      root.style.setProperty('--brand-primary', '#E50914');
      root.style.setProperty('--brand-highlight', '#FF253A');
    }
  }, [activeBucket.profile.accentPreset]);

  const pushToast = useCallback((text: string, variant: 'default' | 'accent' = 'default') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const setShowDnsWelcomePrompt = useCallback(
    (_show: boolean) => {
      setShowDnsWelcomePromptState(false);
    },
    []
  );

  const savePendingConfirmation = useCallback(
    (entry: PendingEmailConfirmationInternal | null) => {
      setPendingConfirmationState(entry);
      try {
        if (entry) {
          sessionStorage.setItem(PENDING_CONFIRM_SESSION_KEY, JSON.stringify(entry));
        } else {
          sessionStorage.removeItem(PENDING_CONFIRM_SESSION_KEY);
        }
      } catch {
        // ignore
      }
    },
    []
  );

  const clearPendingEmailConfirmation = useCallback(() => {
    savePendingConfirmation(null);
  }, [savePendingConfirmation]);

  const dismissConfirmedRedirectTab = useCallback(() => {
    setIsConfirmedRedirectTab(false);
  }, []);

  const clearAuthRedirectNotice = useCallback(() => {
    setAuthRedirectNotice(null);
  }, []);

  const maybeActivateDnsWelcomeForUser = useCallback(
    (_user: SupabaseUser | null, _forceFromConfirm = false) => {
      // Cards de aviso DNS removidos permanentemente da plataforma
    },
    []
  );

  useEffect(() => {
    try {
      localStorage.removeItem(ACCOUNTS_STORAGE_KEY);
      localStorage.removeItem(AUTH_SESSION_KEY);
    } catch (error) {
      console.error('Unable to clear legacy local account credentials.', error);
    }

    const searchParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const hashRaw = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
    const hashParams = new URLSearchParams(hashRaw);
    const redirectError =
      searchParams?.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams?.get('error') ||
      hashParams.get('error');
    const callbackType = hashParams.get('type') || searchParams?.get('type') || '';
    const hasPkceCode = Boolean(searchParams?.get('code'));
    const lfConfirmToken = searchParams?.get('lf_confirm') || '';

    const notifyHandoffConfirmed = (token: string) => {
      if (!token) return;
      void fetch('/api/auth/confirm-handoff/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      }).catch(() => {
        // fallback handled by focus signInWithPassword
      });
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('loveflix_auth_handoff');
          ch.postMessage({ token, confirmed: true });
          ch.close();
        }
      } catch {
        // ignore
      }
    };

    if (redirectError) {
      const lowered = redirectError.toLowerCase();
      setAuthRedirectNotice({
        type: 'error',
        text: lowered.includes('expired') || lowered.includes('invalid')
          ? 'O link de confirmação expirou ou já foi utilizado. Solicite um novo envio abaixo.'
          : 'Não foi possível validar o link recebido no e-mail. Tente novamente.',
      });
    } else if (callbackType === 'recovery') {
      setIsPasswordRecovery(true);
    }

    if (!supabase) {
      setIsAuthReady(true);
      return;
    }

    let active = true;
    let handoffSent = false;

    const hydrateAccountFromCloud = async (user: SupabaseUser, token: string) => {
      const accountId = user.id;
      if (hydratedAccountIdRef.current === accountId) return;
      if (
        hydratingAccountPromiseRef.current &&
        hydratingAccountPromiseRef.current.accountId === accountId
      ) {
        return hydratingAccountPromiseRef.current.promise;
      }

      const promise = (async () => {
        const metaRaw = user.user_metadata?.lf_sync_v1;
        if (typeof metaRaw === 'string') {
          lastSyncedMetadataJsonRef.current = metaRaw;
        }
        const metaSnap = decodeCompactMetadataSync(metaRaw, accountId);
        if (metaSnap) {
          applyMergedAccountSnapshotToState(accountId, metaSnap);
        }

        const cloudSnap = await fetchCloudAccountState({
          accountId,
          accessToken: token,
          userMetadata: user.user_metadata,
        });

        if (!active) return;

        if (cloudSnap) {
          applyMergedAccountSnapshotToState(accountId, cloudSnap);
        }

        hydratedAccountIdRef.current = accountId;
        setHydratedAccountId(accountId);

        // Se existiam dados locais anteriores desta conta que ainda não estavam na nuvem, empurra-os agora
        const localSnap = buildAccountSnapshotFromState(stateRef.current, accountId);
        if (Object.keys(localSnap.profiles).length > 0) {
          const merged = cloudSnap
            ? mergeCloudAccountSnapshots(localSnap, cloudSnap, accountId)
            : localSnap;
          if (!cloudSnap || merged.updatedAtMs > cloudSnap.updatedAtMs) {
            void pushCloudAccountState({
              accessToken: token,
              snapshot: merged,
              syncMetadata: true,
              lastMetadataJson: lastSyncedMetadataJsonRef.current,
            }).then(({ syncedMetadataJson }) => {
              if (syncedMetadataJson) {
                lastSyncedMetadataJsonRef.current = syncedMetadataJson;
              }
            });
          }
        }
      })().finally(() => {
        if (hydratingAccountPromiseRef.current?.accountId === accountId) {
          hydratingAccountPromiseRef.current = null;
        }
      });

      hydratingAccountPromiseRef.current = { accountId, promise };
      return promise;
    };

    const acceptSession = (user: SupabaseUser | null, accessToken = '') => {
      accessTokenRef.current = accessToken;
      setAuthUser(user);
      setAuthSession((previous) => {
        const next: AuthSessionState = {
          isLoggedIn: Boolean(user),
          activeAccountId: user?.id || '',
          activeProfileId:
            user && previous.activeAccountId === user.id ? previous.activeProfileId : null,
        };
        authSessionRef.current = next;
        return next;
      });
      if (!user) {
        hydratedAccountIdRef.current = null;
        setHydratedAccountId(null);
        lastSyncedMetadataJsonRef.current = null;
      } else {
        void hydrateAccountFromCloud(user, accessToken);
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      acceptSession(session?.user || null, session?.access_token || '');

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setAuthRedirectNotice({
          type: 'success',
          text: 'Link validado! Defina sua nova senha de acesso abaixo.',
        });
      } else if (event === 'SIGNED_IN' && session?.user) {
        if (lfConfirmToken || callbackType === 'signup' || hasPkceCode) {
          if (lfConfirmToken && !redirectError && !handoffSent) {
            handoffSent = true;
            notifyHandoffConfirmed(lfConfirmToken);
          }
          if (lfConfirmToken || callbackType === 'signup') {
            setIsConfirmedRedirectTab(true);
          }
          savePendingConfirmation(null);
          pushToast('E-mail confirmado com sucesso! Seja bem-vindo(a).', 'accent');
          maybeActivateDnsWelcomeForUser(session.user, true);
        } else if (callbackType === 'email_change') {
          pushToast('Novo e-mail confirmado e atualizado com sucesso!', 'accent');
        } else {
          maybeActivateDnsWelcomeForUser(session.user, false);
        }
      } else if (event === 'USER_UPDATED' && session?.user) {
        const updatedEmail = session.user.email || '';
        setState((previous) => ({
          ...previous,
          profiles: Object.fromEntries(
            Object.entries(previous.profiles).map(([id, bucket]) => [
              id,
              bucket.profile.accountId === session.user.id
                ? {
                    ...bucket,
                    profile: {
                      ...bucket.profile,
                      email: updatedEmail || bucket.profile.email,
                    },
                  }
                : bucket,
            ])
          ),
        }));
      }
    });

    const isRetryableNetworkAuthError = (err: unknown): boolean => {
      if (!err || typeof err !== 'object') return false;
      const name = String((err as { name?: unknown }).name || '');
      const msg = String((err as { message?: unknown }).message || '');
      return (
        name === 'AuthRetryableFetchError' ||
        /failed to fetch|networkerror|load failed|fetch/i.test(msg)
      );
    };

    const restoreSessionWithRetry = async () => {
      const client = supabase;
      if (!client) return { session: null, error: null as unknown };
      const first = await client.auth.getSession();
      if (!first.error || !isRetryableNetworkAuthError(first.error)) {
        return { session: first.data.session, error: first.error };
      }
      await new Promise((resolve) => setTimeout(resolve, 450));
      if (!active) return { session: null, error: null as unknown };
      const second = await client.auth.getSession();
      return { session: second.data.session, error: second.error };
    };

    void restoreSessionWithRetry()
      .then(async ({ session, error }) => {
        if (!active) return;
        if (error) {
          if (isRetryableNetworkAuthError(error)) {
            console.warn('Supabase session check deferred due to network reachability.', error);
            pushToast('Sem conexão no momento para validar sua sessão.');
          } else {
            console.error('Unable to restore the Supabase session.', error);
            pushToast('Não foi possível restaurar sua sessão. Entre novamente.');
          }
        }
        acceptSession(session?.user || null, session?.access_token || '');
        if (session?.user) {
          await hydrateAccountFromCloud(session.user, session.access_token || '');
          maybeActivateDnsWelcomeForUser(
            session.user,
            Boolean(lfConfirmToken || callbackType === 'signup' || hasPkceCode)
          );
        }
        if (lfConfirmToken && !redirectError && !handoffSent && (session || hasPkceCode)) {
          handoffSent = true;
          notifyHandoffConfirmed(lfConfirmToken);
          setIsConfirmedRedirectTab(true);
        }
        if (
          typeof window !== 'undefined' &&
          (searchParams?.has('code') ||
            searchParams?.has('lf_confirm') ||
            searchParams?.has('error') ||
            searchParams?.has('error_description') ||
            hashParams.has('access_token') ||
            hashParams.has('error'))
        ) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (isRetryableNetworkAuthError(error)) {
          console.warn('Supabase session check deferred due to network reachability.', error);
          pushToast('Sem conexão no momento para validar sua sessão.');
        } else {
          console.error('Unable to restore the Supabase session.', error);
          pushToast('Não foi possível restaurar sua sessão. Entre novamente.');
        }
        acceptSession(null, '');
      })
      .finally(() => {
        if (active) setIsAuthReady(true);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [
    applyMergedAccountSnapshotToState,
    buildAccountSnapshotFromState,
    pushToast,
    savePendingConfirmation,
    maybeActivateDnsWelcomeForUser,
  ]);

  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setAuthModalInitialMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  // Atualizador imutável de dados do perfil selecionado
  const updateActiveBucket = useCallback(
    (updater: (bucket: ProfileDataBucket) => ProfileDataBucket) => {
      commitState((prev) => {
        const accountId = authSessionRef.current.activeAccountId;
        const candidateId = authSessionRef.current.activeProfileId || prev.activeProfileId;
        let targetId =
          candidateId &&
          prev.profiles[candidateId] &&
          (!accountId || prev.profiles[candidateId].profile.accountId === accountId)
            ? candidateId
            : undefined;
        if (!targetId && accountId) {
          targetId = Object.keys(prev.profiles).find(
            (id) => prev.profiles[id].profile.accountId === accountId
          );
        }
        if (!targetId) {
          targetId = Object.keys(prev.profiles)[0];
        }
        if (!targetId || !prev.profiles[targetId]) return prev;
        const current = prev.profiles[targetId];
        return {
          ...prev,
          profiles: {
            ...prev.profiles,
            [targetId]: updater(current),
          },
        };
      });
    },
    [commitState]
  );

  // =========================================================================
  // GESTÃO DE PERFIS (QUEM ESTÁ ASSISTINDO?)
  // =========================================================================

  const selectProfile = useCallback(
    (profileId: string) => {
      if (!currentAccount) return;
      const targetBucket = state.profiles[profileId];
      if (!targetBucket || targetBucket.profile.accountId !== currentAccount.id) {
        pushToast('Perfil não encontrado nesta conta.', 'default');
        return;
      }
      const newSession: AuthSessionState = {
        isLoggedIn: true,
        activeAccountId: currentAccount.id,
        activeProfileId: profileId,
      };
      authSessionRef.current = newSession;
      setAuthSession(newSession);
      commitState((prev) => ({
        ...prev,
        activeProfileId: profileId,
        isProfileLocked: false,
      }));
      setProfileSwitcherOpen(false);
      pushToast(`Entrando como ${targetBucket.profile.name}`, 'accent');
    },
    [commitState, currentAccount, state.profiles, pushToast]
  );

  const unselectProfile = useCallback(() => {
    if (!currentAccount) return;
    const newSession: AuthSessionState = {
      isLoggedIn: true,
      activeAccountId: currentAccount.id,
      activeProfileId: null,
    };
    authSessionRef.current = newSession;
    setAuthSession(newSession);
    commitState((prev) => ({
      ...prev,
      activeProfileId: null,
    }));
  }, [commitState, currentAccount]);

  const switchProfile = selectProfile;

  const createAccountProfile = useCallback(
    (name: string, avatarSrc: string): { success: boolean; message?: string } => {
      if (!currentAccount) {
        return { success: false, message: 'Nenhuma conta ativa encontrada.' };
      }
      const cleanName = name.trim();
      if (!cleanName) {
        return { success: false, message: 'Digite um nome para o perfil.' };
      }
      const currentList = Object.values(state.profiles).filter(
        (b) => b.profile.accountId === currentAccount.id
      );
      if (currentList.length >= 4) {
        return {
          success: false,
          message: 'Limite máximo atingido. Cada conta pode ter no máximo 4 perfis.',
        };
      }

      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const newProfileId = `prof_${currentAccount.id}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const newBucket: ProfileDataBucket = {
        profile: {
          id: newProfileId,
          accountId: currentAccount.id,
          name: cleanName,
          avatarSrc: avatarSrc || LOVEFLIX_PRESET_AVATARS[currentList.length % LOVEFLIX_PRESET_AVATARS.length].src,
          isPrimary: currentList.length === 0,
          favoriteGenreIds: [28, 878, 53, 18],
          preferredLanguage: 'pt-BR',
          autoplayHero: true,
          compactCards: false,
          accentPreset: 'classic',
          createdAt: nowIso,
        },
        myList: [],
        favorites: [],
        watchLater: [],
        watched: [],
        history: [],
        recentSearches: [],
        listMeta: {
          profileUpdatedAtMs: nowMs,
        },
      };

      commitState((prev) => {
        const nextDeleted = { ...(prev.deletedProfiles?.[currentAccount.id] || {}) };
        delete nextDeleted[newProfileId];
        return {
          ...prev,
          profiles: {
            ...prev.profiles,
            [newProfileId]: newBucket,
          },
          deletedProfiles: {
            ...(prev.deletedProfiles || {}),
            [currentAccount.id]: nextDeleted,
          },
        };
      });

      scheduleCloudPush(0);
      pushToast(`Perfil "${cleanName}" criado com sucesso!`, 'accent');
      return { success: true };
    },
    [commitState, currentAccount, pushToast, scheduleCloudPush, state.profiles]
  );

  const createNewProfile = useCallback(
    (name: string, avatarSrc: string) => {
      createAccountProfile(name, avatarSrc);
    },
    [createAccountProfile]
  );

  const updateAccountProfile = useCallback(
    (profileId: string, updates: { name?: string; avatarSrc?: string }): { success: boolean; message?: string } => {
      if (!currentAccount) return { success: false, message: 'Sem conta ativa.' };
      const bucket = state.profiles[profileId];
      if (!bucket || bucket.profile.accountId !== currentAccount.id) {
        return { success: false, message: 'Perfil não encontrado nesta conta.' };
      }
      const cleanName = updates.name !== undefined ? updates.name.trim() : bucket.profile.name;
      if (!cleanName) {
        return { success: false, message: 'O nome do perfil não pode ficar vazio.' };
      }

      const nowMs = Date.now();
      commitState((prev) => {
        const target = prev.profiles[profileId];
        if (!target) return prev;
        return {
          ...prev,
          profiles: {
            ...prev.profiles,
            [profileId]: {
              ...target,
              profile: {
                ...target.profile,
                name: cleanName,
                avatarSrc: updates.avatarSrc || target.profile.avatarSrc,
              },
              listMeta: {
                ...(target.listMeta || {}),
                profileUpdatedAtMs: nowMs,
              },
            },
          },
        };
      });

      scheduleCloudPush(0);
      pushToast('Perfil atualizado com sucesso!');
      return { success: true };
    },
    [commitState, currentAccount, pushToast, scheduleCloudPush, state.profiles]
  );

  const deleteAccountProfile = useCallback(
    (profileId: string): { success: boolean; message?: string } => {
      if (!currentAccount) return { success: false, message: 'Sem conta ativa.' };
      const currentList = Object.values(state.profiles).filter(
        (b) => b.profile.accountId === currentAccount.id
      );
      if (currentList.length <= 1) {
        return {
          success: false,
          message: 'Você não pode excluir o único perfil da conta. Toda conta precisa ter pelo menos um perfil.',
        };
      }
      const bucket = state.profiles[profileId];
      if (!bucket || bucket.profile.accountId !== currentAccount.id) {
        return { success: false, message: 'Perfil não encontrado nesta conta.' };
      }

      const deletedName = bucket.profile.name;
      const nowMs = Date.now();

      commitState((prev) => {
        const nextProfiles = { ...prev.profiles };
        delete nextProfiles[profileId];
        return {
          ...prev,
          activeProfileId: prev.activeProfileId === profileId ? null : prev.activeProfileId,
          profiles: nextProfiles,
          deletedProfiles: {
            ...(prev.deletedProfiles || {}),
            [currentAccount.id]: {
              ...(prev.deletedProfiles?.[currentAccount.id] || {}),
              [profileId]: nowMs,
            },
          },
        };
      });

      if (authSession.activeProfileId === profileId) {
        const newSession = { ...authSession, activeProfileId: null };
        authSessionRef.current = newSession;
        setAuthSession(newSession);
      }

      scheduleCloudPush(0);
      pushToast(`Perfil "${deletedName}" foi excluído.`);
      return { success: true };
    },
    [authSession, commitState, currentAccount, pushToast, scheduleCloudPush, state.profiles]
  );

  const updateProfile = useCallback(
    (updates: Partial<UserProfileConfig>) => {
      const nowMs = Date.now();
      updateActiveBucket((bucket) => ({
        ...bucket,
        profile: { ...bucket.profile, ...updates },
        listMeta: {
          ...(bucket.listMeta || {}),
          profileUpdatedAtMs: nowMs,
        },
      }));
      scheduleCloudPush(350);
      pushToast('Preferências do perfil salvas');
    },
    [pushToast, scheduleCloudPush, updateActiveBucket]
  );

  // =========================================================================
  // AUTENTICAÇÃO DA CONTA PRINCIPAL (LOGIN / CADASTRO)
  // =========================================================================

  const login = useCallback(
    async (identifier: string, pass: string) => {
      const cleanId = identifier.trim().toLowerCase();
      const cleanPass = pass.trim();
      if (!cleanId || !cleanPass) {
        return { success: false, message: 'Preencha seu e-mail e a senha de acesso.' };
      }
      if (!cleanId.includes('@')) {
        return {
          success: false,
          message:
            'No momento o acesso seguro é feito com seu e-mail confirmado. Informe o e-mail cadastrado.',
        };
      }
      if (!supabase) {
        return {
          success: false,
          message: 'O acesso seguro ainda não foi configurado neste ambiente.',
        };
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanId,
        password: cleanPass,
      });

      if (error || !data.user) {
        const msg = (error?.message || '').toLowerCase();
        if (msg.includes('email not confirmed')) {
          const token = generateConfirmToken();
          savePendingConfirmation({
            email: cleanId,
            password: cleanPass,
            name: '',
            token,
            createdAt: Date.now(),
          });
          try {
            localStorage.setItem(DNS_PENDING_EMAIL_KEY, cleanId);
          } catch {
            // ignore
          }
          return {
            success: false,
            needsEmailConfirmation: true,
            email: cleanId,
            message:
              'Seu e-mail ainda não foi confirmado. Confirme pelo link enviado na sua caixa de entrada.',
          };
        }
        if (msg.includes('rate limit') || msg.includes('too many requests')) {
          return {
            success: false,
            message: 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.',
          };
        }
        return {
          success: false,
          message: 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.',
        };
      }

      savePendingConfirmation(null);
      setIsPasswordRecovery(false);
      setAuthRedirectNotice(null);
      setAuthUser(data.user);
      setAuthSession({
        isLoggedIn: true,
        activeAccountId: data.user.id,
        activeProfileId: null,
      });
      setState((prev) => ({
        ...prev,
        activeProfileId: null,
      }));
      setAuthModalOpen(false);
      maybeActivateDnsWelcomeForUser(data.user, false);
      pushToast('Bem-vindo de volta! Selecione quem está assistindo.', 'accent');
      return { success: true, authenticated: true };
    },
    [pushToast, savePendingConfirmation, maybeActivateDnsWelcomeForUser]
  );

  const register = useCallback(
    async (data: {
      name: string;
      email: string;
      password: string;
      phone: string;
      avatarSrc?: string;
    }) => {
      const cleanName = data.name.trim();
      const cleanEmail = data.email.trim().toLowerCase();
      const cleanPass = data.password.trim();
      const cleanPhone = (data.phone || '').trim();
      const normalizedPhone = normalizePhone(cleanPhone);

      if (!cleanName || cleanName.length < 2) {
        return { success: false, message: 'Digite seu nome completo (mínimo 2 letras).' };
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { success: false, message: 'Informe um endereço de e-mail válido.' };
      }
      if (!cleanPhone || normalizedPhone.length < 10) {
        return {
          success: false,
          message: 'Informe um número de celular válido com DDD (mínimo 10 dígitos).',
        };
      }
      if (!cleanPass || cleanPass.length < 6) {
        return { success: false, message: 'A senha de acesso deve ter no mínimo 6 caracteres.' };
      }
      if (!supabase) {
        return {
          success: false,
          message: 'O cadastro seguro ainda não foi configurado neste ambiente.',
        };
      }

      const confirmToken = generateConfirmToken();
      const emailRedirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/?lf_confirm=${encodeURIComponent(confirmToken)}`
          : undefined;

      const { data: authData, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: cleanPass,
        options: {
          emailRedirectTo,
          data: {
            name: cleanName,
            phone: cleanPhone,
            avatarSrc: data.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src,
          },
        },
      });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('already registered') || msg.includes('already been registered')) {
          return {
            success: false,
            message: 'Este endereço de e-mail já está cadastrado em outra conta.',
          };
        }
        if (msg.includes('rate limit') || msg.includes('too many requests') || msg.includes('seconds')) {
          return {
            success: false,
            message: 'Aguarde alguns instantes antes de solicitar um novo cadastro.',
          };
        }
        if (msg.includes('password')) {
          return {
            success: false,
            message: 'Escolha uma senha mais forte com pelo menos 6 caracteres.',
          };
        }
        return {
          success: false,
          message: 'Não foi possível criar a conta. Confira os dados e tente novamente.',
        };
      }

      // Supabase anti-enumeration: e-mail já existente retorna user com identities vazio
      if (
        authData.user &&
        Array.isArray(authData.user.identities) &&
        authData.user.identities.length === 0
      ) {
        return {
          success: false,
          message: 'Este endereço de e-mail já está cadastrado. Faça login ou redefina sua senha.',
        };
      }

      try {
        localStorage.setItem(DNS_PENDING_EMAIL_KEY, cleanEmail);
      } catch {
        // ignore
      }

      if (authData.session && authData.user) {
        savePendingConfirmation(null);
        setAuthUser(authData.user);
        setAuthSession({
          isLoggedIn: true,
          activeAccountId: authData.user.id,
          activeProfileId: null,
        });
        setState((prev) => ({ ...prev, activeProfileId: null }));
        setAuthModalOpen(false);
        pushToast(`Conta criada com sucesso! Bem-vindo(a), ${cleanName}!`, 'accent');
        maybeActivateDnsWelcomeForUser(authData.user, true);
        return { success: true, message: 'Conta criada com sucesso.', authenticated: true };
      }

      savePendingConfirmation({
        email: cleanEmail,
        password: cleanPass,
        name: cleanName,
        token: confirmToken,
        createdAt: Date.now(),
      });

      return {
        success: true,
        needsEmailConfirmation: true,
        email: cleanEmail,
        message: `Enviamos um link de confirmação para ${cleanEmail}.`,
        authenticated: false,
      };
    },
    [pushToast, savePendingConfirmation, maybeActivateDnsWelcomeForUser]
  );

  const checkPendingEmailConfirmation = useCallback(
    async (manual = false): Promise<{ confirmed: boolean; message?: string }> => {
      if (!supabase || !pendingConfirmationState) {
        return { confirmed: false };
      }

      const { email, password, name } = pendingConfirmationState;
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.user) {
        const msg = (error?.message || '').toLowerCase();
        if (msg.includes('email not confirmed')) {
          return {
            confirmed: false,
            message: manual
              ? 'Seu e-mail ainda não foi confirmado. Abra o link enviado na sua caixa de entrada e tente novamente.'
              : undefined,
          };
        }
        if (manual) {
          return {
            confirmed: false,
            message: 'Ainda aguardando a confirmação do e-mail. Tente novamente em instantes.',
          };
        }
        return { confirmed: false };
      }

      savePendingConfirmation(null);
      setIsPasswordRecovery(false);
      setAuthRedirectNotice(null);
      setAuthUser(data.user);
      setAuthSession({
        isLoggedIn: true,
        activeAccountId: data.user.id,
        activeProfileId: null,
      });
      setState((prev) => ({
        ...prev,
        activeProfileId: null,
      }));
      setAuthModalOpen(false);
      maybeActivateDnsWelcomeForUser(data.user, true);
      pushToast(
        name
          ? `E-mail confirmado! Bem-vindo(a), ${name}!`
          : 'E-mail confirmado com sucesso!',
        'accent'
      );
      return { confirmed: true };
    },
    [
      pendingConfirmationState,
      savePendingConfirmation,
      maybeActivateDnsWelcomeForUser,
      pushToast,
    ]
  );

  // Ouvinte automático para detectar quando o usuário confirmou no e-mail e voltou ao navegador
  useEffect(() => {
    if (!pendingConfirmationState || authSession.isLoggedIn) return;

    let active = true;
    let checking = false;
    let lastFallbackAttempt = 0;

    const trySignIn = async (force = false) => {
      if (!active || checking) return;
      const now = Date.now();
      if (!force && now - lastFallbackAttempt < 5500) return;
      lastFallbackAttempt = now;
      checking = true;
      try {
        await checkPendingEmailConfirmation(false);
      } finally {
        checking = false;
      }
    };

    const pollHandoffServer = async () => {
      if (!active || checking) return;
      try {
        const res = await fetch(
          `/api/auth/confirm-handoff/status?token=${encodeURIComponent(
            pendingConfirmationState.token
          )}`
        );
        if (!res.ok) return;
        const body = (await res.json()) as { ok?: boolean; confirmed?: boolean };
        if (body.confirmed) {
          await trySignIn(true);
        }
      } catch {
        // ignore network hiccup during polling
      }
    };

    const pollTimer = window.setInterval(() => {
      void pollHandoffServer();
    }, 2500);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('loveflix_auth_handoff');
        bc.onmessage = (event: MessageEvent<{ token?: string; confirmed?: boolean }>) => {
          if (
            event.data?.confirmed &&
            event.data?.token === pendingConfirmationState.token
          ) {
            void trySignIn(true);
          }
        };
      }
    } catch {
      // ignore
    }

    const handleReturnToBrowser = () => {
      if (document.visibilityState === 'hidden') return;
      void pollHandoffServer();
      window.setTimeout(() => {
        void trySignIn(false);
      }, 350);
    };

    window.addEventListener('focus', handleReturnToBrowser);
    document.addEventListener('visibilitychange', handleReturnToBrowser);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      if (bc) bc.close();
      window.removeEventListener('focus', handleReturnToBrowser);
      document.removeEventListener('visibilitychange', handleReturnToBrowser);
    };
  }, [pendingConfirmationState, authSession.isLoggedIn, checkPendingEmailConfirmation]);

  const resendConfirmationEmail = useCallback(
    async (email: string) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { success: false, message: 'Informe um e-mail válido para reenviar a confirmação.' };
      }
      if (!supabase) {
        return { success: false, message: 'Serviço de autenticação não configurado.' };
      }

      const token = pendingConfirmationState?.token || generateConfirmToken();
      const emailRedirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/?lf_confirm=${encodeURIComponent(token)}`
          : undefined;

      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: { emailRedirectTo },
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('rate limit') || msg.includes('seconds') || msg.includes('too many')) {
          return {
            success: false,
            message: 'Aguarde 1 minuto antes de solicitar outro e-mail de confirmação.',
          };
        }
        return {
          success: false,
          message: 'Não foi possível reenviar o e-mail agora. Tente novamente em instantes.',
        };
      }

      return {
        success: true,
        message: `Reenviamos o link de confirmação para ${cleanEmail}. Confira também a pasta de Spam.`,
      };
    },
    [pendingConfirmationState?.token]
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, message: 'Informe o e-mail cadastrado na sua conta.' };
    }
    if (!supabase) {
      return { success: false, message: 'Serviço de autenticação não configurado.' };
    }

    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('rate limit') || msg.includes('seconds') || msg.includes('too many')) {
        return {
          success: false,
          message: 'Aguarde alguns instantes antes de solicitar outro link de recuperação.',
        };
      }
      return {
        success: false,
        message: 'Não foi possível enviar o link de recuperação agora.',
      };
    }

    return {
      success: true,
      message: `Se ${cleanEmail} estiver cadastrado, enviaremos um link seguro para redefinir sua senha.`,
    };
  }, []);

  const completePasswordRecovery = useCallback(
    async (newPass: string) => {
      const cleanPass = newPass.trim();
      if (!supabase) {
        return { success: false, message: 'Serviço de autenticação não configurado.' };
      }
      if (cleanPass.length < 6) {
        return { success: false, message: 'A nova senha deve ter no mínimo 6 caracteres.' };
      }
      const { data, error } = await supabase.auth.updateUser({ password: cleanPass });
      if (error) {
        return {
          success: false,
          message: 'Não foi possível salvar a nova senha. Solicite um novo link se expirou.',
        };
      }
      setIsPasswordRecovery(false);
      setAuthRedirectNotice(null);
      if (data.user) setAuthUser(data.user);
      pushToast('Senha redefinida com sucesso!', 'accent');
      return { success: true, message: 'Senha redefinida com sucesso!' };
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        pushToast('Não foi possível encerrar a sessão. Tente novamente.');
        return;
      }
    }
    setIsPasswordRecovery(false);
    setAuthRedirectNotice(null);
    setAuthUser(null);
    setAuthSession({ isLoggedIn: false, activeAccountId: '', activeProfileId: null });
    setState((prev) => ({
      ...prev,
      activeProfileId: null,
    }));
    pushToast('Você saiu da sua conta');
  }, [pushToast]);

  const changePassword = useCallback(
    async (oldPass: string, newPass: string) => {
      if (!supabase || !authUser?.email) {
        return { success: false, message: 'Nenhuma conta autenticada encontrada.' };
      }
      if (newPass.trim().length < 6) {
        return { success: false, message: 'A nova senha deve ter no mínimo 6 caracteres.' };
      }
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: authUser.email,
        password: oldPass.trim(),
      });
      if (reauthError) {
        return { success: false, message: 'A senha atual informada está incorreta.' };
      }
      const { error } = await supabase.auth.updateUser({ password: newPass.trim() });
      if (error) {
        return { success: false, message: 'Não foi possível atualizar a senha agora.' };
      }

      pushToast('Senha alterada com sucesso!', 'accent');
      return { success: true, message: 'Senha alterada com sucesso!' };
    },
    [authUser?.email, pushToast]
  );

  const requestContactChange = useCallback(
    async (kind: 'email' | 'phone', target: string) => {
      if (!supabase) {
        return { success: false, message: 'A verificação de contato não está configurada.' };
      }
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session) {
        return { success: false, message: 'Sua sessão expirou. Entre novamente na conta.' };
      }

      try {
        const response = await fetch('/api/account/contact-verification/request', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ kind, target }),
        });
        const result = (await response.json()) as { ok?: boolean; error?: string; message?: string };

        // Se o servidor não tiver SMTP/Service Role configurados (503), usa a confirmação nativa do Supabase para troca de e-mail
        if (response.status === 503 && kind === 'email') {
          const cleanTarget = target.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTarget)) {
            return { success: false, message: 'Informe um endereço de e-mail válido.' };
          }
          if (cleanTarget === (data.session.user.email || '').toLowerCase()) {
            return { success: false, message: 'O novo e-mail deve ser diferente do atual.' };
          }
          const emailRedirectTo =
            typeof window !== 'undefined' ? window.location.origin : undefined;
          const { error: updateError } = await supabase.auth.updateUser(
            { email: cleanTarget },
            { emailRedirectTo }
          );
          if (updateError) {
            return {
              success: false,
              message: updateError.message.toLowerCase().includes('already')
                ? 'Este e-mail já está em uso por outra conta.'
                : 'Não foi possível solicitar a troca de e-mail agora.',
            };
          }
          return {
            success: true,
            mode: 'supabase_link' as const,
            message: `Enviamos um link de confirmação para ${cleanTarget}. Clique no link para concluir a troca de e-mail.`,
          };
        }

        if (!response.ok || !result.ok) {
          return {
            success: false,
            message: result.error || 'Não foi possível enviar o código agora.',
          };
        }
        return { success: true, mode: 'otp' as const, message: result.message };
      } catch {
        return { success: false, message: 'Falha de conexão ao solicitar a verificação.' };
      }
    },
    []
  );

  const verifyContactChange = useCallback(
    async (kind: 'email' | 'phone', target: string, code: string) => {
      if (!supabase) {
        return { success: false, message: 'A verificação de contato não está configurada.' };
      }
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session) {
        return { success: false, message: 'Sua sessão expirou. Entre novamente na conta.' };
      }

      try {
        const response = await fetch('/api/account/contact-verification/confirm', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ kind, target, code }),
        });
        const result = (await response.json()) as { ok?: boolean; error?: string; message?: string };
        if (!response.ok || !result.ok) {
          return {
            success: false,
            message: result.error || 'Não foi possível confirmar o código.',
          };
        }

        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError) {
          console.error('Unable to refresh the account after contact change.', refreshError);
        }
        if (refreshed.user) {
          setAuthUser(refreshed.user);
        } else {
          setAuthUser((previous) =>
            previous
              ? {
                  ...previous,
                  email: kind === 'email' ? target : previous.email,
                  phone: kind === 'phone' ? target : previous.phone,
                  user_metadata:
                    kind === 'phone'
                      ? { ...previous.user_metadata, phone: target }
                      : previous.user_metadata,
                }
              : previous
          );
        }
        setState((previous) => ({
          ...previous,
          profiles: Object.fromEntries(
            Object.entries(previous.profiles).map(([id, bucket]) => [
              id,
              bucket.profile.accountId === authSession.activeAccountId
                ? {
                    ...bucket,
                    profile: {
                      ...bucket.profile,
                      ...(kind === 'email' ? { email: target } : { phone: target }),
                    },
                  }
                : bucket,
            ])
          ),
        }));
        return { success: true, message: result.message };
      } catch {
        return { success: false, message: 'Falha de conexão ao confirmar o código.' };
      }
    },
    [authSession.activeAccountId]
  );

  // =========================================================================
  // GESTÃO DE DADOS DO PERFIL ATIVO (BIBLIOTECA, FAVORITOS, HISTÓRICO)
  // =========================================================================

  const isInMyList = useCallback(
    (id: number, mediaType: MediaType) =>
      activeBucket.myList.some((x) => x.id === id && x.media_type === mediaType),
    [activeBucket.myList]
  );

  const isFavorite = useCallback(
    (id: number, mediaType: MediaType) =>
      activeBucket.favorites.some((x) => x.id === id && x.media_type === mediaType),
    [activeBucket.favorites]
  );

  const isInWatchLater = useCallback(
    (id: number, mediaType: MediaType) =>
      activeBucket.watchLater.some((x) => x.id === id && x.media_type === mediaType),
    [activeBucket.watchLater]
  );

  const isWatched = useCallback(
    (id: number, mediaType: MediaType) =>
      activeBucket.watched.some((x) => x.id === id && x.media_type === mediaType),
    [activeBucket.watched]
  );

  const toggleMyList = useCallback(
    (item: TMDBMediaItem) => {
      const entry = createSavedEntry(item);
      const itemKey = `${entry.media_type}:${entry.id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => {
        const exists = bucket.myList.some(
          (x) => x.id === entry.id && x.media_type === entry.media_type
        );
        const nextRemoved = { ...(bucket.listMeta?.removedMyList || {}) };
        if (exists) {
          nextRemoved[itemKey] = nowMs;
        } else {
          delete nextRemoved[itemKey];
        }
        return {
          ...bucket,
          myList: exists
            ? bucket.myList.filter((x) => !(x.id === entry.id && x.media_type === entry.media_type))
            : [entry, ...bucket.myList],
          listMeta: {
            ...(bucket.listMeta || {}),
            myListUpdatedAtMs: nowMs,
            removedMyList: nextRemoved,
          },
        };
      });
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const toggleFavorite = useCallback(
    (item: TMDBMediaItem) => {
      const entry = createSavedEntry(item);
      const itemKey = `${entry.media_type}:${entry.id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => {
        const exists = bucket.favorites.some(
          (x) => x.id === entry.id && x.media_type === entry.media_type
        );
        const nextRemoved = { ...(bucket.listMeta?.removedFavorites || {}) };
        if (exists) {
          nextRemoved[itemKey] = nowMs;
        } else {
          delete nextRemoved[itemKey];
        }
        return {
          ...bucket,
          favorites: exists
            ? bucket.favorites.filter(
                (x) => !(x.id === entry.id && x.media_type === entry.media_type)
              )
            : [entry, ...bucket.favorites],
          listMeta: {
            ...(bucket.listMeta || {}),
            favoritesUpdatedAtMs: nowMs,
            removedFavorites: nextRemoved,
          },
        };
      });
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const toggleWatchLater = useCallback(
    (item: TMDBMediaItem) => {
      const entry = createSavedEntry(item);
      const itemKey = `${entry.media_type}:${entry.id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => {
        const exists = bucket.watchLater.some(
          (x) => x.id === entry.id && x.media_type === entry.media_type
        );
        const nextRemoved = { ...(bucket.listMeta?.removedWatchLater || {}) };
        if (exists) {
          nextRemoved[itemKey] = nowMs;
        } else {
          delete nextRemoved[itemKey];
        }
        return {
          ...bucket,
          watchLater: exists
            ? bucket.watchLater.filter(
                (x) => !(x.id === entry.id && x.media_type === entry.media_type)
              )
            : [entry, ...bucket.watchLater],
          listMeta: {
            ...(bucket.listMeta || {}),
            watchLaterUpdatedAtMs: nowMs,
            removedWatchLater: nextRemoved,
          },
        };
      });
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const toggleWatched = useCallback(
    (item: TMDBMediaItem) => {
      const entry = createSavedEntry(item);
      const itemKey = `${entry.media_type}:${entry.id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => {
        const exists = bucket.watched.some(
          (x) => x.id === entry.id && x.media_type === entry.media_type
        );
        const nextRemoved = { ...(bucket.listMeta?.removedWatched || {}) };
        if (exists) {
          nextRemoved[itemKey] = nowMs;
        } else {
          delete nextRemoved[itemKey];
        }
        return {
          ...bucket,
          watched: exists
            ? bucket.watched.filter((x) => !(x.id === entry.id && x.media_type === entry.media_type))
            : [entry, ...bucket.watched],
          history: bucket.history.map((h) =>
            h.id === entry.id && h.media_type === entry.media_type
              ? { ...h, interactionType: exists ? 'viewed' : 'completed' }
              : h
          ),
          listMeta: {
            ...(bucket.listMeta || {}),
            watchedUpdatedAtMs: nowMs,
            historyUpdatedAtMs: nowMs,
            removedWatched: nextRemoved,
          },
        };
      });
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const recordHistoryVisit = useCallback(
    (
      item: TMDBMediaItem,
      interactionType: 'viewed' | 'continuing' | 'completed' = 'viewed',
      episodeInfo?: { season: number; episode: number; title?: string }
    ) => {
      const base = createSavedEntry(item);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const itemKey = `${base.media_type}:${base.id}`;
      const entry: HistoryEntry = {
        ...base,
        addedAt: nowIso,
        visitedAt: nowIso,
        interactionType,
        trackedSeason: episodeInfo?.season,
        trackedEpisode: episodeInfo?.episode,
        trackedEpisodeTitle: episodeInfo?.title,
      };

      updateActiveBucket((bucket) => {
        const filtered = bucket.history.filter(
          (h) => !(h.id === entry.id && h.media_type === entry.media_type)
        );
        const nextRemoved = { ...(bucket.listMeta?.removedHistory || {}) };
        delete nextRemoved[itemKey];
        return {
          ...bucket,
          history: [entry, ...filtered].slice(0, 50),
          listMeta: {
            ...(bucket.listMeta || {}),
            historyUpdatedAtMs: nowMs,
            removedHistory: nextRemoved,
          },
        };
      });
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const removeFromHistory = useCallback(
    (id: number, mediaType: MediaType) => {
      const itemKey = `${mediaType}:${id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => ({
        ...bucket,
        history: bucket.history.filter((h) => !(h.id === id && h.media_type === mediaType)),
        listMeta: {
          ...(bucket.listMeta || {}),
          historyUpdatedAtMs: nowMs,
          removedHistory: {
            ...(bucket.listMeta?.removedHistory || {}),
            [itemKey]: nowMs,
          },
        },
      }));
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const removeFromContinueWatching = useCallback(
    (id: number, mediaType: MediaType) => {
      const itemKey = `${mediaType}:${id}`;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => ({
        ...bucket,
        history: bucket.history.filter((h) => !(h.id === id && h.media_type === mediaType)),
        listMeta: {
          ...(bucket.listMeta || {}),
          historyUpdatedAtMs: nowMs,
          removedHistory: {
            ...(bucket.listMeta?.removedHistory || {}),
            [itemKey]: nowMs,
          },
        },
      }));
      scheduleCloudPush(350);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const clearHistory = useCallback(() => {
    const nowMs = Date.now();
    updateActiveBucket((bucket) => ({
      ...bucket,
      history: [],
      listMeta: {
        ...(bucket.listMeta || {}),
        historyUpdatedAtMs: nowMs,
        historyClearedAtMs: nowMs,
      },
    }));
    scheduleCloudPush(350);
    pushToast('Histórico do perfil limpo com sucesso');
  }, [pushToast, scheduleCloudPush, updateActiveBucket]);

  const addRecentSearch = useCallback(
    (term: string) => {
      const clean = term.trim();
      if (!clean) return;
      const nowMs = Date.now();
      updateActiveBucket((bucket) => {
        const filtered = bucket.recentSearches.filter((s) => s.toLowerCase() !== clean.toLowerCase());
        return {
          ...bucket,
          recentSearches: [clean, ...filtered].slice(0, 10),
          listMeta: {
            ...(bucket.listMeta || {}),
            recentSearchesUpdatedAtMs: nowMs,
          },
        };
      });
      scheduleCloudPush(800);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const removeRecentSearch = useCallback(
    (term: string) => {
      const nowMs = Date.now();
      updateActiveBucket((bucket) => ({
        ...bucket,
        recentSearches: bucket.recentSearches.filter((s) => s !== term),
        listMeta: {
          ...(bucket.listMeta || {}),
          recentSearchesUpdatedAtMs: nowMs,
        },
      }));
      scheduleCloudPush(600);
    },
    [scheduleCloudPush, updateActiveBucket]
  );

  const clearRecentSearches = useCallback(() => {
    const nowMs = Date.now();
    updateActiveBucket((bucket) => ({
      ...bucket,
      recentSearches: [],
      listMeta: {
        ...(bucket.listMeta || {}),
        recentSearchesUpdatedAtMs: nowMs,
        recentSearchesClearedAtMs: nowMs,
      },
    }));
    scheduleCloudPush(600);
  }, [scheduleCloudPush, updateActiveBucket]);

  const continueWatching = useMemo(
    () => activeBucket.history.filter((h) => h.interactionType !== 'completed').slice(0, 20),
    [activeBucket.history]
  );

  const exportUserDataJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importUserDataJson = useCallback(
    (rawJson: string): boolean => {
      try {
        const parsed = JSON.parse(rawJson);
        if (parsed && parsed.profiles) {
          setState(parsed);
          pushToast('Dados importados com sucesso!', 'accent');
          return true;
        }
      } catch {
        // syntax error
      }
      pushToast('Arquivo de backup inválido.');
      return false;
    },
    [pushToast]
  );

  const allProfiles = useMemo(
    () => Object.values(state.profiles).map((b) => b.profile),
    [state.profiles]
  );

  const value: UserDataContextValue = useMemo(
    () => ({
      profile: activeBucket.profile,
      allProfiles,
      accountProfiles,
      activeProfileId: authSession.activeProfileId,
      isProfileSelected,
      isProfileSwitcherOpen,
      setProfileSwitcherOpen,

      selectProfile,
      unselectProfile,
      switchProfile,
      createNewProfile,
      createAccountProfile,
      updateAccountProfile,
      deleteAccountProfile,
      updateProfile,

      isLoggedIn: authSession.isLoggedIn,
      isAuthReady,
      isCloudReady,
      isPasswordRecovery,
      isConfirmedRedirectTab,
      dismissConfirmedRedirectTab,
      pendingEmailConfirmation: pendingConfirmationState
        ? {
            email: pendingConfirmationState.email,
            name: pendingConfirmationState.name,
            token: pendingConfirmationState.token,
          }
        : null,
      clearPendingEmailConfirmation,
      checkPendingEmailConfirmation,
      authRedirectNotice,
      clearAuthRedirectNotice,
      currentAccount,
      login,
      register,
      resendConfirmationEmail,
      requestPasswordReset,
      completePasswordRecovery,
      logout,
      changePassword,
      requestContactChange,
      verifyContactChange,
      isAuthModalOpen,
      authModalInitialMode,
      openAuthModal,
      closeAuthModal,

      // Avisos de DNS pós-cadastro
      showDnsWelcomePrompt: showDnsWelcomePromptState,
      setShowDnsWelcomePrompt,
      showDnsThankYouPrompt,
      setShowDnsThankYouPrompt,
      isDnsFlowPendingReturn,
      setIsDnsFlowPendingReturn,

      myList: activeBucket.myList,
      favorites: activeBucket.favorites,
      watchLater: activeBucket.watchLater,
      watched: activeBucket.watched,
      history: activeBucket.history,
      continueWatching,
      recentSearches: activeBucket.recentSearches,
      isInMyList,
      isFavorite,
      isInWatchLater,
      isWatched,
      toggleMyList,
      toggleFavorite,
      toggleWatchLater,
      toggleWatched,
      recordHistoryVisit,
      removeFromHistory,
      removeFromContinueWatching,
      clearHistory,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      exportUserDataJson,
      importUserDataJson,
      toasts,
      pushToast,
    }),
    [
      activeBucket,
      allProfiles,
      accountProfiles,
      authSession.activeProfileId,
      isProfileSelected,
      isProfileSwitcherOpen,
      selectProfile,
      unselectProfile,
      switchProfile,
      createNewProfile,
      createAccountProfile,
      updateAccountProfile,
      deleteAccountProfile,
      updateProfile,
      authSession.isLoggedIn,
      isAuthReady,
      isCloudReady,
      isPasswordRecovery,
      isConfirmedRedirectTab,
      dismissConfirmedRedirectTab,
      pendingConfirmationState,
      clearPendingEmailConfirmation,
      checkPendingEmailConfirmation,
      authRedirectNotice,
      clearAuthRedirectNotice,
      currentAccount,
      login,
      register,
      resendConfirmationEmail,
      requestPasswordReset,
      completePasswordRecovery,
      logout,
      changePassword,
      requestContactChange,
      verifyContactChange,
      isAuthModalOpen,
      authModalInitialMode,
      openAuthModal,
      closeAuthModal,
      showDnsWelcomePromptState,
      setShowDnsWelcomePrompt,
      showDnsThankYouPrompt,
      isDnsFlowPendingReturn,
      continueWatching,
      isInMyList,
      isFavorite,
      isInWatchLater,
      isWatched,
      toggleMyList,
      toggleFavorite,
      toggleWatchLater,
      toggleWatched,
      recordHistoryVisit,
      removeFromHistory,
      removeFromContinueWatching,
      clearHistory,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      exportUserDataJson,
      importUserDataJson,
      toasts,
      pushToast,
    ]
  );

  return <UserDataContext.Provider value={value}>{children}</UserDataContext.Provider>;
};

export function useUserData(): UserDataContextValue {
  const ctx = useContext(UserDataContext);
  if (!ctx) {
    throw new Error('useUserData must be used inside UserDataProvider');
  }
  return ctx;
}
