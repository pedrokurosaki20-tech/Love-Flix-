export function buildVideoUpscalerScript(): string {
  return `
      const VideoUpscaler = (function() {
        const MAX_OUTPUT_W = 1920;
        const MAX_OUTPUT_H = 1080;
        const STANDARD_TIERS = [1080, 720, 480, 360];

        const normalizeHeightToTier = (h) => {
          const val = Number(h) || 0;
          if (val <= 0) return 0;
          if (val >= 980) return Math.min(1080, val);
          if (val >= 660) return 720;
          if (val >= 430) return 480;
          return 360;
        };

        const alignEven = (n) => Math.max(2, Math.round(n / 2) * 2);

        const clampTo1080pBox = (natW, natH, maxBoxW, maxBoxH) => {
          if (!natW || !natH) return { outW: 0, outH: 0 };
          const capW = Math.min(MAX_OUTPUT_W, Math.max(2, maxBoxW || MAX_OUTPUT_W));
          const capH = Math.min(MAX_OUTPUT_H, Math.max(2, maxBoxH || MAX_OUTPUT_H));
          const scale = Math.min(capW / natW, capH / natH);
          const outW = Math.min(MAX_OUTPUT_W, alignEven(natW * scale));
          const outH = Math.min(MAX_OUTPUT_H, alignEven(natH * scale));
          return { outW, outH };
        };

        const inspectSource = (activeHls, video) => {
          const levels = (activeHls && Array.isArray(activeHls.levels)) ? activeHls.levels : [];
          const hlsEntries = levels.map((lvl, idx) => ({
            idx,
            width: Number(lvl && lvl.width) || 0,
            height: Number(lvl && lvl.height) || 0,
            tier: normalizeHeightToTier(lvl && lvl.height),
            bitrate: Number(lvl && lvl.bitrate) || 0,
            codec: String((lvl && (lvl.videoCodec || lvl.codecs)) || '').toLowerCase(),
          }));

          const uniqueTiers = [];
          const seenTier = {};
          hlsEntries.forEach((e) => {
            const cappedTier = e.tier >= 1080 ? 1080 : e.tier;
            if (cappedTier > 0 && !seenTier[cappedTier]) {
              seenTier[cappedTier] = true;
              uniqueTiers.push(cappedTier);
            }
          });
          uniqueTiers.sort((a, b) => b - a);

          const natW = (video && video.videoWidth) || 0;
          const natH = (video && video.videoHeight) || 0;
          const currentTier = natH > 0 ? (natH >= 980 ? 1080 : normalizeHeightToTier(natH)) : 0;
          if (currentTier > 0 && !seenTier[currentTier]) {
            seenTier[currentTier] = true;
            uniqueTiers.push(currentTier);
            uniqueTiers.sort((a, b) => b - a);
          }

          let maxNativeTier = uniqueTiers.length ? uniqueTiers[0] : currentTier;
          const rawMaxH = hlsEntries.reduce((acc, e) => Math.max(acc, e.height || 0), natH);
          const hasNative1080 = hlsEntries.some((e) => e.height >= 980) || natH >= 980;
          const hasAbove1080 = hlsEntries.some((e) => e.height > 1100) || natH > 1100;

          let currentHlsEntry = null;
          if (activeHls && activeHls.currentLevel >= 0 && hlsEntries[activeHls.currentLevel]) {
            currentHlsEntry = hlsEntries[activeHls.currentLevel];
          } else if (activeHls && activeHls.loadLevel >= 0 && hlsEntries[activeHls.loadLevel]) {
            currentHlsEntry = hlsEntries[activeHls.loadLevel];
          }

          return {
            hasMultiLevelHls: hlsEntries.length > 1,
            hlsEntries,
            availableNativeTiers: uniqueTiers,
            hasHeightMetadata: hlsEntries.some((e) => e.height > 0) || natH > 0,
            maxNativeTier,
            rawMaxHeight: rawMaxH,
            hasNative1080,
            hasAbove1080,
            currentWidth: natW,
            currentHeight: natH,
            currentTier,
            currentHlsEntry,
          };
        };

        const assessEnvironment = () => {
          let effectiveType = '4g';
          let downlinkMbps = 10;
          let saveData = false;
          try {
            const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
            if (conn) {
              effectiveType = String(conn.effectiveType || '4g').toLowerCase();
              if (Number.isFinite(Number(conn.downlink)) && Number(conn.downlink) > 0) {
                downlinkMbps = Number(conn.downlink);
              }
              saveData = Boolean(conn.saveData);
            }
          } catch {}

          let deviceMemory = 4;
          let cores = 4;
          try {
            if (Number.isFinite(Number(navigator.deviceMemory))) deviceMemory = Number(navigator.deviceMemory);
            if (Number.isFinite(Number(navigator.hardwareConcurrency))) cores = Number(navigator.hardwareConcurrency);
          } catch {}

          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const viewportH = Math.round((window.innerHeight || 720) * dpr);
          const viewportW = Math.round((window.innerWidth || 1280) * dpr);
          const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
          const isWeakDevice = deviceMemory <= 2 || cores <= 2;
          const isSlowNet = saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || downlinkMbps < 1.8;
          const isMediumNet = !isSlowNet && (effectiveType === '3g' || downlinkMbps < 4.5);

          return {
            effectiveType,
            downlinkMbps,
            saveData,
            deviceMemory,
            cores,
            isMobile,
            isWeakDevice,
            isSlowNet,
            isMediumNet,
            viewportH,
            viewportW,
          };
        };

        const pickHlsLevel = (levels, resolutionPref, state) => {
          if (!Array.isArray(levels) || levels.length === 0) {
            return { targetIdx: -1, capIdx: -1, requestedHeight: 0, matchedNative: true, notice: '' };
          }

          const env = assessEnvironment();
          const entries = levels.map((lvl, idx) => ({
            idx,
            h: Number(lvl && lvl.height) || 0,
            bw: Number(lvl && lvl.bitrate) || 0,
          }));
          const hasHeights = entries.some((e) => e.h > 0);
          const under1080 = entries.filter((e) => e.h > 0 && e.h <= 1088).sort((a, b) => b.h - a.h || b.bw - a.bw);
          const over1080 = entries.filter((e) => e.h > 1088).sort((a, b) => a.h - b.h || a.bw - b.bw);

          if (resolutionPref === 'auto') {
            if (!hasHeights) {
              return { targetIdx: -1, capIdx: -1, requestedHeight: 0, matchedNative: true, notice: '' };
            }
            let autoCapH = 1080;
            if (env.isSlowNet) autoCapH = 480;
            else if (env.isMediumNet || (state && state.performanceMode === 'balanced' && env.isWeakDevice)) autoCapH = 720;

            const eligible = entries.filter((e) => e.h > 0 && e.h <= autoCapH).sort((a, b) => b.h - a.h || b.bw - a.bw);
            if (eligible.length > 0) {
              const capIdx = eligible[0].idx;
              return { targetIdx: -1, capIdx, requestedHeight: autoCapH, matchedNative: true, notice: '' };
            }
            const fallbackCap = under1080.length > 0 ? under1080[0].idx : (over1080[0] ? over1080[0].idx : -1);
            return { targetIdx: -1, capIdx: fallbackCap, requestedHeight: autoCapH, matchedNative: true, notice: '' };
          }

          if (resolutionPref === 'original') {
            if (!hasHeights) {
              const bestByBw = entries.slice().sort((a, b) => b.bw - a.bw);
              const pick = bestByBw[0];
              return { targetIdx: pick.idx, capIdx: pick.idx, requestedHeight: 0, matchedNative: true, notice: '' };
            }
            if (under1080.length > 0) {
              const topNative = under1080[0];
              return { targetIdx: topNative.idx, capIdx: topNative.idx, requestedHeight: topNative.h, matchedNative: true, notice: '' };
            }
            const lowestAbove = over1080[0];
            return { targetIdx: lowestAbove.idx, capIdx: lowestAbove.idx, requestedHeight: 1080, matchedNative: false, notice: 'Fonte acima de 1080p limitada ao teto de 1080p' };
          }

          const targetH = parseInt(resolutionPref, 10) || 1080;

          if (!hasHeights) {
            const byBw = entries.slice().sort((a, b) => b.bw - a.bw);
            if (byBw.length === 1) {
              return { targetIdx: byBw[0].idx, capIdx: byBw[0].idx, requestedHeight: targetH, matchedNative: false, notice: '' };
            }
            if (targetH >= 1080) return { targetIdx: byBw[0].idx, capIdx: byBw[0].idx, requestedHeight: 1080, matchedNative: false, notice: '' };
            if (targetH >= 720) {
              const pick = byBw[Math.min(byBw.length - 1, Math.floor(byBw.length * 0.35))];
              return { targetIdx: pick.idx, capIdx: pick.idx, requestedHeight: 720, matchedNative: false, notice: '' };
            }
            if (targetH >= 480) {
              const pick = byBw[Math.min(byBw.length - 1, Math.floor(byBw.length * 0.65))];
              return { targetIdx: pick.idx, capIdx: pick.idx, requestedHeight: 480, matchedNative: false, notice: '' };
            }
            const low = byBw[byBw.length - 1];
            return { targetIdx: low.idx, capIdx: low.idx, requestedHeight: 360, matchedNative: false, notice: '' };
          }

          if (targetH === 1080) {
            const native1080 = under1080.filter((e) => e.h >= 980);
            if (native1080.length > 0) {
              return { targetIdx: native1080[0].idx, capIdx: native1080[0].idx, requestedHeight: 1080, matchedNative: true, notice: '' };
            }
            if (under1080.length > 0) {
              return { targetIdx: under1080[0].idx, capIdx: under1080[0].idx, requestedHeight: 1080, matchedNative: false, notice: '' };
            }
            if (over1080.length > 0) {
              return { targetIdx: over1080[0].idx, capIdx: over1080[0].idx, requestedHeight: 1080, matchedNative: false, notice: '' };
            }
          }

          const atOrBelow = entries.filter((e) => e.h > 0 && e.h <= targetH + 16).sort((a, b) => b.h - a.h || b.bw - a.bw);
          if (atOrBelow.length > 0) {
            const pick = atOrBelow[0];
            const isExactNative = pick.h >= targetH - 40;
            return { targetIdx: pick.idx, capIdx: pick.idx, requestedHeight: targetH, matchedNative: isExactNative, notice: '' };
          }
          const above = entries.filter((e) => e.h > targetH).sort((a, b) => a.h - b.h || a.bw - b.bw);
          if (above.length > 0) {
            return { targetIdx: above[0].idx, capIdx: above[0].idx, requestedHeight: targetH, matchedNative: false, notice: '' };
          }
          return { targetIdx: -1, capIdx: -1, requestedHeight: targetH, matchedNative: false, notice: '' };
        };

        const buildOutputPlan = (video, activeHls, state, throttleLevel, capabilities) => {
          const sourceInfo = inspectSource(activeHls, video);
          const natW = sourceInfo.currentWidth;
          const natH = sourceInfo.currentHeight;
          const srcTier = sourceInfo.currentTier || (natH ? normalizeHeightToTier(natH) : 0);

          if (!natW || !natH) {
            return {
              active: false,
              mode: 'waiting-metadata',
              methodLabel: 'aguardando',
              sourceWidth: 0,
              sourceHeight: 0,
              sourceTierHeight: 0,
              outputWidth: 0,
              outputHeight: 0,
              outputTierHeight: 0,
              isNativeOutput: true,
              isUpscaledOutput: false,
              isDownscaledOutput: false,
              requestedFulfilled: true,
              reasonCode: 'waiting',
              noticeText: 'Aguardando resolução da fonte',
              downscale: 0,
              upscaleRatio: 1,
              interpolation: 'passthrough',
              sourceInfo,
            };
          }

          if (capabilities && capabilities.corsBlocked) {
            const cappedFallback = natH > MAX_OUTPUT_H ? clampTo1080pBox(natW, natH, MAX_OUTPUT_W, MAX_OUTPUT_H) : { outW: natW, outH: natH };
            return {
              active: false,
              mode: 'fallback-source',
              methodLabel: 'bloqueada (CORS)',
              sourceWidth: natW,
              sourceHeight: natH,
              sourceTierHeight: srcTier,
              outputWidth: cappedFallback.outW,
              outputHeight: cappedFallback.outH,
              outputTierHeight: normalizeHeightToTier(cappedFallback.outH),
              isNativeOutput: true,
              isUpscaledOutput: false,
              isDownscaledOutput: false,
              requestedFulfilled: state.resolution === 'auto' || state.resolution === 'original' || srcTier === parseInt(state.resolution, 10),
              reasonCode: 'cors_blocked',
              noticeText: 'Fonte externa sem permissão CORS para leitura de quadros WebGL; mantendo vídeo original (' + srcTier + 'p Nativa)',
              downscale: 0,
              upscaleRatio: 1,
              interpolation: 'passthrough',
              sourceInfo,
            };
          }

          if (document.pictureInPictureElement === video) {
            return {
              active: false,
              mode: 'passthrough-pip',
              methodLabel: 'nativa (PiP)',
              sourceWidth: natW,
              sourceHeight: natH,
              sourceTierHeight: srcTier,
              outputWidth: natW,
              outputHeight: natH,
              outputTierHeight: srcTier,
              isNativeOutput: true,
              isUpscaledOutput: false,
              isDownscaledOutput: false,
              requestedFulfilled: true,
              reasonCode: 'pip',
              noticeText: 'Picture-in-Picture (' + srcTier + 'p Nativa)',
              downscale: 0,
              upscaleRatio: 1,
              interpolation: 'passthrough',
              sourceInfo,
            };
          }

          if (state.compareMode === 'original') {
            return {
              active: false,
              mode: 'ab-original',
              methodLabel: 'original (A/B)',
              sourceWidth: natW,
              sourceHeight: natH,
              sourceTierHeight: srcTier,
              outputWidth: natW,
              outputHeight: natH,
              outputTierHeight: srcTier,
              isNativeOutput: true,
              isUpscaledOutput: false,
              isDownscaledOutput: false,
              requestedFulfilled: true,
              reasonCode: 'ab_original',
              noticeText: 'Comparação A/B: vídeo original sem filtros (' + natW + '×' + natH + ')',
              downscale: 0,
              upscaleRatio: 1,
              interpolation: 'passthrough',
              sourceInfo,
            };
          }

          let targetW = natW;
          let targetH = natH;
          let isUpscaleDesired = false;
          let isDownscaleDesired = false;
          let requestedFulfilled = true;
          let reasonCode = 'ok';
          let noticeText = '';

          if (state.resolution === 'original') {
            if (natH > MAX_OUTPUT_H || natW > MAX_OUTPUT_W) {
              const capped = clampTo1080pBox(natW, natH, MAX_OUTPUT_W, MAX_OUTPUT_H);
              targetW = capped.outW;
              targetH = capped.outH;
              isDownscaleDesired = true;
              noticeText = '1080p (Teto máximo sobre fonte ' + natH + 'p)';
            } else {
              targetW = natW;
              targetH = natH;
              noticeText = srcTier + 'p (Original Nativa)';
            }
          } else if (state.resolution === 'auto') {
            if (natH > MAX_OUTPUT_H || natW > MAX_OUTPUT_W) {
              const capped = clampTo1080pBox(natW, natH, MAX_OUTPUT_W, MAX_OUTPUT_H);
              targetW = capped.outW;
              targetH = capped.outH;
              isDownscaleDesired = true;
              noticeText = 'Automática · 1080p (Ajustada da fonte ' + natH + 'p)';
            } else if (state.upscalingEnabled && natH < 980) {
              const upBox = clampTo1080pBox(natW, natH, MAX_OUTPUT_W, MAX_OUTPUT_H);
              targetW = upBox.outW;
              targetH = upBox.outH;
              isUpscaleDesired = targetH > natH + 4;
            }
          } else {
            const desiredH = Math.min(MAX_OUTPUT_H, parseInt(state.resolution, 10) || 1080);
            const desiredW = Math.min(MAX_OUTPUT_W, Math.round((desiredH * 16) / 9));

            if (natH > desiredH + 24) {
              const downBox = clampTo1080pBox(natW, natH, desiredW, desiredH);
              targetW = downBox.outW;
              targetH = downBox.outH;
              isDownscaleDesired = targetH < natH - 4;
            } else if (natH >= desiredH - 40 && natH <= desiredH + 24) {
              targetW = natW;
              targetH = natH;
            } else {
              if (state.upscalingEnabled) {
                const upBox = clampTo1080pBox(natW, natH, desiredW, desiredH);
                targetW = upBox.outW;
                targetH = upBox.outH;
                isUpscaleDesired = targetH > natH + 4;
                reasonCode = 'upscaled';
              } else {
                targetW = natW;
                targetH = natH;
                requestedFulfilled = false;
                reasonCode = 'upscale_disabled_fallback';
                noticeText = 'Fonte limitada a ' + srcTier + 'p Nativa (ative o Upscaling para ampliar até ' + desiredH + 'p)';
              }
            }
          }

          const outTierH = normalizeHeightToTier(targetH);
          const isNativeOutput = !isUpscaleDesired && !isDownscaleDesired && targetW === natW && targetH === natH;
          const isUpscaledOutput = isUpscaleDesired && targetH > natH;
          const isDownscaledOutput = isDownscaleDesired && targetH < natH;
          const hasFilterWork = Boolean(
            state.enhancementEnabled &&
            (state.sharpeningLevel > 0 || state.contrastLevel > 0 || state.denoiseEnabled)
          );

          const needCanvas = isUpscaledOutput || isDownscaledOutput || hasFilterWork || state.compareMode === 'split';

          let methodLabel = 'nativa';
          if (isUpscaledOutput) {
            methodLabel = hasFilterWork ? 'upscaling + filtros GPU' : 'upscaling bicúbico GPU';
          } else if (isDownscaledOutput) {
            methodLabel = hasFilterWork ? 'redimensionado + filtros GPU' : 'redimensionado GPU';
          } else if (hasFilterWork) {
            methodLabel = 'nativa + filtros GPU';
          }

          if (!noticeText) {
            if (isUpscaledOutput) {
              noticeText = outTierH + 'p (Upscaling de ' + srcTier + 'p)';
            } else if (isDownscaledOutput) {
              noticeText = outTierH + 'p (Redimensionado de ' + srcTier + 'p)';
            } else if (hasFilterWork) {
              noticeText = srcTier + 'p (Nativa + Aprimoramento)';
            } else {
              noticeText = srcTier + 'p (Nativa)';
            }
          }

          let mode = 'passthrough';
          let interpolation = 'passthrough';
          if (needCanvas) {
            if (isDownscaledOutput) {
              mode = 'downscaled';
              interpolation = 'area-downscale';
            } else if (isUpscaledOutput) {
              mode = hasFilterWork ? 'upscaled-enhanced' : 'upscaled-clean';
              interpolation = 'catmull-rom-bicubic';
            } else {
              mode = hasFilterWork ? 'native-enhanced' : 'split-preview';
              interpolation = 'catmull-rom-bicubic';
            }
          }

          return {
            active: needCanvas,
            mode,
            methodLabel,
            sourceWidth: natW,
            sourceHeight: natH,
            sourceTierHeight: srcTier,
            outputWidth: targetW,
            outputHeight: targetH,
            outputTierHeight: outTierH,
            isNativeOutput,
            isUpscaledOutput,
            isDownscaledOutput,
            requestedFulfilled,
            reasonCode,
            noticeText,
            downscale: isDownscaledOutput ? 1 : 0,
            upscaleRatio: natH > 0 ? Number((targetH / natH).toFixed(2)) : 1,
            interpolation,
            sourceInfo,
          };
        };

        return {
          MAX_OUTPUT_W,
          MAX_OUTPUT_H,
          STANDARD_TIERS,
          normalizeHeightToTier,
          inspectSource,
          assessEnvironment,
          pickHlsLevel,
          buildOutputPlan,
        };
      })();
  `;
}
