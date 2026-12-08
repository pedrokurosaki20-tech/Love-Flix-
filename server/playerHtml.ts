import type { SubtitleTrackItem } from './hlsEngine.js';

export interface PlayerMediaMeta {
  title?: string;
  subtitle?: string;
  poster?: string;
  duration?: string;
  genres?: string;
  overview?: string;
}

export function renderStatusHtml(title: string, message: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: #080808;
      color: #ffffff;
      font-family: 'Nunito Sans', system-ui, -apple-system, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      text-align: center;
    }
    .box {
      max-width: 440px;
      background: #121212;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      padding: 28px 24px;
    }
    .dot {
      width: 40px;
      height: 4px;
      border-radius: 999px;
      background: #E50914;
      margin: 0 auto 16px;
    }
    h1 { font-size: 18px; font-weight: 800; margin-bottom: 8px; }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 20px;
    }
    .btn {
      width: 100%;
      padding: 12px 18px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 700;
      border: none;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: inherit;
    }
    .btn-red {
      background: #E50914;
      color: #ffffff;
    }
    .btn-red:hover {
      background: #FF253A;
    }
    .btn-dark {
      background: #1b1b1b;
      color: #A1A1A1;
      border: 1px solid rgba(255, 255, 255, 0.12);
    }
    .btn-dark:hover {
      color: #ffffff;
      background: #252525;
    }
  </style>
</head>
<body>
  <div class="box">
    <div class="dot"></div>
    <h1>${title}</h1>
    <p>${message}</p>
    <div class="actions">
      <button type="button" class="btn btn-red" onclick="tryFallbackChannel()">Tentar outro canal</button>
      <button type="button" class="btn btn-dark" onclick="closePlayer()">Voltar ao catálogo</button>
    </div>
  </div>
  <script>
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'LOVEFLIX_PLAYER_READY', duration: 0 }, '*');
      }
    } catch (e) {}
    function tryFallbackChannel() {
      try {
        window.parent.postMessage({ type: 'LOVEFLIX_CHANNEL_FALLBACK' }, '*');
      } catch (e) {}
    }
    function closePlayer() {
      try {
        window.parent.postMessage({ type: 'LOVEFLIX_CLOSE_PLAYER' }, '*');
      } catch (e) {}
    }
  </script>
