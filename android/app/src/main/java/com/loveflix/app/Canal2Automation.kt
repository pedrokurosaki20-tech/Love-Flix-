package com.loveflix.app

import org.json.JSONObject
import java.util.Locale

object Canal2Automation {

    const val WRAPPER_PATH_PREFIX = "https://love-flix.vercel.app/__canal2_wrapper"

    fun isAllowedCanal2Url(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val lower = rawUrl.trim().lowercase(Locale.ROOT)
        if (!lower.startsWith("https://") && !lower.startsWith("http://")) return false
        if (lower.contains("://localhost") || lower.contains("://127.0.0.1") || lower.contains("://10.") || lower.contains("://192.168.")) {
            return false
        }
        return !AdBlocker.isBlockedUrl(rawUrl, true)
    }

    fun buildEmbedWrapperHtml(
        targetUrl: String,
        initialAudioPref: String,
        initialIntroActive: Boolean
    ): String {
        val safeSrc = targetUrl
            .replace("&", "&amp;")
            .replace("\"", "&quot;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        val safeAudio = if (initialAudioPref == "original") "original" else "pt"
        val introBool = if (initialIntroActive) "true" else "false"

        return """
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
              <style>
                html, body {
                  margin: 0;
                  padding: 0;
                  width: 100%;
                  height: 100%;
                  background: #000000;
                  overflow: hidden;
                }
                iframe {
                  position: fixed;
                  inset: 0;
                  width: 100%;
                  height: 100%;
                  border: 0;
                  display: block;
                  background: #000000;
                }
              </style>
              <script>
                (function() {
                  window.__LF_AUDIO_PREF = ${JSONObject.quote(safeAudio)};
                  window.__LF_INTRO_PLAYING = $introBool;

                  function pushStateToChildren() {
                    var frames = document.querySelectorAll('iframe');
                    for (var i = 0; i < frames.length; i++) {
                      try {
                        frames[i].contentWindow.postMessage({
                          type: 'LF_CANAL2_STATE',
                          introPlaying: !!window.__LF_INTRO_PLAYING,
                          audioPref: window.__LF_AUDIO_PREF
                        }, '*');
                      } catch (e) {}
                    }
                  }

                  window.__lfSetIntroState = function(active) {
                    window.__LF_INTRO_PLAYING = !!active;
                    pushStateToChildren();
                  };

                  window.__lfSetAudioPref = function(pref) {
                    window.__LF_AUDIO_PREF = (pref === 'original') ? 'original' : 'pt';
                    pushStateToChildren();
                  };

                  window.addEventListener('message', function(ev) {
                    var d = ev && ev.data;
                    if (!d || typeof d !== 'object') return;
                    if (d.type === 'LF_CANAL2_QUERY_STATE') {
                      try {
                        ev.source && ev.source.postMessage({
                          type: 'LF_CANAL2_STATE',
                          introPlaying: !!window.__LF_INTRO_PLAYING,
                          audioPref: window.__LF_AUDIO_PREF
                        }, '*');
                      } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_SUBFRAME_PLAYING') {
                      var sfPlay = document.getElementById('sfFrame');
                      try { sfPlay && sfPlay.contentWindow && sfPlay.contentWindow.postMessage(d, '*'); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_VIDEO_ALIVE') {
                      try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onVideoAlive(); } catch (e) {}
                      var sf = document.getElementById('sfFrame');
                      try { sf && sf.contentWindow && sf.contentWindow.postMessage({ type: 'LF_CANAL2_VIDEO_ALIVE' }, '*'); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_CHALLENGE_VISIBLE') {
                      try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onChallengeVisible(); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_CHALLENGE_CLEARED') {
                      try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onChallengeCleared(); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_FALLBACK_READY') {
                      try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onFallbackPlayerReady(); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_UNAVAILABLE') {
                      try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onUnavailable(); } catch (e) {}
                    } else if (d.type === 'LF_CANAL2_IFRAME_ERROR') {
                      var sf2 = document.getElementById('sfFrame');
                      try { sf2 && sf2.contentWindow && sf2.contentWindow.postMessage({ type: 'LF_CANAL2_IFRAME_ERROR' }, '*'); } catch (e) {}
                    }
                  });

                  document.addEventListener('DOMContentLoaded', function() {
                    var sf = document.getElementById('sfFrame');
                    if (sf) {
                      sf.addEventListener('load', pushStateToChildren);
                    }
                    pushStateToChildren();
                  });
                })();
              </script>
            </head>
            <body>
              <iframe
                id="sfFrame"
                src="$safeSrc"
                referrerpolicy="strict-origin-when-cross-origin"
                scrolling="no"
                frameborder="0"
                allow="autoplay *; encrypted-media *; picture-in-picture *; fullscreen *; clipboard-write *; accelerometer *; gyroscope *"
                allowfullscreen
                webkitallowfullscreen
                mozallowfullscreen>
              </iframe>
            </body>
            </html>
        """.trimIndent()
    }

    fun buildDocumentStartScript(initialAudioPref: String, initialIntroActive: Boolean): String {
        val safeAudio = if (initialAudioPref == "original") "original" else "pt"
        val introBool = if (initialIntroActive) "true" else "false"

        return """
            (function() {
                try {
                    var host = (location.hostname || '').toLowerCase();
                    if (
                        host.indexOf('cloudflare') !== -1 ||
                        host.indexOf('turnstile') !== -1 ||
                        host.indexOf('hcaptcha') !== -1 ||
                        host.indexOf('recaptcha') !== -1
                    ) {
                        return;
                    }

                    var isWrapperFrame = (window === window.top && host === 'love-flix.vercel.app');
                    if (isWrapperFrame) {
                        return;
                    }

                    if (window.__lfCanal2Injected) {
                        return;
                    }
                    window.__lfCanal2Injected = true;

                    var isTopWrapperChild = false;
                    try {
                        if (window !== window.top && window.parent === window.top) {
                            var anc = window.location && window.location.ancestorOrigins;
                            if (anc && anc.length === 1 && (anc[0] || '').toLowerCase().indexOf('love-flix.vercel.app') !== -1) {
                                isTopWrapperChild = true;
                            } else if (document.referrer && document.referrer.toLowerCase().indexOf('https://love-flix.vercel.app/') === 0) {
                                isTopWrapperChild = true;
                            }
                        }
                    } catch (e) {}
                    var isControlFrame = (window === window.top) || isTopWrapperChild;

                    window.__LF_AUDIO_PREF = ${JSONObject.quote(safeAudio)};
                    window.__LF_INTRO_PLAYING = $introBool;

                    var fallbackUnmuteUntil = 0;
                    var fallbackUnmuteBtnClicks = 0;
                    var lastFallbackUnmuteClickAt = 0;
                    var wasExtractorOrIntroActive = false;

                    window.__lfSetIntroState = function(active) {
                        var prev = !!window.__LF_INTRO_PLAYING;
                        window.__LF_INTRO_PLAYING = !!active;
                        if (prev && !window.__LF_INTRO_PLAYING) {
                            fallbackUnmuteUntil = Date.now() + 8000;
                            fallbackUnmuteBtnClicks = 0;
                        }
                        if (typeof enforceIntroMediaState === 'function') {
                            try { enforceIntroMediaState(); } catch (e) {}
                        }
                        if (typeof broadcastStateToIframes === 'function') {
                            try { broadcastStateToIframes(); } catch (e) {}
                        }
                    };
                    window.__lfSetAudioPref = function(pref) {
                        var nextPref = (pref === 'original') ? 'original' : 'pt';
                        var changed = window.__LF_AUDIO_PREF !== nextPref;
                        window.__LF_AUDIO_PREF = nextPref;
                        fallbackUnmuteUntil = Date.now() + 8000;
                        fallbackUnmuteBtnClicks = 0;
                        if (changed && typeof window.__lfOnAudioPrefChanged === 'function') {
                            try { window.__lfOnAudioPrefChanged(nextPref); } catch (e) {}
                        }
                    };

                    var channelNum = 2;
                    try {
                        var bCh = window.LoveFlixCanal2Bridge;
                        if (bCh && typeof bCh.getChannel === 'function') {
                            channelNum = bCh.getChannel() || 2;
                        }
                    } catch (e) {}
                    var SELO_SKIP_SECONDS = (channelNum === 2 || host.indexOf('superflix') !== -1) ? 10 : 0;

                    function isExtractorMode() {
                        try {
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (bridge && typeof bridge.isExtractorMode === 'function') {
                                return !!bridge.isExtractorMode();
                            }
                        } catch (e) {}
                        return false;
                    }

                    function isPrewarmOnly() {
                        try {
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (bridge && typeof bridge.isPrewarmOnly === 'function') {
                                return !!bridge.isPrewarmOnly();
                            }
                        } catch (e) {}
                        return false;
                    }

                    function hasCapturedStreamNative() {
                        try {
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (bridge && typeof bridge.hasCapturedStream === 'function') {
                                return !!bridge.hasCapturedStream();
                            }
                        } catch (e) {}
                        return false;
                    }

                    function syncNativeBridgeState() {
                        try {
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (!bridge) return;
                            if (typeof bridge.isIntroPlaying === 'function') {
                                window.__LF_INTRO_PLAYING = !!bridge.isIntroPlaying();
                            }
                            if (typeof bridge.getAudioPref === 'function') {
                                var p = bridge.getAudioPref();
                                if (p === 'original' || p === 'pt') {
                                    window.__LF_AUDIO_PREF = p;
                                }
                            }
                        } catch (e) {}
                    }
                    syncNativeBridgeState();
                    if (isControlFrame) {
                        try {
                            window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.onControlFrameAttached === 'function' &&
                                window.LoveFlixCanal2Bridge.onControlFrameAttached(location.href || '');
                        } catch (e) {}
                    }

                    // Passive network & media stream sniffer across all player frames
                    var reportedStreamUrls = {};
                    var reportedManifestUrls = {};
                    var reportedSubUrls = {};
                    var lastCandidateReportedAt = 0;

                    function resolveAbsUrl(raw) {
                        if (!raw || typeof raw !== 'string') return '';
                        try {
                            return new URL(raw, location.href).toString();
                        } catch (e) {
                            return '';
                        }
                    }

                    function reportManifestCaptured(rawUrl, manifestText) {
                        try {
                            if (!manifestText || typeof manifestText !== 'string') return;
                            if (manifestText.trimStart().indexOf('#EXTM3U') !== 0) return;
                            var abs = resolveAbsUrl(rawUrl);
                            if (!abs || !/^https?:\/\//i.test(abs)) return;
                            var lower = abs.toLowerCase();
                            if (
                                lower.indexOf('love-flix.vercel.app') !== -1 ||
                                lower.indexOf('cloudflare') !== -1 ||
                                lower.indexOf('lv_0_20261031') !== -1
                            ) {
                                return;
                            }
                            if (reportedManifestUrls[abs]) return;
                            reportedManifestUrls[abs] = true;
                            reportedStreamUrls[abs] = true;
                            lastCandidateReportedAt = Date.now();
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (bridge && typeof bridge.onJsManifestCaptured === 'function') {
                                bridge.onJsManifestCaptured(
                                    abs,
                                    manifestText,
                                    location.href || '',
                                    document.referrer || ''
                                );
                            } else if (bridge && typeof bridge.onJsStreamCandidate === 'function') {
                                bridge.onJsStreamCandidate(
                                    abs,
                                    'hls',
                                    location.href || '',
                                    document.referrer || ''
                                );
                            }
                        } catch (e) {}
                    }

                    function reportStreamCandidate(rawUrl, kindHint) {
                        try {
                            var abs = resolveAbsUrl(rawUrl);
                            if (!abs || !/^https?:\/\//i.test(abs)) return;
                            var lower = abs.toLowerCase();
                            if (
                                lower.indexOf('love-flix.vercel.app') !== -1 ||
                                lower.indexOf('cloudflare') !== -1 ||
                                lower.indexOf('lv_0_20261031') !== -1
                            ) {
                                return;
                            }
                            if (reportedStreamUrls[abs]) return;
                            reportedStreamUrls[abs] = true;
                            lastCandidateReportedAt = Date.now();
                            window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.onJsStreamCandidate === 'function' &&
                                window.LoveFlixCanal2Bridge.onJsStreamCandidate(
                                    abs,
                                    kindHint || '',
                                    location.href || '',
                                    document.referrer || ''
                                );
                        } catch (e) {}
                    }

                    function scanTextForStreamUrls(txt) {
                        try {
                            if (!txt || typeof txt !== 'string' || txt.length > 524288) return;
                            if (txt.trimStart().indexOf('#EXTM3U') === 0) return;
                            var norm = txt.replace(/\\\//g, '/');
                            var urlMatches = norm.match(/(?:https?:)?\/\/[^\s"'<>\\`]+|\/[^\s"'<>\\`]+?\.(?:m3u8|mp4|webm|mkv|vtt|srt|txt)(?:\?[^\s"'<>\\`]*)?|\/(?:hls|stream|playlist|manifest)\/[^\s"'<>\\`]*/gi);
                            if (!urlMatches) return;
                            for (var i = 0; i < urlMatches.length; i++) {
                                var cand = urlMatches[i].replace(/[,;}\]]+$/, '');
                                if (cand.length < 6) continue;
                                var lc = cand.toLowerCase();
                                if (/\.(vtt|srt)(\?|$)/i.test(lc)) {
                                    reportSubtitleCandidate(cand, '', '');
                                } else if (/(\.m3u8(\?|$)|\/hls(\/|\?|$)|\/stream\/|playlist|manifest|master(\.txt|\.json)?(\?|$))/i.test(lc)) {
                                    reportStreamCandidate(cand, 'hls');
                                } else if (/\.(mp4|webm|mkv)(\?|$)/i.test(lc)) {
                                    reportStreamCandidate(cand, 'mp4');
                                }
                            }
                        } catch (e) {}
                    }

                    function reportSubtitleCandidate(rawUrl, label, lang) {
                        try {
                            var abs = resolveAbsUrl(rawUrl);
                            if (!abs || !/^https?:\/\//i.test(abs)) return;
                            if (reportedSubUrls[abs]) return;
                            reportedSubUrls[abs] = true;
                            window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.onJsSubtitleCandidate === 'function' &&
                                window.LoveFlixCanal2Bridge.onJsSubtitleCandidate(
                                    abs,
                                    label || '',
                                    lang || '',
                                    location.href || ''
                                );
                        } catch (e) {}
                    }

                    try {
                        var origFetch = window.fetch;
                        if (typeof origFetch === 'function') {
                            window.fetch = function(input) {
                                var reqUrl = (typeof input === 'string') ? input : (input && input.url ? input.url : '');
                                var p = origFetch.apply(this, arguments);
                                try {
                                    p.then(function(res) {
                                        if (!res || !res.ok) return;
                                        var finalUrl = res.url || reqUrl;
                                        var ct = '';
                                        var cl = 0;
                                        try {
                                            ct = (res.headers && res.headers.get('content-type') || '').toLowerCase();
                                            cl = parseInt((res.headers && res.headers.get('content-length')) || '0', 10) || 0;
                                        } catch (e) {}
                                        if (ct.indexOf('mpegurl') !== -1 || /\.m3u8(\?|$)/i.test(finalUrl)) {
                                            if (typeof res.clone === 'function' && (cl === 0 || cl <= 2097152)) {
                                                res.clone().text().then(function(txt) {
                                                    if (txt && txt.trimStart().indexOf('#EXTM3U') === 0) {
                                                        reportManifestCaptured(finalUrl, txt);
                                                    } else {
                                                        reportStreamCandidate(finalUrl, 'hls');
                                                    }
                                                }).catch(function() {
                                                    reportStreamCandidate(finalUrl, 'hls');
                                                });
                                            } else {
                                                reportStreamCandidate(finalUrl, 'hls');
                                            }
                                        } else if (ct.indexOf('video/') === 0 || /\.(mp4|webm|mkv)(\?|$)/i.test(finalUrl)) {
                                            reportStreamCandidate(finalUrl, 'mp4');
                                        } else if (ct.indexOf('text/vtt') !== -1 || /\.(vtt|srt)(\?|$)/i.test(finalUrl)) {
                                            reportSubtitleCandidate(finalUrl, '', '');
                                        } else if (
                                            typeof res.clone === 'function' &&
                                            ct.indexOf('audio/') !== 0 &&
                                            !/\.(ts|m4s|aac|m4a|mp3|opus|svg|ico)(\?|$)/i.test(finalUrl) &&
                                            (cl === 0 || cl <= 2097152)
                                        ) {
                                            var isImgOrFontExt = /\.(png|jpe?g|webp|gif|woff2?)(\?|$)/i.test(finalUrl);
                                            var cloned = res.clone();
                                            if (!isImgOrFontExt && (ct.indexOf('json') !== -1 || ct.indexOf('text/') === 0 || ct === '' || ct.indexOf('javascript') !== -1)) {
                                                cloned.text().then(function(txt) {
                                                    if (!txt) return;
                                                    if (txt.trimStart().indexOf('#EXTM3U') === 0) {
                                                        reportManifestCaptured(finalUrl, txt);
                                                    } else {
                                                        scanTextForStreamUrls(txt);
                                                    }
                                                }).catch(function() {});
                                            } else if ((!isImgOrFontExt || cl === 0 || cl <= 524288) && cloned.body && typeof cloned.body.getReader === 'function' && typeof TextDecoder === 'function') {
                                                (function(urlRef, respBody) {
                                                    var reader = respBody.getReader();
                                                    var chunks = [];
                                                    var totalBytes = 0;
                                                    var isM3u = false;
                                                    var MAX_MANIFEST_BYTES = 2097152;
                                                    function finishM3u() {
                                                        try {
                                                            var merged = new Uint8Array(totalBytes);
                                                            var offset = 0;
                                                            for (var ci = 0; ci < chunks.length; ci++) {
                                                                merged.set(chunks[ci], offset);
                                                                offset += chunks[ci].length;
                                                            }
                                                            var fullTxt = new TextDecoder('utf-8', { fatal: false }).decode(merged);
                                                            if (fullTxt && fullTxt.trimStart().indexOf('#EXTM3U') === 0) {
                                                                reportManifestCaptured(urlRef, fullTxt);
                                                            } else {
                                                                reportStreamCandidate(urlRef, 'hls');
                                                            }
                                                        } catch (e) {
                                                            reportStreamCandidate(urlRef, 'hls');
                                                        }
                                                    }
                                                    function readNext() {
                                                        reader.read().then(function(resChunk) {
                                                            if (!resChunk) return;
                                                            var val = resChunk.value;
                                                            if (val && val.length > 0) {
                                                                if (!isM3u) {
                                                                    var head = new TextDecoder('utf-8', { fatal: false }).decode(val.slice(0, 96));
                                                                    if (!head || head.trimStart().indexOf('#EXTM3U') !== 0) {
                                                                        try { reader.cancel(); } catch (e) {}
                                                                        return;
                                                                    }
                                                                    isM3u = true;
                                                                }
                                                                if (totalBytes + val.length > MAX_MANIFEST_BYTES) {
                                                                    try { reader.cancel(); } catch (e) {}
                                                                    reportStreamCandidate(urlRef, 'hls');
                                                                    return;
                                                                }
                                                                chunks.push(val);
                                                                totalBytes += val.length;
                                                            }
                                                            if (resChunk.done) {
                                                                if (isM3u) finishM3u();
                                                                return;
                                                            }
                                                            if (isM3u) {
                                                                readNext();
                                                            } else {
                                                                try { reader.cancel(); } catch (e) {}
                                                            }
                                                        }).catch(function() {
                                                            if (isM3u) reportStreamCandidate(urlRef, 'hls');
                                                        });
                                                    }
                                                    readNext();
                                                })(finalUrl, cloned.body);
                                            }
                                        }
                                    }).catch(function() {});
                                } catch (e) {}
                                return p;
                            };
                        }
                    } catch (e) {}

                    try {
                        var origXhrOpen = XMLHttpRequest.prototype.open;
                        var origXhrSend = XMLHttpRequest.prototype.send;
                        XMLHttpRequest.prototype.open = function(method, url) {
                            this.__lfUrl = (typeof url === 'string') ? url : '';
                            return origXhrOpen.apply(this, arguments);
                        };
                        XMLHttpRequest.prototype.send = function() {
                            var xhr = this;
                            try {
                                xhr.addEventListener('load', function() {
                                    try {
                                        if (xhr.status < 200 || xhr.status >= 300) return;
                                        var finalUrl = xhr.responseURL || xhr.__lfUrl || '';
                                        var ct = (xhr.getResponseHeader('content-type') || '').toLowerCase();
                                        if (ct.indexOf('mpegurl') !== -1 || /\.m3u8(\?|$)/i.test(finalUrl)) {
                                            if ((!xhr.responseType || xhr.responseType === 'text') && typeof xhr.responseText === 'string' && xhr.responseText.trimStart().indexOf('#EXTM3U') === 0) {
                                                reportManifestCaptured(finalUrl, xhr.responseText);
                                            } else if (xhr.responseType === 'arraybuffer' && xhr.response && (xhr.response.byteLength || 0) <= 2097152 && typeof TextDecoder === 'function') {
                                                var fullM3u = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(xhr.response));
                                                if (fullM3u && fullM3u.trimStart().indexOf('#EXTM3U') === 0) {
                                                    reportManifestCaptured(finalUrl, fullM3u);
                                                } else {
                                                    reportStreamCandidate(finalUrl, 'hls');
                                                }
                                            } else {
                                                reportStreamCandidate(finalUrl, 'hls');
                                            }
                                        } else if (ct.indexOf('video/') === 0 || /\.(mp4|webm|mkv)(\?|$)/i.test(finalUrl)) {
                                            reportStreamCandidate(finalUrl, 'mp4');
                                        } else if (ct.indexOf('text/vtt') !== -1 || /\.(vtt|srt)(\?|$)/i.test(finalUrl)) {
                                            reportSubtitleCandidate(finalUrl, '', '');
                                        } else if (xhr.responseType === 'arraybuffer' && xhr.response && typeof TextDecoder === 'function') {
                                            try {
                                                var abLen = Math.min(96, xhr.response.byteLength || 0);
                                                if (abLen > 6) {
                                                    var abHead = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(xhr.response, 0, abLen));
                                                    if (abHead && abHead.trimStart().indexOf('#EXTM3U') === 0) {
                                                        if ((xhr.response.byteLength || 0) <= 2097152) {
                                                            var fullAb = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(xhr.response));
                                                            reportManifestCaptured(finalUrl, fullAb);
                                                        } else {
                                                            reportStreamCandidate(finalUrl, 'hls');
                                                        }
                                                    }
                                                }
                                            } catch (abErr) {}
                                        } else if (xhr.responseType === 'blob' && xhr.response && typeof FileReader === 'function' && (xhr.response.size || 0) > 6 && (xhr.response.size || 0) <= 2097152) {
                                            try {
                                                (function(urlRef, blobObj) {
                                                    var fr = new FileReader();
                                                    fr.onload = function() {
                                                        try {
                                                            var txt = typeof fr.result === 'string' ? fr.result : '';
                                                            if (!txt) return;
                                                            if (txt.trimStart().indexOf('#EXTM3U') === 0) {
                                                                reportManifestCaptured(urlRef, txt);
                                                            } else if (/(\.m3u8|\.mp4|\.webm)/i.test(txt)) {
                                                                scanTextForStreamUrls(txt);
                                                            }
                                                        } catch (e) {}
                                                    };
                                                    fr.readAsText(blobObj);
                                                })(finalUrl, xhr.response);
                                            } catch (blobErr) {}
                                        } else if (xhr.responseType === 'json' && xhr.response) {
                                            try { scanTextForStreamUrls(JSON.stringify(xhr.response)); } catch (jErr) {}
                                        } else if ((!xhr.responseType || xhr.responseType === 'text') && typeof xhr.responseText === 'string') {
                                            if (xhr.responseText.trimStart().indexOf('#EXTM3U') === 0) {
                                                reportManifestCaptured(finalUrl, xhr.responseText);
                                            } else {
                                                scanTextForStreamUrls(xhr.responseText);
                                            }
                                        }
                                    } catch (e) {}
                                });
                            } catch (e) {}
                            return origXhrSend.apply(this, arguments);
                        };
                    } catch (e) {}

                    // Hook HTMLMediaElement.src, Element.setAttribute('src'), and Hls.prototype.loadSource
                    try {
                        var mediaDesc = typeof HTMLMediaElement !== 'undefined' &&
                            Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
                        if (mediaDesc && mediaDesc.set && mediaDesc.configurable) {
                            Object.defineProperty(HTMLMediaElement.prototype, 'src', {
                                configurable: true,
                                enumerable: mediaDesc.enumerable,
                                get: mediaDesc.get,
                                set: function(val) {
                                    try {
                                        if (typeof val === 'string' && val && val.indexOf('blob:') !== 0) {
                                            reportStreamCandidate(val, /\.m3u8(\?|$)/i.test(val) ? 'hls' : '');
                                        }
                                    } catch (e) {}
                                    return mediaDesc.set.call(this, val);
                                }
                            });
                        }
                    } catch (e) {}

                    try {
                        var origSetAttr = Element.prototype.setAttribute;
                        Element.prototype.setAttribute = function(name, val) {
                            try {
                                if (
                                    typeof name === 'string' &&
                                    name.toLowerCase() === 'src' &&
                                    typeof val === 'string' &&
                                    val &&
                                    val.indexOf('blob:') !== 0
                                ) {
                                    var tName = (this.tagName || '').toUpperCase();
                                    if (tName === 'VIDEO' || tName === 'SOURCE') {
                                        reportStreamCandidate(val, /\.m3u8(\?|$)/i.test(val) ? 'hls' : '');
                                    } else if (tName === 'TRACK') {
                                        reportSubtitleCandidate(
                                            val,
                                            (this.getAttribute && this.getAttribute('label')) || '',
                                            (this.getAttribute && this.getAttribute('srclang')) || ''
                                        );
                                    }
                                }
                            } catch (e) {}
                            return origSetAttr.apply(this, arguments);
                        };
                    } catch (e) {}

                    function hookHlsIfPresent() {
                        try {
                            if (window.Hls && window.Hls.prototype && typeof window.Hls.prototype.loadSource === 'function' && !window.Hls.prototype.loadSource.__lfHooked) {
                                var origLoadSource = window.Hls.prototype.loadSource;
                                var wrappedLoadSource = function(srcUrl) {
                                    try {
                                        if (typeof srcUrl === 'string' && srcUrl && srcUrl.indexOf('blob:') !== 0) {
                                            reportStreamCandidate(srcUrl, 'hls');
                                        }
                                    } catch (e) {}
                                    return origLoadSource.apply(this, arguments);
                                };
                                wrappedLoadSource.__lfHooked = true;
                                window.Hls.prototype.loadSource = wrappedLoadSource;
                            }
                        } catch (e) {}
                    }
                    hookHlsIfPresent();

                    // 1. Block popups / new tabs inside player and subframes
                    try {
                        window.open = function() { return null; };
                    } catch (e) {}

                    // 2. Inject CSS to hide SuperFlixAPI watermark/selo, episode list & ad overlays
                    function injectCleanCss(targetDoc) {
                        var doc = targetDoc || document;
                        try {
                            if (!doc || doc.getElementById('__lf_clean_css')) return;
                            var style = doc.createElement('style');
                            style.id = '__lf_clean_css';
                            style.textContent = [
                                '[class*="watermark" i], [id*="watermark" i],',
                                '[class*="selo" i], [id*="selo" i],',
                                '[class*="oferecimento" i], [id*="oferecimento" i],',
                                '[class*="superflix-logo" i], [class*="superflix-watermark" i],',
                                '[class*="superflix-badge" i], [class*="superflix-selo" i],',
                                'img[src*="superflix" i], img[alt*="superflix" i],',
                                '.episode-list, #episode-list, .ep-list, #epList {',
                                '  display: none !important;',
                                '  opacity: 0 !important;',
                                '  visibility: hidden !important;',
                                '  pointer-events: none !important;',
                                '}'
                            ].join('\n');
                            var target = doc.head || doc.documentElement;
                            if (target) target.appendChild(style);
                        } catch (e) {}
                    }

                    function hasDirectPlayerMounted(docRef) {
                        var doc = docRef || document;
                        if (!doc || !doc.querySelector) return false;
                        var v = doc.querySelector('video');
                        if (v && (v.readyState >= 1 || v.currentSrc || v.src)) return true;
                        var iframes = doc.querySelectorAll('iframe');
                        for (var i = 0; i < iframes.length; i++) {
                            var fr = iframes[i];
                            var s = (fr.getAttribute('src') || '').toLowerCase();
                            if (
                                s &&
                                s.indexOf('cloudflare') === -1 &&
                                s.indexOf('turnstile') === -1 &&
                                s.indexOf('hcaptcha') === -1 &&
                                s.indexOf('recaptcha') === -1 &&
                                s.indexOf('about:blank') === -1
                            ) {
                                try {
                                    var r = fr.getBoundingClientRect();
                                    if (r && r.width > 120 && r.height > 80) {
                                        return true;
                                    }
                                } catch (e) {
                                    return true;
                                }
                            }
                        }
                        return false;
                    }

                    function isSuperFlixBadgeNode(el) {
                        if (!el || el.nodeType !== 1) return false;
                        var tag = (el.tagName || '').toUpperCase();
                        if (
                            tag === 'HTML' || tag === 'BODY' || tag === 'HEAD' ||
                            tag === 'SCRIPT' || tag === 'STYLE' || tag === 'VIDEO' ||
                            tag === 'AUDIO' || tag === 'IFRAME' || tag === 'BUTTON'
                        ) {
                            return false;
                        }
                        if (el.querySelector && (el.querySelector('video') || el.querySelector('iframe') || el.querySelector('button') || el.querySelector('a') || el.querySelector('[role="button"]'))) {
                            return false;
                        }
                        var cls = (typeof el.className === 'string' ? el.className : '') + ' ' + (el.id || '');
                        if (/\b(watermark|selo|oferecimento|superflix[-_ ]?(logo|badge|selo|watermark|brand))\b/i.test(cls)) {
                            return true;
                        }
                        var txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
                        if (!txt || txt.length > 120) return false;
                        return /um\s+oferecimento|oferecimento\s*:?\s*superflix|superflix\s*api|superflixapi/i.test(txt);
                    }

                    function isTransparentClickShield(el) {
                        if (!el || el.nodeType !== 1) return false;
                        var tag = (el.tagName || '').toUpperCase();
                        if (tag !== 'DIV' && tag !== 'A' && tag !== 'SPAN') return false;
                        if (el.querySelector && (el.querySelector('video') || el.querySelector('iframe') || el.querySelector('button') || el.querySelector('input') || el.querySelector('[role="button"]'))) {
                            return false;
                        }
                        var txt = (el.innerText || '').trim();
                        if (txt.length > 0) return false;
                        var cs = window.getComputedStyle(el);
                        if (!cs) return false;
                        if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
                        var z = parseInt(cs.zIndex || '0', 10);
                        if (!(z >= 50)) return false;
                        var rect = el.getBoundingClientRect();
                        if (rect.width < window.innerWidth * 0.65 || rect.height < window.innerHeight * 0.65) {
                            return false;
                        }
                        var bg = cs.backgroundColor || '';
                        var isTransparent = bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)' || parseFloat(cs.opacity || '1') < 0.08;
                        return isTransparent;
                    }

                    function hideNode(node) {
                        if (!node || !node.style) return;
                        node.style.setProperty('display', 'none', 'important');
                        node.style.setProperty('opacity', '0', 'important');
                        node.style.setProperty('visibility', 'hidden', 'important');
                        node.style.setProperty('pointer-events', 'none', 'important');
                        if (node.dataset) node.dataset.lfHidden = '1';
                    }

                    function blankDirectBrandingTextNodes(el) {
                        if (!el || !el.childNodes) return;
                        for (var c = 0; c < el.childNodes.length; c++) {
                            var child = el.childNodes[c];
                            if (child && child.nodeType === 3 && child.nodeValue) {
                                var val = child.nodeValue.replace(/\s+/g, ' ').trim();
                                if (val && val.length <= 90 && /um\s+oferecimento|oferecimento|superflix\s*api|superflixapi/i.test(val)) {
                                    child.nodeValue = '';
                                }
                            }
                        }
                    }

                    function cleanBrandingInRoot(root, docRef) {
                        injectCleanCss(docRef || document);
                        if (!root || !root.querySelectorAll) return;
                        try {
                            var sel = 'div, span, p, a, img, small, label, section, header, footer, aside, b, strong, em, font, h1, h2, h3, h4, h5, h6, center, figcaption, svg';
                            var nodes = root.querySelectorAll(sel);
                            var playerMounted = hasDirectPlayerMounted(docRef || document);
                            for (var i = 0; i < nodes.length; i++) {
                                var node = nodes[i];
                                if (node.shadowRoot) {
                                    cleanBrandingInRoot(node.shadowRoot, docRef || document);
                                }
                                blankDirectBrandingTextNodes(node);
                                if (node.dataset && node.dataset.lfHidden === '1') continue;
                                if (isSuperFlixBadgeNode(node) || isTransparentClickShield(node)) {
                                    hideNode(node);
                                }
                            }
                            if (playerMounted) {
                                var backCandidates = root.querySelectorAll('button, a, [role="button"]');
                                for (var b = 0; b < backCandidates.length; b++) {
                                    var btn = backCandidates[b];
                                    var bTxt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
                                    if (bTxt === 'voltar' || bTxt === '← voltar') {
                                        btn.style.setProperty('opacity', '0', 'important');
                                        btn.style.setProperty('pointer-events', 'none', 'important');
                                    }
                                }
                            }
                        } catch (e) {}
                    }

                    function cleanBrandingAndOverlays(root) {
                        cleanBrandingInRoot(root || document, document);
                        try {
                            var childFrames = document.querySelectorAll('iframe');
                            for (var f = 0; f < childFrames.length; f++) {
                                try {
                                    var cDoc = childFrames[f].contentDocument;
                                    if (cDoc) {
                                        cleanBrandingInRoot(cDoc, cDoc);
                                        wireMediaWatchersInDoc(cDoc);
                                    }
                                } catch (crossErr) {}
                            }
                        } catch (e) {}
                    }

                    // 3. Intro Mute / Resume Sync + Safe Initial Selo Skip across frames
                    var heldVideos = [];
                    function trySkipInitialSelo(v) {
                        try {
                            if (!v || window.__LF_INTRO_PLAYING || SELO_SKIP_SECONDS <= 0) return;
                            if (v.dataset && v.dataset.lfSeloSkipped === '1') return;
                            if (v.readyState >= 1 && isFinite(v.duration) && v.duration > 60 && v.currentTime < (SELO_SKIP_SECONDS - 1)) {
                                if (v.dataset) v.dataset.lfSeloSkipped = '1';
                                v.currentTime = SELO_SKIP_SECONDS;
                            } else if (v.readyState >= 1 && isFinite(v.duration) && v.duration > 60 && v.currentTime >= (SELO_SKIP_SECONDS - 1)) {
                                if (v.dataset) v.dataset.lfSeloSkipped = '1';
                            }
                        } catch (e) {}
                    }

                    var lastAutoPlayKickAt = 0;
                    var autoPlayClickAttempts = 0;
                    function isLikelyPlayOverlayButton(el) {
                        if (!el || el.nodeType !== 1) return false;
                        var meta = (
                            (el.getAttribute && (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('data-plyr') || '')) +
                            ' ' + (typeof el.className === 'string' ? el.className : '') +
                            ' ' + (el.id || '')
                        ).toLowerCase();
                        if (/(mute|volume|fullscreen|pip|setting|config|gear|quality|subtitl|caption|pause|back|voltar|forward|rewind|close|fechar|share|cast|download)/i.test(meta)) {
                            return false;
                        }
                        if (/(play|reproduzir|assistir|start|big-play|icon-display|overlaid)/i.test(meta)) {
                            return isVisibleEl(el);
                        }
                        return false;
                    }

                    function kickSubframePlayInDoc(docRef) {
                        var doc = docRef || document;
                        if (!doc || !doc.querySelectorAll) return;
                        var medias = doc.querySelectorAll('video, audio');
                        var hasPlayingVideo = false;
                        for (var i = 0; i < medias.length; i++) {
                            var m = medias[i];
                            if (!m.muted) m.muted = true;
                            if (m.dataset) m.dataset.lfIntroMuted = '1';
                            if (m.tagName === 'VIDEO') {
                                if (!m.paused) {
                                    hasPlayingVideo = true;
                                } else if (m.readyState >= 0) {
                                    try {
                                        var p = m.play();
                                        if (p && typeof p.catch === 'function') p.catch(function() {});
                                    } catch (e) {}
                                }
                            }
                        }
                        if (hasPlayingVideo || autoPlayClickAttempts >= 18 || (Date.now() - lastAutoPlayKickAt) < 700) {
                            return;
                        }
                        var playSelectors = [
                            '.plyr__control--overlaid',
                            '.vjs-big-play-button',
                            '.jw-icon-display',
                            '.jw-display-icon-container',
                            '[data-plyr="play"]',
                            '[aria-label*="play" i]',
                            '[aria-label*="reproduzir" i]',
                            '[aria-label*="assistir" i]',
                            '[title*="play" i]',
                            'button[class*="play" i]',
                            'div[class*="play-btn" i]',
                            'div[class*="play-button" i]',
                            'div[class*="playBtn" i]',
                            'div[class*="playButton" i]'
                        ].join(', ');
                        var playBtns = doc.querySelectorAll(playSelectors);
                        for (var b = 0; b < playBtns.length; b++) {
                            if (isLikelyPlayOverlayButton(playBtns[b])) {
                                lastAutoPlayKickAt = Date.now();
                                autoPlayClickAttempts += 1;
                                triggerJsClick(playBtns[b]);
                                return;
                            }
                        }
                        // Fallback: check element at viewport center inside sub-player frame
                        if (!isControlFrame && doc.elementFromPoint) {
                            var vw = window.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
                            var vh = window.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0;
                            if (vw > 100 && vh > 80) {
                                var centerEl = doc.elementFromPoint(Math.round(vw * 0.5), Math.round(vh * 0.5));
                                if (centerEl && centerEl !== doc.body && centerEl !== doc.documentElement) {
                                    var clickable = centerEl.closest ? centerEl.closest('button, [role="button"], a, svg, div') : centerEl;
                                    if (clickable && clickable !== doc.body && clickable !== doc.documentElement && clickable.tagName !== 'VIDEO') {
                                        lastAutoPlayKickAt = Date.now();
                                        autoPlayClickAttempts += 1;
                                        triggerJsClick(clickable);
                                    }
                                }
                            }
                        }
                    }

                    function tryClickEmbedUnmuteIfMuted(doc) {
                        if (!doc || !doc.querySelectorAll) return;
                        var now = Date.now();
                        if (now > fallbackUnmuteUntil || fallbackUnmuteBtnClicks >= 4 || (now - lastFallbackUnmuteClickAt) < 500) {
                            return;
                        }
                        var unmuteSelectors = [
                            '[data-plyr="mute"][aria-pressed="true"]',
                            '.plyr__controls [data-plyr="mute"][aria-pressed="true"]',
                            '.vjs-mute-control.vjs-vol-0',
                            '.jw-icon-volume.jw-off',
                            'button[aria-label*="unmute" i]',
                            'button[aria-label*="ativar som" i]',
                            'button[aria-label*="ativar áudio" i]',
                            'button[aria-label*="ativar audio" i]',
                            'button[title*="unmute" i]',
                            'button[title*="ativar som" i]',
                            'button[class*="unmute" i]'
                        ].join(', ');
                        try {
                            var btns = doc.querySelectorAll(unmuteSelectors);
                            for (var i = 0; i < btns.length; i++) {
                                if (isVisibleEl(btns[i])) {
                                    lastFallbackUnmuteClickAt = now;
                                    fallbackUnmuteBtnClicks += 1;
                                    triggerJsClick(btns[i]);
                                    return;
                                }
                            }
                        } catch (e) {}
                    }

                    function unmuteMediaEl(m) {
                        if (!m) return;
                        try {
                            if (m.hasAttribute && m.hasAttribute('muted')) {
                                m.removeAttribute('muted');
                            }
                            if (m.muted) m.muted = false;
                            if (!isFinite(m.volume) || m.volume === 0) m.volume = 1;
                            if (m.dataset) {
                                m.dataset.lfIntroMuted = '';
                                m.dataset.lfFallbackUnmuted = '1';
                            }
                        } catch (e) {}
                    }

                    function enforceIntroMediaStateInDoc(docRef) {
                        var doc = docRef || document;
                        if (!doc || !doc.querySelectorAll) return;
                        var active = !!window.__LF_INTRO_PLAYING;
                        var extractorActive = isExtractorMode();
                        if (extractorActive || active) {
                            wasExtractorOrIntroActive = true;
                        } else if (wasExtractorOrIntroActive) {
                            wasExtractorOrIntroActive = false;
                            fallbackUnmuteUntil = Date.now() + 8000;
                            fallbackUnmuteBtnClicks = 0;
                        }
                        if (extractorActive && !hasCapturedStreamNative()) {
                            var canKickControlTopPlayer = isControlFrame &&
                                findServerCandidates(getClickableNodes()).length === 0 &&
                                hasDirectPlayerMounted(doc);
                            if (!isControlFrame || canKickControlTopPlayer) {
                                kickSubframePlayInDoc(doc);
                                return;
                            }
                        }
                        var medias = doc.querySelectorAll('video, audio');
                        var now = Date.now();
                        var needsUiUnmuteClick = false;
                        for (var i = 0; i < medias.length; i++) {
                            var m = medias[i];
                            if (extractorActive) {
                                // Keep background extractor silent while sniffing stream URLs,
                                // and let it play quietly so the player requests the .m3u8/.mp4!
                                if (!m.muted) m.muted = true;
                                if (m.dataset) m.dataset.lfIntroMuted = '1';
                                continue;
                            }
                            if (active) {
                                if (!m.muted) m.muted = true;
                                if (!m.paused) {
                                    try { m.pause(); } catch (e) {}
                                    if (heldVideos.indexOf(m) === -1) heldVideos.push(m);
                                }
                                if (m.dataset) m.dataset.lfIntroMuted = '1';
                            } else {
                                var shouldEnsureUnmuted = (m.dataset && m.dataset.lfIntroMuted === '1') ||
                                    (m.dataset && m.dataset.lfFallbackUnmuted !== '1') ||
                                    (now <= fallbackUnmuteUntil);
                                if (shouldEnsureUnmuted) {
                                    if (m.muted || m.volume === 0) {
                                        needsUiUnmuteClick = true;
                                    }
                                    unmuteMediaEl(m);
                                }
                                if (m.tagName === 'VIDEO') {
                                    trySkipInitialSelo(m);
                                }
                                if (heldVideos.indexOf(m) !== -1) {
                                    try { m.play(); } catch (e) {}
                                }
                            }
                        }
                        if (!extractorActive && !active && (needsUiUnmuteClick || now <= fallbackUnmuteUntil)) {
                            tryClickEmbedUnmuteIfMuted(doc);
                        }
                    }

                    function enforceIntroMediaState() {
                        enforceIntroMediaStateInDoc(document);
                        try {
                            var childFrames = document.querySelectorAll('iframe');
                            for (var f = 0; f < childFrames.length; f++) {
                                try {
                                    var cDoc = childFrames[f].contentDocument;
                                    if (cDoc) enforceIntroMediaStateInDoc(cDoc);
                                } catch (e) {}
                            }
                        } catch (e) {}
                        if (!window.__LF_INTRO_PLAYING) heldVideos = [];
                    }

                    function broadcastStateToIframes() {
                        var frames = document.querySelectorAll('iframe');
                        for (var i = 0; i < frames.length; i++) {
                            try {
                                frames[i].contentWindow.postMessage({
                                    type: 'LF_CANAL2_STATE',
                                    introPlaying: !!window.__LF_INTRO_PLAYING,
                                    audioPref: window.__LF_AUDIO_PREF
                                }, '*');
                            } catch (e) {}
                        }
                    }

                    // Watch media elements for alive state, intro hold, initial selo skip & stream URL capture
                    var reportedAlive = false;
                    function reportVideoAlive() {
                        if (reportedAlive) return;
                        reportedAlive = true;
                        try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onVideoAlive(); } catch (e) {}
                        try { window.top.postMessage({ type: 'LF_CANAL2_VIDEO_ALIVE' }, '*'); } catch (e) {}
                        if (!isControlFrame) {
                            try { window.parent.postMessage({ type: 'LF_CANAL2_VIDEO_ALIVE' }, '*'); } catch (e) {}
                        }
                    }

                    var lastResourceScanIdx = 0;
                    function inspectMediaUrlsInDoc(docRef) {
                        var doc = docRef || document;
                        if (!doc || !doc.querySelectorAll) return;
                        try {
                            if (
                                doc === document &&
                                isExtractorMode() &&
                                !hasCapturedStreamNative() &&
                                typeof performance !== 'undefined' &&
                                typeof performance.getEntriesByType === 'function'
                            ) {
                                var entries = performance.getEntriesByType('resource');
                                if (entries && entries.length > lastResourceScanIdx) {
                                    for (var r = lastResourceScanIdx; r < entries.length; r++) {
                                        var rUrl = entries[r] && entries[r].name ? entries[r].name : '';
                                        if (!rUrl || !/^https?:\/\//i.test(rUrl)) continue;
                                        var rLower = rUrl.toLowerCase();
                                        if (/\.(ts|m4s|js|css|png|jpe?g|webp|gif|svg|woff2?|ico)(\?|$)/i.test(rLower) && !/(\/hlsv|\/hls\/|m3u8|playlist|manifest)/i.test(rLower)) continue;
                                        if (/(\.m3u8(\?|$)|master\.txt(\?|$)|\/hlsv|\/hls\/|playlist|manifest)/i.test(rLower)) {
                                            reportStreamCandidate(rUrl, 'hls');
                                        } else if (/\.(mp4|webm|mkv)(\?|$)/i.test(rLower)) {
                                            reportStreamCandidate(rUrl, 'mp4');
                                        } else if (/\.(vtt|srt)(\?|$)/i.test(rLower)) {
                                            reportSubtitleCandidate(rUrl, '', '');
                                        }
                                    }
                                    lastResourceScanIdx = entries.length;
                                }
                            }
                        } catch (perfErr) {}

                        var videos = doc.querySelectorAll('video');
                        for (var i = 0; i < videos.length; i++) {
                            var v = videos[i];
                            var vSrc = v.currentSrc || v.src || '';
                            if (vSrc && vSrc.indexOf('blob:') !== 0 && (!isFinite(v.duration) || v.duration > 90)) {
                                reportStreamCandidate(vSrc, /\.m3u8(\?|$)/i.test(vSrc) ? 'hls' : 'mp4');
                            }
                            var sources = v.querySelectorAll ? v.querySelectorAll('source') : [];
                            for (var s = 0; s < sources.length; s++) {
                                var sUrl = sources[s].getAttribute('src') || '';
                                if (sUrl && sUrl.indexOf('blob:') !== 0) {
                                    reportStreamCandidate(sUrl, /\.m3u8(\?|$)/i.test(sUrl) ? 'hls' : 'mp4');
                                }
                            }
                        }
                        var tracks = doc.querySelectorAll('track');
                        for (var t = 0; t < tracks.length; t++) {
                            var tr = tracks[t];
                            var tSrc = tr.getAttribute('src') || '';
                            if (tSrc) {
                                reportSubtitleCandidate(tSrc, tr.getAttribute('label') || '', tr.getAttribute('srclang') || '');
                            }
                        }
                        if (isExtractorMode() && !hasCapturedStreamNative()) {
                            var scripts = doc.querySelectorAll('script:not([src])');
                            for (var scIdx = 0; scIdx < scripts.length; scIdx++) {
                                var sc = scripts[scIdx];
                                if (sc.dataset && sc.dataset.lfScanned === '1') continue;
                                if (sc.dataset) sc.dataset.lfScanned = '1';
                                var scText = sc.textContent || '';
                                if (scText.length > 16 && scText.length <= 262144 && (scText.indexOf('.m3u8') !== -1 || scText.indexOf('.mp4') !== -1 || scText.indexOf('/hls/') !== -1)) {
                                    scanTextForStreamUrls(scText);
                                }
                            }
                        }
                    }

                    function notifySubframeVideoPlaying(v) {
                        if (isControlFrame || !v) return;
                        try {
                            if (!v.paused && v.readyState >= 2) {
                                window.top.postMessage({
                                    type: 'LF_CANAL2_SUBFRAME_PLAYING',
                                    currentTime: v.currentTime || 0,
                                    duration: isFinite(v.duration) ? v.duration : 0,
                                    videoWidth: v.videoWidth || 0
                                }, '*');
                            }
                        } catch (e) {}
                    }

                    function wireMediaWatchersInDoc(docRef) {
                        var doc = docRef || document;
                        if (!doc || !doc.querySelectorAll) return;
                        inspectMediaUrlsInDoc(doc);
                        var videos = doc.querySelectorAll('video');
                        for (var i = 0; i < videos.length; i++) {
                            var v = videos[i];
                            if (v.dataset && v.dataset.lfWatched === '1') {
                                if (!isControlFrame && !v.paused && v.readyState >= 2) {
                                    notifySubframeVideoPlaying(v);
                                }
                                if (!isExtractorMode()) {
                                    trySkipInitialSelo(v);
                                    if (v.readyState >= 2 && (v.videoWidth > 0 || !v.paused)) {
                                        reportVideoAlive();
                                    }
                                }
                                continue;
                            }
                            if (v.dataset) v.dataset.lfWatched = '1';
                            v.addEventListener('loadedmetadata', function(ev) {
                                inspectMediaUrlsInDoc(doc);
                                if (!isExtractorMode()) trySkipInitialSelo(ev.currentTarget);
                            });
                            v.addEventListener('canplay', function(ev) {
                                inspectMediaUrlsInDoc(doc);
                                if (!isExtractorMode()) trySkipInitialSelo(ev.currentTarget);
                            });
                            v.addEventListener('play', function(ev) {
                                inspectMediaUrlsInDoc(doc);
                                notifySubframeVideoPlaying(ev.currentTarget);
                                if (window.__LF_INTRO_PLAYING || isExtractorMode()) {
                                    enforceIntroMediaState();
                                } else {
                                    if (Date.now() <= fallbackUnmuteUntil || (ev.currentTarget.dataset && ev.currentTarget.dataset.lfIntroMuted === '1') || (ev.currentTarget.dataset && ev.currentTarget.dataset.lfFallbackUnmuted !== '1')) {
                                        enforceIntroMediaState();
                                    }
                                    trySkipInitialSelo(ev.currentTarget);
                                }
                            });
                            v.addEventListener('loadeddata', function(ev) {
                                inspectMediaUrlsInDoc(doc);
                                enforceIntroMediaState();
                                notifySubframeVideoPlaying(ev.currentTarget);
                                if (!isExtractorMode()) {
                                    reportVideoAlive();
                                    trySkipInitialSelo(ev.currentTarget);
                                }
                            });
                            v.addEventListener('playing', function(ev) {
                                inspectMediaUrlsInDoc(doc);
                                notifySubframeVideoPlaying(ev.currentTarget);
                                if (window.__LF_INTRO_PLAYING || isExtractorMode()) {
                                    enforceIntroMediaState();
                                } else {
                                    if (Date.now() <= fallbackUnmuteUntil || (ev.currentTarget.dataset && ev.currentTarget.dataset.lfIntroMuted === '1') || (ev.currentTarget.dataset && ev.currentTarget.dataset.lfFallbackUnmuted !== '1')) {
                                        enforceIntroMediaState();
                                    }
                                    trySkipInitialSelo(ev.currentTarget);
                                    reportVideoAlive();
                                }
                            });
                            v.addEventListener('volumechange', function(ev) {
                                var mv = ev.currentTarget;
                                if (mv && !isExtractorMode() && !window.__LF_INTRO_PLAYING && (mv.muted || mv.volume === 0) && Date.now() <= fallbackUnmuteUntil) {
                                    unmuteMediaEl(mv);
                                }
                            });
                            v.addEventListener('timeupdate', function(ev) {
                                var tv = ev.currentTarget;
                                if (tv && !tv.paused && tv.readyState >= 2) {
                                    notifySubframeVideoPlaying(tv);
                                }
                            });
                            if (!isControlFrame && !v.paused && v.readyState >= 2) {
                                notifySubframeVideoPlaying(v);
                            }
                            if (!isExtractorMode()) {
                                trySkipInitialSelo(v);
                                if (v.readyState >= 2 && v.videoWidth > 0) {
                                    reportVideoAlive();
                                }
                            }
                        }
                    }

                    function wireMediaWatchers() {
                        hookHlsIfPresent();
                        wireMediaWatchersInDoc(document);
                        enforceIntroMediaState();
                    }

                    try {
                        window.top.postMessage({ type: 'LF_CANAL2_QUERY_STATE' }, '*');
                    } catch (e) {}

                    // 4. Control-Frame Automation: Turnstile -> Audio Pref -> Server Priority
                    var STORAGE_KEY = 'lf_c2_tried_' + (location.pathname || '');
                    function getTriedServers() {
                        try {
                            var raw = sessionStorage.getItem(STORAGE_KEY);
                            if (!raw) return [];
                            var parsed = JSON.parse(raw);
                            if (parsed && parsed.ts && (Date.now() - parsed.ts) < 45000 && Array.isArray(parsed.list)) {
                                return parsed.list;
                            }
                        } catch (e) {}
                        return [];
                    }
                    function addTriedServer(key) {
                        try {
                            var list = getTriedServers();
                            if (list.indexOf(key) === -1) list.push(key);
                            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), list: list }));
                        } catch (e) {}
                    }
                    function clearTriedServers() {
                        try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
                    }

                    var subframePlayingConfirmed = false;
                    var lastSubframePlayingAt = 0;

                    window.addEventListener('message', function(ev) {
                        var d = ev && ev.data;
                        if (!d || typeof d !== 'object') return;
                        if (d.type === 'LF_CANAL2_STATE') {
                            var prevIntro1 = !!window.__LF_INTRO_PLAYING;
                            window.__LF_INTRO_PLAYING = !!d.introPlaying;
                            if (prevIntro1 && !window.__LF_INTRO_PLAYING && !isExtractorMode()) {
                                fallbackUnmuteUntil = Date.now() + 8000;
                                fallbackUnmuteBtnClicks = 0;
                            }
                            if (d.audioPref === 'original' || d.audioPref === 'pt') {
                                var prefChanged = window.__LF_AUDIO_PREF !== d.audioPref;
                                window.__LF_AUDIO_PREF = d.audioPref;
                                if (prefChanged && typeof window.__lfOnAudioPrefChanged === 'function') {
                                    try { window.__lfOnAudioPrefChanged(d.audioPref); } catch (e) {}
                                }
                            }
                            enforceIntroMediaState();
                            broadcastStateToIframes();
                        } else if (d.type === 'LF_CANAL2_INTRO_STATE') {
                            var prevIntro2 = !!window.__LF_INTRO_PLAYING;
                            window.__LF_INTRO_PLAYING = !!d.active;
                            if (prevIntro2 && !window.__LF_INTRO_PLAYING && !isExtractorMode()) {
                                fallbackUnmuteUntil = Date.now() + 8000;
                                fallbackUnmuteBtnClicks = 0;
                            }
                            enforceIntroMediaState();
                            broadcastStateToIframes();
                        } else if (isControlFrame && d.type === 'LF_CANAL2_QUERY_STATE') {
                            try {
                                ev.source && ev.source.postMessage({
                                    type: 'LF_CANAL2_STATE',
                                    introPlaying: !!window.__LF_INTRO_PLAYING,
                                    audioPref: window.__LF_AUDIO_PREF
                                }, '*');
                            } catch (e) {}
                        } else if (isControlFrame && d.type === 'LF_CANAL2_SUBFRAME_PLAYING') {
                            subframePlayingConfirmed = true;
                            lastSubframePlayingAt = Date.now();
                            window.__lfPlaybackConfirmed = true;
                        } else if (isControlFrame && d.type === 'LF_CANAL2_VIDEO_ALIVE') {
                            window.__lfPlaybackConfirmed = true;
                            clearTriedServers();
                            reportVideoAlive();
                        } else if (isControlFrame && d.type === 'LF_CANAL2_IFRAME_ERROR') {
                            window.__lfSubframeError = true;
                        }
                    });

                    function isVisibleEl(el) {
                        if (!el) return false;
                        var cs = window.getComputedStyle(el);
                        if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') === 0) {
                            return false;
                        }
                        var rect = el.getBoundingClientRect();
                        return rect.width > 10 && rect.height > 10;
                    }

                    function hasRedBanSvg(el) {
                        if (!el || !el.querySelectorAll) return false;
                        var svgs = el.querySelectorAll('svg');
                        for (var i = 0; i < svgs.length; i++) {
                            var s = svgs[i];
                            var cls = (s.getAttribute && (s.getAttribute('class') || '')) || '';
                            if (/(ban|slash|blocked|disabled|lock|off|close|xmark)/i.test(cls)) return true;
                            var cs = window.getComputedStyle(s);
                            var col = (cs && cs.color) || '';
                            var m = col.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
                            if (m) {
                                var r = parseInt(m[1], 10);
                                var g = parseInt(m[2], 10);
                                var b = parseInt(m[3], 10);
                                var elCol = window.getComputedStyle(el).color || '';
                                if (r >= 175 && g <= 80 && b <= 80 && elCol.indexOf('255, 255, 255') === -1) {
                                    if (s.querySelector('line, [d*="M2 2"], [d*="m2 2"]')) return true;
                                }
                            }
                        }
                        return false;
                    }

                    function isDisabledEl(el) {
                        var cur = el;
                        for (var depth = 0; depth < 3 && cur && cur !== document.body; depth++) {
                            if (cur.disabled) return true;
                            if (cur.getAttribute) {
                                if (cur.getAttribute('aria-disabled') === 'true' || cur.getAttribute('data-disabled') === 'true') return true;
                            }
                            var cls = (typeof cur.className === 'string' ? cur.className : '').toLowerCase();
                            if (/(disabled|unavailable|offline|locked|bloqueado|indisponivel|cursor-not-allowed|pointer-events-none)/.test(cls)) return true;
                            var cs = window.getComputedStyle(cur);
                            if (cs && (cs.pointerEvents === 'none' || cs.cursor === 'not-allowed' || parseFloat(cs.opacity || '1') < 0.4)) return true;
                            if (depth === 0 && cur.querySelector && cur.querySelector('.fa-ban, .fa-lock, .fa-times-circle, .fa-circle-xmark, [class*="ban" i], [class*="disabled" i]')) {
                                return true;
                            }
                            if (depth === 0 && hasRedBanSvg(cur)) return true;
                            cur = cur.parentElement;
                        }
                        return false;
                    }

                    function hasRedAccentBackground(cs) {
                        if (!cs) return false;
                        var bg = cs.backgroundColor || '';
                        var m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
                        if (m) {
                            var r = parseInt(m[1], 10);
                            var g = parseInt(m[2], 10);
                            var b = parseInt(m[3], 10);
                            if (r >= 165 && g <= 75 && b <= 85) return true;
                        }
                        var img = cs.backgroundImage || '';
                        if (img && img !== 'none') {
                            if (/(#e50914|#ef4444|#dc2626|#f43f5e|#ff0000|rgb\(\s*2[0-5]\d\s*,\s*[0-6]?\d\s*,\s*[0-6]?\d)/i.test(img)) {
                                return true;
                            }
                        }
                        return false;
                    }

                    function isActiveEl(el) {
                        var cur = el;
                        for (var depth = 0; depth < 3 && cur && cur !== document.body; depth++) {
                            if (cur.getAttribute) {
                                if (
                                    cur.getAttribute('aria-selected') === 'true' ||
                                    cur.getAttribute('aria-pressed') === 'true' ||
                                    cur.getAttribute('aria-checked') === 'true' ||
                                    cur.getAttribute('data-active') === 'true' ||
                                    cur.getAttribute('data-selected') === 'true' ||
                                    cur.getAttribute('data-state') === 'active'
                                ) {
                                    return true;
                                }
                            }
                            var cls = (typeof cur.className === 'string' ? cur.className : '').toLowerCase();
                            if (/\b(active|selected|current|btn-active)\b/.test(cls) || /bg-red|bg-primary|bg-\[#e50914\]|bg-\[#ff253a\]|border-red/.test(cls)) return true;
                            var cs = window.getComputedStyle(cur);
                            if (hasRedAccentBackground(cs)) return true;
                            cur = cur.parentElement;
                        }
                        return false;
                    }

                    function isInteractiveCandidate(el, txt) {
                        var tag = (el.tagName || '').toUpperCase();
                        if (tag === 'BUTTON' || tag === 'A' || tag === 'LI') return true;
                        if (el.getAttribute) {
                            if (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab' || el.getAttribute('onclick')) return true;
                            if (el.hasAttribute('data-server') || el.hasAttribute('data-player') || el.hasAttribute('data-id') || el.hasAttribute('data-lang') || el.hasAttribute('data-audio')) return true;
                        }
                        var cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
                        if (/(server|player|audio|lang|btn|option|card|item|tab|pill|chip|cursor-pointer)/.test(cls)) return true;
                        var cs = window.getComputedStyle(el);
                        if (cs && cs.cursor === 'pointer') return true;
                        if (/^(servidor\s*(principal|alternativo|\d+)|player\s*\d+|dublado|legendado|original|portugu[eê]s|voltar|trocar\s*servidor)$/i.test(txt)) {
                            return true;
                        }
                        return false;
                    }

                    function normalizeLabelText(raw) {
                        return (raw || '').replace(/[›»>]+$/g, '').replace(/\s+/g, ' ').trim();
                    }

                    function containsInteractiveAncestorWithSameText(el, txt) {
                        var normTxt = normalizeLabelText(txt);
                        var p = el.parentElement;
                        while (p && p !== document.body) {
                            var pNorm = normalizeLabelText(p.innerText || p.textContent || '');
                            if (pNorm === normTxt && isInteractiveCandidate(p, pNorm)) {
                                return true;
                            }
                            if (pNorm.length > normTxt.length + 2) break;
                            p = p.parentElement;
                        }
                        return false;
                    }

                    function getClickableNodes() {
                        var sel = 'button, a, [role="button"], [role="tab"], li, div, span, label, p';
                        var raw = document.querySelectorAll(sel);
                        var out = [];
                        var seen = [];
                        for (var i = 0; i < raw.length; i++) {
                            var el = raw[i];
                            if (!isVisibleEl(el)) continue;
                            var rawText = (el.innerText || el.textContent || '').trim();
                            var lineBreaks = (rawText.match(/\n/g) || []).length;
                            var txt = normalizeLabelText(rawText);
                            if (!txt || txt.length > 130 || lineBreaks > 3) continue;
                            var lower = txt.toLowerCase();
                            if (lower.indexOf('dublado') !== -1 && lower.indexOf('legendado') !== -1) continue;
                            if (lower.indexOf('principal') !== -1 && lower.indexOf('alternativo') !== -1) continue;
                            if (!isInteractiveCandidate(el, txt)) continue;
                            // Prefer the outermost interactive card/tab/button for this single label (so icons/backgrounds are preserved)
                            if (containsInteractiveAncestorWithSameText(el, txt)) continue;
                            if (seen.indexOf(el) !== -1) continue;
                            seen.push(el);
                            out.push({ el: el, text: txt, lower: lower });
                        }
                        return out;
                    }

                    function triggerJsClick(el) {
                        if (!el) return;
                        var cx = 0;
                        var cy = 0;
                        try {
                            var r = el.getBoundingClientRect();
                            cx = Math.round(r.left + r.width * 0.5);
                            cy = Math.round(r.top + r.height * 0.5);
                        } catch (e) {}
                        var evOpts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy };
                        try { el.dispatchEvent(new PointerEvent('pointerdown', evOpts)); } catch (e) {}
                        try { el.dispatchEvent(new MouseEvent('mousedown', evOpts)); } catch (e) {}
                        try { el.dispatchEvent(new PointerEvent('pointerup', evOpts)); } catch (e) {}
                        try { el.dispatchEvent(new MouseEvent('mouseup', evOpts)); } catch (e) {}
                        try { el.click(); } catch (e) {}
                    }

                    function triggerNativeTapOrClick(el, preferJsBackup) {
                        if (!el) return false;
                        if (preferJsBackup) {
                            triggerJsClick(el);
                        }
                        try {
                            var rect = el.getBoundingClientRect();
                            var vw = window.innerWidth || document.documentElement.clientWidth || 0;
                            var vh = window.innerHeight || document.documentElement.clientHeight || 0;
                            if (rect && vw > 10 && vh > 10 && (rect.top < 12 || rect.bottom > (vh - 12) || rect.left < 0 || rect.right > vw)) {
                                try {
                                    if (typeof el.scrollIntoView === 'function') {
                                        el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' });
                                        rect = el.getBoundingClientRect();
                                    }
                                } catch (scrollErr) {}
                            }
                            if (
                                isControlFrame &&
                                rect && rect.width > 4 && rect.height > 4 &&
                                vw > 10 && vh > 10 &&
                                window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.nativeTapAt === 'function'
                            ) {
                                var cx = rect.left + rect.width * 0.5;
                                var cy = rect.top + rect.height * 0.5;
                                if (cx >= 2 && cx <= vw - 2 && cy >= 2 && cy <= vh - 2) {
                                    var hit = document.elementFromPoint(cx, cy);
                                    if (hit && hit !== el && !el.contains(hit) && isTransparentClickShield(hit)) {
                                        hideNode(hit);
                                    }
                                    var nx = Math.max(0.01, Math.min(0.99, cx / vw));
                                    var ny = Math.max(0.01, Math.min(0.99, cy / vh));
                                    window.LoveFlixCanal2Bridge.nativeTapAt(nx, ny);
                                    return true;
                                }
                            }
                        } catch (e) {}
                        if (!preferJsBackup) {
                            triggerJsClick(el);
                        }
                        return true;
                    }

                    function findServerCandidates(nodes) {
                        var candidates = [];
                        for (var i = 0; i < nodes.length; i++) {
                            var n = nodes[i];
                            if (isDisabledEl(n.el)) continue;
                            if (/^(dublado|legendado|original|voltar|← voltar|reportar|fechar|tentar novamente|copiar|trocar servidor|mudar servidor|outros servidores)$/i.test(n.lower)) continue;

                            var priority = 99;
                            if (/servidor\s*principal|\bprincipal\b|player\s*1\b|servidor\s*1\b|\bsuperflix\b|\bfhd\b|\bhd\b/.test(n.lower)) {
                                priority = 1;
                            } else if (/servidor\s*alternativo|\balternativo\b|servidor\s*2\b|player\s*2\b|\bbackup\b|secund[aá]rio|servidor\s*3\b|player\s*3\b/.test(n.lower)) {
                                priority = 2;
                            } else if (/(servidor|player|streamtape|filemoon|mixdrop|dood|vidhide|embed|warez|stream|op[cç][aã]o\s*\d)/.test(n.lower)) {
                                priority = 3;
                            }
                            if (priority < 99) {
                                candidates.push({ el: n.el, key: n.lower, priority: priority, order: i });
                            }
                        }
                        candidates.sort(function(a, b) {
                            if (a.priority !== b.priority) return a.priority - b.priority;
                            return a.order - b.order;
                        });
                        return candidates;
                    }

                    function findBackButton(nodes) {
                        if (nodes && nodes.length) {
                            for (var i = 0; i < nodes.length; i++) {
                                if (/^(voltar|← voltar|trocar servidor|mudar servidor|outros servidores|servidores)$/i.test(nodes[i].lower) || /\bvoltar\b|trocar\s+servidor/i.test(nodes[i].lower)) {
                                    return nodes[i].el;
                                }
                            }
                        }
                        // Fallback: cleanBrandingInRoot hides "Voltar" with opacity:0 & pointer-events:none once a player mounts,
                        // which would make getClickableNodes() skip it. Query directly ignoring opacity/pointer-events.
                        try {
                            var rawBtns = document.querySelectorAll('button, a, [role="button"], div, span');
                            for (var j = 0; j < rawBtns.length; j++) {
                                var el = rawBtns[j];
                                var cs = window.getComputedStyle(el);
                                if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
                                var r = el.getBoundingClientRect();
                                if (!r || r.width < 12 || r.height < 12) continue;
                                var txt = normalizeLabelText(el.innerText || el.textContent || '').toLowerCase();
                                if (!txt || txt.length > 35) continue;
                                if (/^(voltar|← voltar|trocar servidor|mudar servidor|outros servidores|servidores)$/i.test(txt) || /\bvoltar\b|trocar\s+servidor/i.test(txt)) {
                                    return el;
                                }
                            }
                        } catch (e) {}
                        return null;
                    }

                    function triggerBackToServerList(btn) {
                        if (!btn) return false;
                        try {
                            if (btn.style) {
                                btn.style.setProperty('pointer-events', 'auto', 'important');
                            }
                        } catch (e) {}
                        return triggerNativeTapOrClick(btn, true);
                    }

                    function hasTurnstileGate() {
                        var cfBox = document.querySelector('iframe[src*="challenges.cloudflare.com"], .cf-turnstile, .cf-turnstile-placeholder, .captcha-shell, #tsRetry, #tsError, .captcha-retry, #challenge-running, #challenge-stage');
                        if (cfBox && isVisibleEl(cfBox)) {
                            return true;
                        }
                        if (window._cf_chl_opt && !hasDirectPlayerMounted()) {
                            return true;
                        }
                        var txt = (document.body && document.body.innerText) || '';
                        if (/valida[cç][aã]o\s+segura|confirme\s+que\s+voc[eê]\s+[eé]\s+humano|pessoa\s+de\s+verdade|aguardando\s+verifica[cç][aã]o|n[aã]o\s+foi\s+poss[ií]vel\s+carregar\s+a\s+verifica[cç][aã]o|verifica[cç][aã]o\s+expirada|n[aã]o\s+deu\s+pra\s+confirmar|just\s+a\s+moment|verificando(\.\.\.|…|\s+seu|\s+navegador)/i.test(txt)) {
                            if (!hasDirectPlayerMounted() && findServerCandidates(getClickableNodes()).length === 0) {
                                return true;
                            }
                        }
                        var cfInput = document.querySelector('input[name="cf-turnstile-response"]');
                        if (cfInput && !hasDirectPlayerMounted() && findServerCandidates(getClickableNodes()).length === 0) {
                            return true;
                        }
                        return false;
                    }

                    var TS_RELOAD_KEY = 'lf_ts_reloads_' + (location.pathname || '');
                    function getTurnstileReloadCount() {
                        try {
                            var raw = sessionStorage.getItem(TS_RELOAD_KEY);
                            var parsed = raw ? JSON.parse(raw) : null;
                            if (parsed && parsed.ts && (Date.now() - parsed.ts) < 35000) {
                                return parsed.count || 0;
                            }
                        } catch (e) {}
                        return 0;
                    }
                    function bumpTurnstileReloadCount() {
                        var next = getTurnstileReloadCount() + 1;
                        try { sessionStorage.setItem(TS_RELOAD_KEY, JSON.stringify({ ts: Date.now(), count: next })); } catch (e) {}
                        return next;
                    }
                    function clearTurnstileReloadCount() {
                        try { sessionStorage.removeItem(TS_RELOAD_KEY); } catch (e) {}
                    }

                    function hasExplicitUnavailablePage(nodes) {
                        var txt = ((document.body && document.body.innerText) || '').trim();
                        if (!txt) return false;
                        if (/acesso\s+restrito[\s\S]*visualiza[cç][aã]o\s+externa|este\s+link\s+s[oó]\s+funciona\s+dentro\s+de\s+um\s+iframe/i.test(txt)) {
                            return true;
                        }
                        var hasPlayer = hasDirectPlayerMounted();
                        var hasButtonsOrServers = !!document.querySelector('video, iframe:not([src*="cloudflare"]), button') ||
                            (nodes && findServerCandidates(nodes).length > 0);
                        if (!hasPlayer && !hasButtonsOrServers && (/\b404\b.*not\s*found/i.test(txt) || /conte[uú]do\s+(n[aã]o\s+encontrado|indispon[ií]vel)|filme\s+n[aã]o\s+encontrado|s[eé]rie\s+n[aã]o\s+encontrada/i.test(txt))) {
                            return true;
                        }
                        return false;
                    }

                    function hasPlayerErrorBanner() {
                        var txt = ((document.body && document.body.innerText) || '').toLowerCase();
                        return /(servidor\s+indispon[ií]vel|erro\s+ao\s+carregar|n[aã]o\s+foi\s+poss[ií]vel\s+reproduzir|tente\s+outro\s+servidor|file\s+was\s+deleted|video\s+not\s+found|404\s+not\s+found)/.test(txt);
                    }

                    var audioHandled = false;
                    var audioLastClickAt = 0;
                    var audioClickAttempts = 0;
                    var serverClickedAt = 0;
                    var serverJsBackupAttempted = false;
                    var activeServerKey = null;
                    var unavailableNotified = false;
                    var turnstileFirstSeenAt = 0;
                    var turnstileLastActionAt = 0;
                    var turnstileTapCount = 0;
                    var turnstileFormSubmitted = false;
                    var challengeVisibleSent = false;
                    var playerMountedAt = 0;
                    var centerTapAttempts = 0;
                    var lastCenterTapAt = 0;
                    var lastPlayerMountSig = '';
                    var serverSwitchCount = 0;
                    var fallbackReadySent = false;
                    var subframeErrorSent = false;
                    window.__lfPlaybackConfirmed = false;
                    window.__lfSubframeError = false;

                    window.__lfOnAudioPrefChanged = function() {
                        audioHandled = false;
                        audioLastClickAt = 0;
                        audioClickAttempts = 0;
                        activeServerKey = null;
                        serverJsBackupAttempted = false;
                        playerMountedAt = 0;
                        centerTapAttempts = 0;
                        serverSwitchCount = 0;
                        fallbackReadySent = false;
                        subframePlayingConfirmed = false;
                        lastSubframePlayingAt = 0;
                        window.__lfPlaybackConfirmed = false;
                        clearTriedServers();
                    };

                    function trySelectAudio(nodes) {
                        var serversNow = findServerCandidates(nodes);
                        if (serversNow.length === 0 && hasDirectPlayerMounted()) {
                            return false;
                        }

                        var dubNodes = [];
                        var origNodes = [];
                        for (var i = 0; i < nodes.length; i++) {
                            var n = nodes[i];
                            if (/servidor|player|voltar|reportar|fechar|tentar|copiar/i.test(n.lower)) continue;
                            if (/^(dublado|portugu[eê]s|pt-?br|dub|[aá]udio\s*pt|pt)(\s+.*)?$/i.test(n.lower) || /\bdublado\b|\bportugu[eê]s\b/i.test(n.lower)) {
                                if (!isDisabledEl(n.el)) dubNodes.push(n);
                            } else if (/^(legendado|legendada|original|leg|ingl[eê]s|en)(\s+.*)?$/i.test(n.lower) || /\blegendad[oa]\b|\boriginal\b/i.test(n.lower)) {
                                if (!isDisabledEl(n.el)) origNodes.push(n);
                            }
                        }

                        if (dubNodes.length === 0 && origNodes.length === 0) {
                            // Do not permanently lock audioHandled yet in case Dublado/Legendado tabs mount asynchronously
                            return false;
                        }

                        var pref = (window.__LF_AUDIO_PREF === 'original') ? 'original' : 'pt';
                        var preferredList = (pref === 'original')
                            ? (origNodes.length > 0 ? origNodes : dubNodes)
                            : (dubNodes.length > 0 ? dubNodes : origNodes);

                        for (var j = 0; j < preferredList.length; j++) {
                            if (isActiveEl(preferredList[j].el)) {
                                audioHandled = true;
                                return false;
                            }
                        }

                        if (preferredList.length > 0) {
                            if (audioClickAttempts >= 3) {
                                audioHandled = true;
                                return false;
                            }
                            if ((Date.now() - audioLastClickAt) > 360) {
                                audioLastClickAt = Date.now();
                                audioClickAttempts += 1;
                                clearTriedServers();
                                triggerNativeTapOrClick(preferredList[0].el, true);
                                return true;
                            }
                            return true;
                        }

                        audioHandled = true;
                        return false;
                    }

                    function notifyUnavailable() {
                        if (unavailableNotified || fallbackReadySent) return;
                        unavailableNotified = true;
                        clearTriedServers();
                        clearTurnstileReloadCount();
                        var sentNative = false;
                        try {
                            if (window.LoveFlixCanal2Bridge && typeof window.LoveFlixCanal2Bridge.onUnavailable === 'function') {
                                window.LoveFlixCanal2Bridge.onUnavailable();
                                sentNative = true;
                            }
                        } catch (e) {}
                        if (!sentNative) {
                            try { window.top.postMessage({ type: 'LF_CANAL2_UNAVAILABLE' }, '*'); } catch (e) {}
                        }
                    }

                    function notifyFallbackReadyOnce() {
                        if (fallbackReadySent || unavailableNotified || hasCapturedStreamNative() || isPrewarmOnly()) return;
                        fallbackReadySent = true;
                        clearTriedServers();
                        clearTurnstileReloadCount();
                        var sentNative = false;
                        try {
                            if (window.LoveFlixCanal2Bridge && typeof window.LoveFlixCanal2Bridge.onFallbackPlayerReady === 'function') {
                                window.LoveFlixCanal2Bridge.onFallbackPlayerReady();
                                sentNative = true;
                            }
                        } catch (e) {}
                        if (!sentNative) {
                            try { window.top.postMessage({ type: 'LF_CANAL2_FALLBACK_READY' }, '*'); } catch (e) {}
                        }
                    }

                    function triggerExtractorCenterPlayIfNeeded() {
                        if (!isExtractorMode() || hasCapturedStreamNative()) return;
                        var now = Date.now();
                        if (subframePlayingConfirmed && (now - lastSubframePlayingAt) < 4000) return;
                        if (lastCandidateReportedAt > 0 && (now - lastCandidateReportedAt) < 3500) return;
                        var mountedForMs = now - playerMountedAt;
                        if (mountedForMs < 1600) return;
                        var frames = document.querySelectorAll('iframe:not([src*="cloudflare"]):not([src*="turnstile"])');
                        var sig = String(frames.length) + '|';
                        for (var fi = 0; fi < frames.length; fi++) {
                            sig += (frames[fi].getAttribute('src') || '') + ';';
                        }
                        if (sig !== lastPlayerMountSig) {
                            lastPlayerMountSig = sig;
                            centerTapAttempts = 0;
                        }
                        if (centerTapAttempts >= 8) return;
                        if (lastCenterTapAt > 0 && (now - lastCenterTapAt) < 1800) return;
                        lastCenterTapAt = now;
                        centerTapAttempts += 1;
                        var nx = 0.5;
                        var ny = 0.5;
                        try {
                            var vw = window.innerWidth || document.documentElement.clientWidth || 0;
                            var vh = window.innerHeight || document.documentElement.clientHeight || 0;
                            var targetEl = document.querySelector('video') || document.querySelector('iframe:not([src*="cloudflare"]):not([src*="turnstile"])');
                            if (targetEl && vw > 10 && vh > 10) {
                                var tr = targetEl.getBoundingClientRect();
                                if (tr && tr.width > 60 && tr.height > 60) {
                                    nx = Math.max(0.05, Math.min(0.95, (tr.left + tr.width * 0.5) / vw));
                                    ny = Math.max(0.05, Math.min(0.95, (tr.top + tr.height * 0.5) / vh));
                                }
                            }
                            window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.nativeTapAt === 'function' &&
                                window.LoveFlixCanal2Bridge.nativeTapAt(nx, ny);
                        } catch (e) {}
                    }

                    function checkSubframeHealth() {
                        if (isControlFrame || subframeErrorSent || reportedAlive) return;
                        if (!document.querySelector('video') && hasPlayerErrorBanner()) {
                            subframeErrorSent = true;
                            try { window.parent.postMessage({ type: 'LF_CANAL2_IFRAME_ERROR' }, '*'); } catch (e) {}
                            try { window.top.postMessage({ type: 'LF_CANAL2_IFRAME_ERROR' }, '*'); } catch (e) {}
                        }
                    }

                    var prewarmRetryAttempted = false;

                    function handleInvisibleTurnstileRecovery() {
                        var now = Date.now();
                        if (!turnstileFirstSeenAt) {
                            turnstileFirstSeenAt = now;
                            turnstileLastActionAt = 0;
                            turnstileTapCount = 0;
                        }
                        if (activeServerKey) {
                            serverClickedAt = now;
                        }

                        // 0. If Turnstile token is already populated inside a <form>, auto-submit after short grace
                        var elapsed = now - turnstileFirstSeenAt;
                        var cfTokenInput = document.querySelector('input[name="cf-turnstile-response"]');
                        if (
                            cfTokenInput &&
                            cfTokenInput.value &&
                            cfTokenInput.value.length > 10 &&
                            !turnstileFormSubmitted &&
                            elapsed >= 900
                        ) {
                            var parentForm = cfTokenInput.form || (cfTokenInput.closest && cfTokenInput.closest('form'));
                            if (parentForm) {
                                turnstileFormSubmitted = true;
                                turnstileLastActionAt = now;
                                try {
                                    if (typeof parentForm.requestSubmit === 'function') {
                                        parentForm.requestSubmit();
                                    } else {
                                        parentForm.submit();
                                    }
                                    return;
                                } catch (e) {}
                            }
                        }

                        // 1. Check explicit retry button or Turnstile error message
                        var retryBtn = document.querySelector('.captcha-retry.show, #tsRetry');
                        if (!retryBtn) {
                            var allBtns = document.querySelectorAll('button, a');
                            for (var bi = 0; bi < allBtns.length; bi++) {
                                var bTxt = (allBtns[bi].innerText || allBtns[bi].textContent || '').trim().toLowerCase();
                                if (/tentar\s+novamente/.test(bTxt) && isVisibleEl(allBtns[bi])) {
                                    retryBtn = allBtns[bi];
                                    break;
                                }
                            }
                        }
                        var bodyTxt = (document.body && document.body.innerText) || '';
                        var hasTsError = /n[aã]o\s+foi\s+poss[ií]vel\s+carregar\s+a\s+verifica[cç][aã]o|verifica[cç][aã]o\s+expirada|n[aã]o\s+deu\s+pra\s+confirmar/i.test(bodyTxt);

                        if ((retryBtn && isVisibleEl(retryBtn)) || hasTsError) {
                            if (isPrewarmOnly()) {
                                // During background prewarm, try at most once and never kill or loop reloads
                                if (!prewarmRetryAttempted && (now - turnstileLastActionAt) >= 2000) {
                                    prewarmRetryAttempted = true;
                                    turnstileLastActionAt = now;
                                    if (retryBtn && isVisibleEl(retryBtn)) {
                                        triggerJsClick(retryBtn);
                                    }
                                }
                                return;
                            }
                            if (challengeVisibleSent) {
                                // Challenge is already visible inside Love Flix — let user tap retry/Turnstile manually
                                return;
                            }
                            if ((now - turnstileLastActionAt) >= 1500) {
                                turnstileLastActionAt = now;
                                var cnt = getTurnstileReloadCount();
                                if (cnt < 1) {
                                    bumpTurnstileReloadCount();
                                    if (retryBtn && isVisibleEl(retryBtn)) {
                                        triggerJsClick(retryBtn);
                                    } else {
                                        location.reload();
                                    }
                                } else {
                                    // Surface interactive Turnstile + retry UI inside #SuperCDNContainerVideo instead of killing
                                    challengeVisibleSent = true;
                                    try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onChallengeVisible(); } catch (e) {}
                                    try { window.top.postMessage({ type: 'LF_CANAL2_CHALLENGE_VISIBLE' }, '*'); } catch (e) {}
                                }
                            }
                            return;
                        }

                        // 2. If Turnstile widget stalls > 2.2s, silently tap its checkbox area behind WebView once
                        if (elapsed >= 2200 && turnstileTapCount < 1 && (turnstileLastActionAt === 0 || (now - turnstileLastActionAt) >= 3500)) {
                            var tsIframe = document.querySelector('iframe[src*="challenges.cloudflare.com"]');
                            var widgetEl = (tsIframe && isVisibleEl(tsIframe))
                                ? tsIframe
                                : document.querySelector('.cf-turnstile, .cf-turnstile-placeholder, #challenge-stage');
                            if (widgetEl && isVisibleEl(widgetEl)) {
                                try {
                                    var wr = widgetEl.getBoundingClientRect();
                                    var vw = window.innerWidth || document.documentElement.clientWidth || 0;
                                    var vh = window.innerHeight || document.documentElement.clientHeight || 0;
                                    if (wr.width > 40 && wr.height > 20 && vw > 10 && vh > 10 &&
                                        window.LoveFlixCanal2Bridge &&
                                        typeof window.LoveFlixCanal2Bridge.nativeTapAt === 'function') {
                                        turnstileLastActionAt = now;
                                        turnstileTapCount += 1;
                                        var effectiveLeft = (widgetEl.tagName === 'IFRAME' || wr.width <= 320)
                                            ? wr.left
                                            : wr.left + Math.max(0, (wr.width - 300) * 0.5);
                                        var tapX = effectiveLeft + 28;
                                        var tapY = wr.top + wr.height * 0.5;
                                        window.LoveFlixCanal2Bridge.nativeTapAt(
                                            Math.max(0.02, Math.min(0.98, tapX / vw)),
                                            Math.max(0.02, Math.min(0.98, tapY / vh))
                                        );
                                    }
                                } catch (tapErr) {}
                            }
                        }

                        // 3. If Turnstile still hasn't cleared after 8.5s (e.g. interactive check on 4G CGNAT),
                        // surface it cleanly inside Love Flix's #SuperCDNContainerVideo after the opening intro headroom.
                        if (elapsed >= 8500 && !challengeVisibleSent && !isPrewarmOnly()) {
                            challengeVisibleSent = true;
                            try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onChallengeVisible(); } catch (e) {}
                            try { window.top.postMessage({ type: 'LF_CANAL2_CHALLENGE_VISIBLE' }, '*'); } catch (e) {}
                            return;
                        }
                    }

                    function hasUnobscuredMountedPlayer(servers) {
                        if (!hasDirectPlayerMounted()) return false;
                        var v = document.querySelector('video');
                        if (v && (v.readyState >= 1 || v.currentSrc || v.src)) {
                            try {
                                var vr = v.getBoundingClientRect();
                                if (vr && vr.width > 120 && vr.height > 80) {
                                    if (!servers || servers.length === 0) return true;
                                    var vcx = vr.left + vr.width * 0.5;
                                    var vcy = vr.top + vr.height * 0.5;
                                    var vHit = document.elementFromPoint && document.elementFromPoint(vcx, vcy);
                                    if (!vHit || vHit === v || v.contains(vHit) || vHit.contains(v) || isTransparentClickShield(vHit)) {
                                        return true;
                                    }
                                }
                            } catch (e) {
                                return true;
                            }
                        }
                        var iframes = document.querySelectorAll('iframe');
                        for (var i = 0; i < iframes.length; i++) {
                            var fr = iframes[i];
                            var s = (fr.getAttribute('src') || '').toLowerCase();
                            if (
                                !s ||
                                s.indexOf('cloudflare') !== -1 ||
                                s.indexOf('turnstile') !== -1 ||
                                s.indexOf('hcaptcha') !== -1 ||
                                s.indexOf('recaptcha') !== -1 ||
                                s.indexOf('about:blank') !== -1
                            ) {
                                continue;
                            }
                            try {
                                var r = fr.getBoundingClientRect();
                                if (!r || r.width < 160 || r.height < 100) continue;
                                var cx = r.left + r.width * 0.5;
                                var cy = r.top + r.height * 0.5;
                                var coveredByServer = false;
                                if (servers && servers.length > 0) {
                                    for (var j = 0; j < servers.length; j++) {
                                        var sr = servers[j].el.getBoundingClientRect();
                                        if (sr && cx >= sr.left && cx <= sr.right && cy >= sr.top && cy <= sr.bottom) {
                                            coveredByServer = true;
                                            break;
                                        }
                                    }
                                }
                                if (coveredByServer) continue;
                                if (document.elementFromPoint) {
                                    var hit = document.elementFromPoint(cx, cy);
                                    if (hit && hit !== fr && !fr.contains(hit) && !hit.contains(fr) && !isTransparentClickShield(hit)) {
                                        var hitTxt = ((hit.innerText || hit.textContent || '') + '').trim();
                                        if (hitTxt.length > 0 || (servers && servers.length > 0)) {
                                            continue;
                                        }
                                    }
                                }
                                return true;
                            } catch (e) {
                                return true;
                            }
                        }
                        return false;
                    }

                    function findNextUntriedServer(servers, excludeKey) {
                        if (!servers || !servers.length) return null;
                        var triedList = getTriedServers();
                        for (var i = 0; i < servers.length; i++) {
                            var cand = servers[i];
                            if (excludeKey && cand.key === excludeKey) continue;
                            if (triedList.indexOf(cand.key) === -1) {
                                return cand;
                            }
                        }
                        return null;
                    }

                    function getInitialServerSkipCount() {
                        try {
                            var bridge = window.LoveFlixCanal2Bridge;
                            if (bridge && typeof bridge.getInitialServerSkipCount === 'function') {
                                return bridge.getInitialServerSkipCount() || 0;
                            }
                        } catch (e) {}
                        return 0;
                    }

                    var initialSkipApplied = false;

                    function runControlAutomationTick() {
                        if (!isControlFrame || unavailableNotified || fallbackReadySent || hasCapturedStreamNative()) return;

                        if (hasTurnstileGate()) {
                            handleInvisibleTurnstileRecovery();
                            return;
                        }

                        var bridgeChallengeVisible = false;
                        try {
                            bridgeChallengeVisible = !!(
                                window.LoveFlixCanal2Bridge &&
                                typeof window.LoveFlixCanal2Bridge.isChallengeVisible === 'function' &&
                                window.LoveFlixCanal2Bridge.isChallengeVisible()
                            );
                        } catch (e) {}

                        if (turnstileFirstSeenAt > 0 || challengeVisibleSent || bridgeChallengeVisible) {
                            turnstileFirstSeenAt = 0;
                            turnstileLastActionAt = 0;
                            turnstileTapCount = 0;
                            turnstileFormSubmitted = false;
                            clearTurnstileReloadCount();
                            if (challengeVisibleSent || bridgeChallengeVisible) {
                                challengeVisibleSent = false;
                                try { window.LoveFlixCanal2Bridge && window.LoveFlixCanal2Bridge.onChallengeCleared(); } catch (e) {}
                                try { window.top.postMessage({ type: 'LF_CANAL2_CHALLENGE_CLEARED' }, '*'); } catch (e) {}
                            }
                        }

                        var nodes = getClickableNodes();

                        if (hasExplicitUnavailablePage(nodes)) {
                            notifyUnavailable();
                            return;
                        }

                        if (!audioHandled) {
                            var clickedAudio = trySelectAudio(nodes);
                            if (clickedAudio) return;
                        }

                        var servers = findServerCandidates(nodes);
                        if (!initialSkipApplied && servers.length > 1) {
                            initialSkipApplied = true;
                            var skipCount = getInitialServerSkipCount();
                            if (skipCount > 0) {
                                var skipLimit = Math.min(skipCount, servers.length - 1);
                                for (var sk = 0; sk < skipLimit; sk++) {
                                    addTriedServer(servers[sk].key);
                                }
                            }
                        }
                        var tried = getTriedServers();
                        var iframeMounted = hasDirectPlayerMounted();
                        var playerReady = hasUnobscuredMountedPlayer(servers);
                        var hasErr = hasPlayerErrorBanner() || !!window.__lfSubframeError;

                        if (playerReady && !hasErr) {
                            window.__lfPlaybackConfirmed = true;
                            if (!playerMountedAt) {
                                playerMountedAt = Date.now();
                                centerTapAttempts = 0;
                                lastCenterTapAt = 0;
                            }
                            if (!activeServerKey && servers.length > 0) {
                                var detectedActive = null;
                                for (var da = 0; da < servers.length; da++) {
                                    if (isActiveEl(servers[da].el)) {
                                        detectedActive = servers[da].key;
                                        break;
                                    }
                                }
                                activeServerKey = detectedActive || servers[0].key;
                                // If previous server attempt already failed playback, immediately rotate away from auto-selected first server
                                if (tried.indexOf(activeServerKey) !== -1) {
                                    var switchTarget = findNextUntriedServer(servers, activeServerKey);
                                    if (switchTarget) {
                                        serverSwitchCount += 1;
                                        activeServerKey = switchTarget.key;
                                        serverClickedAt = Date.now();
                                        serverJsBackupAttempted = false;
                                        playerMountedAt = 0;
                                        centerTapAttempts = 0;
                                        subframePlayingConfirmed = false;
                                        window.__lfPlaybackConfirmed = false;
                                        window.__lfSubframeError = false;
                                        triggerNativeTapOrClick(switchTarget.el, true);
                                        return;
                                    }
                                }
                            }
                            if (!isExtractorMode()) {
                                clearTriedServers();
                                reportVideoAlive();
                                return;
                            }

                            triggerExtractorCenterPlayIfNeeded();

                            var mountedElapsed = Date.now() - playerMountedAt;
                            if (
                                activeServerKey &&
                                serverSwitchCount < 4 &&
                                mountedElapsed >= 14000 &&
                                !subframePlayingConfirmed
                            ) {
                                var backBtn = findBackButton(nodes);
                                if (backBtn) {
                                    serverSwitchCount += 1;
                                    addTriedServer(activeServerKey);
                                    activeServerKey = null;
                                    serverJsBackupAttempted = false;
                                    playerMountedAt = 0;
                                    centerTapAttempts = 0;
                                    window.__lfPlaybackConfirmed = false;
                                    triggerBackToServerList(backBtn);
                                    return;
                                }
                                var persistentNext = findNextUntriedServer(servers, activeServerKey);
                                if (persistentNext) {
                                    serverSwitchCount += 1;
                                    addTriedServer(activeServerKey);
                                    activeServerKey = persistentNext.key;
                                    serverClickedAt = Date.now();
                                    serverJsBackupAttempted = false;
                                    playerMountedAt = 0;
                                    centerTapAttempts = 0;
                                    subframePlayingConfirmed = false;
                                    window.__lfSubframeError = false;
                                    window.__lfPlaybackConfirmed = false;
                                    triggerNativeTapOrClick(persistentNext.el, true);
                                    return;
                                }
                            }

                            // Only consider clean ad-free fallback playback if an actual encrypted/MSE <video> is playing
                            // inside the subframe OR all available servers have already been exhausted without an extractable URL.
                            var hasUntriedServerLeft = !!(activeServerKey && findNextUntriedServer(servers, activeServerKey));
                            if (!isPrewarmOnly()) {
                                if ((subframePlayingConfirmed && mountedElapsed >= 14000) || (mountedElapsed >= 36000 && !hasUntriedServerLeft)) {
                                    notifyFallbackReadyOnce();
                                }
                            }
                            return;
                        }

                        if (activeServerKey && (!window.__lfPlaybackConfirmed || hasErr)) {
                            var elapsed = Date.now() - serverClickedAt;

                            if (!playerReady && !hasErr && !serverJsBackupAttempted && elapsed > 450) {
                                for (var sIdx = 0; sIdx < servers.length; sIdx++) {
                                    if (servers[sIdx].key === activeServerKey) {
                                        serverJsBackupAttempted = true;
                                        triggerNativeTapOrClick(servers[sIdx].el, true);
                                        return;
                                    }
                                }
                            }

                            var failedToMountAnyPlayer = !playerReady && (elapsed > 9500);
                            if (hasErr || failedToMountAnyPlayer) {
                                var failedKey = activeServerKey;
                                addTriedServer(failedKey);
                                activeServerKey = null;
                                serverJsBackupAttempted = false;
                                playerMountedAt = 0;
                                centerTapAttempts = 0;
                                subframePlayingConfirmed = false;
                                window.__lfPlaybackConfirmed = false;
                                window.__lfSubframeError = false;
                                var backBtn2 = findBackButton(nodes);
                                if (backBtn2 && serverSwitchCount < 4) {
                                    serverSwitchCount += 1;
                                    triggerBackToServerList(backBtn2);
                                    return;
                                }
                                var freshServers = findServerCandidates(nodes);
                                var nextFresh = findNextUntriedServer(freshServers, failedKey);
                                if (nextFresh && serverSwitchCount < 4) {
                                    serverSwitchCount += 1;
                                    activeServerKey = nextFresh.key;
                                    serverClickedAt = Date.now();
                                    triggerNativeTapOrClick(nextFresh.el, true);
                                    return;
                                }
                                if (freshServers.length === 0) {
                                    if (getTriedServers().length < 2) {
                                        location.reload();
                                        return;
                                    }
                                    if (!hasDirectPlayerMounted()) {
                                        notifyUnavailable();
                                        return;
                                    }
                                } else if (!nextFresh && !hasDirectPlayerMounted()) {
                                    notifyUnavailable();
                                    return;
                                }
                            }
                        }

                        if (!activeServerKey && servers.length > 0) {
                            var nextServer = findNextUntriedServer(servers, null);
                            if (!nextServer) {
                                if (!hasDirectPlayerMounted()) {
                                    notifyUnavailable();
                                }
                                return;
                            }
                            activeServerKey = nextServer.key;
                            serverClickedAt = Date.now();
                            serverJsBackupAttempted = false;
                            playerMountedAt = 0;
                            centerTapAttempts = 0;
                            subframePlayingConfirmed = false;
                            window.__lfPlaybackConfirmed = false;
                            window.__lfSubframeError = false;
                            triggerNativeTapOrClick(nextServer.el, true);
                            return;
                        }

                        if (!activeServerKey && servers.length === 0 && iframeMounted) {
                            window.__lfPlaybackConfirmed = true;
                            if (!playerMountedAt) {
                                playerMountedAt = Date.now();
                                centerTapAttempts = 0;
                            }
                            if (!isExtractorMode()) {
                                clearTriedServers();
                                reportVideoAlive();
                            } else {
                                triggerExtractorCenterPlayIfNeeded();
                                var directMountedElapsed = Date.now() - playerMountedAt;
                                if (!isPrewarmOnly()) {
                                    if ((subframePlayingConfirmed && directMountedElapsed >= 14000) || directMountedElapsed >= 34000) {
                                        notifyFallbackReadyOnce();
                                    }
                                }
                            }
                        }
                    }

                    function startLoop() {
                        syncNativeBridgeState();
                        cleanBrandingAndOverlays(document);
                        wireMediaWatchers();
                        if (isControlFrame) runControlAutomationTick();
                        else checkSubframeHealth();
                    }

                    if (document.readyState === 'loading') {
                        document.addEventListener('DOMContentLoaded', startLoop);
                    } else {
                        startLoop();
                    }

                    try {
                        var mo = new MutationObserver(function() {
                            syncNativeBridgeState();
                            cleanBrandingAndOverlays(document);
                            wireMediaWatchers();
                        });
                        mo.observe(document.documentElement || document, { childList: true, subtree: true });
                    } catch (e) {}

                    setInterval(function() {
                        syncNativeBridgeState();
                        cleanBrandingAndOverlays(document);
                        wireMediaWatchers();
                        if (isControlFrame) runControlAutomationTick();
                        else checkSubframeHealth();
                    }, 450);
                } catch (err) {}
            })();
        """.trimIndent()
    }
}
