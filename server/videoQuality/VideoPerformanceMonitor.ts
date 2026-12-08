export function buildVideoPerformanceMonitorScript(): string {
  return `
      const VideoPerformanceMonitor = (function() {
        const WINDOW_SIZE = 24;
        let frameTimesMs = [];
        let drawDurationsMs = [];
        let lastFrameTs = 0;
        let throttleLevel = 0; // 0 = nominal, 1 = light reduction, 2 = strong reduction, 3 = resolution-only bypass
        let lastAdjustTs = 0;
        let avgFps = 0;
        let avgDrawMs = 0;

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
            if (lastFrameTs > 0) {
              const delta = now - lastFrameTs;
              if (delta > 4 && delta < 300) {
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

            if (frameTimesMs.length < 12 || now - lastAdjustTs < 1800) {
              return throttleLevel;
            }

            const isBalanced = perfMode === 'balanced';
            const drawBudgetMs = isBalanced ? 9.5 : 15.5;
            const fpsFloor = isBalanced ? 23 : 19;

            const overloaded =
              (avgDrawMs > drawBudgetMs * 1.15) ||
              (avgFps > 0 && avgFps < fpsFloor);

            const hasHeadroom =
              avgDrawMs < drawBudgetMs * 0.62 &&
              (avgFps === 0 || avgFps >= fpsFloor + 4);

            if (overloaded && throttleLevel < 3) {
              throttleLevel += 1;
              lastAdjustTs = now;
            } else if (hasHeadroom && throttleLevel > 0 && now - lastAdjustTs > 5000) {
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
            this.reset();
          },
          getStats() {
            return {
              avgFps,
              avgDrawMs: Number(avgDrawMs.toFixed(1)),
              throttleLevel,
            };
          },
        };
      })();
  `;
}