</body>
</html>`;
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

export function renderDirectVideoHtml(
  streamUrl: string,
  captionTracks: SubtitleTrackItem[] = [],
  posterUrl?: string | null,
  meta?: PlayerMediaMeta | null
): string {
  const safeStream = safeJsonForInlineScript(streamUrl);
  const safeTracks = safeJsonForInlineScript(captionTracks);
  const safePoster = posterUrl ? safeJsonForInlineScript(posterUrl) : 'null';
  const safeMeta = safeJsonForInlineScript(meta || {});

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <meta name="referrer" content="no-referrer" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100%;
      height: 100%;
      background: #000000;
      color: #ffffff;
      font-family: 'Nunito Sans', system-ui, -apple-system, sans-serif;
      overflow: hidden;
      user-select: none;
    }
    .stage {
      position: relative;
      width: 100%;
      height: 100%;
      background: #000000;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      touch-action: none;
    }
    video {
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center;
      background: #000000;
      outline: none;
      transform-origin: center center;
      transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease;
      pointer-events: none;
    }
    video.mode-fill {
      object-fit: cover;
    }
    video.hide-native-cues::cue {
      color: transparent !important;
      background: transparent !important;
      text-shadow: none !important;
    }
    video::-webkit-media-controls,
    video::-webkit-media-controls-enclosure {
      display: none !important;
    }
    video::cue {
      background: rgba(0, 0, 0, 0.72);
      color: #ffffff;
      font-family: 'Nunito Sans', system-ui, -apple-system, sans-serif;
      font-weight: 700;
      text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
    }
    .render-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center;
      background: transparent;
      pointer-events: none;
      transform-origin: center center;
      transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease;
      z-index: 2;
      display: none;
    }
    .render-canvas.active {
      display: block;
    }
    .render-canvas.mode-fill {
      object-fit: cover;
    }
    .subtitle-layer {
      position: absolute;
      left: 5%;
      right: 5%;
      bottom: max(22px, calc(env(safe-area-inset-bottom) + 18px));
      z-index: 6;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      pointer-events: none;
      text-align: center;
      transition: bottom 0.2s ease;
    }
    .stage.controls-shown .subtitle-layer {
      bottom: max(76px, calc(env(safe-area-inset-bottom) + 70px));
    }
    .subtitle-cue-pill {
      display: inline-block;
      max-width: min(92%, 780px);
      padding: 4px 10px;
      border-radius: 5px;
      background: rgba(0, 0, 0, 0.76);
      color: #ffffff;
      font-family: 'Nunito Sans', system-ui, -apple-system, sans-serif;
      font-size: clamp(13px, 2.3vw, 20px);
      font-weight: 700;
      line-height: 1.32;
      text-shadow: 0 2px 6px rgba(0, 0, 0, 0.96);
      white-space: pre-line;
    }

    .spinner-wrap {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      background: rgba(6, 6, 6, 0.48);
      pointer-events: none;
      z-index: 10;
      transition: opacity 0.2s ease;
    }
    .spinner-wrap.hidden {
      opacity: 0;
    }
    .ring {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 3px solid rgba(255, 255, 255, 0.16);
      border-top-color: #E50914;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .tap-play {
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.56);
      z-index: 35;
      cursor: pointer;
    }
    .tap-play.visible {
      display: flex;
    }
    .tap-btn {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 14px 28px;
      border-radius: 999px;
      border: none;
      background: #E50914;
      color: #ffffff;
      font-size: 15px;
      font-weight: 800;
      box-shadow: 0 10px 30px rgba(229, 9, 20, 0.45);
      cursor: pointer;
    }

    .seek-flash {
      position: absolute;
      top: 50%;
      transform: translateY(-50%) scale(0.92);
      padding: 10px 18px;
      border-radius: 999px;
      background: rgba(14, 10, 12, 0.82);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #ffffff;
      font-size: 13px;
      font-weight: 800;
      pointer-events: none;
      opacity: 0;
      z-index: 28;
      backdrop-filter: blur(10px);
      transition: opacity 0.18s ease, transform 0.18s ease;
    }
    .seek-flash.left { left: 10%; }
    .seek-flash.right { right: 10%; }
    .seek-flash.center { left: 50%; transform: translate(-50%, -50%) scale(0.92); }
    .seek-flash.show { opacity: 1; transform: translateY(-50%) scale(1); }
    .seek-flash.center.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }

    /* Love Flix New Player Overlay Chrome */
    .controls-overlay {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.22s ease;
    }
    .controls-overlay.visible {
      opacity: 1;
      pointer-events: auto;
    }

    .top-bar {
      position: relative;
      width: 100%;
      padding: max(12px, env(safe-area-inset-top)) 16px 32px;
      background: linear-gradient(to bottom, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.48) 58%, transparent 100%);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      pointer-events: auto;
    }
    .top-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .icon-btn {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid transparent;
      background: transparent;
      color: rgba(255, 255, 255, 0.92);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.16s ease, border-color 0.16s ease, transform 0.12s ease, color 0.16s ease;
      flex-shrink: 0;
      position: relative;
    }
    .icon-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }
    .icon-btn:active {
      transform: scale(0.92);
    }
    .brand-wrap {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      flex-shrink: 0;
    }
    .brand-logo {
      width: 24px;
      height: 24px;
      flex-shrink: 0;
      filter: drop-shadow(0 2px 8px rgba(229, 9, 20, 0.45));
    }
    .brand-text {
      font-size: 16px;
      font-weight: 900;
      letter-spacing: -0.02em;
      color: #ffffff;
      white-space: nowrap;
      line-height: 1;
    }
    .brand-accent {
      color: #E50914;
    }
    .top-divider {
      width: 1px;
      height: 22px;
      background: rgba(255, 255, 255, 0.24);
      flex-shrink: 0;
    }
    .top-meta {
      display: flex;
      flex-direction: column;
      min-width: 0;
      gap: 1px;
    }
    .meta-title {
      font-size: 13px;
      font-weight: 800;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.2;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
    }
    .meta-sub {
      font-size: 11px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.72);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.2;
    }
    .meta-sub.empty {
      display: none;
    }
    .top-right {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .center-play-pill {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) scale(0.94);
      width: 64px;
      height: 64px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.25);
      background: rgba(229, 9, 20, 0.9);
      color: #ffffff;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.65), 0 0 24px rgba(229, 9, 20, 0.45);
      cursor: pointer;
      z-index: 21;
      transition: transform 0.14s ease, background 0.14s ease;
    }
    .center-play-pill.visible {
      display: flex;
      transform: translate(-50%, -50%) scale(1);
    }
    .center-play-pill:hover {
      background: #FF253A;
    }

    .bottom-bar {
      position: relative;
      width: 100%;
      padding: 34px 16px max(12px, env(safe-area-inset-bottom));
      background: linear-gradient(to top, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.56) 62%, transparent 100%);
      display: flex;
      flex-direction: column;
      gap: 6px;
      pointer-events: auto;
    }

    .scrubber-wrap {
      position: relative;
      width: 100%;
      height: 22px;
      display: flex;
      align-items: center;
      cursor: pointer;
      touch-action: none;
    }
    .scrubber-track {
      position: relative;
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.24);
      overflow: visible;
      transition: height 0.12s ease;
    }
    .scrubber-wrap:hover .scrubber-track,
    .scrubber-wrap.dragging .scrubber-track {
      height: 6px;
    }
    .scrubber-buffered {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 0%;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.36);
    }
    .scrubber-progress {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, #D00712 0%, #FF1F33 100%);
    }
    .scrubber-thumb {
      position: absolute;
      top: 50%;
      left: 0%;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #FF1A2D;
      border: 2px solid #ffffff;
      transform: translate(-50%, -50%) scale(0.9);
      box-shadow: 0 0 0 4px rgba(229, 9, 20, 0.35), 0 2px 8px rgba(0, 0, 0, 0.75);
      transition: transform 0.12s ease;
    }
    .scrubber-wrap:hover .scrubber-thumb,
    .scrubber-wrap.dragging .scrubber-thumb {
      transform: translate(-50%, -50%) scale(1.18);
    }

    .action-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .action-group {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }
    .time-readout {
      font-size: 12px;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.92);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-left: 6px;
      letter-spacing: 0.01em;
    }
    .vol-range {
      width: 68px;
      height: 4px;
      accent-color: #E50914;
      cursor: pointer;
      display: none;
      margin: 0 4px;
    }

    .settings-trigger-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .settings-btn {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid transparent;
      background: transparent;
      color: rgba(255, 255, 255, 0.92);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.16s ease, box-shadow 0.16s ease, transform 0.18s ease;
    }
    .settings-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .settings-btn.active {
      background: radial-gradient(circle at 35% 30%, #FF2A3D, #D00712);
      border-color: rgba(255, 255, 255, 0.28);
      box-shadow: 0 0 18px rgba(229, 9, 20, 0.72), 0 0 0 4px rgba(229, 9, 20, 0.24);
      color: #ffffff;
    }
    .settings-btn.active svg {
      transform: rotate(30deg);
    }
    .settings-tooltip {
      position: absolute;
      bottom: calc(100% + 10px);
      left: 50%;
      transform: translateX(-50%) translateY(4px);
      padding: 6px 12px;
      border-radius: 8px;
      background: rgba(18, 12, 14, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      backdrop-filter: blur(12px);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
      transition: opacity 0.16s ease, transform 0.16s ease;
    }
    .settings-tooltip::after {
      content: '';
      position: absolute;
      top: 100%;
      left: 50%;
      transform: translateX(-50%);
      border-width: 5px;
      border-style: solid;
      border-color: rgba(18, 12, 14, 0.92) transparent transparent transparent;
    }
    .settings-trigger-wrap:hover .settings-tooltip,
    .settings-trigger-wrap.open .settings-tooltip {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    .icon-btn.active {
      color: #FF2E42;
      background: rgba(229, 9, 20, 0.18);
      border-color: rgba(229, 9, 20, 0.45);
    }

    /* Glassmorphic Configurações & Submenus Panel */
    .settings-panel {
      position: absolute;
      right: 14px;
      bottom: calc(max(12px, env(safe-area-inset-bottom)) + 64px);
      width: min(350px, calc(100vw - 24px));
      max-height: calc(100vh - 118px);
      max-height: calc(100dvh - 118px);
      overflow-y: auto;
      border-radius: 14px;
      background: linear-gradient(155deg, rgba(24, 12, 15, 0.92) 0%, rgba(11, 9, 11, 0.92) 100%);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(229, 9, 20, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.08);
      backdrop-filter: blur(22px);
      -webkit-backdrop-filter: blur(22px);
      z-index: 26;
      display: none;
      flex-direction: column;
      pointer-events: auto;
    }
    .settings-panel.open {
      display: flex;
      animation: panelIn 0.16s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .settings-panel::-webkit-scrollbar {
      width: 4px;
    }
    .settings-panel::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.2);
      border-radius: 999px;
    }
    @keyframes panelIn {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 13px 15px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .panel-title-wrap {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    .panel-back {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.8);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .panel-back:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
    }
    .panel-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #ffffff;
      flex-shrink: 0;
    }
    .panel-icon.accent {
      color: #FF253A;
    }
    .panel-title {
      font-size: 13.5px;
      font-weight: 800;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .panel-close {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.72);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .panel-close:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
    }

    .panel-body {
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .menu-row {
      width: 100%;
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: transparent;
      color: #ffffff;
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      text-align: left;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .menu-row:hover,
    .menu-row.highlight {
      background: linear-gradient(90deg, rgba(229, 9, 20, 0.28) 0%, rgba(120, 10, 18, 0.12) 100%);
      border-color: rgba(229, 9, 20, 0.48);
    }
    .menu-row-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .menu-row-icon {
      width: 22px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: rgba(255, 255, 255, 0.88);
      flex-shrink: 0;
    }
    .menu-row-label {
      font-size: 13px;
      font-weight: 700;
      color: #ffffff;
      white-space: nowrap;
    }
    .menu-row-right {
      display: flex;
      align-items: center;
      gap: 6px;
      color: rgba(255, 255, 255, 0.72);
      font-size: 12px;
      font-weight: 600;
      min-width: 0;
    }
    .menu-row-val {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 120px;
    }

    .radio-row {
      width: 100%;
      padding: 9px 12px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: transparent;
      color: rgba(255, 255, 255, 0.9);
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      text-align: left;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .radio-row:hover {
      background: rgba(255, 255, 255, 0.06);
    }
    .radio-row.selected {
      background: linear-gradient(90deg, rgba(229, 9, 20, 0.25) 0%, rgba(80, 8, 14, 0.14) 100%);
      border-color: rgba(229, 9, 20, 0.42);
      color: #ffffff;
    }
    .radio-row-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .radio-dot {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 1.8px solid rgba(255, 255, 255, 0.42);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .radio-row.selected .radio-dot {
      border-color: #FF253A;
      background: rgba(229, 9, 20, 0.22);
      box-shadow: 0 0 10px rgba(229, 9, 20, 0.55);
    }
    .radio-row.selected .radio-dot::after {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #ffffff;
    }
    .radio-label {
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pill-rec {
      padding: 2px 8px;
      border-radius: 5px;
      background: #9E0A14;
      border: 1px solid rgba(255, 65, 80, 0.45);
      color: #ffffff;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.02em;
      flex-shrink: 0;
    }
    .pill-hd {
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.35);
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
      font-size: 9.5px;
      font-weight: 800;
      line-height: 1.25;
      flex-shrink: 0;
    }
    .muted-note {
      padding: 8px 12px 6px;
      font-size: 11px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.52);
    }

    /* Info card */
    .info-card {
      padding: 12px;
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }
    .info-poster-wrap {
      width: 76px;
      aspect-ratio: 2 / 3;
      border-radius: 8px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .info-poster {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .info-poster-fallback {
      width: 28px;
      height: 28px;
      opacity: 0.75;
    }
    .info-content {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .info-title {
      font-size: 14px;
      font-weight: 900;
      color: #ffffff;
      line-height: 1.2;
    }
    .info-sub {
      font-size: 11px;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.72);
      line-height: 1.3;
    }
    .info-stats {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
      font-size: 11px;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.85);
    }
    .info-stat-dur {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .info-genres {
      color: rgba(255, 255, 255, 0.72);
      font-weight: 600;
    }
    .info-overview {
      margin-top: 4px;
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.42;
      color: rgba(255, 255, 255, 0.78);
      display: -webkit-box;
      -webkit-line-clamp: 4;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    @media (min-width: 640px) {
      .vol-range { display: inline-block; }
      .top-bar { padding: max(14px, env(safe-area-inset-top)) 22px 38px; }
      .bottom-bar { padding: 38px 22px max(14px, env(safe-area-inset-bottom)); }
      .brand-text { font-size: 17px; }
      .meta-title { font-size: 14px; }
      .meta-sub { font-size: 11.5px; }
      .settings-panel {
        right: 20px;
        bottom: calc(max(14px, env(safe-area-inset-bottom)) + 66px);
      }
    }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js"></script>
</head>
<body>
  <div id="stage" class="stage">
    <video id="v" autoplay playsinline webkit-playsinline preload="auto"></video>
    <canvas id="renderCanvas" class="render-canvas" aria-hidden="true"></canvas>
    <div id="subtitleLayer" class="subtitle-layer" aria-live="polite"></div>

    <div id="spinner" class="spinner-wrap">
      <div class="ring"></div>
    </div>

    <div id="seekFlashLeft" class="seek-flash left">-10s</div>
    <div id="seekFlashRight" class="seek-flash right">+10s</div>
    <div id="hudFlashCenter" class="seek-flash center">Tela completa</div>

    <div id="controlsOverlay" class="controls-overlay">
      <div id="topBar" class="top-bar">
        <div class="top-left">
          <button id="backBtn" type="button" class="icon-btn" aria-label="Voltar" title="Voltar"></button>
          <div class="brand-wrap">
            <svg class="brand-logo" viewBox="0 0 36 34" fill="none" aria-hidden="true">
              <path d="M18 32.2C18 32.2 2.4 22.1 2.4 10.9C2.4 5.7 6.5 1.8 11.4 1.8C14.3 1.8 16.8 3.2 18 5.4C19.2 3.2 21.7 1.8 24.6 1.8C29.5 1.8 33.6 5.7 33.6 10.9C33.6 22.1 18 32.2 18 32.2Z" fill="#E50914"/>
              <path d="M14.3 10.2C14.3 9.4 15.2 8.9 15.9 9.3L23.5 13.7C24.2 14.1 24.2 15.1 23.5 15.5L15.9 19.9C15.2 20.3 14.3 19.8 14.3 19V10.2Z" fill="#FFFFFF"/>
            </svg>
            <span class="brand-text">Love <span class="brand-accent">Flix</span></span>
          </div>
          <div class="top-divider"></div>
          <div class="top-meta">
            <span id="metaTitle" class="meta-title">Love Flix</span>
            <span id="metaSubtitle" class="meta-sub empty"></span>
          </div>
        </div>

        <div class="top-right">
          <button id="castBtn" type="button" class="icon-btn" aria-label="Transmitir" title="Transmitir"></button>
          <button id="pipBtn" type="button" class="icon-btn" aria-label="Picture-in-Picture" title="Picture-in-Picture"></button>
          <button id="topFsBtn" type="button" class="icon-btn" aria-label="Tela cheia" title="Tela cheia"></button>
        </div>
      </div>

      <button id="centerPlayBtn" type="button" class="center-play-pill" aria-label="Reproduzir"></button>

      <div id="settingsPanel" class="settings-panel" role="dialog" aria-label="Configurações do player">
        <div class="panel-header">
          <div class="panel-title-wrap">
            <button id="panelBackBtn" type="button" class="panel-back" aria-label="Voltar ao menu" style="display:none"></button>
            <span id="panelHeaderIcon" class="panel-icon"></span>
            <span id="panelHeaderTitle" class="panel-title">Configurações</span>
          </div>
          <button id="panelCloseBtn" type="button" class="panel-close" aria-label="Fechar"></button>
        </div>
        <div id="panelBody" class="panel-body"></div>
      </div>

      <div id="bottomBar" class="bottom-bar">
        <div id="scrubberWrap" class="scrubber-wrap" role="slider" aria-label="Linha do tempo">
          <div class="scrubber-track">
            <div id="scrubberBuffered" class="scrubber-buffered"></div>
            <div id="scrubberProgress" class="scrubber-progress"></div>
            <div id="scrubberThumb" class="scrubber-thumb"></div>
          </div>
        </div>

        <div class="action-row">
          <div class="action-group">
            <button id="playPauseBtn" type="button" class="icon-btn" aria-label="Reproduzir ou pausar"></button>
            <button id="muteBtn" type="button" class="icon-btn" aria-label="Silenciar ou ativar áudio"></button>
            <input id="volRange" type="range" class="vol-range" min="0" max="1" step="0.05" value="1" aria-label="Volume" />
            <span id="timeReadout" class="time-readout">0:00 / 0:00</span>
          </div>

          <div class="action-group">
            <button id="rew10Btn" type="button" class="icon-btn" aria-label="Voltar 10 segundos" title="Voltar 10s"></button>
            <button id="fwd10Btn" type="button" class="icon-btn" aria-label="Avançar 10 segundos" title="Avançar 10s"></button>
            <div id="settingsTriggerWrap" class="settings-trigger-wrap">
              <div class="settings-tooltip">Configurações</div>
              <button id="settingsBtn" type="button" class="settings-btn" aria-label="Configurações" title="Configurações"></button>
            </div>
            <button id="fillToggleBtn" type="button" class="icon-btn" aria-label="Preencher tela ou formato original" title="Ajuste de tela"></button>
            <button id="fsToggleBtn" type="button" class="icon-btn" aria-label="Tela cheia" title="Tela cheia"></button>
          </div>
        </div>
      </div>
    </div>

    <div id="tapPlay" class="tap-play">
      <button type="button" class="tap-btn">&#9654; Reproduzir</button>
    </div>
  </div>
  <script>
    (function() {
      const src = ${safeStream};
      const tracks = ${safeTracks};
      const poster = ${safePoster};
      const initialMeta = ${safeMeta};

      const stage = document.getElementById('stage');
      const video = document.getElementById('v');
      const renderCanvas = document.getElementById('renderCanvas');
      const subtitleLayer = document.getElementById('subtitleLayer');
      const spinner = document.getElementById('spinner');
      const tapPlay = document.getElementById('tapPlay');
      const controlsOverlay = document.getElementById('controlsOverlay');
      const topBar = document.getElementById('topBar');
      const bottomBar = document.getElementById('bottomBar');
      const backBtn = document.getElementById('backBtn');
      const metaTitleEl = document.getElementById('metaTitle');
      const metaSubtitleEl = document.getElementById('metaSubtitle');
      const castBtn = document.getElementById('castBtn');
      const pipBtn = document.getElementById('pipBtn');
      const topFsBtn = document.getElementById('topFsBtn');
      const centerPlayBtn = document.getElementById('centerPlayBtn');
      const playPauseBtn = document.getElementById('playPauseBtn');
      const muteBtn = document.getElementById('muteBtn');
      const volRange = document.getElementById('volRange');
      const timeReadout = document.getElementById('timeReadout');
      const scrubberWrap = document.getElementById('scrubberWrap');
      const scrubberBuffered = document.getElementById('scrubberBuffered');
      const scrubberProgress = document.getElementById('scrubberProgress');
      const scrubberThumb = document.getElementById('scrubberThumb');
      const rew10Btn = document.getElementById('rew10Btn');
      const fwd10Btn = document.getElementById('fwd10Btn');
      const settingsTriggerWrap = document.getElementById('settingsTriggerWrap');
      const settingsBtn = document.getElementById('settingsBtn');
      const fillToggleBtn = document.getElementById('fillToggleBtn');
      const fsToggleBtn = document.getElementById('fsToggleBtn');
      const seekFlashLeft = document.getElementById('seekFlashLeft');
      const seekFlashRight = document.getElementById('seekFlashRight');
      const hudFlashCenter = document.getElementById('hudFlashCenter');

      const settingsPanel = document.getElementById('settingsPanel');
      const panelBackBtn = document.getElementById('panelBackBtn');
      const panelHeaderIcon = document.getElementById('panelHeaderIcon');
      const panelHeaderTitle = document.getElementById('panelHeaderTitle');
      const panelCloseBtn = document.getElementById('panelCloseBtn');
      const panelBody = document.getElementById('panelBody');

      if (poster) {
        video.poster = poster;
      } else {
        video.poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      }

      const ICON_CHEVRON_LEFT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
      const ICON_CHEVRON_RIGHT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
      const ICON_CLOSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      const ICON_CAST = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 16.1A5 5 0 0 1 5.9 20"/><path d="M2 12.05A9 9 0 0 1 9.95 20"/><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><line x1="2" y1="20" x2="2.01" y2="20"/></svg>';
      const ICON_PIP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="15" rx="2"/><rect x="11.5" y="10.5" width="7" height="5" rx="1" fill="currentColor"/></svg>';
      const ICON_FS_ENTER = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
      const ICON_FS_EXIT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';
      const ICON_PLAY = '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      const ICON_PLAY_LG = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" style="margin-left:2px"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      const ICON_PAUSE = '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.2" height="16" rx="1"/><rect x="13.8" y="4" width="4.2" height="16" rx="1"/></svg>';
      const ICON_VOL_ON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
      const ICON_VOL_OFF = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
      const ICON_REW10 = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.5" font-weight="800" font-family="system-ui, sans-serif">10</text></svg>';
      const ICON_FWD10 = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.5" font-weight="800" font-family="system-ui, sans-serif">10</text></svg>';
      const ICON_GEAR = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
      const ICON_SCREEN = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2"/><rect x="5.5" y="13.5" width="7" height="3" rx="0.8" fill="currentColor" stroke="none"/></svg>';
      const ICON_HD = '<svg width="18" height="14" viewBox="0 0 24 18" fill="none"><rect x="1" y="1" width="22" height="16" rx="3" stroke="currentColor" stroke-width="1.8"/><text x="12" y="12.2" text-anchor="middle" fill="currentColor" font-size="9" font-weight="900" font-family="system-ui, sans-serif">HD</text></svg>';
      const ICON_SPEED = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>';
      const ICON_CC = '<svg width="18" height="14" viewBox="0 0 24 18" fill="none"><rect x="1" y="1" width="22" height="16" rx="3" stroke="currentColor" stroke-width="1.8"/><text x="12" y="12.2" text-anchor="middle" fill="currentColor" font-size="9" font-weight="900" font-family="system-ui, sans-serif">CC</text></svg>';
      const ICON_INFO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="11"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/></svg>';
      const ICON_LEAF = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#34D399"><path d="M17 8C8 10 5.9 16.17 3.82 21.34L5.71 22l1-2.3A4.49 4.49 0 0 0 8 20C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75"/></svg>';
      const ICON_CLOCK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';

      backBtn.innerHTML = ICON_CHEVRON_LEFT;
      castBtn.innerHTML = ICON_CAST;
      pipBtn.innerHTML = ICON_PIP;
      rew10Btn.innerHTML = ICON_REW10;
      fwd10Btn.innerHTML = ICON_FWD10;
      settingsBtn.innerHTML = ICON_GEAR;
      fillToggleBtn.innerHTML = ICON_SCREEN;
      panelBackBtn.innerHTML = ICON_CHEVRON_LEFT;
      panelCloseBtn.innerHTML = ICON_CLOSE;

      const mediaMeta = {
        title: (initialMeta && initialMeta.title) || 'Love Flix',
        subtitle: (initialMeta && initialMeta.subtitle) || '',
        poster: (initialMeta && initialMeta.poster) || poster || '',
        duration: (initialMeta && initialMeta.duration) || '',
        genres: (initialMeta && initialMeta.genres) || '',
        overview: (initialMeta && initialMeta.overview) || '',
      };

      const applyMetaDisplay = () => {
        metaTitleEl.textContent = mediaMeta.title || 'Love Flix';
        if (mediaMeta.subtitle) {
          metaSubtitleEl.textContent = mediaMeta.subtitle;
          metaSubtitleEl.classList.remove('empty');
        } else {
          metaSubtitleEl.textContent = '';
          metaSubtitleEl.classList.add('empty');
        }
        if (settingsOpen && settingsView === 'info') {
          renderSettingsBody();
        }
      };

      let isParentFullscreen = false;
      let userFillOverride = null; // null = auto ('fill' in landscape/fullscreen, 'contain' in portrait/box)
      let fitCanvas = null;
      let fitCtx = null;
      let detectedBarFraction = 0;

      const isFillActive = () => {
        if (userFillOverride !== null) return userFillOverride === 'fill';
        const vw = window.innerWidth || 0;
        const vh = window.innerHeight || 0;
        const ratio = vh > 0 ? vw / vh : 0;
        const inFs = isParentFullscreen || Boolean(document.fullscreenElement);
        return inFs || (ratio >= 1.45 && vw >= 480);
      };

      const applySmartVideoScale = () => {
        try {
          const vw = window.innerWidth || 0;
          const vh = window.innerHeight || 0;
          const natW = video.videoWidth || 0;
          const natH = video.videoHeight || 0;
          const fillOn = isFillActive();

          video.classList.toggle('mode-fill', fillOn);
          renderCanvas.classList.toggle('mode-fill', fillOn);
          fillToggleBtn.classList.toggle('active', fillOn);

          if (!fillOn || !vw || !vh || !natW || !natH) {
            video.style.transform = '';
            renderCanvas.style.transform = '';
            return;
          }

          const coverScale = Math.max(vw / natW, vh / natH);
          const displayedH = natH * coverScale;
          const activeH = displayedH * Math.max(0.68, 1 - detectedBarFraction);
          if (detectedBarFraction > 0.04 && activeH < vh - 2) {
            const extraScale = Math.min(1.26, vh / activeH);
            const tf = extraScale > 1.02 ? 'scale(' + extraScale.toFixed(3) + ')' : '';
            video.style.transform = tf;
            renderCanvas.style.transform = tf;
          } else {
            video.style.transform = '';
            renderCanvas.style.transform = '';
          }
        } catch {}
      };

      const sampleLetterboxBars = () => {
        try {
          if (!video.videoWidth || !video.videoHeight || video.paused || video.readyState < 2) return;
          if (!fitCanvas) {
            fitCanvas = document.createElement('canvas');
            fitCanvas.width = 48;
            fitCanvas.height = 48;
            fitCtx = fitCanvas.getContext('2d', { willReadFrequently: true });
          }
          if (!fitCtx) return;
          fitCtx.drawImage(video, 0, 0, 48, 48);
          const data = fitCtx.getImageData(0, 0, 48, 48).data;
          const rowLuma = (y) => {
            let maxL = 0;
            for (let x = 8; x < 40; x += 2) {
              const i = (y * 48 + x) * 4;
              const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              if (l > maxL) maxL = l;
            }
            return maxL;
          };
          let centerMax = 0;
          for (let y = 18; y < 30; y++) {
            const l = rowLuma(y);
            if (l > centerMax) centerMax = l;
          }
          if (centerMax < 22) return;

          let topBars = 0;
          for (let y = 0; y < 14; y++) {
            if (rowLuma(y) < 16) topBars++;
            else break;
          }
          let bottomBars = 0;
          for (let y = 47; y >= 34; y--) {
            if (rowLuma(y) < 16) bottomBars++;
            else break;
          }
          const frac = (Math.min(topBars, bottomBars) * 2) / 48;
          detectedBarFraction = frac >= 0.06 && frac <= 0.30 ? frac : 0;
          applySmartVideoScale();
        } catch {
          applySmartVideoScale();
        }
      };

      window.addEventListener('resize', applySmartVideoScale);
      document.addEventListener('fullscreenchange', applySmartVideoScale);
      video.addEventListener('loadedmetadata', applySmartVideoScale);
      video.addEventListener('loadeddata', () => {
        applySmartVideoScale();
        setTimeout(sampleLetterboxBars, 450);
      });
      video.addEventListener('playing', () => {
        applySmartVideoScale();
        setTimeout(sampleLetterboxBars, 900);
        setTimeout(sampleLetterboxBars, 3500);
      });

      if (Array.isArray(tracks)) {
        tracks.forEach((t) => {
          if (!t || !t.src) return;
          const tr = document.createElement('track');
          tr.kind = 'subtitles';
          tr.label = t.label || 'Português';
          tr.srclang = t.lang || 'pt';
          tr.src = t.src;
          if (t.isDefault) tr.default = true;
          video.appendChild(tr);
        });
      }

      const MIN_START_BUFFER_SEC = 1.5;
      const MIN_REBUFFER_SEC = 2.0;

      let initialCushionDone = false;
      let gatePaused = false;
      let gateStartedAt = 0;
      let userPaused = false;
      let playPending = false;
      let streamEnded = false;
      let waitingTimer = null;
      let applyingRemoteSync = false;
      let remoteSyncTimer = null;
      let resumingFromGate = false;
      let isInitialAutoplay = true;
      let pendingRemoteState = null;
      let holdingForIntro = false;
      let activeHls = null;
      let audioPref = 'pt';
      let subPref = 'auto';
      let qualityPref = 'auto';
      let selectedManualSubIdx = null;
      let settingsOpen = false;
      let settingsView = 'main';
      let userExplicitMuteAction = false;

      const ensureAudibleIfNotUserMuted = () => {
        if (userExplicitMuteAction) return;
        try {
          if (video.hasAttribute && video.hasAttribute('muted')) {
            video.removeAttribute('muted');
          }
          if (video.muted) video.muted = false;
          if (!Number.isFinite(video.volume) || video.volume === 0) video.volume = 1;
        } catch {}
      };

      const isIncompatibleAudioCodec = (track) => {
        const meta = String(
          ((track && (track.audioCodec || track.codecs || track.groupId || track.name)) || '')
        ).toLowerCase();
        return /(ac-3|ec-3|eac3|dts|mlp|truehd)/.test(meta) && !meta.includes('mp4a');
      };

      const isPortugueseAudioTrack = (track) => {
        const s = (
          ((track && track.lang) || '') +
          ' ' +
          ((track && track.name) || '')
        ).toLowerCase();
        return (
          /\\b(por|pt|pt-br|pt_br|pt-pt|pb|dub)\\b/.test(s) ||
          s.includes('portug') ||
          s.includes('dublado') ||
          s.includes('brasil')
        );
      };

      const formatAudioTrackLabel = (track, idx) => {
        const raw = ((track && (track.name || track.lang)) || '').trim();
        const low = raw.toLowerCase();
        if (isPortugueseAudioTrack(track)) return 'Português (BR)';
        if (low.includes('eng') || low === 'en' || low.includes('english') || low.includes('ingl')) return 'Inglês';
        if (low.includes('spa') || low === 'es' || low.includes('esp') || low.includes('span')) return 'Espanhol';
        if (low.includes('jpn') || low === 'ja' || low.includes('jap')) return 'Japonês';
        if (low.includes('kor') || low === 'ko' || low.includes('core')) return 'Coreano';
        return raw || ('Áudio ' + (idx + 1));
      };

      const formatSubTrackLabel = (tr, idx) => {
        const meta = (((tr && tr.language) || '') + ' ' + ((tr && tr.label) || '')).toLowerCase();
        if (meta.includes('pt') || meta.includes('por') || meta.includes('portug') || meta.includes('brasil')) return 'Português (BR)';
        if (meta.includes('eng') || meta.includes('en-') || meta.includes('ingl')) return 'Inglês';
        if (meta.includes('spa') || meta.includes('esp') || meta.includes('es-')) return 'Espanhol';
        return (tr && tr.label) || ('Legenda ' + (idx + 1));
      };

      const renderActiveSubtitleCues = () => {
        if (!subtitleLayer) return;
        const canvasActive = renderCanvas && renderCanvas.classList.contains('active');
        video.classList.toggle('hide-native-cues', Boolean(canvasActive));
        if (!canvasActive) {
          if (subtitleLayer.childNodes.length > 0) subtitleLayer.innerHTML = '';
          return;
        }
        subtitleLayer.innerHTML = '';
        const textTracks = video.textTracks;
        if (!textTracks) return;
        for (let i = 0; i < textTracks.length; i++) {
          const tr = textTracks[i];
          if (tr.mode !== 'showing' || !tr.activeCues) continue;
          for (let j = 0; j < tr.activeCues.length; j++) {
            const cue = tr.activeCues[j];
            const rawText = String((cue && cue.text) || '').replace(/<[^>]+>/g, '').trim();
            if (!rawText) continue;
            const pill = document.createElement('span');
            pill.className = 'subtitle-cue-pill';
            pill.textContent = rawText;
            subtitleLayer.appendChild(pill);
          }
        }
      };

      const bindSubtitleTrackCueListeners = () => {
        const textTracks = video.textTracks;
        if (!textTracks) return;
        for (let i = 0; i < textTracks.length; i++) {
          const tr = textTracks[i];
          if (!tr._lfBoundCue) {
            tr._lfBoundCue = true;
            try { tr.addEventListener('cuechange', renderActiveSubtitleCues); } catch {}
          }
        }
      };

      if (video.textTracks && typeof video.textTracks.addEventListener === 'function') {
        try {
          video.textTracks.addEventListener('addtrack', () => {
            bindSubtitleTrackCueListeners();
            syncSubtitleTrackMode();
          });
          video.textTracks.addEventListener('change', renderActiveSubtitleCues);
        } catch {}
      }

      const syncSubtitleTrackMode = () => {
        const textTracks = video.textTracks;
        if (!textTracks || textTracks.length === 0) return;
        bindSubtitleTrackCueListeners();
        if (selectedManualSubIdx !== null) {
          for (let i = 0; i < textTracks.length; i++) {
            textTracks[i].mode = i === selectedManualSubIdx ? 'showing' : 'disabled';
          }
          renderActiveSubtitleCues();
          return;
        }
        if (subPref === 'off') {
          for (let i = 0; i < textTracks.length; i++) {
            textTracks[i].mode = 'disabled';
          }
          renderActiveSubtitleCues();
          return;
        }
        let activeAudioIsPt = audioPref === 'pt';
        if (activeHls && Array.isArray(activeHls.audioTracks) && activeHls.audioTracks.length > 0) {
          const curTrack = activeHls.audioTracks[activeHls.audioTrack];
          if (curTrack) {
            activeAudioIsPt = isPortugueseAudioTrack(curTrack);
          }
        }
        const shouldShow = subPref === 'always' || (subPref === 'auto' && !activeAudioIsPt);
        let ptTrackIndex = -1;
        for (let i = 0; i < textTracks.length; i++) {
          const meta = (
            (textTracks[i].language || '') +
            ' ' +
            (textTracks[i].label || '')
          ).toLowerCase();
          if (meta.includes('pt') || meta.includes('por') || meta.includes('portug')) {
            ptTrackIndex = i;
            break;
          }
        }
        const targetSubIdx = ptTrackIndex >= 0 ? ptTrackIndex : 0;
        for (let i = 0; i < textTracks.length; i++) {
          textTracks[i].mode = shouldShow && i === targetSubIdx ? 'showing' : 'disabled';
        }
        renderActiveSubtitleCues();
      };

      const postToParent = (payload) => {
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(payload, '*');
          }
        } catch {}
      };

      const markRemoteSync = (ms) => {
        applyingRemoteSync = true;
        if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
        remoteSyncTimer = setTimeout(() => {
          applyingRemoteSync = false;
          remoteSyncTimer = null;
        }, ms || 450);
      };

      const normalizeQualityPref = (raw) => {
        const v = String(raw || '').trim().toLowerCase();
        if (v === '1080p' || v === '720p' || v === '480p' || v === '360p' || v === 'saver') return v;
        return 'auto';
      };

      let initialStartPosition = -1;
      let trimStartSec = 0;
      let streamKindHint = '';
      let trimRevealDone = false;
      let applyingInternalTrimSeek = false;
      const syncMediaSurfaceOpacity = (val) => {
        video.style.opacity = val;
        if (renderCanvas) renderCanvas.style.opacity = val;
      };
      try {
        const initParams = new URLSearchParams(window.location.search);
        audioPref = initParams.get('audioPref') === 'original' ? 'original' : 'pt';
        const rawSubPref = initParams.get('subPref');
        subPref = rawSubPref === 'always' || rawSubPref === 'off' ? rawSubPref : 'auto';
        qualityPref = normalizeQualityPref(initParams.get('qualityPref'));
        streamKindHint = (initParams.get('kind') || '').toLowerCase();
        const qTitle = initParams.get('title');
        const qSub = initParams.get('subtitle');
        const qPoster = initParams.get('poster');
        const qDuration = initParams.get('duration');
        const qGenres = initParams.get('genres');
        const qOverview = initParams.get('overview');
        if (qTitle) mediaMeta.title = qTitle;
        if (qSub) mediaMeta.subtitle = qSub;
        if (qPoster && qPoster.startsWith('https://image.tmdb.org/t/p/')) mediaMeta.poster = qPoster;
        if (qDuration) mediaMeta.duration = qDuration;
        if (qGenres) mediaMeta.genres = qGenres;
        if (qOverview) mediaMeta.overview = qOverview;

        const rawTrim = Number(initParams.get('trimStart'));
        if (Number.isFinite(rawTrim) && rawTrim > 0) {
          trimStartSec = Math.min(30, rawTrim);
          syncMediaSurfaceOpacity('0');
        }
        if (initParams.get('waitIntro') === '1') {
          holdingForIntro = true;
          video.autoplay = false;
          video.removeAttribute('autoplay');
        }
        const startAtRaw = Number(initParams.get('startAt'));
        const pausedParam = initParams.get('paused');
        if (Number.isFinite(startAtRaw) && startAtRaw > 0) {
          initialStartPosition = trimStartSec + startAtRaw;
        } else if (trimStartSec > 0) {
          initialStartPosition = trimStartSec;
        }
        if ((Number.isFinite(startAtRaw) && startAtRaw > 0) || pausedParam === '1' || pausedParam === 'true') {
          pendingRemoteState = {
            type: 'LOVEFLIX_PLAYER_COMMAND',
            command: 'sync',
            positionSec: Number.isFinite(startAtRaw) && startAtRaw > 0 ? startAtRaw : 0,
            paused: pausedParam === '1' || pausedParam === 'true',
          };
        }
      } catch {}

      applyMetaDisplay();

      const getEffectiveTrimStart = () => {
        if (!(trimStartSec > 0)) return 0;
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        if (dur > 0 && dur <= Math.max(60, trimStartSec * 3)) return 0;
        return trimStartSec;
      };

      const toLogicalTime = (rawSec) => Math.max(0, (rawSec || 0) - getEffectiveTrimStart());

      const toLogicalDuration = (rawDur) => {
        if (!Number.isFinite(rawDur) || rawDur <= 0) return 0;
        const trim = getEffectiveTrimStart();
        return trim > 0 && rawDur > trim ? rawDur - trim : rawDur;
      };

      const clampRawTime = (rawSec) => {
        const trim = getEffectiveTrimStart();
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
        return Math.max(trim, Math.min(dur, Number.isFinite(rawSec) ? rawSec : trim));
      };

      const isTrimPositionReached = () => {
        const trim = getEffectiveTrimStart();
        if (trim <= 0) return true;
        return (
          video.readyState >= 2 &&
          !video.seeking &&
          (video.currentTime || 0) >= trim - 0.1
        );
      };

      const revealTrimVideoIfReady = () => {
        if (trimRevealDone) return true;
        if (isTrimPositionReached()) {
          trimRevealDone = true;
          if (typeof drawProcessedVideoFrame === 'function') drawProcessedVideoFrame();
          syncMediaSurfaceOpacity('1');
          return true;
        }
        return false;
      };

      const enforceTrimFloor = () => {
        const trim = getEffectiveTrimStart();
        if (trim > 0 && video.readyState >= 1 && (video.currentTime || 0) < trim - 0.1) {
          if (!video.seeking) {
            applyingInternalTrimSeek = true;
            try { video.currentTime = trim; } catch { applyingInternalTrimSeek = false; }
          }
          return;
        }
        revealTrimVideoIfReady();
      };

      const isEmbeddedInParent = Boolean(window.parent && window.parent !== window);
      let readyPosted = !isEmbeddedInParent;
      if (isEmbeddedInParent) {
        spinner.classList.add('hidden');
      }

      const showSpinner = () => {
        if (!readyPosted) return;
        spinner.classList.remove('hidden');
      };

      const hideSpinner = () => {
        if (waitingTimer) {
          clearTimeout(waitingTimer);
          waitingTimer = null;
        }
        if (!gatePaused) {
          spinner.classList.add('hidden');
        }
      };

      const notifyParentReadyOnce = () => {
        if (readyPosted) return;
        readyPosted = true;
        if (gatePaused) {
          spinner.classList.remove('hidden');
        }
        postToParent({
          type: 'LOVEFLIX_PLAYER_READY',
          duration: toLogicalDuration(video.duration),
        });
      };

      const getBufferedAhead = () => {
        const ct = video.currentTime || 0;
        const buf = video.buffered;
        let bestAhead = 0;
        for (let i = 0; i < buf.length; i++) {
          const start = buf.start(i);
          const end = buf.end(i);
          if (ct >= start - 0.85 && ct <= end + 0.15) {
            bestAhead = Math.max(bestAhead, Math.max(0, end - Math.max(ct, start)));
          }
        }
        return bestAhead;
      };

      let lastSeekKickAt = 0;

      const findNextBufferedStartNear = (ct) => {
        const buf = video.buffered;
        for (let i = 0; i < buf.length; i++) {
          const s = buf.start(i);
          if (s > ct + 0.08 && s - ct <= 3.5) {
            return s + 0.05;
          }
        }
        return -1;
      };

      const enterBufferGate = () => {
        if (holdingForIntro || gatePaused || userPaused || video.ended || streamEnded) return;
        gatePaused = true;
        gateStartedAt = Date.now();
        showSpinner();
        if (!playPending && !video.paused && !video.seeking) {
          try { video.pause(); } catch {}
        }
      };

      const safePlay = () => {
        if (holdingForIntro || playPending || userPaused || gatePaused) return;
        ensureAudibleIfNotUserMuted();
        playPending = true;
        const p = video.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            playPending = false;
            tapPlay.classList.remove('visible');
            const ahead = getBufferedAhead();
            if (!initialCushionDone && ahead < MIN_START_BUFFER_SEC && !streamEnded) {
              enterBufferGate();
            } else {
              initialCushionDone = true;
              hideSpinner();
            }
          }).catch((err) => {
            playPending = false;
            if (err && err.name === 'NotAllowedError') {
              gatePaused = false;
              spinner.classList.add('hidden');
              tapPlay.classList.add('visible');
            }
          });
        } else {
          playPending = false;
        }
      };

      const evaluateBufferGate = () => {
        if (!gatePaused) return;
        if (userPaused) {
          gatePaused = false;
          spinner.classList.add('hidden');
          return;
        }
        const ahead = getBufferedAhead();
        const waitedMs = Date.now() - gateStartedAt;
        const targetSec = initialCushionDone ? MIN_REBUFFER_SEC : MIN_START_BUFFER_SEC;

        // If stopped on a small PTS/keyframe hole after seeking, step cleanly onto buffered range
        if (ahead < 0.25 && waitedMs > 1600) {
          const ct = video.currentTime || 0;
          const jumpTo = findNextBufferedStartNear(ct);
          if (jumpTo > ct) {
            try { video.currentTime = clampRawTime(jumpTo); } catch {}
          } else if (activeHls && Date.now() - lastSeekKickAt > 2200) {
            lastSeekKickAt = Date.now();
            try { activeHls.startLoad(ct); } catch {}
          }
        }

        const ready =
          ahead >= targetSec ||
          streamEnded ||
          video.ended ||
          (ahead >= 1.0 && waitedMs > 2200) ||
          (ahead >= 0.45 && waitedMs > 3800) ||
          (waitedMs > 5500 && video.readyState >= 2);

        if (ready) {
          initialCushionDone = true;
          gatePaused = false;
          notifyParentReadyOnce();
          hideSpinner();
          resumingFromGate = true;
          safePlay();
        }
      };

      setInterval(evaluateBufferGate, 250);

      const applyRemoteCommandNow = (cmd) => {
        if (!cmd || typeof cmd !== 'object') return;
        markRemoteSync(1200);
        isInitialAutoplay = false;

        if (typeof cmd.playbackRate === 'number' && cmd.playbackRate >= 0.25 && cmd.playbackRate <= 4) {
          if (Math.abs((video.playbackRate || 1) - cmd.playbackRate) > 0.04) {
            try { video.playbackRate = cmd.playbackRate; } catch {}
          }
        }

        if (typeof cmd.positionSec === 'number' && Number.isFinite(cmd.positionSec) && cmd.positionSec >= 0) {
          const targetRaw = clampRawTime(getEffectiveTrimStart() + cmd.positionSec);
          const drift = Math.abs((video.currentTime || 0) - targetRaw);
          const threshold = cmd.command === 'seek' ? 0.35 : 1.35;
          if (drift > threshold) {
            try { video.currentTime = targetRaw; } catch {}
          }
        }

        if (cmd.command === 'pause' || cmd.paused === true) {
          userPaused = true;
          gatePaused = false;
          tapPlay.classList.remove('visible');
          spinner.classList.add('hidden');
          try { video.pause(); } catch {}
        } else if (cmd.command === 'play' || cmd.paused === false) {
          userPaused = false;
          safePlay();
        }
      };

      window.addEventListener('message', (ev) => {
        const d = ev && ev.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'LOVEFLIX_FULLSCREEN_STATE') {
          isParentFullscreen = Boolean(d.fullscreen);
          applySmartVideoScale();
          if (typeof configureQualityEngine === 'function') configureQualityEngine();
          updateControlIcons();
          if (settingsOpen && settingsView === 'screen') renderSettingsBody();
          return;
        }
        if (d.type === 'LOVEFLIX_SET_QUALITY') {
          if (typeof applyQualitySelection === 'function') {
            applyQualitySelection(d.qualityPref, false);
          }
          return;
        }
        if (d.type === 'LOVEFLIX_SET_META') {
          if (typeof d.title === 'string' && d.title.trim()) mediaMeta.title = d.title.trim();
          if (typeof d.subtitle === 'string') mediaMeta.subtitle = d.subtitle.trim();
          if (typeof d.poster === 'string' && d.poster.startsWith('https://image.tmdb.org/t/p/')) {
            mediaMeta.poster = d.poster;
          }
          if (typeof d.duration === 'string' && d.duration.trim()) mediaMeta.duration = d.duration.trim();
          if (typeof d.genres === 'string' && d.genres.trim()) mediaMeta.genres = d.genres.trim();
          if (typeof d.overview === 'string' && d.overview.trim()) mediaMeta.overview = d.overview.trim();
          applyMetaDisplay();
          return;
        }
        if (d.type === 'LOVEFLIX_END_INTRO') {
          if (holdingForIntro) {
            holdingForIntro = false;
            ensureAudibleIfNotUserMuted();
            updateControlIcons();
            enforceTrimFloor();
            if (getBufferedAhead() >= MIN_START_BUFFER_SEC || streamEnded) {
              initialCushionDone = true;
            }
            if (!userPaused) {
              safePlay();
            }
          }
          return;
        }
        if (d.type === 'LOVEFLIX_PLAYER_GET_STATE') {
          postToParent({
            type: 'LOVEFLIX_PLAYER_STATE',
            positionSec: toLogicalTime(video.currentTime || 0),
            duration: toLogicalDuration(video.duration),
            paused: Boolean(video.paused && !gatePaused),
            playbackRate: video.playbackRate || 1,
          });
          return;
        }
        if (d.type !== 'LOVEFLIX_PLAYER_COMMAND') return;
        if (video.readyState < 1) {
          pendingRemoteState = d;
          return;
        }
        applyRemoteCommandNow(d);
      });

      const formatClock = (sec) => {
        if (!Number.isFinite(sec) || sec < 0) return '00:00';
        const total = Math.floor(sec);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        const mm = String(m).padStart(2, '0');
        const ss = String(s).padStart(2, '0');
        if (h > 0) return h + ':' + mm + ':' + ss;
        return mm + ':' + ss;
      };

      const formatMinutesBadge = (sec) => {
        if (!Number.isFinite(sec) || sec <= 0) return '';
        const mins = Math.max(1, Math.round(sec / 60));
        if (mins >= 60) {
          const hrs = Math.floor(mins / 60);
          const rem = mins % 60;
          return rem > 0 ? (hrs + 'h ' + rem + 'm') : (hrs + 'h');
        }
        return mins + ' min';
      };

      let hideControlsTimer = null;
      let isSeekingScrubber = false;
      let controlsVisible = false;

      const setControlsVisible = (show, autoHide) => {
        controlsVisible = show;
        controlsOverlay.classList.toggle('visible', show);
        stage.classList.toggle('controls-shown', show);
        if (!show && settingsOpen) {
          closeSettingsPanel();
        }
        if (hideControlsTimer) {
          clearTimeout(hideControlsTimer);
          hideControlsTimer = null;
        }
        if (show && autoHide !== false && !video.paused && !isSeekingScrubber && !settingsOpen) {
          hideControlsTimer = setTimeout(() => {
            if (!video.paused && !isSeekingScrubber && !settingsOpen) {
              controlsVisible = false;
              controlsOverlay.classList.remove('visible');
              stage.classList.remove('controls-shown');
            }
          }, 3200);
        }
      };

      const bumpControls = () => setControlsVisible(true, true);

      // =========================================================================
      // REAL-TIME QUALITY ENGINE (1080p Max GPU Super-Resolution + Tier Scaling)
      // =========================================================================
      const QUALITY_TIERS = [
        { id: 'auto', label: 'Automática', recommended: true, maxW: 1920, maxH: 1080 },
        { id: '1080p', label: '1080p', hdBadge: true, maxW: 1920, maxH: 1080 },
        { id: '720p', label: '720p', hdBadge: true, maxW: 1280, maxH: 720 },
        { id: '480p', label: '480p', maxW: 854, maxH: 480 },
        { id: '360p', label: '360p', maxW: 640, maxH: 360 },
        { id: 'saver', label: 'Qualidade Baixa', leafBadge: true, maxW: 426, maxH: 240 },
      ];

      const getTierBox = (pref) => {
        const found = QUALITY_TIERS.find((t) => t.id === pref);
        return found || QUALITY_TIERS[0];
      };

      const computeTargetDimensions = (natW, natH, pref) => {
        if (!natW || !natH) return { outW: 0, outH: 0 };
        const box = getTierBox(pref);
        let capW = box.maxW;
        let capH = box.maxH;
        if (pref === 'auto') {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const viewH = Math.round((window.innerHeight || 720) * dpr);
          const autoTargetH = Math.min(1080, Math.max(natH, Math.min(900, Math.max(720, viewH))));
          capH = autoTargetH;
          capW = Math.min(1920, Math.round((autoTargetH * 16) / 9));
        }
        const scale = Math.min(capW / natW, capH / natH);
        const outW = Math.max(2, Math.round((natW * scale) / 2) * 2);
        const outH = Math.max(2, Math.round((natH * scale) / 2) * 2);
        return { outW: Math.min(1920, outW), outH: Math.min(1080, outH) };
      };

      let gl = null;
      let glVao = null;
      let glProg1 = null;
      let glProg2 = null;
      let glTex = null;
      let glFbo = null;
      let glFboTex = null;
      let glFboW = 0;
      let glFboH = 0;
      let glLoc1 = null;
      let glLoc2 = null;
      let glInitTried = false;
      let glBlockedByCors = false;
      let glUse2dFallback = false;
      let ctx2d = null;
      let glLoopActive = false;
      let glScheduleHandle = 0;
      let glRvfcHandle = 0;
      let hasNewRvfcFrame = false;
      let lastDrawnTime = -1;
      let lastEffectiveOutH = 0;
      let lastPipelineParams = {
        active: false,
        outW: 0,
        outH: 0,
        deblock: 0,
        srcSharpen: 0,
        edgeTighten: 0,
        fineSharp: 0,
        medClarity: 0,
        polish: 0,
        antiRing: 0.62,
        downscale: 0,
      };

      const VS_FLIP_SRC = [
        '#version 300 es',
        'in vec2 aPos;',
        'out vec2 vUv;',
        'void main() {',
        '  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);',
        '  gl_Position = vec4(aPos, 0.0, 1.0);',
        '}',
      ].join('\\n');

      const VS_PASS_SRC = [
        '#version 300 es',
        'in vec2 aPos;',
        'out vec2 vUv;',
        'void main() {',
        '  vUv = aPos * 0.5 + 0.5;',
        '  gl_Position = vec4(aPos, 0.0, 1.0);',
        '}',
      ].join('\\n');

      const FS_PASS1_SRC = [
        '#version 300 es',
        'precision highp float;',
        'uniform sampler2D uTex;',
        'uniform vec2 uSrcSize;',
        'uniform vec2 uDstSize;',
        'uniform float uDeblock;',
        'uniform float uSrcSharpen;',
        'uniform float uAntiRing;',
        'uniform float uDownscale;',
        'in vec2 vUv;',
        'out vec4 fragColor;',
        'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
        'vec3 sampleCatmullRom(vec2 uv, vec2 texSize, vec2 invSize) {',
        '  vec2 pos = uv * texSize;',
        '  vec2 tc = floor(pos - 0.5) + 0.5;',
        '  vec2 f = pos - tc;',
        '  vec2 f2 = f * f;',
        '  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));',
        '  vec2 w1 = 1.0 + f2 * (-2.5 + 1.5 * f);',
        '  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));',
        '  vec2 w3 = f2 * (-0.5 + 0.5 * f);',
        '  vec2 w12 = w1 + w2;',
        '  vec2 offset12 = w2 / max(w12, vec2(1e-5));',
        '  vec2 uv0 = (tc - 1.0) * invSize;',
        '  vec2 uv12 = (tc + offset12) * invSize;',
        '  vec2 uv3 = (tc + 2.0) * invSize;',
        '  vec3 r0 = texture(uTex, vec2(uv0.x, uv0.y)).rgb * (w0.x * w0.y)',
        '          + texture(uTex, vec2(uv12.x, uv0.y)).rgb * (w12.x * w0.y)',
        '          + texture(uTex, vec2(uv3.x, uv0.y)).rgb * (w3.x * w0.y);',
        '  vec3 r1 = texture(uTex, vec2(uv0.x, uv12.y)).rgb * (w0.x * w12.y)',
        '          + texture(uTex, vec2(uv12.x, uv12.y)).rgb * (w12.x * w12.y)',
        '          + texture(uTex, vec2(uv3.x, uv12.y)).rgb * (w3.x * w12.y);',
        '  vec3 r2 = texture(uTex, vec2(uv0.x, uv3.y)).rgb * (w0.x * w3.y)',
        '          + texture(uTex, vec2(uv12.x, uv3.y)).rgb * (w12.x * w3.y)',
        '          + texture(uTex, vec2(uv3.x, uv3.y)).rgb * (w3.x * w3.y);',
        '  vec3 bicubic = r0 + r1 + r2;',
        '  if (uAntiRing > 0.01) {',
        '    vec3 n00 = texture(uTex, tc * invSize).rgb;',
        '    vec3 n10 = texture(uTex, (tc + vec2(1.0, 0.0)) * invSize).rgb;',
        '    vec3 n01 = texture(uTex, (tc + vec2(0.0, 1.0)) * invSize).rgb;',
        '    vec3 n11 = texture(uTex, (tc + vec2(1.0, 1.0)) * invSize).rgb;',
        '    vec3 mn = min(min(n00, n10), min(n01, n11));',
        '    vec3 mx = max(max(n00, n10), max(n01, n11));',
        '    bicubic = mix(bicubic, clamp(bicubic, mn, mx), uAntiRing);',
        '  }',
        '  return clamp(bicubic, 0.0, 1.0);',
        '}',
        'void main() {',
        '  vec2 invSrc = 1.0 / max(uSrcSize, vec2(1.0));',
        '  if (uDownscale >= 0.5) {',
        '    vec2 span = clamp((uSrcSize / max(uDstSize, vec2(1.0))) * 0.45, 0.5, 2.8) * invSrc;',
        '    vec3 c = texture(uTex, vUv).rgb * 0.25;',
        '    c += texture(uTex, vUv + vec2(-span.x, 0.0)).rgb * 0.125;',
        '    c += texture(uTex, vUv + vec2(span.x, 0.0)).rgb * 0.125;',
        '    c += texture(uTex, vUv + vec2(0.0, -span.y)).rgb * 0.125;',
        '    c += texture(uTex, vUv + vec2(0.0, span.y)).rgb * 0.125;',
        '    c += texture(uTex, vUv + vec2(-span.x, -span.y)).rgb * 0.0625;',
        '    c += texture(uTex, vUv + vec2(span.x, -span.y)).rgb * 0.0625;',
        '    c += texture(uTex, vUv + vec2(-span.x, span.y)).rgb * 0.0625;',
        '    c += texture(uTex, vUv + vec2(span.x, span.y)).rgb * 0.0625;',
        '    fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
        '    return;',
        '  }',
        '  vec3 color = sampleCatmullRom(vUv, uSrcSize, invSrc);',
        '  if (uDeblock > 0.01 || uSrcSharpen > 0.01) {',
        '    vec3 sN = texture(uTex, vUv + vec2(0.0, -invSrc.y)).rgb;',
        '    vec3 sS = texture(uTex, vUv + vec2(0.0, invSrc.y)).rgb;',
        '    vec3 sW = texture(uTex, vUv + vec2(-invSrc.x, 0.0)).rgb;',
        '    vec3 sE = texture(uTex, vUv + vec2(invSrc.x, 0.0)).rgb;',
        '    float lC = getLuma(color);',
        '    float lN = getLuma(sN);',
        '    float lS = getLuma(sS);',
        '    float lW = getLuma(sW);',
        '    float lE = getLuma(sE);',
        '    if (uDeblock > 0.01) {',
        '      float gLen = length(vec2(lE - lW, lS - lN));',
        '      float flatness = 1.0 - smoothstep(0.008, 0.036, gLen);',
        '      if (flatness > 0.01) {',
        '        vec3 dN = sN - color;',
        '        vec3 dS = sS - color;',
        '        vec3 dW = sW - color;',
        '        vec3 dE = sE - color;',
        '        float wN = exp(-dot(dN, dN) * 1400.0);',
        '        float wS = exp(-dot(dS, dS) * 1400.0);',
        '        float wW = exp(-dot(dW, dW) * 1400.0);',
        '        float wE = exp(-dot(dE, dE) * 1400.0);',
        '        float wSum = 1.0 + wN + wS + wW + wE;',
        '        vec3 bilat = (color + sN * wN + sS * wS + sW * wW + sE * wE) / wSum;',
        '        color = mix(color, bilat, uDeblock * flatness);',
        '        lC = getLuma(color);',
        '      }',
        '    }',
        '    if (uSrcSharpen > 0.01) {',
        '      float lNW = getLuma(texture(uTex, vUv + vec2(-invSrc.x, -invSrc.y)).rgb);',
        '      float lNE = getLuma(texture(uTex, vUv + vec2(invSrc.x, -invSrc.y)).rgb);',
        '      float lSW = getLuma(texture(uTex, vUv + vec2(-invSrc.x, invSrc.y)).rgb);',
        '      float lSE = getLuma(texture(uTex, vUv + vec2(invSrc.x, invSrc.y)).rgb);',
        '      float srcAvg = ((lN + lS + lW + lE) * 2.0 + (lNW + lNE + lSW + lSE)) / 12.0;',
        '      float diff = lC - srcAvg;',
        '      float detailGate = smoothstep(0.002, 0.022, abs(diff));',
        '      float lMin = min(lC, min(min(min(lN, lS), min(lW, lE)), min(min(lNW, lNE), min(lSW, lSE))));',
        '      float lMax = max(lC, max(max(max(lN, lS), max(lW, lE)), max(max(lNW, lNE), max(lSW, lSE))));',
        '      float pad = 0.08 * uSrcSharpen;',
        '      float targetL = clamp(lC + diff * (1.35 * uSrcSharpen * detailGate), max(0.0, lMin - pad), min(1.0, lMax + pad));',
        '      float delta = targetL - lC;',
        '      vec3 addC = clamp(color + vec3(delta), 0.0, 1.0);',
        '      float sc = clamp(targetL / max(lC, 0.02), 0.60, 1.50);',
        '      color = mix(addC, clamp(color * sc, 0.0, 1.0), smoothstep(0.03, 0.12, lC));',
        '    }',
        '  }',
        '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
        '}',
      ].join('\\n');

      const FS_PASS2_SRC = [
        '#version 300 es',
        'precision highp float;',
        'uniform sampler2D uTex;',
        'uniform vec2 uSrcSize;',
        'uniform vec2 uDstSize;',
        'uniform float uEdgeTighten;',
        'uniform float uFineSharp;',
        'uniform float uMedClarity;',
        'uniform float uPolish;',
        'in vec2 vUv;',
        'out vec4 fragColor;',
        'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
        'vec2 tightenStep(vec2 uv, vec2 stepBase, vec2 srcPx, float strength) {',
        '  float lC0 = getLuma(texture(uTex, uv).rgb);',
        '  float lN0 = getLuma(texture(uTex, uv + vec2(0.0, -srcPx.y)).rgb);',
        '  float lS0 = getLuma(texture(uTex, uv + vec2(0.0, srcPx.y)).rgb);',
        '  float lW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, 0.0)).rgb);',
        '  float lE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, 0.0)).rgb);',
        '  float lNW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, -srcPx.y)).rgb);',
        '  float lNE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, -srcPx.y)).rgb);',
        '  float lSW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, srcPx.y)).rgb);',
        '  float lSE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, srcPx.y)).rgb);',
        '  float gx = (lNE0 + 2.0 * lE0 + lSE0) - (lNW0 + 2.0 * lW0 + lSW0);',
        '  float gy = (lSW0 + 2.0 * lS0 + lSE0) - (lNW0 + 2.0 * lN0 + lNE0);',
        '  float gMag = length(vec2(gx, gy));',
        '  float gLen = gMag * 0.25;',
        '  if (gLen <= 0.008) return uv;',
        '  vec2 gradDir = vec2(gx, gy) / max(gMag, 1e-4);',
        '  vec2 probe = gradDir * srcPx;',
        '  float lPlus = getLuma(texture(uTex, uv + probe).rgb);',
        '  float lMinus = getLuma(texture(uTex, uv - probe).rgb);',
        '  if ((lPlus - lC0) * (lC0 - lMinus) <= 0.0) return uv;',
        '  float d2 = (lPlus + lMinus) - 2.0 * lC0;',
        '  float mono = clamp(abs(lPlus - lMinus) / (abs(lPlus - lMinus) + abs(d2) + 0.015), 0.0, 1.0);',
        '  float edgeMask = smoothstep(0.008, 0.065, gLen);',
        '  float shift = clamp(d2 * 14.0, -1.0, 1.0) * mono * edgeMask * strength;',
        '  return clamp(uv - gradDir * stepBase * shift, vec2(0.0), vec2(1.0));',
        '}',
        'void main() {',
        '  vec2 px = 1.0 / max(uDstSize, vec2(1.0));',
        '  float scaleFactor = clamp(uDstSize.y / max(uSrcSize.y, 1.0), 1.0, 2.5);',
        '  vec2 srcPx = px * mix(1.0, scaleFactor, 0.82);',
        '  vec3 baseColor = texture(uTex, vUv).rgb;',
        '  if (uEdgeTighten <= 0.005 && uFineSharp <= 0.005 && uMedClarity <= 0.005 && uPolish <= 0.005) {',
        '    fragColor = vec4(baseColor, 1.0);',
        '    return;',
        '  }',
        '  vec2 sampleUv = vUv;',
        '  if (uEdgeTighten > 0.01) {',
        '    sampleUv = tightenStep(sampleUv, srcPx * 0.72, srcPx, uEdgeTighten);',
        '    sampleUv = tightenStep(sampleUv, srcPx * 0.52, srcPx * 0.65, uEdgeTighten * 0.82);',
        '  }',
        '  vec3 color = texture(uTex, sampleUv).rgb;',
        '  float lC = getLuma(color);',
        '  vec2 rFine = px * mix(1.0, scaleFactor, 0.58);',
        '  float lN = getLuma(texture(uTex, sampleUv + vec2(0.0, -rFine.y)).rgb);',
        '  float lS = getLuma(texture(uTex, sampleUv + vec2(0.0, rFine.y)).rgb);',
        '  float lW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, 0.0)).rgb);',
        '  float lE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, 0.0)).rgb);',
        '  float lNW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, -rFine.y)).rgb);',
        '  float lNE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, -rFine.y)).rgb);',
        '  float lSW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, rFine.y)).rgb);',
        '  float lSE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, rFine.y)).rgb);',
        '  float minL = min(lC, min(min(min(lN, lS), min(lW, lE)), min(min(lNW, lNE), min(lSW, lSE))));',
        '  float maxL = max(lC, max(max(max(lN, lS), max(lW, lE)), max(max(lNW, lNE), max(lSW, lSE))));',
        '  float headroom = clamp(min(lC, 1.0 - lC) * 4.5, 0.25, 1.0);',
        '  float lumaDelta = 0.0;',
        '  if (uFineSharp > 0.01) {',
        '    float fineAvg = ((lN + lS + lW + lE) * 2.0 + (lNW + lNE + lSW + lSE)) / 12.0;',
        '    float rawFine = lC - fineAvg;',
        '    float fineMask = smoothstep(0.002, 0.018, abs(rawFine));',
        '    float fineBoost = rawFine * (1.18 * uFineSharp * fineMask * headroom);',
        '    float finePad = 0.095 * uFineSharp;',
        '    float fineTarget = clamp(lC + fineBoost, max(0.0, minL - finePad), min(1.0, maxL + finePad));',
        '    lumaDelta += (fineTarget - lC);',
        '  }',
        '  if (uMedClarity > 0.01) {',
        '    vec2 m = px * clamp(scaleFactor * 1.55, 2.0, 4.2);',
        '    float lMC1 = getLuma(texture(uTex, sampleUv + vec2(-m.x, 0.0)).rgb);',
        '    float lMC2 = getLuma(texture(uTex, sampleUv + vec2(m.x, 0.0)).rgb);',
        '    float lMC3 = getLuma(texture(uTex, sampleUv + vec2(0.0, -m.y)).rgb);',
        '    float lMC4 = getLuma(texture(uTex, sampleUv + vec2(0.0, m.y)).rgb);',
        '    float lMD1 = getLuma(texture(uTex, sampleUv + vec2(-m.x, -m.y) * 0.72).rgb);',
        '    float lMD2 = getLuma(texture(uTex, sampleUv + vec2(m.x, -m.y) * 0.72).rgb);',
        '    float lMD3 = getLuma(texture(uTex, sampleUv + vec2(-m.x, m.y) * 0.72).rgb);',
        '    float lMD4 = getLuma(texture(uTex, sampleUv + vec2(m.x, m.y) * 0.72).rgb);',
        '    float medAvg = (lMC1 + lMC2 + lMC3 + lMC4 + lMD1 + lMD2 + lMD3 + lMD4) * 0.125;',
        '    float rawMed = lC - medAvg;',
        '    float medMask = smoothstep(0.0025, 0.024, abs(rawMed)) * headroom;',
        '    lumaDelta += clamp(rawMed * uMedClarity * medMask, -0.16, 0.16);',
        '  }',
        '  if (abs(lumaDelta) > 1e-4) {',
        '    vec3 additive = clamp(color + vec3(lumaDelta), 0.0, 1.0);',
        '    float ratio = clamp((lC + lumaDelta) / max(lC, 0.02), 0.52, 1.62);',
        '    vec3 scaled = clamp(color * ratio, 0.0, 1.0);',
        '    color = mix(additive, scaled, smoothstep(0.03, 0.14, lC));',
        '  }',
        '  if (uPolish > 0.005) {',
        '    vec3 sCurve = color * color * (3.0 - 2.0 * color);',
        '    color = mix(color, sCurve, uPolish);',
        '    float finalL = getLuma(color);',
        '    float satScale = 1.0 + (uPolish * 0.85) * (1.0 - abs(finalL * 2.0 - 1.0));',
        '    color = clamp(vec3(finalL) + (color - vec3(finalL)) * satScale, 0.0, 1.0);',
        '  }',
        '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
        '}',
      ].join('\\n');

      const compileShader = (glCtx, type, source) => {
        const sh = glCtx.createShader(type);
        if (!sh) return null;
        glCtx.shaderSource(sh, source);
        glCtx.compileShader(sh);
        if (!glCtx.getShaderParameter(sh, glCtx.COMPILE_STATUS)) {
          try { console.warn('Love Flix shader error:', glCtx.getShaderInfoLog(sh)); } catch {}
          glCtx.deleteShader(sh);
          return null;
        }
        return sh;
      };

      const buildProgram = (glCtx, vsSrc, fsSrc) => {
        const vs = compileShader(glCtx, glCtx.VERTEX_SHADER, vsSrc);
        const fs = compileShader(glCtx, glCtx.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) return null;
        const prog = glCtx.createProgram();
        glCtx.attachShader(prog, vs);
        glCtx.attachShader(prog, fs);
        glCtx.bindAttribLocation(prog, 0, 'aPos');
        glCtx.linkProgram(prog);
        glCtx.deleteShader(vs);
        glCtx.deleteShader(fs);
        if (!glCtx.getProgramParameter(prog, glCtx.LINK_STATUS)) {
          try { console.warn('Love Flix program link error:', glCtx.getProgramInfoLog(prog)); } catch {}
          glCtx.deleteProgram(prog);
          return null;
        }
        return prog;
      };

      const ensureWebGlFbo = (w, h) => {
        if (!gl || !glFbo || !glFboTex) return false;
        if (glFboW === w && glFboH === h) return true;
        glFboW = w;
        glFboH = h;
        gl.bindTexture(gl.TEXTURE_2D, glFboTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
        const fboOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!fboOk) {
          gl = null;
          glVao = null;
          glProg1 = null;
          glProg2 = null;
          glFbo = null;
          glFboTex = null;
          glFboW = 0;
          glFboH = 0;
          try {
            ctx2d = renderCanvas.getContext('2d', { alpha: false });
            if (ctx2d) glUse2dFallback = true;
          } catch {}
          return false;
        }
        return true;
      };

      const ensureWebGlPipeline = () => {
        if (glBlockedByCors || !renderCanvas) return false;
        if (gl && glProg1 && glProg2 && glTex && glFbo) return true;
        if (glInitTried && !gl && !glUse2dFallback) return false;
        if (!glInitTried) {
          glInitTried = true;
          try {
            const ctx = renderCanvas.getContext('webgl2', {
              alpha: false,
              antialias: false,
              depth: false,
              stencil: false,
              powerPreference: 'high-performance',
              preserveDrawingBuffer: false,
            });
            if (ctx) {
              const p1 = buildProgram(ctx, VS_FLIP_SRC, FS_PASS1_SRC);
              const p2 = buildProgram(ctx, VS_PASS_SRC, FS_PASS2_SRC);
              if (p1 && p2) {
                const vao = typeof ctx.createVertexArray === 'function' ? ctx.createVertexArray() : null;
                if (vao) ctx.bindVertexArray(vao);
                const buf = ctx.createBuffer();
                ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
                ctx.bufferData(
                  ctx.ARRAY_BUFFER,
                  new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
                  ctx.STATIC_DRAW
                );
                ctx.enableVertexAttribArray(0);
                ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
                if (vao) ctx.bindVertexArray(null);

                const tex = ctx.createTexture();
                ctx.bindTexture(ctx.TEXTURE_2D, tex);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

                const fboTex = ctx.createTexture();
                ctx.bindTexture(ctx.TEXTURE_2D, fboTex);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
                ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

                const fbo = ctx.createFramebuffer();
                ctx.bindFramebuffer(ctx.FRAMEBUFFER, fbo);
                ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, fboTex, 0);
                ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);

                gl = ctx;
                glVao = vao;
                glProg1 = p1;
                glProg2 = p2;
                glTex = tex;
                glFbo = fbo;
                glFboTex = fboTex;
                glFboW = 0;
                glFboH = 0;
                glLoc1 = {
                  uTex: ctx.getUniformLocation(p1, 'uTex'),
                  uSrcSize: ctx.getUniformLocation(p1, 'uSrcSize'),
                  uDstSize: ctx.getUniformLocation(p1, 'uDstSize'),
                  uDeblock: ctx.getUniformLocation(p1, 'uDeblock'),
                  uSrcSharpen: ctx.getUniformLocation(p1, 'uSrcSharpen'),
                  uAntiRing: ctx.getUniformLocation(p1, 'uAntiRing'),
                  uDownscale: ctx.getUniformLocation(p1, 'uDownscale'),
                };
                glLoc2 = {
                  uTex: ctx.getUniformLocation(p2, 'uTex'),
                  uSrcSize: ctx.getUniformLocation(p2, 'uSrcSize'),
                  uDstSize: ctx.getUniformLocation(p2, 'uDstSize'),
                  uEdgeTighten: ctx.getUniformLocation(p2, 'uEdgeTighten'),
                  uFineSharp: ctx.getUniformLocation(p2, 'uFineSharp'),
                  uMedClarity: ctx.getUniformLocation(p2, 'uMedClarity'),
                  uPolish: ctx.getUniformLocation(p2, 'uPolish'),
                };
                renderCanvas.addEventListener('webglcontextlost', (e) => {
                  e.preventDefault();
                  gl = null;
                  glVao = null;
                  glProg1 = null;
                  glProg2 = null;
                  glTex = null;
                  glFbo = null;
                  glFboTex = null;
                  glFboW = 0;
                  glFboH = 0;
                  glInitTried = false;
                });
                return true;
              }
            }
          } catch {
            gl = null;
          }
          try {
            ctx2d = renderCanvas.getContext('2d', { alpha: false });
            if (ctx2d) {
              glUse2dFallback = true;
              return true;
            }
          } catch {}
          return false;
        }
        return glUse2dFallback && Boolean(ctx2d);
      };

      const computePipelineParams = () => {
        const natW = video.videoWidth || 0;
        const natH = video.videoHeight || 0;
        if (!natW || !natH || glBlockedByCors || document.pictureInPictureElement === video) {
          return {
            active: false,
            outW: natW,
            outH: natH,
            deblock: 0,
            srcSharpen: 0,
            edgeTighten: 0,
            fineSharp: 0,
            medClarity: 0,
            polish: 0,
            antiRing: 0.62,
            downscale: 0,
          };
        }
        const { outW, outH } = computeTargetDimensions(natW, natH, qualityPref);
        if (qualityPref === 'auto' && natH >= 720) {
          return {
            active: false,
            outW: natW,
            outH: natH,
            deblock: 0,
            srcSharpen: 0,
            edgeTighten: 0,
            fineSharp: 0,
            medClarity: 0,
            polish: 0,
            antiRing: 0.62,
            downscale: 0,
          };
        }
        const ratio = outH / natH;
        let deblock = 0;
        let srcSharpen = 0;
        let edgeTighten = 0;
        let fineSharp = 0;
        let medClarity = 0;
        let polish = 0;
        let antiRing = 0.62;
        let downscale = 0;

        if (ratio < 0.88) {
          downscale = 1;
          if (qualityPref === '720p') {
            fineSharp = 0.16;
          }
        } else if (qualityPref === '1080p') {
          if (natH <= 540) {
            deblock = 0.22;
            srcSharpen = 1.05;
            edgeTighten = 1.35;
            fineSharp = 1.08;
            medClarity = 0.82;
            polish = 0.11;
            antiRing = 0.56;
          } else if (natH < 1000) {
            deblock = 0.18;
            srcSharpen = 0.88;
            edgeTighten = 1.15;
            fineSharp = 0.92;
            medClarity = 0.66;
            polish = 0.09;
            antiRing = 0.62;
          } else {
            deblock = 0.12;
            srcSharpen = 0.65;
            edgeTighten = 0.82;
            fineSharp = 0.78;
            medClarity = 0.50;
            polish = 0.08;
            antiRing = 0.72;
          }
        } else if (qualityPref === 'auto') {
          deblock = 0.08;
          srcSharpen = 0.14;
          edgeTighten = 0.12;
          fineSharp = 0.12;
          medClarity = 0.0;
          polish = 0.0;
          antiRing = 0.74;
        } else if (outH >= 720) {
          deblock = 0.12;
          srcSharpen = 0.42;
          edgeTighten = 0.45;
          fineSharp = 0.38;
          medClarity = 0.22;
          polish = 0.03;
        } else if (natH < outH) {
          deblock = 0.10;
          srcSharpen = 0.22;
          edgeTighten = 0.22;
          fineSharp = 0.20;
          medClarity = 0.08;
        }
        return { active: true, outW, outH, deblock, srcSharpen, edgeTighten, fineSharp, medClarity, polish, antiRing, downscale };
      };

      const drawProcessedVideoFrame = () => {
        if (!lastPipelineParams.active || glBlockedByCors) return false;
        if ((video.videoWidth || 0) <= 0 || (video.videoHeight || 0) <= 0 || video.readyState < 2) return false;
        if (!ensureWebGlPipeline()) return false;
        const natW = video.videoWidth;
        const natH = video.videoHeight;
        const outW = lastPipelineParams.outW;
        const outH = lastPipelineParams.outH;
        if (renderCanvas.width !== outW || renderCanvas.height !== outH) {
          renderCanvas.width = outW;
          renderCanvas.height = outH;
        }
        try {
          if (glUse2dFallback && ctx2d) {
            ctx2d.imageSmoothingEnabled = true;
            ctx2d.imageSmoothingQuality = lastPipelineParams.downscale ? 'low' : 'high';
            ctx2d.filter = qualityPref === '1080p' ? 'contrast(1.1) saturate(1.08) brightness(1.02)' : 'none';
            ctx2d.drawImage(video, 0, 0, outW, outH);
            lastDrawnTime = video.currentTime || 0;
            return true;
          }
          if (!ensureWebGlFbo(outW, outH)) {
            if (glUse2dFallback && ctx2d) {
              ctx2d.imageSmoothingEnabled = true;
              ctx2d.imageSmoothingQuality = lastPipelineParams.downscale ? 'low' : 'high';
              ctx2d.drawImage(video, 0, 0, outW, outH);
              lastDrawnTime = video.currentTime || 0;
              return true;
            }
            return false;
          }

          if (glVao) gl.bindVertexArray(glVao);

          // Pass 1: Bilateral Deblock + Source-Scale De-Blur + Catmull-Rom Bicubic -> FBO
          gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
          gl.viewport(0, 0, outW, outH);
          gl.useProgram(glProg1);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, glTex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
          gl.uniform1i(glLoc1.uTex, 0);
          gl.uniform2f(glLoc1.uSrcSize, natW, natH);
          gl.uniform2f(glLoc1.uDstSize, outW, outH);
          gl.uniform1f(glLoc1.uDeblock, lastPipelineParams.deblock);
          gl.uniform1f(glLoc1.uSrcSharpen, lastPipelineParams.srcSharpen);
          gl.uniform1f(glLoc1.uAntiRing, lastPipelineParams.antiRing);
          gl.uniform1f(glLoc1.uDownscale, lastPipelineParams.downscale);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          // Pass 2: Iterative Sobel Edge Tightening + Dual-Band Restoration + Cinema Polish -> Canvas
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, outW, outH);
          gl.useProgram(glProg2);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, glFboTex);
          gl.uniform1i(glLoc2.uTex, 0);
          gl.uniform2f(glLoc2.uSrcSize, natW, natH);
          gl.uniform2f(glLoc2.uDstSize, outW, outH);
          gl.uniform1f(glLoc2.uEdgeTighten, lastPipelineParams.edgeTighten);
          gl.uniform1f(glLoc2.uFineSharp, lastPipelineParams.fineSharp);
          gl.uniform1f(glLoc2.uMedClarity, lastPipelineParams.medClarity);
          gl.uniform1f(glLoc2.uPolish, lastPipelineParams.polish);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          if (glVao) gl.bindVertexArray(null);
          lastDrawnTime = video.currentTime || 0;
          return true;
        } catch (err) {
          if (err && (err.name === 'SecurityError' || String(err).includes('tainted'))) {
            glBlockedByCors = true;
            deactivateCanvasPipeline();
          }
          return false;
        }
      };

      const stopCanvasLoop = () => {
        glLoopActive = false;
        if (glScheduleHandle) {
          try { cancelAnimationFrame(glScheduleHandle); } catch {}
          glScheduleHandle = 0;
        }
        if (glRvfcHandle && typeof video.cancelVideoFrameCallback === 'function') {
          try { video.cancelVideoFrameCallback(glRvfcHandle); } catch {}
          glRvfcHandle = 0;
        }
      };

      const deactivateCanvasPipeline = () => {
        stopCanvasLoop();
        if (renderCanvas) renderCanvas.classList.remove('active');
        video.style.filter = '';
        renderActiveSubtitleCues();
      };

      const armRvfcProbe = () => {
        if (!glLoopActive || typeof video.requestVideoFrameCallback !== 'function') return;
        glRvfcHandle = video.requestVideoFrameCallback(() => {
          hasNewRvfcFrame = true;
          if (glLoopActive) armRvfcProbe();
        });
      };

      const scheduleNextFrame = () => {
        if (!glLoopActive || !lastPipelineParams.active || document.hidden || video.paused || video.ended) {
          stopCanvasLoop();
          return;
        }
        glScheduleHandle = requestAnimationFrame(() => {
          if (!glLoopActive) return;
          const ct = video.currentTime || 0;
          if (hasNewRvfcFrame || Math.abs(ct - lastDrawnTime) > 0.0005 || !renderCanvas.classList.contains('active')) {
            hasNewRvfcFrame = false;
            if (drawProcessedVideoFrame() && !renderCanvas.classList.contains('active')) {
              renderCanvas.classList.add('active');
              syncMediaSurfaceOpacity(getEffectiveTrimStart() > 0 && !trimRevealDone ? '0' : '1');
              applySmartVideoScale();
              renderActiveSubtitleCues();
            }
          }
          scheduleNextFrame();
        });
      };

      const configureQualityEngine = () => {
        lastPipelineParams = computePipelineParams();
        lastEffectiveOutH = lastPipelineParams.outH || (video.videoHeight || 0);
        if (!lastPipelineParams.active) {
          deactivateCanvasPipeline();
          return;
        }
        if (renderCanvas.width !== lastPipelineParams.outW || renderCanvas.height !== lastPipelineParams.outH) {
          renderCanvas.width = lastPipelineParams.outW;
          renderCanvas.height = lastPipelineParams.outH;
        }
        const ok = drawProcessedVideoFrame();
        if (ok) {
          renderCanvas.classList.add('active');
          syncMediaSurfaceOpacity(getEffectiveTrimStart() > 0 && !trimRevealDone ? '0' : '1');
          applySmartVideoScale();
          renderActiveSubtitleCues();
        }
        if (glBlockedByCors) {
          const boostContrast = qualityPref === '1080p' ? 'contrast(1.1) saturate(1.08)' : '';
          video.style.filter = boostContrast;
          renderCanvas.classList.remove('active');
          renderActiveSubtitleCues();
          return;
        }
        if (!video.paused && !video.ended && !document.hidden && !glLoopActive) {
          glLoopActive = true;
          hasNewRvfcFrame = true;
          armRvfcProbe();
          scheduleNextFrame();
        }
      };

      const findBestHlsLevelForPref = (levels, pref) => {
        if (!Array.isArray(levels) || levels.length === 0) return { targetIdx: -1, capIdx: -1 };
        const entries = levels.map((lvl, idx) => ({
          idx,
          h: Number(lvl && lvl.height) || 0,
          bw: Number(lvl && lvl.bitrate) || 0,
        }));
        const hasHeights = entries.some((e) => e.h > 0);
        if (pref === 'auto') {
          if (!hasHeights) return { targetIdx: -1, capIdx: -1 };
          const under1080 = entries.filter((e) => e.h > 0 && e.h <= 1080);
          under1080.sort((a, b) => b.h - a.h || b.bw - a.bw);
          const capIdx = under1080.length > 0 && under1080.length < entries.length ? under1080[0].idx : -1;
          return { targetIdx: -1, capIdx };
        }
        if (pref === 'saver') {
          const sortedLow = entries.slice().sort((a, b) => (a.h || 9999) - (b.h || 9999) || a.bw - b.bw);
          const minIdx = sortedLow[0] ? sortedLow[0].idx : 0;
          return { targetIdx: minIdx, capIdx: minIdx };
        }
        const targetH = parseInt(pref, 10) || 1080;
        if (!hasHeights) {
          const byBw = entries.slice().sort((a, b) => b.bw - a.bw);
          if (byBw.length === 1) return { targetIdx: byBw[0].idx, capIdx: byBw[0].idx };
          if (targetH >= 1080) return { targetIdx: byBw[0].idx, capIdx: byBw[0].idx };
          if (targetH >= 720) {
            const pick = byBw[Math.min(byBw.length - 1, Math.floor(byBw.length * 0.35))];
            return { targetIdx: pick.idx, capIdx: pick.idx };
          }
          if (targetH >= 480) {
            const pick = byBw[Math.min(byBw.length - 1, Math.floor(byBw.length * 0.65))];
            return { targetIdx: pick.idx, capIdx: pick.idx };
          }
          const lowPick = byBw[byBw.length - 1];
          return { targetIdx: lowPick.idx, capIdx: lowPick.idx };
        }
        const atOrBelow = entries.filter((e) => e.h > 0 && e.h <= targetH);
        atOrBelow.sort((a, b) => b.h - a.h || b.bw - a.bw);
        if (atOrBelow.length > 0) {
          return { targetIdx: atOrBelow[0].idx, capIdx: atOrBelow[0].idx };
        }
        const above = entries.filter((e) => e.h > targetH);
        above.sort((a, b) => a.h - b.h || a.bw - b.bw);
        if (above.length > 0) {
          return { targetIdx: above[0].idx, capIdx: above[0].idx };
        }
        return { targetIdx: -1, capIdx: -1 };
      };

      const applyQualitySelection = (nextPref, notifyParent) => {
        qualityPref = normalizeQualityPref(nextPref);
        if (activeHls && Array.isArray(activeHls.levels) && activeHls.levels.length > 0) {
          const picked = findBestHlsLevelForPref(activeHls.levels, qualityPref);
          activeHls.autoLevelCapping = picked.capIdx;
          if (activeHls.currentLevel !== picked.targetIdx) {
            activeHls.currentLevel = picked.targetIdx;
          }
        }
        configureQualityEngine();
        if (notifyParent) {
          postToParent({ type: 'LOVEFLIX_QUALITY_CHANGE', qualityPref });
          const hudLabels = {
            auto: 'Qualidade: Automática',
            '1080p': '1080p Full HD ativa',
            '720p': 'Qualidade: 720p HD',
            '480p': 'Qualidade: 480p',
            '360p': 'Qualidade: 360p',
            saver: 'Qualidade Baixa (Economia)',
          };
          flashHud(hudFlashCenter, hudLabels[qualityPref] || 'Qualidade atualizada');
        }
        if (settingsOpen) renderSettingsBody();
      };

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          stopCanvasLoop();
        } else {
          configureQualityEngine();
        }
      });
      window.addEventListener('resize', () => {
        if (qualityPref === 'auto') configureQualityEngine();
      });

      const getCurrentQualityText = () => {
        const natH = video.videoHeight || 0;
        const outH = lastEffectiveOutH || natH;
        if (qualityPref === 'saver') return 'Baixa';
        if (qualityPref === '1080p') return '1080p';
        if (qualityPref === '720p') return '720p';
        if (qualityPref === '480p') return '480p';
        if (qualityPref === '360p') return '360p';
        if (outH > 0) return 'Automática (' + outH + 'p)';
        if (activeHls && Array.isArray(activeHls.levels) && activeHls.levels.length > 0) {
          const autoLvl = activeHls.loadLevel >= 0 ? activeHls.levels[activeHls.loadLevel] : null;
          if (autoLvl && autoLvl.height) {
            return 'Automática (' + Math.min(1080, Number(autoLvl.height)) + 'p)';
          }
        }
        return 'Automática';
      };

      const getCurrentSubText = () => {
        const textTracks = video.textTracks;
        if (!textTracks || textTracks.length === 0) return 'Desativadas';
        for (let i = 0; i < textTracks.length; i++) {
          if (textTracks[i].mode === 'showing') {
            return formatSubTrackLabel(textTracks[i], i);
          }
        }
        return 'Desativadas';
      };

      const getCurrentAudioText = () => {
        if (activeHls && Array.isArray(activeHls.audioTracks) && activeHls.audioTracks.length > 0) {
          const cur = activeHls.audioTracks[activeHls.audioTrack] || activeHls.audioTracks[0];
          if (cur) return formatAudioTrackLabel(cur, activeHls.audioTrack || 0);
        }
        return audioPref === 'original' ? 'Áudio Original' : 'Português (BR)';
      };

      const getCurrentScreenText = () => {
        if (document.pictureInPictureElement) return 'Picture-in-Picture';
        const inFs = isParentFullscreen || Boolean(document.fullscreenElement);
        return inFs ? 'Tela cheia' : 'Tela normal';
      };

      const updateControlIcons = () => {
        const paused = Boolean(video.paused && !gatePaused);
        centerPlayBtn.innerHTML = ICON_PLAY_LG;
        centerPlayBtn.classList.toggle('visible', paused && !tapPlay.classList.contains('visible') && !settingsOpen && controlsVisible);
        playPauseBtn.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
        const muted = video.muted || video.volume === 0;
        muteBtn.innerHTML = muted ? ICON_VOL_OFF : ICON_VOL_ON;
        volRange.value = String(muted ? 0 : video.volume);
        const inFs = isParentFullscreen || Boolean(document.fullscreenElement);
        const fsSvg = inFs ? ICON_FS_EXIT : ICON_FS_ENTER;
        topFsBtn.innerHTML = fsSvg;
        fsToggleBtn.innerHTML = fsSvg;
        pipBtn.classList.toggle('active', Boolean(document.pictureInPictureElement));
      };

      const updateTimelineUI = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        const trim = getEffectiveTrimStart();
        const logicalDur = toLogicalDuration(dur);
        const ct = video.currentTime || 0;
        const logicalCt = toLogicalTime(ct);
        timeReadout.textContent = formatClock(logicalCt) + ' / ' + formatClock(logicalDur);
        if (!isSeekingScrubber && logicalDur > 0) {
          const pct = Math.max(0, Math.min(100, (logicalCt / logicalDur) * 100));
          scrubberProgress.style.width = pct + '%';
          scrubberThumb.style.left = pct + '%';
        }
        if (logicalDur > 0) {
          const ahead = getBufferedAhead();
          const bufPct = Math.max(0, Math.min(100, ((Math.max(0, ct - trim) + ahead) / logicalDur) * 100));
          scrubberBuffered.style.width = bufPct + '%';
        }
      };

      const flashHud = (el, text) => {
        if (!el) return;
        if (text) el.textContent = text;
        el.classList.add('show');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('show'), 950);
      };

      const createRadioRow = (label, isSelected, opts) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'radio-row' + (isSelected ? ' selected' : '');
        const left = document.createElement('span');
        left.className = 'radio-row-left';
        const dot = document.createElement('span');
        dot.className = 'radio-dot';
        const lbl = document.createElement('span');
        lbl.className = 'radio-label';
        lbl.textContent = label;
        left.appendChild(dot);
        left.appendChild(lbl);
        if (opts && opts.hdBadge) {
          const hd = document.createElement('span');
          hd.className = 'pill-hd';
          hd.textContent = 'HD';
          left.appendChild(hd);
        }
        if (opts && opts.leafBadge) {
          const lf = document.createElement('span');
          lf.innerHTML = ICON_LEAF;
          left.appendChild(lf);
        }
        btn.appendChild(left);
        if (opts && opts.recommended) {
          const rec = document.createElement('span');
          rec.className = 'pill-rec';
          rec.textContent = 'Recomendado';
          btn.appendChild(rec);
        }
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (opts && typeof opts.onClick === 'function') opts.onClick();
        });
        return btn;
      };

      const openSettingsView = (viewName) => {
        settingsView = viewName || 'main';
        renderSettingsBody();
      };

      const openSettingsPanel = (viewName) => {
        settingsOpen = true;
        settingsView = viewName || 'main';
        settingsPanel.classList.add('open');
        settingsBtn.classList.add('active');
        settingsTriggerWrap.classList.add('open');
        setControlsVisible(true, false);
        updateControlIcons();
        renderSettingsBody();
      };

      const closeSettingsPanel = () => {
        settingsOpen = false;
        settingsView = 'main';
        settingsPanel.classList.remove('open');
        settingsBtn.classList.remove('active');
        settingsTriggerWrap.classList.remove('open');
        updateControlIcons();
        if (controlsVisible && !video.paused) bumpControls();
      };

      const toggleSettingsPanel = () => {
        if (settingsOpen) closeSettingsPanel();
        else openSettingsPanel('main');
      };

      const renderSettingsBody = () => {
        panelBody.innerHTML = '';
        const isSub = settingsView !== 'main';
        panelBackBtn.style.display = isSub ? 'inline-flex' : 'none';

        if (settingsView === 'main') {
          panelHeaderIcon.innerHTML = ICON_GEAR;
          panelHeaderIcon.className = 'panel-icon';
          panelHeaderTitle.textContent = 'Configurações';

          const items = [
            { id: 'quality', icon: ICON_HD, label: 'Qualidade', val: getCurrentQualityText(), highlight: true },
            { id: 'speed', icon: ICON_SPEED, label: 'Velocidade', val: String(video.playbackRate || 1) + 'x' },
            { id: 'subtitles', icon: ICON_CC, label: 'Legendas', val: getCurrentSubText() },
            { id: 'audio', icon: ICON_VOL_ON, label: 'Áudio', val: getCurrentAudioText() },
            { id: 'screen', icon: ICON_SCREEN, label: 'Tela', val: getCurrentScreenText() },
            { id: 'info', icon: ICON_INFO, label: 'Informações', val: '' },
          ];
          items.forEach((item) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'menu-row' + (item.highlight ? ' highlight' : '');
            const left = document.createElement('span');
            left.className = 'menu-row-left';
            const ico = document.createElement('span');
            ico.className = 'menu-row-icon';
            ico.innerHTML = item.icon;
            const lbl = document.createElement('span');
            lbl.className = 'menu-row-label';
            lbl.textContent = item.label;
            left.appendChild(ico);
            left.appendChild(lbl);

            const right = document.createElement('span');
            right.className = 'menu-row-right';
            if (item.val) {
              const vSpan = document.createElement('span');
              vSpan.className = 'menu-row-val';
              vSpan.textContent = item.val;
              right.appendChild(vSpan);
            }
            const chev = document.createElement('span');
            chev.innerHTML = ICON_CHEVRON_RIGHT;
            right.appendChild(chev);

            row.appendChild(left);
            row.appendChild(right);
            row.addEventListener('click', (ev) => {
              ev.stopPropagation();
              openSettingsView(item.id);
            });
            panelBody.appendChild(row);
          });
          return;
        }

        if (settingsView === 'quality') {
          panelHeaderIcon.innerHTML = ICON_HD;
          panelHeaderIcon.className = 'panel-icon accent';
          panelHeaderTitle.textContent = 'Qualidade de Vídeo';

          QUALITY_TIERS.forEach((tier) => {
            panelBody.appendChild(
              createRadioRow(tier.label, qualityPref === tier.id, {
                recommended: Boolean(tier.recommended),
                hdBadge: Boolean(tier.hdBadge),
                leafBadge: Boolean(tier.leafBadge),
                onClick: () => {
                  applyQualitySelection(tier.id, true);
                },
              })
            );
          });

          const natH = video.videoHeight || 0;
          const outH = lastEffectiveOutH || natH;
          if (natH > 0) {
            const note = document.createElement('p');
            note.className = 'muted-note';
            if (qualityPref === '1080p') {
              note.textContent = natH < 1000
                ? 'Super-Resolução ativa: ' + natH + 'p → 1080p Full HD'
                : '1080p Full HD (reconstrução e nitidez ativa)';
            } else if (qualityPref === 'auto') {
              note.textContent = outH > natH
                ? 'Ajuste automático: ' + natH + 'p → ' + outH + 'p'
                : 'Resolução automática: ' + natH + 'p';
            } else if (qualityPref === 'saver') {
              note.textContent = 'Modo econômico ativo (' + outH + 'p)';
            } else {
              note.textContent = outH > natH
                ? 'Aprimorado para ' + outH + 'p (fonte ' + natH + 'p)'
                : 'Resolução real ativa: ' + outH + 'p';
            }
            panelBody.appendChild(note);
          }
          return;
        }

        if (settingsView === 'speed') {
          panelHeaderIcon.innerHTML = ICON_SPEED;
          panelHeaderIcon.className = 'panel-icon accent';
          panelHeaderTitle.textContent = 'Velocidade de Reprodução';
          const speeds = [
            { rate: 1, label: '1.0x (Normal)' },
            { rate: 0.5, label: '0.5x' },
            { rate: 0.75, label: '0.75x' },
            { rate: 1.25, label: '1.25x' },
            { rate: 1.5, label: '1.5x' },
            { rate: 2, label: '2.0x' },
          ];
          speeds.forEach((sp) => {
            const sel = Math.abs((video.playbackRate || 1) - sp.rate) < 0.03;
            panelBody.appendChild(
              createRadioRow(sp.label, sel, {
                onClick: () => {
                  try { video.playbackRate = sp.rate; } catch {}
                  renderSettingsBody();
                },
              })
            );
          });
          return;
        }

        if (settingsView === 'subtitles') {
          panelHeaderIcon.innerHTML = ICON_CC;
          panelHeaderIcon.className = 'panel-icon';
          panelHeaderTitle.textContent = 'Legendas';

          const textTracks = video.textTracks;
          let activeIdx = -1;
          if (textTracks) {
            for (let i = 0; i < textTracks.length; i++) {
              if (textTracks[i].mode === 'showing') {
                activeIdx = i;
                break;
              }
            }
          }

          panelBody.appendChild(
            createRadioRow('Desativadas', activeIdx === -1, {
              onClick: () => {
                subPref = 'off';
                selectedManualSubIdx = null;
                syncSubtitleTrackMode();
                renderSettingsBody();
              },
            })
          );

          if (textTracks && textTracks.length > 0) {
            for (let i = 0; i < textTracks.length; i++) {
              const trackIdx = i;
              panelBody.appendChild(
                createRadioRow(formatSubTrackLabel(textTracks[i], i), activeIdx === i, {
                  onClick: () => {
                    subPref = 'always';
                    selectedManualSubIdx = trackIdx;
                    syncSubtitleTrackMode();
                    renderSettingsBody();
                  },
                })
              );
            }
          } else {
            const note = document.createElement('p');
            note.className = 'muted-note';
            note.textContent = 'Nenhuma faixa de legenda externa disponível neste vídeo.';
            panelBody.appendChild(note);
          }
          return;
        }

        if (settingsView === 'audio') {
          panelHeaderIcon.innerHTML = ICON_VOL_ON;
          panelHeaderIcon.className = 'panel-icon';
          panelHeaderTitle.textContent = 'Áudio';

          const hlsAudio = (activeHls && Array.isArray(activeHls.audioTracks)) ? activeHls.audioTracks : [];
          if (hlsAudio.length > 1) {
            hlsAudio.forEach((tr, idx) => {
              const sel = activeHls.audioTrack === idx;
              panelBody.appendChild(
                createRadioRow(formatAudioTrackLabel(tr, idx), sel, {
                  onClick: () => {
                    activeHls.audioTrack = idx;
                    syncSubtitleTrackMode();
                    renderSettingsBody();
                  },
                })
              );
            });
          } else {
            panelBody.appendChild(
              createRadioRow('Português (BR)', audioPref !== 'original', {
                onClick: () => {
                  if (audioPref !== 'pt') {
                    audioPref = 'pt';
                    postToParent({ type: 'LOVEFLIX_AUDIO_CHANGE', audioPref: 'pt' });
                  }
                  renderSettingsBody();
                },
              })
            );
            panelBody.appendChild(
              createRadioRow('Áudio Original', audioPref === 'original', {
                onClick: () => {
                  if (audioPref !== 'original') {
                    audioPref = 'original';
                    postToParent({ type: 'LOVEFLIX_AUDIO_CHANGE', audioPref: 'original' });
                  }
                  renderSettingsBody();
                },
              })
            );
          }
          return;
        }

        if (settingsView === 'screen') {
          panelHeaderIcon.innerHTML = ICON_SCREEN;
          panelHeaderIcon.className = 'panel-icon';
          panelHeaderTitle.textContent = 'Tela';

          const inFs = isParentFullscreen || Boolean(document.fullscreenElement);
          const inPip = Boolean(document.pictureInPictureElement);

          panelBody.appendChild(
            createRadioRow('Tela cheia', inFs && !inPip, {
              onClick: () => {
                userFillOverride = 'fill';
                applySmartVideoScale();
                if (!inFs) triggerFullscreen();
                renderSettingsBody();
              },
            })
          );
          panelBody.appendChild(
            createRadioRow('Modo Picture-in-Picture', inPip, {
              onClick: () => {
                triggerPictureInPicture();
                setTimeout(() => { if (settingsOpen) renderSettingsBody(); }, 250);
              },
            })
          );
          panelBody.appendChild(
            createRadioRow('Tela normal', !inFs && !inPip, {
              onClick: () => {
                userFillOverride = 'contain';
                applySmartVideoScale();
                if (inFs) triggerFullscreen();
                renderSettingsBody();
              },
            })
          );
          return;
        }

        if (settingsView === 'info') {
          panelHeaderIcon.innerHTML = ICON_INFO;
          panelHeaderIcon.className = 'panel-icon';
          panelHeaderTitle.textContent = 'Informações';

          const card = document.createElement('div');
          card.className = 'info-card';

          const posterWrap = document.createElement('div');
          posterWrap.className = 'info-poster-wrap';
          if (mediaMeta.poster) {
            const img = document.createElement('img');
            img.className = 'info-poster';
            img.src = mediaMeta.poster;
            img.alt = mediaMeta.title || 'Capa';
            img.onerror = () => {
              posterWrap.innerHTML = '<svg class="info-poster-fallback" viewBox="0 0 36 34" fill="none"><path d="M18 32.2C18 32.2 2.4 22.1 2.4 10.9C2.4 5.7 6.5 1.8 11.4 1.8C14.3 1.8 16.8 3.2 18 5.4C19.2 3.2 21.7 1.8 24.6 1.8C29.5 1.8 33.6 5.7 33.6 10.9C33.6 22.1 18 32.2 18 32.2Z" fill="#E50914"/></svg>';
            };
            posterWrap.appendChild(img);
          } else {
            posterWrap.innerHTML = '<svg class="info-poster-fallback" viewBox="0 0 36 34" fill="none"><path d="M18 32.2C18 32.2 2.4 22.1 2.4 10.9C2.4 5.7 6.5 1.8 11.4 1.8C14.3 1.8 16.8 3.2 18 5.4C19.2 3.2 21.7 1.8 24.6 1.8C29.5 1.8 33.6 5.7 33.6 10.9C33.6 22.1 18 32.2 18 32.2Z" fill="#E50914"/></svg>';
          }

          const content = document.createElement('div');
          content.className = 'info-content';

          const tEl = document.createElement('div');
          tEl.className = 'info-title';
          tEl.textContent = mediaMeta.title || 'Love Flix';
          content.appendChild(tEl);

          if (mediaMeta.subtitle) {
            const sEl = document.createElement('div');
            sEl.className = 'info-sub';
            sEl.textContent = mediaMeta.subtitle;
            content.appendChild(sEl);
          }

          const stats = document.createElement('div');
          stats.className = 'info-stats';
          const durText = mediaMeta.duration || formatMinutesBadge(toLogicalDuration(video.duration));
          if (durText) {
            const durSpan = document.createElement('span');
            durSpan.className = 'info-stat-dur';
            durSpan.innerHTML = ICON_CLOCK;
            const durTxtNode = document.createElement('span');
            durTxtNode.textContent = durText;
            durSpan.appendChild(durTxtNode);
            stats.appendChild(durSpan);
          }
          const hdBadge = document.createElement('span');
          hdBadge.className = 'pill-hd';
          const infoH = lastEffectiveOutH || video.videoHeight || 1080;
          hdBadge.textContent = infoH >= 1080 ? 'FHD' : infoH >= 720 ? 'HD' : 'SD';
          stats.appendChild(hdBadge);
          if (mediaMeta.genres) {
            const gSpan = document.createElement('span');
            gSpan.className = 'info-genres';
            gSpan.textContent = mediaMeta.genres;
            stats.appendChild(gSpan);
          }
          content.appendChild(stats);

          const ovEl = document.createElement('p');
          ovEl.className = 'info-overview';
          ovEl.textContent = mediaMeta.overview || 'Reprodução em alta definição diretamente no player oficial da Love Flix.';
          content.appendChild(ovEl);

          card.appendChild(posterWrap);
          card.appendChild(content);
          panelBody.appendChild(card);
        }
      };

      const togglePlayPause = () => {
        if (video.paused || gatePaused) {
          userPaused = false;
          safePlay();
          bumpControls();
        } else {
          userPaused = true;
          gatePaused = false;
          try { video.pause(); } catch {}
          setControlsVisible(true, false);
        }
        updateControlIcons();
      };

      const seekRelative = (deltaSec) => {
        const trim = getEffectiveTrimStart();
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
        const base = Math.max(trim, video.currentTime || trim);
        const next = Math.max(trim, Math.min(dur, base + deltaSec));
        try { video.currentTime = next; } catch {}
        updateTimelineUI();
        flashHud(deltaSec < 0 ? seekFlashLeft : seekFlashRight, (deltaSec > 0 ? '+' : '') + deltaSec + 's');
        bumpControls();
      };

      const toggleFillMode = () => {
        const nextFill = !isFillActive();
        userFillOverride = nextFill ? 'fill' : 'contain';
        applySmartVideoScale();
        flashHud(hudFlashCenter, nextFill ? 'Tela completa' : 'Formato original');
        bumpControls();
      };

      const triggerFullscreen = () => {
        bumpControls();
        if (window.parent && window.parent !== window) {
          postToParent({ type: 'LOVEFLIX_TOGGLE_FULLSCREEN' });
          return;
        }
        try {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else if (stage.requestFullscreen) {
            stage.requestFullscreen().catch(() => {});
          }
        } catch {}
      };

      const triggerPictureInPicture = () => {
        bumpControls();
        try {
          if (document.pictureInPictureElement) {
            document.exitPictureInPicture().catch(() => {});
            return;
          }
          if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
            video.requestPictureInPicture().catch(() => {
              flashHud(hudFlashCenter, 'Picture-in-Picture indisponível neste modo');
            });
            return;
          }
          const vCompat = video;
          if (typeof vCompat.webkitSetPresentationMode === 'function') {
            const nextMode = vCompat.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
            vCompat.webkitSetPresentationMode(nextMode);
            return;
          }
        } catch {}
        flashHud(hudFlashCenter, 'Picture-in-Picture indisponível neste dispositivo');
      };

      const triggerCastPrompt = () => {
        bumpControls();
        try {
          if (video.remote && typeof video.remote.prompt === 'function') {
            video.remote.prompt().catch(() => {
              flashHud(hudFlashCenter, 'Nenhum dispositivo de transmissão encontrado');
            });
            return;
          }
          if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
            video.webkitShowPlaybackTargetPicker();
            return;
          }
        } catch {}
        flashHud(hudFlashCenter, 'Transmissão externa indisponível');
      };

      const stopBtnEvent = (fn) => (ev) => {
        ev.stopPropagation();
        fn(ev);
      };

      backBtn.addEventListener('click', stopBtnEvent(() => {
        postToParent({ type: 'LOVEFLIX_CLOSE_PLAYER' });
      }));
      castBtn.addEventListener('click', stopBtnEvent(triggerCastPrompt));
      pipBtn.addEventListener('click', stopBtnEvent(triggerPictureInPicture));
      topFsBtn.addEventListener('click', stopBtnEvent(triggerFullscreen));
      centerPlayBtn.addEventListener('click', stopBtnEvent(togglePlayPause));
      playPauseBtn.addEventListener('click', stopBtnEvent(togglePlayPause));
      rew10Btn.addEventListener('click', stopBtnEvent(() => seekRelative(-10)));
      fwd10Btn.addEventListener('click', stopBtnEvent(() => seekRelative(10)));
      settingsBtn.addEventListener('click', stopBtnEvent(toggleSettingsPanel));
      panelCloseBtn.addEventListener('click', stopBtnEvent(closeSettingsPanel));
      panelBackBtn.addEventListener('click', stopBtnEvent(() => openSettingsView('main')));
      fillToggleBtn.addEventListener('click', stopBtnEvent(toggleFillMode));
      fsToggleBtn.addEventListener('click', stopBtnEvent(triggerFullscreen));
      muteBtn.addEventListener('click', stopBtnEvent(() => {
        userExplicitMuteAction = true;
        if (video.muted || video.volume === 0) {
          video.muted = false;
          if (video.volume === 0) video.volume = 1;
        } else {
          video.muted = true;
        }
        updateControlIcons();
        bumpControls();
      }));
      volRange.addEventListener('input', (ev) => {
        ev.stopPropagation();
        userExplicitMuteAction = true;
        const v = Number(volRange.value);
        video.volume = v;
        video.muted = v === 0;
        updateControlIcons();
        bumpControls();
      });

      topBar.addEventListener('click', (ev) => ev.stopPropagation());
      bottomBar.addEventListener('click', (ev) => ev.stopPropagation());
      settingsPanel.addEventListener('click', (ev) => ev.stopPropagation());

      const seekFromClientX = (clientX, commit) => {
        const rect = scrubberWrap.getBoundingClientRect();
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        const trim = getEffectiveTrimStart();
        const logicalDur = toLogicalDuration(dur);
        if (!rect.width || !logicalDur) return;
        const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        scrubberProgress.style.width = (frac * 100) + '%';
        scrubberThumb.style.left = (frac * 100) + '%';
        timeReadout.textContent = formatClock(frac * logicalDur) + ' / ' + formatClock(logicalDur);
        if (commit) {
          try { video.currentTime = clampRawTime(trim + frac * logicalDur); } catch {}
        }
      };

      scrubberWrap.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        isSeekingScrubber = true;
        scrubberWrap.classList.add('dragging');
        if (scrubberWrap.setPointerCapture) {
          try { scrubberWrap.setPointerCapture(ev.pointerId); } catch {}
        }
        seekFromClientX(ev.clientX, false);
        setControlsVisible(true, false);
      });
      scrubberWrap.addEventListener('pointermove', (ev) => {
        if (!isSeekingScrubber) return;
        ev.stopPropagation();
        seekFromClientX(ev.clientX, false);
      });
      const finishScrub = (ev) => {
        if (!isSeekingScrubber) return;
        ev.stopPropagation();
        isSeekingScrubber = false;
        scrubberWrap.classList.remove('dragging');
        seekFromClientX(ev.clientX, true);
        bumpControls();
      };
      scrubberWrap.addEventListener('pointerup', finishScrub);
      scrubberWrap.addEventListener('pointercancel', finishScrub);

      // Touch gestures: 2-finger pinch-to-fill, single-tap toggle, double-tap -10s / +10s
      let pinchStartDist = 0;
      let pinchHandled = false;
      let lastTapAt = 0;
      let lastTapX = 0;
      let singleTapTimer = null;

      stage.addEventListener('touchstart', (ev) => {
        if (ev.touches.length === 2) {
          const dx = ev.touches[0].clientX - ev.touches[1].clientX;
          const dy = ev.touches[0].clientY - ev.touches[1].clientY;
          pinchStartDist = Math.hypot(dx, dy);
          pinchHandled = false;
        }
      }, { passive: true });

      stage.addEventListener('touchmove', (ev) => {
        if (ev.touches.length === 2 && pinchStartDist > 10 && !pinchHandled) {
          const dx = ev.touches[0].clientX - ev.touches[1].clientX;
          const dy = ev.touches[0].clientY - ev.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          const ratio = dist / pinchStartDist;
          if (ratio > 1.15) {
            pinchHandled = true;
            userFillOverride = 'fill';
            applySmartVideoScale();
            flashHud(hudFlashCenter, 'Tela completa');
          } else if (ratio < 0.85) {
            pinchHandled = true;
            userFillOverride = 'contain';
            applySmartVideoScale();
            flashHud(hudFlashCenter, 'Formato original');
          }
        }
      }, { passive: true });

      stage.addEventListener('click', (ev) => {
        if (tapPlay.classList.contains('visible')) return;
        if (settingsOpen) {
          closeSettingsPanel();
          return;
        }
        const isTouchLike = ev.pointerType === 'touch' || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        const now = Date.now();
        const rect = stage.getBoundingClientRect();
        const relX = rect.width ? (ev.clientX - rect.left) / rect.width : 0.5;

        if (isTouchLike) {
          if (now - lastTapAt < 280 && Math.abs(ev.clientX - lastTapX) < 90) {
            clearTimeout(singleTapTimer);
            lastTapAt = 0;
            if (relX < 0.38) {
              seekRelative(-10);
            } else if (relX > 0.62) {
              seekRelative(10);
            } else {
              togglePlayPause();
            }
            return;
          }
          lastTapAt = now;
          lastTapX = ev.clientX;
          clearTimeout(singleTapTimer);
          singleTapTimer = setTimeout(() => {
            setControlsVisible(!controlsVisible, true);
          }, 220);
        } else {
          togglePlayPause();
        }
      });

      stage.addEventListener('mousemove', () => {
        if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
          bumpControls();
        }
      });

      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && settingsOpen) {
          ev.preventDefault();
          closeSettingsPanel();
        } else if (ev.key === ' ' || ev.key === 'k' || ev.key === 'K') {
          ev.preventDefault();
          togglePlayPause();
        } else if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          seekRelative(-10);
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          seekRelative(10);
        } else if (ev.key === 'f' || ev.key === 'F') {
          ev.preventDefault();
          triggerFullscreen();
        } else if (ev.key === 'm' || ev.key === 'M') {
          ev.preventDefault();
          userExplicitMuteAction = true;
          video.muted = !video.muted;
          updateControlIcons();
          bumpControls();
        }
      });

      updateControlIcons();

      const scheduleTrimRevealCheck = (startedAtMs) => {
        if (trimRevealDone) return;
        enforceTrimFloor();
        if (revealTrimVideoIfReady()) return;
        const elapsed = Date.now() - startedAtMs;
        const trim = getEffectiveTrimStart();
        if (elapsed >= 12000 && (trim === 0 || (video.currentTime || 0) >= trim - 0.5)) {
          trimRevealDone = true;
          drawProcessedVideoFrame();
          syncMediaSurfaceOpacity('1');
          return;
        }
        setTimeout(() => scheduleTrimRevealCheck(startedAtMs), 120);
      };

      video.addEventListener('volumechange', () => {
        if (!holdingForIntro && !userExplicitMuteAction && (video.muted || video.volume === 0)) {
          ensureAudibleIfNotUserMuted();
        }
        updateControlIcons();
      });

      video.addEventListener('loadedmetadata', () => {
        ensureAudibleIfNotUserMuted();
        enforceTrimFloor();
        if (!trimRevealDone) {
          scheduleTrimRevealCheck(Date.now());
        }
        syncSubtitleTrackMode();
        configureQualityEngine();
        updateControlIcons();
        updateTimelineUI();
        if (pendingRemoteState) {
          const queued = pendingRemoteState;
          pendingRemoteState = null;
          applyRemoteCommandNow(queued);
        }
        if (holdingForIntro || userPaused || getBufferedAhead() >= 1.2 || streamEnded) {
          notifyParentReadyOnce();
        } else {
          setTimeout(notifyParentReadyOnce, 3500);
        }
      });

      video.addEventListener('canplay', () => {
        enforceTrimFloor();
        ensureAudibleIfNotUserMuted();
        configureQualityEngine();
        if (getBufferedAhead() >= 0.8 || userPaused || holdingForIntro) {
          notifyParentReadyOnce();
        }
      });
      video.addEventListener('loadeddata', () => {
        enforceTrimFloor();
        configureQualityEngine();
      });
      video.addEventListener('seeking', enforceTrimFloor);
      video.addEventListener('enterpictureinpicture', () => {
        updateControlIcons();
        configureQualityEngine();
      });
      video.addEventListener('leavepictureinpicture', () => {
        updateControlIcons();
        configureQualityEngine();
      });

      video.addEventListener('pause', () => {
        stopCanvasLoop();
        drawProcessedVideoFrame();
        updateControlIcons();
        if (!gatePaused && !video.ended && !playPending) {
          userPaused = true;
          isInitialAutoplay = false;
          spinner.classList.add('hidden');
          setControlsVisible(true, false);
          if (!applyingRemoteSync) {
            postToParent({
              type: 'LOVEFLIX_PLAYER_EVENT',
              action: 'pause',
              paused: true,
              positionSec: toLogicalTime(video.currentTime || 0),
              playbackRate: video.playbackRate || 1,
            });
          }
        }
      });

      video.addEventListener('play', () => {
        enforceTrimFloor();
        configureQualityEngine();
        updateControlIcons();
        if (!gatePaused) {
          userPaused = false;
          const wasGateResume = resumingFromGate;
          resumingFromGate = false;
          if (controlsVisible && !settingsOpen) bumpControls();
          if (isInitialAutoplay) {
            isInitialAutoplay = false;
            return;
          }
          if (!applyingRemoteSync && !wasGateResume) {
            postToParent({
              type: 'LOVEFLIX_PLAYER_EVENT',
              action: 'play',
              paused: false,
              positionSec: toLogicalTime(video.currentTime || 0),
              playbackRate: video.playbackRate || 1,
            });
          }
        }
      });

      video.addEventListener('seeked', () => {
        const wasInternalTrim = applyingInternalTrimSeek;
        applyingInternalTrimSeek = false;
        enforceTrimFloor();
        drawProcessedVideoFrame();
        isInitialAutoplay = false;
        updateTimelineUI();
        if (!applyingRemoteSync && !wasInternalTrim) {
          postToParent({
            type: 'LOVEFLIX_PLAYER_EVENT',
            action: 'seek',
            paused: Boolean(video.paused && !gatePaused),
            positionSec: toLogicalTime(video.currentTime || 0),
            playbackRate: video.playbackRate || 1,
          });
        }
      });

      video.addEventListener('ratechange', () => {
        if (settingsOpen && settingsView === 'speed') renderSettingsBody();
        if (!applyingRemoteSync) {
          postToParent({
            type: 'LOVEFLIX_PLAYER_EVENT',
            action: 'ratechange',
            paused: Boolean(video.paused && !gatePaused),
            positionSec: toLogicalTime(video.currentTime || 0),
            playbackRate: video.playbackRate || 1,
          });
        }
      });

      const isNativeProxyStream = src.includes('/__native_stream/');
      const isHlsSource =
        streamKindHint === 'hls' ||
        (streamKindHint !== 'mp4' &&
          (src.includes('.m3u8') ||
            src.includes('/api/supercdn/hls-proxy') ||
            src.includes('/__native_stream/master')));

      let triedHlsLevelFallback = false;
      let switchedToNativeVideoFallback = false;
      let noVideoDetectedAt = 0;
      let nativeNoVideoSent = false;
      let noAudioDetectedAt = 0;
      let audioTrackFallbackIdx = 0;
      let triedAudioSwapRecovery = false;
      let triedAudioLevelSwitch = false;

      const resetNoVideoWatchdog = () => {
        noVideoDetectedAt = 0;
      };

      const resetNoAudioWatchdog = () => {
        noAudioDetectedAt = 0;
      };

      const triggerNativeNoVideoFallback = () => {
        if (nativeNoVideoSent) return;
        nativeNoVideoSent = true;
        resetNoVideoWatchdog();
        resetNoAudioWatchdog();
        try { video.pause(); } catch {}
        if (activeHls) {
          try { activeHls.destroy(); } catch {}
          activeHls = null;
        }
        spinner.classList.add('hidden');
        if (isNativeProxyStream) {
          postToParent({ type: 'LOVEFLIX_NATIVE_NO_VIDEO' });
        } else {
          postToParent({ type: 'LOVEFLIX_CHANNEL_FALLBACK' });
        }
      };

      const attemptInPlayerNativeVideoSwitch = () => {
        if (switchedToNativeVideoFallback || !activeHls || !isHlsSource) return false;
        switchedToNativeVideoFallback = true;
        resetNoVideoWatchdog();
        resetNoAudioWatchdog();
        const resumeAt = Math.max(getEffectiveTrimStart(), video.currentTime || 0);
        const shouldResumePlay = !userPaused;
        try { activeHls.destroy(); } catch {}
        activeHls = null;
        showSpinner();
        ensureAudibleIfNotUserMuted();
        video.src = src;
        video.load();
        const onNativeSwitchMeta = () => {
          ensureAudibleIfNotUserMuted();
          if (resumeAt > 0.5) {
            try { video.currentTime = resumeAt; } catch {}
          }
          if (shouldResumePlay) {
            gatePaused = false;
            safePlay();
          }
          updateControlIcons();
          if (settingsOpen) renderSettingsBody();
        };
        video.addEventListener('loadedmetadata', onNativeSwitchMeta, { once: true });
        if (shouldResumePlay) {
          gatePaused = false;
          safePlay();
        }
        return true;
      };

      const pickAlternativeHlsLevel = () => {
        if (!activeHls || !Array.isArray(activeHls.levels) || activeHls.levels.length < 2) return -1;
        const curIdx = activeHls.currentLevel;
        for (let i = 0; i < activeHls.levels.length; i++) {
          if (i === curIdx) continue;
          const lvl = activeHls.levels[i];
          const vc = String((lvl && (lvl.videoCodec || lvl.codecs)) || '').toLowerCase();
          const ac = String((lvl && (lvl.audioCodec || lvl.codecs)) || '').toLowerCase();
          const audioOk = !(/(ac-3|ec-3|eac3|dts|mlp)/.test(ac) && !ac.includes('mp4a'));
          if ((vc.includes('avc1') || vc.includes('avc3')) && audioOk) return i;
        }
        for (let i = 0; i < activeHls.levels.length; i++) {
          if (i === curIdx) continue;
          const lvl = activeHls.levels[i];
          const vc = String((lvl && (lvl.videoCodec || lvl.codecs)) || '').toLowerCase();
          if (vc.includes('avc1') || vc.includes('avc3')) return i;
        }
        for (let i = activeHls.levels.length - 1; i >= 0; i--) {
          if (i !== curIdx) return i;
        }
        return -1;
      };

      const checkNativeVideoFrameHealth = () => {
        if (nativeNoVideoSent) return;
        if ((video.videoWidth || 0) > 0 && (video.videoHeight || 0) > 0) {
          resetNoVideoWatchdog();
          return;
        }
        if (
          !holdingForIntro &&
          !gatePaused &&
          !video.paused &&
          video.readyState >= 2 &&
          (video.currentTime || 0) >= Math.max(0.8, getEffectiveTrimStart() + 0.8)
        ) {
          const now = Date.now();
          if (!noVideoDetectedAt) {
            noVideoDetectedAt = now;
            return;
          }
          const elapsed = now - noVideoDetectedAt;

          // Tier 1 (1.2s): if hls.js has multiple variants, swap away from black-screening HEVC/profile variant
          if (!triedHlsLevelFallback && activeHls && elapsed >= 1200) {
            triedHlsLevelFallback = true;
            const altIdx = pickAlternativeHlsLevel();
            if (altIdx >= 0) {
              activeHls.currentLevel = altIdx;
              return;
            }
          }

          // Tier 2 (2.6s or 1.4s on single-level): switch seamlessly inside the SAME Love Flix player
          // from hls.js MSE to native Chromium HTML5 hardware HLS pipeline
          const tier2Threshold = activeHls && activeHls.levels && activeHls.levels.length > 1 ? 2600 : 1400;
          if (activeHls && !switchedToNativeVideoFallback && elapsed >= tier2Threshold) {
            attemptInPlayerNativeVideoSwitch();
            return;
          }

          // Tier 3: only if native <video src> also produces zero video frames after 6.5s
          if ((!activeHls || switchedToNativeVideoFallback) && isNativeProxyStream && elapsed >= 6500) {
            triggerNativeNoVideoFallback();
          }
        } else {
          resetNoVideoWatchdog();
        }
      };

      const checkNativeAudioHealth = () => {
        if (nativeNoVideoSent || switchedToNativeVideoFallback) return;
        if (typeof video.webkitAudioDecodedByteCount !== 'number') return;
        if (video.webkitAudioDecodedByteCount > 0) {
          resetNoAudioWatchdog();
          return;
        }
        if (
          !holdingForIntro &&
          !gatePaused &&
          !video.paused &&
          !video.seeking &&
          !userExplicitMuteAction &&
          (video.videoWidth || 0) > 0 &&
          video.readyState >= 3 &&
          (video.currentTime || 0) >= Math.max(3.0, getEffectiveTrimStart() + 3.0)
        ) {
          ensureAudibleIfNotUserMuted();
          const now = Date.now();
          if (!noAudioDetectedAt) {
            noAudioDetectedAt = now;
            return;
          }
          const elapsed = now - noAudioDetectedAt;
          if (!triedAudioSwapRecovery && activeHls && elapsed >= 3800) {
            triedAudioSwapRecovery = true;
            const tracksList = activeHls.audioTracks || [];
            if (tracksList.length > 1) {
              const cur = activeHls.audioTrack;
              let nextIdx = -1;
              for (let step = 0; step < tracksList.length; step++) {
                const cand = (audioTrackFallbackIdx + step) % tracksList.length;
                if (cand !== cur && !isIncompatibleAudioCodec(tracksList[cand])) {
                  nextIdx = cand;
                  break;
                }
              }
              if (nextIdx < 0) {
                for (let step = 0; step < tracksList.length; step++) {
                  const cand = (audioTrackFallbackIdx + step) % tracksList.length;
                  if (cand !== cur) {
                    nextIdx = cand;
                    break;
                  }
                }
              }
              audioTrackFallbackIdx += 1;
              if (nextIdx >= 0) {
                activeHls.audioTrack = nextIdx;
                return;
              }
            } else if (tracksList.length === 1 && activeHls.audioTrack !== 0) {
              activeHls.audioTrack = 0;
              return;
            }
          }
          if (!triedAudioLevelSwitch && activeHls && elapsed >= 5500) {
            triedAudioLevelSwitch = true;
            const altLvl = pickAlternativeHlsLevel();
            if (altLvl >= 0) {
              activeHls.currentLevel = altLvl;
              return;
            }
          }
          // Only fall back to native hardware HLS <video src> if MSE cannot decode audio at all (e.g., AC-3/E-AC-3);
          // never call swapAudioCodec() here because swapping AAC -> MP3 permanently silences valid AAC streams.
          if (activeHls && !switchedToNativeVideoFallback && elapsed >= 7500) {
            attemptInPlayerNativeVideoSwitch();
          }
        } else {
          resetNoAudioWatchdog();
        }
      };

      video.addEventListener('pause', () => {
        resetNoVideoWatchdog();
        resetNoAudioWatchdog();
      });
      video.addEventListener('seeking', resetNoAudioWatchdog);
      video.addEventListener('seeked', resetNoAudioWatchdog);
      video.addEventListener('loadeddata', checkNativeVideoFrameHealth);
      video.addEventListener('error', () => {
        if (isNativeProxyStream && !activeHls) {
          triggerNativeNoVideoFallback();
        }
      });

      let lastReportedTimeAt = 0;
      video.addEventListener('timeupdate', () => {
        enforceTrimFloor();
        updateTimelineUI();
        checkNativeVideoFrameHealth();
        checkNativeAudioHealth();
        const now = Date.now();
        if (now - lastReportedTimeAt > 2000) {
          lastReportedTimeAt = now;
          postToParent({
            type: 'LOVEFLIX_PLAYER_TIME',
            positionSec: toLogicalTime(video.currentTime || 0),
            paused: Boolean(video.paused && !gatePaused),
            playbackRate: video.playbackRate || 1,
          });
        }
      });

      video.addEventListener('playing', () => {
        ensureAudibleIfNotUserMuted();
        tapPlay.classList.remove('visible');
        enforceTrimFloor();
        configureQualityEngine();
        notifyParentReadyOnce();
        updateControlIcons();
        if (!gatePaused) {
          hideSpinner();
        }
        checkNativeVideoFrameHealth();
        checkNativeAudioHealth();
      });

      video.addEventListener('progress', () => {
        evaluateBufferGate();
        updateTimelineUI();
      });
      video.addEventListener('canplaythrough', evaluateBufferGate);
      video.addEventListener('ended', () => {
        streamEnded = true;
        gatePaused = false;
        stopCanvasLoop();
        hideSpinner();
        updateControlIcons();
        setControlsVisible(true, false);
      });

      video.addEventListener('waiting', () => {
        if (userPaused || video.ended || streamEnded) return;
        const ahead = getBufferedAhead();
        if (ahead < 0.7 && !playPending && !video.seeking) {
          enterBufferGate();
          return;
        }
        if (!waitingTimer) {
          waitingTimer = setTimeout(() => {
            waitingTimer = null;
            if (!video.paused && video.readyState < 3) {
              showSpinner();
            }
          }, 300);
        }
      });

      tapPlay.addEventListener('click', (ev) => {
        ev.stopPropagation();
        tapPlay.classList.remove('visible');
        userPaused = false;
        gatePaused = false;
        video.muted = false;
        safePlay();
        updateControlIcons();
      });

      if (isHlsSource && window.Hls && window.Hls.isSupported()) {
        const LOOKAHEAD_WINDOW_SEC = 110;
        const FAST_BURST_URLS = 12;
        const CRUISE_BATCH_URLS = 14;
        const WARM_TTL_MS = 210 * 1000;

        const warmedMap = new Map();
        let inFlightWarmCtrl = null;
        let warmPendingImmediate = false;
        let initialWarmTimer = null;
        let videoFrags = [];
        let audioFrags = [];

        const toProxyRelUrl = (rawUrl) => {
          try {
            const u = new URL(rawUrl, window.location.origin);
            if (!u.pathname.startsWith('/api/supercdn/hls-proxy')) return null;
            return u.pathname + u.search;
          } catch {
            return null;
          }
        };

        const pruneWarmedMap = () => {
          const cutoff = Date.now() - WARM_TTL_MS;
          for (const [k, ts] of warmedMap.entries()) {
            if (ts < cutoff) warmedMap.delete(k);
          }
        };

        const collectNextColdUrls = (anchorSec, urgentBurst) => {
          pruneWarmedMap();
          const maxTotal = urgentBurst ? FAST_BURST_URLS : CRUISE_BATCH_URLS;
          const maxAudio = urgentBurst ? 2 : 3;
          const windowEnd = anchorSec + (urgentBurst ? 24 : LOOKAHEAD_WINDOW_SEC);
          const batch = [];
          const seen = new Set();

          for (let i = 0; i < audioFrags.length; i++) {
            if (batch.length >= maxAudio) break;
            const f = audioFrags[i];
            const fStart = f.start || 0;
            const fEnd = fStart + (f.duration || 10);
            if (fEnd < anchorSec - 1) continue;
            if (fStart > anchorSec + 50) break;
            const rel = toProxyRelUrl(f.url);
            if (rel && !warmedMap.has(rel) && !seen.has(rel)) {
              seen.add(rel);
              batch.push(rel);
            }
          }

          for (let i = 0; i < videoFrags.length; i++) {
            if (batch.length >= maxTotal) break;
            const f = videoFrags[i];
            const fStart = f.start || 0;
            const fEnd = fStart + (f.duration || 2);
            if (fEnd < anchorSec - 0.5) continue;
            if (fStart > windowEnd) break;
            const rel = toProxyRelUrl(f.url);
            if (rel && !warmedMap.has(rel) && !seen.has(rel)) {
              seen.add(rel);
              batch.push(rel);
            }
          }

          return batch;
        };

        const pumpServerWarm = (forceResetInFlight) => {
          if (forceResetInFlight && inFlightWarmCtrl) {
            inFlightWarmCtrl.abort();
            inFlightWarmCtrl = null;
          }
          if (inFlightWarmCtrl) {
            warmPendingImmediate = true;
            return;
          }

          const anchor = video.currentTime || 0;
          const isUrgent = !initialCushionDone || gatePaused || getBufferedAhead() < 14;
          let batchUrls = collectNextColdUrls(anchor, isUrgent);
          if (batchUrls.length === 0 && isUrgent) {
            batchUrls = collectNextColdUrls(anchor, false);
          }
          if (batchUrls.length === 0) return;

          const ctrl = new AbortController();
          inFlightWarmCtrl = ctrl;
          const sentAt = Date.now();
          batchUrls.forEach((u) => warmedMap.set(u, sentAt));

          fetch('/api/supercdn/hls-warm-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls: batchUrls }),
            signal: ctrl.signal,
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (!data || !Array.isArray(data.warmed)) {
                batchUrls.forEach((u) => warmedMap.delete(u));
                return;
              }
              const okSet = new Set(data.warmed);
              const doneAt = Date.now();
              batchUrls.forEach((u, idx) => {
                if (okSet.has(idx)) {
                  warmedMap.set(u, doneAt);
                } else {
                  warmedMap.delete(u);
                }
              });
            })
            .catch(() => {
              batchUrls.forEach((u) => warmedMap.delete(u));
            })
            .finally(() => {
              if (inFlightWarmCtrl === ctrl) {
                inFlightWarmCtrl = null;
              }
              const remaining = collectNextColdUrls(video.currentTime || 0, false);
              if (warmPendingImmediate || remaining.length >= 6) {
                warmPendingImmediate = false;
                setTimeout(() => pumpServerWarm(false), 60);
              }
            });
        };

        let initialPlaylistsReady = false;

        const scheduleInitialWarm = () => {
          if (initialWarmTimer) clearTimeout(initialWarmTimer);
          const hasAudioTracks = (hls.audioTracks || []).length > 0;
          const bothReady = videoFrags.length > 0 && (!hasAudioTracks || audioFrags.length > 0);
          if (bothReady) {
            initialPlaylistsReady = true;
            pumpServerWarm(false);
            return;
          }
          initialWarmTimer = setTimeout(() => {
            initialWarmTimer = null;
            initialPlaylistsReady = true;
            pumpServerWarm(false);
          }, 80);
        };

        let seekKickTimer = null;
        video.addEventListener('seeking', () => {
          streamEnded = false;
          if (seekKickTimer) clearTimeout(seekKickTimer);
          const targetAtSeek = video.currentTime || 0;
          if (!userPaused && getBufferedAhead() < 0.4) {
            showSpinner();
            seekKickTimer = setTimeout(() => {
              seekKickTimer = null;
              if (!userPaused && !video.ended && getBufferedAhead() < 0.5 && activeHls) {
                try { activeHls.startLoad(video.currentTime || targetAtSeek); } catch {}
              }
            }, 1400);
          }
          pumpServerWarm(true);
        });

        let lastWarmTick = 0;
        video.addEventListener('timeupdate', () => {
          if (!gatePaused) hideSpinner();
          const now = Date.now();
          if (now - lastWarmTick > 3500) {
            lastWarmTick = now;
            pumpServerWarm(false);
          }
        });

        const hls = new window.Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startPosition: initialStartPosition > 0 ? initialStartPosition : -1,
          maxBufferLength: 36,
          maxMaxBufferLength: 75,
          backBufferLength: 20,
          maxBufferSize: 65 * 1000 * 1000,
          maxBufferHole: 1.2,
          highBufferWatchdogPeriod: 1.5,
          nudgeOffset: 0.25,
          nudgeMaxRetry: 12,
          startFragPrefetch: true,
          fragLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 25000,
              timeoutRetry: {
                maxNumRetry: 6,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
              errorRetry: {
                maxNumRetry: 6,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
            },
          },
          playlistLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 18000,
              timeoutRetry: {
                maxNumRetry: 5,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
              errorRetry: {
                maxNumRetry: 5,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
            },
          },
          manifestLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 18000,
              timeoutRetry: {
                maxNumRetry: 5,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
              errorRetry: {
                maxNumRetry: 5,
                retryDelayMs: 300,
                maxRetryDelayMs: 2500,
              },
            },
          },
        });

        activeHls = hls;
        let initialAudioSelected = false;

        const applyPreferredAudioTrack = () => {
          const list = hls.audioTracks || [];
          if (list.length > 0 && (!initialAudioSelected || hls.audioTrack < 0 || hls.audioTrack >= list.length)) {
            if (list.length > 1) {
              const wantMatch = (t) =>
                audioPref === 'original' ? !isPortugueseAudioTrack(t) : isPortugueseAudioTrack(t);
              let targetIdx = list.findIndex((t) => wantMatch(t) && !isIncompatibleAudioCodec(t));
              if (targetIdx < 0) targetIdx = list.findIndex(wantMatch);
              if (targetIdx < 0) targetIdx = list.findIndex((t) => !isIncompatibleAudioCodec(t));
              if (targetIdx < 0) targetIdx = 0;
              if (targetIdx >= 0 && hls.audioTrack !== targetIdx) {
                hls.audioTrack = targetIdx;
              }
            } else if (hls.audioTrack !== 0) {
              hls.audioTrack = 0;
            }
            initialAudioSelected = true;
          }
          ensureAudibleIfNotUserMuted();
          syncSubtitleTrackMode();
        };

        const applyPreferredQualityCap = () => {
          applyQualitySelection(qualityPref, false);
        };

        hls.loadSource(src);
        hls.attachMedia(video);

        hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
          applyPreferredQualityCap();
          applyPreferredAudioTrack();
          if (settingsOpen && (settingsView === 'main' || settingsView === 'quality' || settingsView === 'audio')) {
            renderSettingsBody();
          }
          safePlay();
        });

        hls.on(window.Hls.Events.LEVEL_SWITCHED, () => {
          configureQualityEngine();
          if (settingsOpen && (settingsView === 'main' || settingsView === 'quality')) {
            renderSettingsBody();
          }
        });

        hls.on(window.Hls.Events.LEVEL_LOADED, (_ev, data) => {
          if (data && data.details && Array.isArray(data.details.fragments)) {
            videoFrags = data.details.fragments;
            scheduleInitialWarm();
          }
        });

        hls.on(window.Hls.Events.AUDIO_TRACK_LOADED, (_ev, data) => {
          if (data && data.details && Array.isArray(data.details.fragments)) {
            audioFrags = data.details.fragments;
            if (!initialPlaylistsReady) {
              scheduleInitialWarm();
            } else {
              pumpServerWarm(true);
            }
          }
        });

        hls.on(window.Hls.Events.FRAG_BUFFERED, evaluateBufferGate);
        hls.on(window.Hls.Events.BUFFER_EOS, () => {
          streamEnded = true;
          evaluateBufferGate();
        });

        hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          applyPreferredAudioTrack();
          if (settingsOpen && (settingsView === 'main' || settingsView === 'audio')) renderSettingsBody();
        });
        hls.on(window.Hls.Events.AUDIO_TRACK_SWITCHED, () => {
          ensureAudibleIfNotUserMuted();
          updateControlIcons();
          syncSubtitleTrackMode();
          if (settingsOpen && (settingsView === 'main' || settingsView === 'audio')) renderSettingsBody();
        });

        let fatalRecoverAttempts = 0;
        hls.on(window.Hls.Events.ERROR, (_ev, data) => {
          if (!data || !data.fatal) return;
          fatalRecoverAttempts += 1;
          if (fatalRecoverAttempts <= 4) {
            if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
              hls.startLoad();
              return;
            }
            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
              if (fatalRecoverAttempts >= 2 && typeof hls.swapAudioCodec === 'function') {
                try { hls.swapAudioCodec(); } catch {}
              }
              hls.recoverMediaError();
              return;
            }
          }
          if (attemptInPlayerNativeVideoSwitch()) {
            return;
          }
          triggerNativeNoVideoFallback();
        });
      } else {
        video.src = src;
        video.addEventListener('loadedmetadata', safePlay, { once: true });
        safePlay();
      }
    })();
  </script>
</body>
</html>`;
}
