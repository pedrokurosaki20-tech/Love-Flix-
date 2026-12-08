export function buildVideoPerformanceMonitorScript(): string {
  return `
      const VideoPerformanceMonitor = (function() {
        const WINDOW_SIZE = 30;
        let frameTimesMs = [];
        let drawDurationsMs = [];
        let lastFrameTs = 0;
        let throttleLevel = 0; // 0 = nominal full quality, 1 = lighter clarity radius, 2 = fast sharpening (never silently disables enhancement)
        let lastAdjustTs = 0;
        let avgFps = 0;
        let avgDrawMs = 0;
        let totalFramesRecorded = 0;

        const avgOf = (arr) => {
          if (!arr.length) return 0;
          let sum = 0;
          for (let i = 0; i < arr.length; i++) sum += arr[i];
          return sum / arr.length;
        };

        return {
          reset() {
            frameTimesMs = [];
            drawDurationsMs = [];
            lastFrameTs = 0;
          },
          recordFrame(drawMs, perfMode) {
            const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
            totalFramesRecorded += 1;
            if (lastFrameTs > 0) {
              const delta = now - lastFrameTs;
              if (delta > 4 && delta < 350) {
                frameTimesMs.push(delta);
                if (frameTimesMs.length > WINDOW_SIZE) frameTimesMs.shift();
              }
            }
            lastFrameTs = now;

            if (Number.isFinite(drawMs) && drawMs >= 0 && drawMs < 250) {
              drawDurationsMs.push(drawMs);
              if (drawDurationsMs.length > WINDOW_SIZE) drawDurationsMs.shift();
            }

            if (frameTimesMs.length >= 10) {
              const meanDelta = avgOf(frameTimesMs);
              avgFps = meanDelta > 0 ? Math.min(120, Math.round(1000 / meanDelta)) : 0;
            }
            if (drawDurationsMs.length >= 6) {
              avgDrawMs = avgOf(drawDurationsMs);
            }

            // Warmup grace so shader compile / initial seek does not trigger throttling
            if (totalFramesRecorded < 28 || frameTimesMs.length < 18 || now - lastAdjustTs < 2600) {
              return throttleLevel;
            }

            const isBalanced = perfMode === 'balanced';
            const drawBudgetMs = isBalanced ? 18.0 : 28.0;
            const fpsFloor = isBalanced ? 16 : 14;

            const overloaded =
              (avgDrawMs > drawBudgetMs) ||
              (avgFps > 0 && avgFps < fpsFloor);

            const hasHeadroom =
              avgDrawMs < drawBudgetMs * 0.65 &&
              (avgFps === 0 || avgFps >= fpsFloor + 5);

            // Cap at level 2 so enhancement/upscaling NEVER silently shuts off behind the user's back
            if (overloaded && throttleLevel < 2) {
              throttleLevel += 1;
              lastAdjustTs = now;
            } else if (hasHeadroom && throttleLevel > 0 && now - lastAdjustTs > 4500) {
              throttleLevel -= 1;
              lastAdjustTs = now;
            }
            return throttleLevel;
          },
          getThrottleLevel() {
            return throttleLevel;
          },
          setManualReset() {
            throttleLevel = 0;
            lastAdjustTs = 0;
            totalFramesRecorded = 0;
            this.reset();
          },
          getStats() {
            return {
              avgFps,
              avgDrawMs: Number(avgDrawMs.toFixed(1)),
              throttleLevel,
              totalFramesRecorded,
            };
          },
        };
      })();
  `;
}
