export function buildVideoQualityManagerScript(): string {
  return `
      const VideoQualityManager = (function() {
        const RESOLUTION_OPTIONS = [
          { id: 'auto', label: 'Automática', recommended: true },
          { id: 'original', label: 'Original' },
          { id: '1080p', label: '1080p', hdBadge: true },
          { id: '720p', label: '720p', hdBadge: true },
          { id: '480p', label: '480p' },
          { id: '360p', label: '360p' },
        ];

        const createManager = (deps) => {
          const video = deps.video;
          const renderCanvas = deps.renderCanvas;
          const onVisualActivate = deps.onVisualActivate || (() => {});
          const onVisualDeactivate = deps.onVisualDeactivate || (() => {});
          const onStateChanged = deps.onStateChanged || (() => {});
          const onNotifyUser = deps.onNotifyUser || (() => {});
          const onNotifyParentQuality = deps.onNotifyParentQuality || (() => {});

          const engine = VideoEnhancementEngine.createEngine(renderCanvas, video);
          let activeHls = null;
          let currentPlan = null;
          let lastAppliedHlsPref = '';

          const getState = () => VideoQualitySettings.get();

          const publishDebugState = (state, plan, caps) => {
            try {
              const info = (plan && plan.sourceInfo) || VideoUpscaler.inspectSource(activeHls, video);
              window.__loveFlixVideoQualityDebug = {
                channelId: VideoQualitySettings.channelId,
                state: Object.assign({}, state),
                plan: plan ? {
                  active: plan.active,
                  mode: plan.mode,
                  methodLabel: plan.methodLabel,
                  sourceWidth: plan.sourceWidth,
                  sourceHeight: plan.sourceHeight,
                  sourceTierHeight: plan.sourceTierHeight,
                  outputWidth: plan.outputWidth,
                  outputHeight: plan.outputHeight,
                  outputTierHeight: plan.outputTierHeight,
                  isUpscaledOutput: plan.isUpscaledOutput,
                  isDownscaledOutput: plan.isDownscaledOutput,
                  reasonCode: plan.reasonCode,
                  availableNativeTiers: info.availableNativeTiers,
                } : null,
                capabilities: caps,
                perf: VideoPerformanceMonitor.getStats(),
                loopActive: engine.isLoopActive(),
                canvasActive: Boolean(renderCanvas && renderCanvas.classList.contains('active')),
                canvasWidth: renderCanvas ? renderCanvas.width : 0,
                canvasHeight: renderCanvas ? renderCanvas.height : 0,
              };
            } catch {}
          };

          const syncHlsSelection = (forceHlsSync) => {
            if (!activeHls || !Array.isArray(activeHls.levels) || activeHls.levels.length === 0) return null;
            const state = getState();
            if (!forceHlsSync && lastAppliedHlsPref === state.resolution) return null;
            lastAppliedHlsPref = state.resolution;
            const picked = VideoUpscaler.pickHlsLevel(activeHls.levels, state.resolution, state);
            activeHls.autoLevelCapping = picked.capIdx;
            if (activeHls.currentLevel !== picked.targetIdx) {
              activeHls.currentLevel = picked.targetIdx;
            }
            return picked;
          };

          const drawSingleFrame = () => {
            if (!currentPlan || !currentPlan.active) return false;
            const state = getState();
            const throttle = VideoPerformanceMonitor.getThrottleLevel();
            const result = engine.renderFrame(currentPlan, state, throttle, () => {
              reconfigure(false);
            });
            if (result && result.ok) {
              const prevThrottle = throttle;
              const nextThrottle = VideoPerformanceMonitor.recordFrame(result.drawMs, state.performanceMode);
              publishDebugState(state, currentPlan, engine.getCapabilities());
              if (nextThrottle !== prevThrottle) {
                reconfigure(false);
              }
              return true;
            }
            return false;
          };

          const reconfigure = (forceHlsSync) => {
            const state = getState();
            if (forceHlsSync) {
              syncHlsSelection(true);
            }
            const caps = engine.getCapabilities();
            const throttle = VideoPerformanceMonitor.getThrottleLevel();
            currentPlan = VideoUpscaler.buildOutputPlan(video, activeHls, state, throttle, caps);

            if (!currentPlan.active) {
              engine.deactivate();
              onVisualDeactivate(currentPlan);
              const latestCaps = engine.getCapabilities();
              publishDebugState(state, currentPlan, latestCaps);
              onStateChanged(state, currentPlan, latestCaps);
              return currentPlan;
            }

            if (renderCanvas.width !== currentPlan.outputWidth || renderCanvas.height !== currentPlan.outputHeight) {
              renderCanvas.width = currentPlan.outputWidth;
              renderCanvas.height = currentPlan.outputHeight;
            }

            const drawn = drawSingleFrame();
            if (drawn) {
              renderCanvas.classList.add('active');
              onVisualActivate(currentPlan);
            } else if (engine.isCorsBlocked()) {
              engine.deactivate();
              currentPlan = VideoUpscaler.buildOutputPlan(video, activeHls, state, throttle, engine.getCapabilities());
              onVisualDeactivate(currentPlan);
            }

            if (!video.paused && !video.ended && !document.hidden && currentPlan.active && !engine.isCorsBlocked()) {
              engine.startLoop(() => {
                if (!currentPlan || !currentPlan.active) {
                  engine.stopLoop();
                  return;
                }
                const ok = drawSingleFrame();
                if (ok && !renderCanvas.classList.contains('active')) {
                  renderCanvas.classList.add('active');
                  onVisualActivate(currentPlan);
                }
              });
            } else {
              engine.stopLoop();
            }

            const finalCaps = engine.getCapabilities();
            publishDebugState(state, currentPlan, finalCaps);
            onStateChanged(state, currentPlan, finalCaps);
            return currentPlan;
          };

          const setHlsInstance = (hls) => {
            activeHls = hls || null;
            lastAppliedHlsPref = '';
            reconfigure(true);
          };

          const updateSettings = (patch, shouldNotifyHud, notifyParent) => {
            if ('performanceMode' in patch || 'enhancementEnabled' in patch || 'upscalingEnabled' in patch || 'compareMode' in patch) {
              VideoPerformanceMonitor.setManualReset();
            }
            const prev = getState();
            const persist = !('compareMode' in patch && Object.keys(patch).length === 1);
            const next = VideoQualitySettings.update(patch, persist);
            const hlsChanged = prev.resolution !== next.resolution;
            const plan = reconfigure(hlsChanged);

            if (notifyParent && hlsChanged) {
              onNotifyParentQuality(next.resolution);
            }

            if (shouldNotifyHud) {
              if ('compareMode' in patch) {
                const cmpMsg = next.compareMode === 'original'
                  ? 'Comparação A/B: Original'
                  : next.compareMode === 'split'
                    ? 'Comparação A/B: Dividida'
                    : 'Comparação A/B: Aprimorada';
                onNotifyUser(cmpMsg);
              } else if (hlsChanged && plan) {
                onNotifyUser(plan.noticeText || ('Qualidade: ' + next.resolution));
              } else if ('enhancementEnabled' in patch) {
                onNotifyUser(next.enhancementEnabled ? 'Aprimoramento ativado' : 'Aprimoramento desativado');
              } else if ('upscalingEnabled' in patch) {
                onNotifyUser(next.upscalingEnabled ? 'Upscaling até 1080p ativado' : 'Upscaling desativado');
              } else if ('denoiseEnabled' in patch) {
                onNotifyUser(next.denoiseEnabled ? 'Redução de ruído ativada' : 'Redução de ruído desativada');
              } else if ('performanceMode' in patch) {
                onNotifyUser(next.performanceMode === 'balanced' ? 'Modo: Equilibrado' : 'Modo: Qualidade');
              }
            }
            return plan;
          };

          const cycleCompareMode = (shouldNotifyHud) => {
            const cur = getState().compareMode || 'enhanced';
            const next = cur === 'enhanced' ? 'original' : cur === 'original' ? 'split' : 'enhanced';
            return updateSettings({ compareMode: next }, shouldNotifyHud !== false, false);
          };

          const applyExternalResolution = (rawPref, persistSetting) => {
            const norm = VideoQualitySettings.normalizeResolution(rawPref);
            VideoQualitySettings.update({ resolution: norm }, Boolean(persistSetting));
            return reconfigure(true);
          };

          const getSummaryLabel = () => {
            const state = getState();
            const plan = currentPlan || VideoUpscaler.buildOutputPlan(video, activeHls, state, VideoPerformanceMonitor.getThrottleLevel(), engine.getCapabilities());
            const tierOut = plan.outputTierHeight || plan.sourceTierHeight || 0;
            if (state.compareMode === 'original') {
              return tierOut ? ('Original A/B (' + tierOut + 'p)') : 'Original A/B';
            }
            if (state.resolution === 'auto') {
              if (!tierOut) return 'Automática';
              return 'Automática (' + tierOut + 'p' + (plan.isUpscaledOutput ? ' Upscale' : '') + ')';
            }
            if (state.resolution === 'original') {
              return tierOut ? ('Original (' + tierOut + 'p)') : 'Original';
            }
            if (plan.isUpscaledOutput) {
              return tierOut + 'p (Upscaling)';
            }
            if (plan.sourceTierHeight && plan.sourceTierHeight < parseInt(state.resolution, 10) && !state.upscalingEnabled) {
              return plan.sourceTierHeight + 'p (Nativa)';
            }
            return state.resolution;
          };

          const getOptionDescriptor = (optId) => {
            const state = getState();
            const info = (currentPlan && currentPlan.sourceInfo) || VideoUpscaler.inspectSource(activeHls, video);
            if (optId === 'auto') {
              return { tag: 'Recomendado', tagKind: 'rec', note: '' };
            }
            if (optId === 'original') {
              const natLabel = info.maxNativeTier ? (info.maxNativeTier + 'p Nativa') : 'Fonte real';
              return { tag: natLabel, tagKind: 'hd', note: '' };
            }
            const h = parseInt(optId, 10);
            const hasNative = info.availableNativeTiers.indexOf(h) >= 0;
            if (hasNative) {
              return { tag: 'Nativa', tagKind: 'native', note: '' };
            }
            if (info.maxNativeTier > 0 && info.maxNativeTier < h) {
              if (state.upscalingEnabled) {
                return { tag: 'Upscaling', tagKind: 'upscale', note: '' };
              }
              return { tag: 'Indisp.', tagKind: 'muted', note: '' };
            }
            if (info.hasMultiLevelHls && !info.hasHeightMetadata) {
              return { tag: 'Adaptativa', tagKind: 'hd', note: '' };
            }
            return { tag: '', tagKind: '', note: '' };
          };

          const getDiagnosticReport = () => {
            const state = getState();
            const plan = currentPlan || VideoUpscaler.buildOutputPlan(video, activeHls, state, VideoPerformanceMonitor.getThrottleLevel(), engine.getCapabilities());
            const caps = engine.getCapabilities();
            const info = plan.sourceInfo || VideoUpscaler.inspectSource(activeHls, video);
            const nativeList = info.availableNativeTiers && info.availableNativeTiers.length
              ? info.availableNativeTiers.map((t) => t + 'p').join(', ')
              : (plan.sourceTierHeight ? (plan.sourceTierHeight + 'p') : 'Detectando...');
            return {
              sourceText: plan.sourceWidth > 0 ? (plan.sourceWidth + '×' + plan.sourceHeight + ' (' + plan.sourceTierHeight + 'p)') : 'Aguardando vídeo',
              outputText: plan.outputWidth > 0 ? (plan.outputWidth + '×' + plan.outputHeight + ' (' + plan.outputTierHeight + 'p)') : '-',
              nativeText: nativeList,
              methodText: plan.methodLabel || 'nativa',
              backendText: caps.corsBlocked ? 'Bloqueado (CORS)' : (caps.backend === 'webgl2' ? 'WebGL2 GPU' : caps.backend === 'canvas2d' ? 'Canvas 2D' : 'Inativo'),
              framesProcessed: caps.framesProcessed || 0,
              lastDrawMs: caps.lastDrawMs || 0,
              corsBlocked: Boolean(caps.corsBlocked),
            };
          };

          return {
            RESOLUTION_OPTIONS,
            getState,
            getPlan: () => currentPlan || VideoUpscaler.buildOutputPlan(video, activeHls, getState(), VideoPerformanceMonitor.getThrottleLevel(), engine.getCapabilities()),
            getCapabilities: () => engine.getCapabilities(),
            getPerfStats: () => VideoPerformanceMonitor.getStats(),
            getDiagnosticReport,
            getSummaryLabel,
            getOptionDescriptor,
            setHlsInstance,
            reconfigure,
            drawSingleFrame,
            stopLoop: () => engine.stopLoop(),
            updateSettings,
            cycleCompareMode,
            applyExternalResolution,
            dispose: () => engine.dispose(),
          };
        };

        return { createManager, RESOLUTION_OPTIONS };
      })();
  `;
}
