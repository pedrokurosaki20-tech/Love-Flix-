import type { VideoChannelId } from './types.js';

export function buildVideoQualitySettingsScript(channelId: VideoChannelId): string {
  return `
      const VideoQualitySettings = (function(chId) {
        const STORAGE_KEY = 'loveflix_vq_ch' + String(chId || 1) + '_v1';
        const VALID_RES = { auto: 1, original: 1, '1080p': 1, '720p': 1, '480p': 1, '360p': 1 };

        const detectDeviceDefaultPerfMode = () => {
          try {
            const mem = Number(navigator.deviceMemory) || 0;
            const cores = Number(navigator.hardwareConcurrency) || 0;
            const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
            if ((mem > 0 && mem <= 3) || (cores > 0 && cores <= 4) || isMobile) {
              return 'balanced';
            }
          } catch {}
          return 'quality';
        };

        const normalizeResolution = (raw) => {
          const v = String(raw || '').trim().toLowerCase();
          if (v === 'saver' || v === 'low' || v === '240p') return '360p';
          if (v === '4k' || v === '2160p' || v === '1440p') return '1080p';
          return VALID_RES[v] ? v : 'auto';
        };

        const clampSharpness = (val) => {
          const n = Number(val);
          if (!Number.isFinite(n)) return 68;
          return Math.max(0, Math.min(100, Math.round(n)));
        };

        const normalizePerfMode = (raw) => {
          return String(raw || '').trim().toLowerCase() === 'balanced' ? 'balanced' : 'quality';
        };

        const readStored = () => {
          try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
          } catch {
            return null;
          }
        };

        const persist = (state) => {
          try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          } catch {}
        };

        const buildInitialState = (queryResolution) => {
          const stored = readStored();
          const defaultPerf = detectDeviceDefaultPerfMode();
          const qNorm = queryResolution ? normalizeResolution(queryResolution) : null;
          const base = {
            resolution: stored && stored.resolution ? normalizeResolution(stored.resolution) : (qNorm || 'auto'),
            enhancementEnabled: stored && typeof stored.enhancementEnabled === 'boolean' ? stored.enhancementEnabled : true,
            upscalingEnabled: stored && typeof stored.upscalingEnabled === 'boolean' ? stored.upscalingEnabled : true,
            sharpeningLevel: stored && typeof stored.sharpeningLevel === 'number' ? clampSharpness(stored.sharpeningLevel) : 68,
            denoiseEnabled: stored && typeof stored.denoiseEnabled === 'boolean' ? stored.denoiseEnabled : true,
            performanceMode: stored && stored.performanceMode ? normalizePerfMode(stored.performanceMode) : defaultPerf,
          };
          if (qNorm && qNorm !== 'auto' && !stored) {
            base.resolution = qNorm;
          }
          return base;
        };

        let currentState = buildInitialState(null);
        const listeners = [];

        const emit = () => {
          const snap = Object.assign({}, currentState);
          for (let i = 0; i < listeners.length; i++) {
            try { listeners[i](snap); } catch {}
          }
        };

        return {
          channelId: chId,
          normalizeResolution,
          initFromQuery(rawQueryRes) {
            const stored = readStored();
            if (!stored && rawQueryRes) {
              currentState = buildInitialState(rawQueryRes);
            } else {
              currentState = buildInitialState(null);
            }
            return Object.assign({}, currentState);
          },
          get() {
            return Object.assign({}, currentState);
          },
          update(patch, shouldPersist) {
            if (!patch || typeof patch !== 'object') return this.get();
            const next = Object.assign({}, currentState);
            if ('resolution' in patch) next.resolution = normalizeResolution(patch.resolution);
            if ('enhancementEnabled' in patch) next.enhancementEnabled = Boolean(patch.enhancementEnabled);
            if ('upscalingEnabled' in patch) next.upscalingEnabled = Boolean(patch.upscalingEnabled);
            if ('sharpeningLevel' in patch) next.sharpeningLevel = clampSharpness(patch.sharpeningLevel);
            if ('denoiseEnabled' in patch) next.denoiseEnabled = Boolean(patch.denoiseEnabled);
            if ('performanceMode' in patch) next.performanceMode = normalizePerfMode(patch.performanceMode);
            currentState = next;
            if (shouldPersist !== false) persist(next);
            emit();
            return Object.assign({}, next);
          },
          subscribe(fn) {
            if (typeof fn === 'function') listeners.push(fn);
          },
        };
      })(${channelId});
  `;
}
