package com.loveflix.app

import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.PushbackInputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.regex.Matcher
import java.util.regex.Pattern

class NativeStreamProxy {

    init {
        System.setProperty("http.keepAlive", "true")
        System.setProperty("http.maxConnections", "16")
    }

    data class SubtitleItem(
        val label: String,
        val lang: String,
        val proxyPath: String
    )

    data class CaptureResult(
        val sessionId: String,
        val channel: Int,
        val streamUrl: String,
        val streamKind: String,
        val subtitlesJson: String,
        val bumperStripped: Boolean
    )

    private class CachedSegmentData(
        val bytes: ByteArray,
        val mime: String
    )

    private class SessionState(
        val sessionId: String,
        val channel: Int,
        val audioPref: String,
        val targetUrl: String,
        val userAgent: String
    ) {
        @Volatile var capturedUrl: String? = null
        @Volatile var streamKind: String? = null
        @Volatile var headers: Map<String, String> = emptyMap()
        @Volatile var cookieHeader: String = ""
        @Volatile var embedReferer: String? = null
        @Volatile var prefetchedManifestText: String? = null
        @Volatile var bumperStripped: Boolean = false
        @Volatile var masterSeenAtMs: Long = 0L
        val probeAttempts = ConcurrentHashMap<String, Int>()
        val probeInFlightUrls: MutableSet<String> = ConcurrentHashMap.newKeySet()
        val masterChildUrls: MutableSet<String> = ConcurrentHashMap.newKeySet()
        val workingHeadersByHost = ConcurrentHashMap<String, Map<String, String>>()
        val nextSegmentsMap = ConcurrentHashMap<String, List<String>>()
        val inFlightPrefetches = ConcurrentHashMap<String, CompletableFuture<CachedSegmentData?>>()
        val segmentCacheLock = Any()
        val segmentCache = LinkedHashMap<String, CachedSegmentData>(24, 0.75f, true)
        var segmentCacheBytes: Int = 0
        val subtitles = mutableListOf<SubtitleItem>()
        val subtitleUrlSet = mutableSetOf<String>()
    }

    private data class CachedSubtitle(
        val rawUrl: String,
        val label: String,
        val lang: String
    )

    private data class CaptureCacheEntry(
        val channel: Int,
        val targetUrl: String,
        val audioPref: String,
        val streamUrl: String,
        val streamKind: String,
        val headers: Map<String, String>,
        val cookieHeader: String,
        val embedReferer: String?,
        val prefetchedManifestText: String?,
        val bumperStripped: Boolean,
        val subtitles: List<CachedSubtitle>,
        val cachedAtMs: Long
    )

    private data class RejectionRecord(
        val urls: MutableSet<String> = mutableSetOf(),
        var serverFailCount: Int = 0,
        var updatedAtMs: Long = System.currentTimeMillis()
    )

    private val lock = Any()
    private val segmentPrefetchExecutor: ExecutorService = Executors.newFixedThreadPool(3)
    private val safeHostCache = ConcurrentHashMap<String, Pair<Boolean, Long>>()
    @Volatile
    private var activeSession: SessionState? = null
    private val rejectedByTarget = ConcurrentHashMap<String, RejectionRecord>()
    private val captureCache = object : LinkedHashMap<String, CaptureCacheEntry>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CaptureCacheEntry>?): Boolean {
            return size > 12
        }
    }

    private fun buildCacheKey(channel: Int, targetUrl: String, audioPref: String): String {
        val safeAudio = if (audioPref == "original") "original" else "pt"
        return "$channel|$targetUrl|$safeAudio"
    }

    private fun buildRejectionKey(channel: Int, targetUrl: String): String = "$channel|$targetUrl"

    fun reportPlaybackFailure(channel: Int, targetUrl: String, failedStreamUrl: String?) {
        if (targetUrl.isBlank()) return
        invalidateCache(channel, targetUrl)
        val key = buildRejectionKey(channel, targetUrl)
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val existing = rejectedByTarget[key]
            val rec = if (existing == null || (now - existing.updatedAtMs) > CACHE_TTL_MS) {
                RejectionRecord()
            } else {
                existing
            }
            if (!failedStreamUrl.isNullOrBlank()) {
                rec.urls.add(failedStreamUrl)
            }
            rec.serverFailCount = minOf(rec.serverFailCount + 1, 5)
            rec.updatedAtMs = now
            rejectedByTarget[key] = rec
        }
    }

    fun getRejectedServerCount(channel: Int, targetUrl: String?): Int {
        if (targetUrl.isNullOrBlank()) return 0
        val key = buildRejectionKey(channel, targetUrl)
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val rec = rejectedByTarget[key] ?: return 0
            if ((now - rec.updatedAtMs) > CACHE_TTL_MS) {
                rejectedByTarget.remove(key)
                return 0
            }
            return rec.serverFailCount
        }
    }

    fun clearRejectionState(channel: Int, targetUrl: String?) {
        if (targetUrl.isNullOrBlank()) return
        val key = buildRejectionKey(channel, targetUrl)
        synchronized(lock) {
            rejectedByTarget.remove(key)
        }
    }

    private fun isUrlRejectedForTarget(channel: Int, targetUrl: String, url: String): Boolean {
        if (targetUrl.isBlank() || url.isBlank()) return false
        val key = buildRejectionKey(channel, targetUrl)
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val rec = rejectedByTarget[key] ?: return false
            if ((now - rec.updatedAtMs) > CACHE_TTL_MS) {
                rejectedByTarget.remove(key)
                return false
            }
            return rec.urls.contains(url)
        }
    }

    fun getSessionCapturedUrl(sid: String?): String? {
        val cur = activeSession ?: return null
        if (sid.isNullOrBlank() || cur.sessionId != sid) return null
        return cur.capturedUrl
    }

    fun startSession(
        channel: Int,
        audioPref: String,
        userAgent: String? = null,
        targetUrl: String = ""
    ): String {
        val sid = UUID.randomUUID().toString()
        val safeAudio = if (audioPref == "original") "original" else "pt"
        val cleanUa = userAgent
            ?.takeIf { it.isNotBlank() && !it.contains('\r') && !it.contains('\n') && it.length <= 512 }
            ?: DEFAULT_USER_AGENT
        synchronized(lock) {
            activeSession = SessionState(sid, channel, safeAudio, targetUrl, cleanUa)
        }
        return sid
    }

    fun tryRestoreCachedCapture(
        sid: String,
        channel: Int,
        targetUrl: String,
        audioPref: String
    ): CaptureResult? {
        if (targetUrl.isBlank()) return null
        val key = buildCacheKey(channel, targetUrl, audioPref)
        val entry: CaptureCacheEntry
        val session: SessionState
        synchronized(lock) {
            session = activeSession ?: return null
            if (session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) return null
            val found = captureCache[key] ?: return null
            if ((System.currentTimeMillis() - found.cachedAtMs) > CACHE_TTL_MS) {
                captureCache.remove(key)
                return null
            }
            entry = found
        }
        if (isUrlRejectedForTarget(channel, targetUrl, entry.streamUrl)) {
            return null
        }
        synchronized(lock) {
            if (activeSession !== session || session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) {
                return null
            }
            for (sub in entry.subtitles) {
                if (session.subtitleUrlSet.add(sub.rawUrl)) {
                    val encoded = URLEncoder.encode(sub.rawUrl, "UTF-8")
                    val proxyPath = "/__native_stream/sub.vtt?sid=${Uri.encode(sid)}&u=$encoded"
                    session.subtitles.add(SubtitleItem(label = sub.label, lang = sub.lang, proxyPath = proxyPath))
                }
            }
        }
        return commitCapture(
            session = session,
            sid = sid,
            url = entry.streamUrl,
            kind = entry.streamKind,
            headers = entry.headers,
            cookieHeader = entry.cookieHeader,
            embedReferer = entry.embedReferer,
            prefetchedManifest = entry.prefetchedManifestText,
            bumperStripped = entry.bumperStripped,
            saveToCache = false
        )
    }

    fun invalidateCache(channel: Int, targetUrl: String) {
        if (targetUrl.isBlank()) return
        val prefix = "$channel|$targetUrl|"
        synchronized(lock) {
            val it = captureCache.keys.iterator()
            while (it.hasNext()) {
                if (it.next().startsWith(prefix)) {
                    it.remove()
                }
            }
        }
    }

    fun clearSession() {
        val old = synchronized(lock) {
            val prev = activeSession
            activeSession = null
            prev
        }
        if (old != null) {
            for (f in old.inFlightPrefetches.values) {
                f.cancel(false)
            }
            old.inFlightPrefetches.clear()
            synchronized(old.segmentCacheLock) {
                old.segmentCache.clear()
                old.segmentCacheBytes = 0
            }
        }
    }

    fun isSessionActive(sid: String?): Boolean {
        val cur = activeSession ?: return false
        return !sid.isNullOrBlank() && cur.sessionId == sid
    }

    fun hasCapturedStream(sid: String?): Boolean {
        val cur = activeSession ?: return false
        return !sid.isNullOrBlank() && cur.sessionId == sid && !cur.capturedUrl.isNullOrBlank()
    }

    fun registerSubtitle(
        sid: String,
        rawUrl: String,
        rawLabel: String?,
        rawLang: String?,
        headers: Map<String, String>,
        cookieHeader: String?
    ) {
        val session = activeSession ?: return
        if (session.sessionId != sid) return
        if (!isSafeExternalHttpUrl(rawUrl)) return
        if (AdBlocker.isBlockedUrl(rawUrl, false)) return

        val lower = rawUrl.lowercase(Locale.ROOT)
        if (!lower.contains(".vtt") && !lower.contains(".srt") && !lower.contains("subtitle") && !lower.contains("caption")) {
            return
        }

        synchronized(lock) {
            if (activeSession !== session) return
            if (session.subtitleUrlSet.contains(rawUrl) || session.subtitles.size >= 6) return
            session.subtitleUrlSet.add(rawUrl)

            if (session.headers.isEmpty() && headers.isNotEmpty()) {
                session.headers = sanitizeHeaders(headers)
            }
            if (session.cookieHeader.isBlank() && !cookieHeader.isNullOrBlank()) {
                session.cookieHeader = cookieHeader
            }

            val meta = "${rawLabel ?: ""} ${rawLang ?: ""} $lower".lowercase(Locale.ROOT)
            val isPt = meta.contains("por") || meta.contains("pt") || meta.contains("brasil")
            val isEn = meta.contains("eng") || meta.contains("en-") || meta.endsWith("en")
            val isEs = meta.contains("spa") || meta.contains("esp") || meta.contains("es")
            val lang = when {
                isPt -> "pt"
                isEn -> "en"
                isEs -> "es"
                else -> "pt"
            }
            val label = when {
                !rawLabel.isNullOrBlank() && rawLabel.length <= 36 -> rawLabel.trim()
                isPt -> "Português"
                isEn -> "Inglês"
                isEs -> "Espanhol"
                else -> "Legenda"
            }

            val encoded = URLEncoder.encode(rawUrl, "UTF-8")
            val proxyPath = "/__native_stream/sub.vtt?sid=${Uri.encode(sid)}&u=$encoded"
            session.subtitles.add(SubtitleItem(label = label, lang = lang, proxyPath = proxyPath))
        }
    }

    fun probeAndRegisterCandidate(
        sid: String,
        candidateUrl: String,
        headers: Map<String, String>,
        cookieHeader: String?,
        hintKind: String?,
        embedReferer: String? = null,
        prefetchedManifestText: String? = null
    ): CaptureResult? {
        val session = activeSession ?: return null
        if (session.sessionId != sid) return null
        if (!session.capturedUrl.isNullOrBlank()) return null
        if (isUrlRejectedForTarget(session.channel, session.targetUrl, candidateUrl)) return null

        if (!isLikelyStreamCandidate(candidateUrl, hintKind)) return null

        val cleanHeaders = sanitizeHeaders(headers, session.userAgent)
        val mergedCookie = resolveCookieHeader(candidateUrl, cookieHeader, embedReferer)
        val normalizedPrefetched = prefetchedManifestText?.let { stripUtf8Bom(it) }
        val hasPrefetchedManifest = !normalizedPrefetched.isNullOrBlank() &&
            startsWithExtM3u(normalizedPrefetched)

        if (hasPrefetchedManifest) {
            return try {
                validateAndCommitManifestText(
                    session = session,
                    sid = sid,
                    resolvedUrl = candidateUrl,
                    text = normalizedPrefetched!!,
                    headers = cleanHeaders,
                    cookieHeader = mergedCookie,
                    embedReferer = embedReferer
                )
            } catch (_: Exception) {
                null
            }
        }

        if (!session.probeInFlightUrls.add(candidateUrl)) {
            return null
        }
        try {
            val attemptNum = session.probeAttempts.compute(candidateUrl) { _, cur ->
                val next = (cur ?: 0) + 1
                if (next > 3) cur else next
            } ?: 99
            val hasRichHeaders = !embedReferer.isNullOrBlank() || headers.keys.any {
                it.equals("referer", true) || it.equals("origin", true)
            }
            if (attemptNum > 3 || (attemptNum > 1 && !hasRichHeaders)) {
                return null
            }

            val headerStrategies = buildProbeHeaderStrategies(cleanHeaders, candidateUrl, embedReferer)
            val lower = candidateUrl.lowercase(Locale.ROOT)
            val expectHls = hintKind == "hls" || lower.contains(".m3u8") || lower.contains("m3u8") || lower.contains("/hlsv")
            val expectMp4 = hintKind == "mp4" || lower.contains(".mp4") || lower.contains(".webm") || lower.contains(".mkv")

            return try {
                if (expectHls || !expectMp4) {
                    probeHlsCandidate(session, sid, candidateUrl, headerStrategies, mergedCookie, hintKind, embedReferer)
                        ?: if (!expectHls) probeDirectMediaCandidate(session, sid, candidateUrl, headerStrategies, mergedCookie, embedReferer) else null
                } else {
                    probeDirectMediaCandidate(session, sid, candidateUrl, headerStrategies, mergedCookie, embedReferer)
                }
            } catch (_: Exception) {
                null
            }
        } finally {
            session.probeInFlightUrls.remove(candidateUrl)
        }
    }

    private fun stripUtf8Bom(text: String): String {
        return text.trimStart('\uFEFF', ' ', '\t', '\r', '\n')
    }

    private fun startsWithExtM3u(text: String?): Boolean {
        if (text.isNullOrBlank()) return false
        return stripUtf8Bom(text).startsWith("#EXTM3U")
    }

    private fun validateAndCommitManifestText(
        session: SessionState,
        sid: String,
        resolvedUrl: String,
        text: String,
        headers: Map<String, String>,
        cookieHeader: String,
        embedReferer: String?
    ): CaptureResult? {
        val cleaned = stripUtf8Bom(text)
        if (!cleaned.startsWith("#EXTM3U")) return null
        if (activeSession !== session || session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) {
            return null
        }

        var strippedBumper = false
        var finalManifestText = cleaned
        val isMaster = cleaned.contains("#EXT-X-STREAM-INF")
        if (isMaster) {
            if (!hasAnyVideoVariant(cleaned)) {
                return null
            }
            session.masterSeenAtMs = System.currentTimeMillis()
            val candidateVariants = findVideoVariantUrls(cleaned, resolvedUrl)
            for (vUrl in candidateVariants) {
                session.masterChildUrls.add(vUrl)
            }
            if (candidateVariants.isNotEmpty()) {
                var anyHealthy = false
                var anyRejected = false
                for (variantUrl in candidateVariants.take(2)) {
                    if (!isSafeExternalHttpUrl(variantUrl)) continue
                    try {
                        val variantConn = openConnectionWithHeaderFallback(
                            variantUrl,
                            headers,
                            resolveCookieHeader(variantUrl, cookieHeader, embedReferer),
                            rangeHeader = null,
                            timeoutMs = 4500,
                            embedReferer = embedReferer
                        )
                        try {
                            val vStatus = variantConn.responseCode
                            if (vStatus in 200..299) {
                                val vBytes = readBoundedBytes(variantConn.inputStream, 2 * 1024 * 1024)
                                val vText = stripUtf8Bom(vBytes?.toString(Charsets.UTF_8) ?: "")
                                if (vText.startsWith("#EXTM3U") && !vText.contains("#EXT-X-STREAM-INF")) {
                                    val vIsVod = vText.contains("#EXT-X-ENDLIST")
                                    val vAnalysis = analyzeMediaPlaylist(vText)
                                    if (vIsVod && vAnalysis.totalDurationSec in 0.1..89.9) {
                                        anyRejected = true
                                    } else {
                                        val checkPlaylist = vAnalysis.bumperTrimmedText ?: vText
                                        if (vAnalysis.bumperTrimmedText != null && vAnalysis.bumperDurationSec >= 8.0) {
                                            strippedBumper = true
                                        }
                                        val effectiveVariantUrl = variantConn.url?.toString() ?: variantUrl
                                        val probeTargets = findFirstSegmentAndKeyUrl(checkPlaylist, effectiveVariantUrl)
                                        val outcome = probeFirstSegmentHealthy(probeTargets, headers, cookieHeader, embedReferer)
                                        if (outcome.healthy) {
                                            anyHealthy = true
                                            break
                                        } else {
                                            anyRejected = true
                                        }
                                    }
                                } else if (!vText.startsWith("#EXTM3U")) {
                                    anyRejected = true
                                }
                            } else if (vStatus >= 400) {
                                anyRejected = true
                            }
                        } finally {
                            variantConn.disconnect()
                        }
                    } catch (_: Exception) {
                        // Transient network failure; keep master manifest if no variant was strictly invalid
                    }
                }
                if (!anyHealthy && anyRejected) return null
            }
        } else {
            if (session.masterChildUrls.contains(resolvedUrl)) {
                return null
            }
            if (looksLikeAudioOnlyMediaPlaylist(resolvedUrl, cleaned)) {
                return null
            }
            val isVod = cleaned.contains("#EXT-X-ENDLIST")
            val analysis = analyzeMediaPlaylist(cleaned)
            if (isVod && analysis.totalDurationSec in 0.1..89.9) {
                return null
            }
            if (analysis.bumperTrimmedText != null) {
                finalManifestText = analysis.bumperTrimmedText
                if (analysis.bumperDurationSec >= 8.0) {
                    strippedBumper = true
                }
            }
            val probeTargets = findFirstSegmentAndKeyUrl(finalManifestText, resolvedUrl)
            val outcome = probeFirstSegmentHealthy(probeTargets, headers, cookieHeader, embedReferer)
            if (!outcome.healthy) {
                return null
            }
            // Prevent committing a video-only child variant ahead of a slower master playlist (which carries audio tracks)
            if (outcome.videoOnly) {
                if (session.masterSeenAtMs == 0L) {
                    try { Thread.sleep(450L) } catch (_: InterruptedException) {}
                }
                if (activeSession !== session || session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) {
                    return null
                }
                if (session.masterChildUrls.contains(resolvedUrl) || (System.currentTimeMillis() - session.masterSeenAtMs) < 6000L) {
                    return null
                }
            }
        }

        return commitCapture(
            session = session,
            sid = sid,
            url = resolvedUrl,
            kind = "hls",
            headers = headers,
            cookieHeader = cookieHeader,
            embedReferer = embedReferer,
            prefetchedManifest = finalManifestText,
            bumperStripped = strippedBumper
        )
    }

    private data class FirstSegmentProbeTargets(
        val segUrl: String?,
        val mapUrl: String?,
        val keyUrl: String?
    )

    private fun findFirstSegmentAndKeyUrl(mediaText: String, baseUrl: String): FirstSegmentProbeTargets {
        val lines = mediaText.split(Regex("\\r?\\n"))
        var keyUrl: String? = null
        var mapUrl: String? = null
        var segUrl: String? = null
        var expectSegmentUri = false
        for (raw in lines) {
            val t = raw.trim()
            if (t.isEmpty()) continue
            if (t.startsWith("#")) {
                if (keyUrl == null && t.startsWith("#EXT-X-KEY:") && t.uppercase(Locale.ROOT).contains("METHOD=AES-128")) {
                    val m = URI_ATTR_PATTERN.matcher(t)
                    if (m.find()) {
                        val rel = m.group(1) ?: ""
                        if (rel.isNotBlank()) keyUrl = resolveUrl(baseUrl, rel)
                    }
                } else if (mapUrl == null && t.startsWith("#EXT-X-MAP:")) {
                    val m = URI_ATTR_PATTERN.matcher(t)
                    if (m.find()) {
                        val rel = m.group(1) ?: ""
                        if (rel.isNotBlank()) mapUrl = resolveUrl(baseUrl, rel)
                    }
                } else if (t.startsWith("#EXTINF:")) {
                    expectSegmentUri = true
                }
                continue
            }
            if (expectSegmentUri || segUrl == null) {
                segUrl = resolveUrl(baseUrl, t)
                break
            }
        }
        return FirstSegmentProbeTargets(segUrl = segUrl ?: mapUrl, mapUrl = mapUrl, keyUrl = keyUrl)
    }

    private data class SegmentProbeOutcome(
        val healthy: Boolean,
        val videoOnly: Boolean = false
    )

    private fun probeFirstSegmentHealthy(
        targets: FirstSegmentProbeTargets,
        headers: Map<String, String>,
        cookieHeader: String,
        embedReferer: String?
    ): SegmentProbeOutcome {
        val keyUrl = targets.keyUrl
        if (!keyUrl.isNullOrBlank() && isSafeExternalHttpUrl(keyUrl)) {
            try {
                val keyConn = openConnectionWithHeaderFallback(
                    keyUrl,
                    headers,
                    resolveCookieHeader(keyUrl, cookieHeader, embedReferer),
                    rangeHeader = null,
                    timeoutMs = 4500,
                    embedReferer = embedReferer,
                    forceIdentityEncoding = true
                )
                try {
                    val ks = keyConn.responseCode
                    if (ks !in 200..299) return SegmentProbeOutcome(false)
                    val kBytes = readUpToBytes(keyConn.inputStream, 256)
                    if (kBytes.isEmpty()) return SegmentProbeOutcome(false)
                    val kHead = kBytes.toString(Charsets.UTF_8).trimStart().lowercase(Locale.ROOT)
                    if (kHead.startsWith("<html") || kHead.startsWith("<!doctype") || kHead.startsWith("<script") || kHead.startsWith("{\"error")) {
                        return SegmentProbeOutcome(false)
                    }
                } finally {
                    keyConn.disconnect()
                }
            } catch (_: Exception) {
                return SegmentProbeOutcome(false)
            }
        }

        var mapVideoOnly = false
        val mapUrl = targets.mapUrl
        if (!mapUrl.isNullOrBlank() && isSafeExternalHttpUrl(mapUrl)) {
            try {
                val mapConn = openConnectionWithHeaderFallback(
                    mapUrl,
                    headers,
                    resolveCookieHeader(mapUrl, cookieHeader, embedReferer),
                    rangeHeader = "bytes=0-16383",
                    timeoutMs = 4500,
                    embedReferer = embedReferer,
                    forceIdentityEncoding = true
                )
                try {
                    val ms = mapConn.responseCode
                    if (ms !in 200..299 && ms != 206) return SegmentProbeOutcome(false)
                    val mapBytes = readUpToBytes(mapConn.inputStream, 16384)
                    if (mapBytes.size < 16) return SegmentProbeOutcome(false)
                    if (looksLikeTextErrorPayload(mapBytes)) return SegmentProbeOutcome(false)
                    val mapOffset = findDisguisedSegmentPayloadOffset(mapBytes, mapBytes.size)
                    if (isIsoBmffAudioOnlySlice(mapBytes, mapOffset, mapBytes.size)) {
                        return SegmentProbeOutcome(false)
                    }
                    if (isIsoBmffVideoOnlySlice(mapBytes, mapOffset, mapBytes.size)) {
                        mapVideoOnly = true
                    }
                } finally {
                    mapConn.disconnect()
                }
            } catch (_: Exception) {
                return SegmentProbeOutcome(false)
            }
        }

        val segUrl = targets.segUrl ?: return SegmentProbeOutcome(true, videoOnly = mapVideoOnly)
        if (!isSafeExternalHttpUrl(segUrl)) return SegmentProbeOutcome(false)
        return try {
            val segConn = openConnectionWithHeaderFallback(
                segUrl,
                headers,
                resolveCookieHeader(segUrl, cookieHeader, embedReferer),
                rangeHeader = "bytes=0-65535",
                timeoutMs = 5000,
                embedReferer = embedReferer,
                forceIdentityEncoding = true
            )
            try {
                val ss = segConn.responseCode
                if (ss !in 200..299 && ss != 206) return SegmentProbeOutcome(false)
                val headBytes = readUpToBytes(segConn.inputStream, 65536)
                if (headBytes.size < 16) return SegmentProbeOutcome(false)
                if (looksLikeTextErrorPayload(headBytes)) return SegmentProbeOutcome(false)

                if (!keyUrl.isNullOrBlank()) {
                    return SegmentProbeOutcome(true, videoOnly = mapVideoOnly)
                }

                val payloadStart = findDisguisedSegmentPayloadOffset(headBytes, headBytes.size)
                val avail = headBytes.size - payloadStart
                if (avail < 16) return SegmentProbeOutcome(false)

                var detectedVideoOnly = mapVideoOnly
                val looksLikeTs = avail >= 190 &&
                    headBytes[payloadStart] == 0x47.toByte() &&
                    headBytes[payloadStart + 188] == 0x47.toByte()

                if (looksLikeTs) {
                    var pos = payloadStart
                    var videoPesCount = 0
                    var audioPesCount = 0
                    while (pos + 188 <= headBytes.size) {
                        if (headBytes[pos] != 0x47.toByte()) {
                            pos++
                            continue
                        }
                        val pusi = (headBytes[pos + 1].toInt() and 0x40) != 0
                        val afc = (headBytes[pos + 3].toInt() ushr 4) and 0x03
                        var pOff = pos + 4
                        if (afc == 2) {
                            pos += 188
                            continue
                        }
                        if (afc == 3 && pOff < pos + 188) {
                            val afLen = headBytes[pOff].toInt() and 0xFF
                            pOff += 1 + afLen
                        }
                        if (pusi && pOff + 4 <= pos + 188) {
                            if (headBytes[pOff] == 0.toByte() &&
                                headBytes[pOff + 1] == 0.toByte() &&
                                headBytes[pOff + 2] == 1.toByte()
                            ) {
                                val streamId = headBytes[pOff + 3].toInt() and 0xFF
                                if (streamId in 0xE0..0xEF) {
                                    videoPesCount++
                                } else if (streamId in 0xC0..0xDF) {
                                    audioPesCount++
                                }
                            }
                        }
                        pos += 188
                    }
                    if (audioPesCount >= 3 && videoPesCount == 0) {
                        return SegmentProbeOutcome(false)
                    }
                    if (videoPesCount >= 1 && audioPesCount == 0) {
                        detectedVideoOnly = true
                    }
                } else {
                    val b0 = headBytes[payloadStart].toInt() and 0xFF
                    val b1 = headBytes[payloadStart + 1].toInt() and 0xFF
                    val b2 = headBytes[payloadStart + 2].toInt() and 0xFF
                    val b3 = headBytes[payloadStart + 3].toInt() and 0xFF
                    val isId3 = b0 == 0x49 && b1 == 0x44 && b2 == 0x33
                    val isAdts = b0 == 0xFF && ((b1 and 0xF6) == 0xF0)
                    val isOggAudio = b0 == 0x4F && b1 == 0x67 && b2 == 0x67 && b3 == 0x53 &&
                        !containsAsciiToken(headBytes, payloadStart, headBytes.size, "theo") &&
                        !containsAsciiToken(headBytes, payloadStart, headBytes.size, "VP80")
                    if (isId3 || isAdts || isOggAudio) {
                        return SegmentProbeOutcome(false)
                    }
                    if (isIsoBmffAudioOnlySlice(headBytes, payloadStart, headBytes.size)) {
                        return SegmentProbeOutcome(false)
                    }
                }

                SegmentProbeOutcome(true, videoOnly = detectedVideoOnly)
            } finally {
                segConn.disconnect()
            }
        } catch (_: Exception) {
            SegmentProbeOutcome(false)
        }
    }

    private fun looksLikeTextErrorPayload(bytes: ByteArray): Boolean {
        val sampleLen = minOf(bytes.size, 256)
        val headStr = String(bytes, 0, sampleLen, Charsets.UTF_8)
            .trimStart()
            .lowercase(Locale.ROOT)
        return headStr.startsWith("<html") ||
            headStr.startsWith("<!doctype") ||
            headStr.startsWith("<script") ||
            headStr.startsWith("<head") ||
            headStr.startsWith("<?xml") ||
            headStr.startsWith("{\"error") ||
            headStr.startsWith("{\"message") ||
            headStr.startsWith("\"error\"")
    }

    private fun isIsoBmffAudioOnlySlice(bytes: ByteArray, start: Int, end: Int): Boolean {
        if (end - start < 16) return false
        val hasHdlr = containsAsciiToken(bytes, start, end, "hdlr")
        val hasMoov = containsAsciiToken(bytes, start, end, "moov")
        if (!hasHdlr && !hasMoov) return false

        val hasVideo = containsAsciiToken(bytes, start, end, "vide") ||
            containsAsciiToken(bytes, start, end, "avc1") ||
            containsAsciiToken(bytes, start, end, "avc3") ||
            containsAsciiToken(bytes, start, end, "hev1") ||
            containsAsciiToken(bytes, start, end, "hvc1") ||
            containsAsciiToken(bytes, start, end, "vp08") ||
            containsAsciiToken(bytes, start, end, "vp09") ||
            containsAsciiToken(bytes, start, end, "av01") ||
            containsAsciiToken(bytes, start, end, "mp4v") ||
            containsAsciiToken(bytes, start, end, "dvh1") ||
            containsAsciiToken(bytes, start, end, "dvhe")
        val hasAudio = containsAsciiToken(bytes, start, end, "soun") ||
            containsAsciiToken(bytes, start, end, "mp4a") ||
            containsAsciiToken(bytes, start, end, "ac-3") ||
            containsAsciiToken(bytes, start, end, "ec-3") ||
            containsAsciiToken(bytes, start, end, "Opus")
        return hasAudio && !hasVideo
    }

    private fun isIsoBmffVideoOnlySlice(bytes: ByteArray, start: Int, end: Int): Boolean {
        if (end - start < 16) return false
        val hasHdlr = containsAsciiToken(bytes, start, end, "hdlr")
        val hasMoov = containsAsciiToken(bytes, start, end, "moov")
        if (!hasHdlr && !hasMoov) return false

        val hasVideo = containsAsciiToken(bytes, start, end, "vide") ||
            containsAsciiToken(bytes, start, end, "avc1") ||
            containsAsciiToken(bytes, start, end, "avc3") ||
            containsAsciiToken(bytes, start, end, "hev1") ||
            containsAsciiToken(bytes, start, end, "hvc1") ||
            containsAsciiToken(bytes, start, end, "vp08") ||
            containsAsciiToken(bytes, start, end, "vp09") ||
            containsAsciiToken(bytes, start, end, "av01") ||
            containsAsciiToken(bytes, start, end, "mp4v") ||
            containsAsciiToken(bytes, start, end, "dvh1") ||
            containsAsciiToken(bytes, start, end, "dvhe")
        val hasAudio = containsAsciiToken(bytes, start, end, "soun") ||
            containsAsciiToken(bytes, start, end, "mp4a") ||
            containsAsciiToken(bytes, start, end, "ac-3") ||
            containsAsciiToken(bytes, start, end, "ec-3") ||
            containsAsciiToken(bytes, start, end, "Opus")
        return hasVideo && !hasAudio
    }

    private fun containsAsciiToken(bytes: ByteArray, start: Int, end: Int, token: String): Boolean {
        val tLen = token.length
        if (end - start < tLen) return false
        val limit = end - tLen
        for (i in start..limit) {
            var matched = true
            for (j in 0 until tLen) {
                if ((bytes[i + j].toInt() and 0xFF) != token[j].code) {
                    matched = false
                    break
                }
            }
            if (matched) return true
        }
        return false
    }

    private fun readUpToBytes(input: InputStream?, maxBytes: Int): ByteArray {
        if (input == null) return ByteArray(0)
        val out = ByteArray(maxBytes)
        var offset = 0
        while (offset < maxBytes) {
            val n = input.read(out, offset, maxBytes - offset)
            if (n <= 0) break
            offset += n
        }
        return if (offset == maxBytes) out else out.copyOf(offset)
    }

    private fun originOfUrl(rawUrl: String?): String? {
        if (rawUrl.isNullOrBlank()) return null
        return try {
            val u = Uri.parse(rawUrl)
            val scheme = u.scheme?.lowercase(Locale.ROOT)
            val host = u.host?.lowercase(Locale.ROOT)
            if (!scheme.isNullOrBlank() && !host.isNullOrBlank()) "$scheme://$host" else null
        } catch (_: Exception) {
            null
        }
    }

    private fun buildProbeHeaderStrategies(
        baseHeaders: Map<String, String>,
        candidateUrl: String,
        embedReferer: String?
    ): List<Map<String, String>> {
        val strategies = ArrayList<Map<String, String>>(4)
        val seenKeys = HashSet<String>()

        fun addVariant(map: Map<String, String>) {
            val ref = map.entries.firstOrNull { it.key.equals("referer", true) }?.value ?: ""
            val org = map.entries.firstOrNull { it.key.equals("origin", true) }?.value ?: ""
            val sig = "$ref|$org"
            if (seenKeys.add(sig)) {
                strategies.add(map)
            }
        }

        addVariant(baseHeaders)

        if (!embedReferer.isNullOrBlank() && isSafeExternalHttpUrl(embedReferer)) {
            val embedHeaders = LinkedHashMap(baseHeaders)
            embedHeaders["Referer"] = embedReferer
            originOfUrl(embedReferer)?.let { embedHeaders["Origin"] = it }
            addVariant(embedHeaders)
        }

        originOfUrl(candidateUrl)?.let { candOrigin ->
            val selfHeaders = LinkedHashMap(baseHeaders)
            selfHeaders["Referer"] = "$candOrigin/"
            selfHeaders["Origin"] = candOrigin
            addVariant(selfHeaders)
        }

        val cleanNoRef = LinkedHashMap<String, String>()
        for ((k, v) in baseHeaders) {
            if (!k.equals("referer", true) && !k.equals("origin", true)) {
                cleanNoRef[k] = v
            }
        }
        addVariant(cleanNoRef)

        return strategies
    }

    private fun findVideoVariantUrls(masterText: String, masterUrl: String): List<String> {
        val lines = masterText.split(Regex("\\r?\\n"))
        val preferred = ArrayList<String>()
        val fallback = ArrayList<String>()
        var currentInf: String? = null
        for (raw in lines) {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) continue
            if (trimmed.startsWith("#")) {
                currentInf = if (trimmed.startsWith("#EXT-X-STREAM-INF:") && !isAudioOnlyStreamInf(trimmed)) trimmed else null
                continue
            }
            if (currentInf != null) {
                val url = resolveUrl(masterUrl, trimmed)
                val infLower = currentInf.lowercase(Locale.ROOT)
                val isAvc = infLower.contains("avc1") || infLower.contains("avc3")
                val hasDolbyOnly = Regex("(ac-3|ec-3|eac3|dts|mlp|truehd)").containsMatchIn(infLower) && !infLower.contains("mp4a")
                if ((isAvc || !Regex("(hev1|hvc1|av01)").containsMatchIn(infLower)) && !hasDolbyOnly) {
                    preferred.add(url)
                } else {
                    fallback.add(url)
                }
                currentInf = null
            }
        }
        return preferred + fallback
    }

    private fun probeHlsCandidate(
        session: SessionState,
        sid: String,
        candidateUrl: String,
        headerStrategies: List<Map<String, String>>,
        cookieHeader: String,
        hintKind: String?,
        embedReferer: String?
    ): CaptureResult? {
        for ((idx, headers) in headerStrategies.withIndex()) {
            if (activeSession !== session || session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) {
                return null
            }
            val conn = openUpstreamConnection(candidateUrl, headers, cookieHeader, rangeHeader = null, timeoutMs = 6000)
            try {
                val status = conn.responseCode
                if (status == 400 || status == 401 || status == 403 || status == 404 || status == 422) {
                    if (idx < headerStrategies.lastIndex) continue
                    return null
                }
                if (status !in 200..299) return null
                val contentType = (conn.contentType ?: "").lowercase(Locale.ROOT)

                if (contentType.startsWith("video/")) {
                    val len = parseTotalLength(conn)
                    if (len in 1L..7_999_999L) return null
                    return commitCapture(
                        session = session,
                        sid = sid,
                        url = conn.url?.toString() ?: candidateUrl,
                        kind = "mp4",
                        headers = headers,
                        cookieHeader = cookieHeader,
                        embedReferer = embedReferer,
                        prefetchedManifest = null,
                        bumperStripped = false
                    )
                }

                val isExplicitHls = hintKind == "hls" || candidateUrl.lowercase(Locale.ROOT).contains(".m3u8")
                if (
                    !isExplicitHls &&
                    (contentType.startsWith("image/") ||
                        contentType.startsWith("font/") ||
                        contentType.startsWith("audio/") ||
                        contentType.contains("text/css") ||
                        contentType.contains("javascript") ||
                        contentType.contains("text/html"))
                ) {
                    return null
                }

                val text = readManifestIfExtM3u(conn.inputStream, 2 * 1024 * 1024) ?: return null
                val resolvedUrl = conn.url?.toString() ?: candidateUrl
                return validateAndCommitManifestText(
                    session = session,
                    sid = sid,
                    resolvedUrl = resolvedUrl,
                    text = text,
                    headers = headers,
                    cookieHeader = cookieHeader,
                    embedReferer = embedReferer
                )
            } finally {
                conn.disconnect()
            }
        }
        return null
    }

    private fun probeDirectMediaCandidate(
        session: SessionState,
        sid: String,
        candidateUrl: String,
        headerStrategies: List<Map<String, String>>,
        cookieHeader: String,
        embedReferer: String?
    ): CaptureResult? {
        for ((idx, headers) in headerStrategies.withIndex()) {
            if (activeSession !== session || session.sessionId != sid || !session.capturedUrl.isNullOrBlank()) {
                return null
            }
            val conn = openUpstreamConnection(candidateUrl, headers, cookieHeader, rangeHeader = "bytes=0-1", timeoutMs = 6000, forceIdentityEncoding = true)
            try {
                val status = conn.responseCode
                if (status == 400 || status == 401 || status == 403 || status == 404 || status == 422) {
                    if (idx < headerStrategies.lastIndex) continue
                    return null
                }
                if (status !in 200..299 && status != 206) return null
                val contentType = (conn.contentType ?: "").lowercase(Locale.ROOT)
                val isVideo = contentType.startsWith("video/") ||
                    (contentType.contains("application/octet-stream") &&
                        (candidateUrl.lowercase(Locale.ROOT).contains(".mp4") || candidateUrl.lowercase(Locale.ROOT).contains(".webm")))
                if (!isVideo) return null

                val totalBytes = parseTotalLength(conn)
                if (totalBytes in 1L..7_999_999L) {
                    // Too small (< 8 MB): likely an intro/ad/decoy/selo clip
                    return null
                }

                return commitCapture(
                    session = session,
                    sid = sid,
                    url = conn.url?.toString() ?: candidateUrl,
                    kind = "mp4",
                    headers = headers,
                    cookieHeader = cookieHeader,
                    embedReferer = embedReferer,
                    prefetchedManifest = null,
                    bumperStripped = false
                )
            } finally {
                conn.disconnect()
            }
        }
        return null
    }

    private fun commitCapture(
        session: SessionState,
        sid: String,
        url: String,
        kind: String,
        headers: Map<String, String>,
        cookieHeader: String,
        embedReferer: String?,
        prefetchedManifest: String?,
        bumperStripped: Boolean,
        saveToCache: Boolean = true
    ): CaptureResult? {
        val subsJson: String
        synchronized(lock) {
            if (activeSession !== session || session.sessionId != sid) return null
            if (!session.capturedUrl.isNullOrBlank()) return null
            session.capturedUrl = url
            session.streamKind = kind
            session.headers = headers
            session.cookieHeader = cookieHeader
            session.embedReferer = embedReferer
            session.prefetchedManifestText = prefetchedManifest
            session.bumperStripped = bumperStripped

            val arr = JSONArray()
            val cachedSubs = ArrayList<CachedSubtitle>(session.subtitles.size)
            for (sub in session.subtitles) {
                arr.put(
                    JSONObject().apply {
                        put("label", sub.label)
                        put("lang", sub.lang)
                        put("src", sub.proxyPath)
                    }
                )
                val rawSubUrl = try { Uri.parse(sub.proxyPath).getQueryParameter("u") ?: "" } catch (_: Exception) { "" }
                if (rawSubUrl.isNotBlank()) {
                    cachedSubs.add(CachedSubtitle(rawSubUrl, sub.label, sub.lang))
                }
            }
            subsJson = arr.toString()

            if (saveToCache && session.targetUrl.isNotBlank()) {
                val cacheKey = buildCacheKey(session.channel, session.targetUrl, session.audioPref)
                captureCache[cacheKey] = CaptureCacheEntry(
                    channel = session.channel,
                    targetUrl = session.targetUrl,
                    audioPref = session.audioPref,
                    streamUrl = url,
                    streamKind = kind,
                    headers = LinkedHashMap(headers),
                    cookieHeader = cookieHeader,
                    embedReferer = embedReferer,
                    prefetchedManifestText = prefetchedManifest,
                    bumperStripped = bumperStripped,
                    subtitles = cachedSubs,
                    cachedAtMs = System.currentTimeMillis()
                )
            }
        }

        val proxyStreamUrl = if (kind == "hls") {
            "/__native_stream/master.m3u8?sid=${Uri.encode(sid)}"
        } else {
            "/__native_stream/media.mp4?sid=${Uri.encode(sid)}"
        }

        return CaptureResult(
            sessionId = sid,
            channel = session.channel,
            streamUrl = proxyStreamUrl,
            streamKind = kind,
            subtitlesJson = subsJson,
            bumperStripped = bumperStripped
        )
    }

    fun handleProxyRequest(request: WebResourceRequest?): WebResourceResponse? {
        val uri = request?.url ?: return null
        val path = uri.path ?: return null
        if (!path.startsWith("/__native_stream/")) {
            return null
        }

        val method = request.method?.uppercase(Locale.ROOT) ?: "GET"
        if (method == "OPTIONS") {
            return WebResourceResponse(
                "text/plain",
                "utf-8",
                204,
                "No Content",
                corsHeaders(),
                ByteArrayInputStream(ByteArray(0))
            )
        }

        val sid = uri.getQueryParameter("sid")
        val session = activeSession
        if (session == null || sid.isNullOrBlank() || session.sessionId != sid) {
            return errorResponse(403, "Forbidden")
        }

        return when (path) {
            "/__native_stream/master.m3u8" -> serveRootManifest(session)
            "/__native_stream/hls" -> serveHlsSubresource(session, uri, request)
            "/__native_stream/media.mp4" -> serveDirectMedia(session, request)
            "/__native_stream/sub.vtt" -> serveSubtitle(session, uri)
            else -> errorResponse(404, "Not Found")
        }
    }

    private fun serveRootManifest(session: SessionState): WebResourceResponse {
        val targetUrl = session.capturedUrl ?: return errorResponse(404, "Missing stream")
        if (!isSafeExternalHttpUrl(targetUrl)) return errorResponse(403, "Forbidden")

        val cachedText = session.prefetchedManifestText
        val isStaticVodOrMaster = !cachedText.isNullOrBlank() &&
            (cachedText.contains("#EXT-X-STREAM-INF") || cachedText.contains("#EXT-X-ENDLIST"))
        if (!isStaticVodOrMaster) {
            session.prefetchedManifestText = null
        }

        val manifestText = if (!cachedText.isNullOrBlank()) {
            cachedText
        } else {
            fetchTextWithSession(targetUrl, session, 10000)
                ?: return errorResponse(502, "Upstream manifest error")
        }

        val rewritten = rewriteManifest(manifestText, targetUrl, session)
        val bytes = rewritten.toByteArray(Charsets.UTF_8)
        val headers = corsHeaders().apply {
            put("Cache-Control", "no-store")
            put("Content-Length", bytes.size.toString())
        }
        return WebResourceResponse(
            "application/vnd.apple.mpegurl",
            "utf-8",
            200,
            "OK",
            headers,
            ByteArrayInputStream(bytes)
        )
    }

    private fun putCachedSegment(session: SessionState, targetUrl: String, data: CachedSegmentData) {
        if (data.bytes.isEmpty() || data.bytes.size > MAX_SINGLE_CACHED_SEGMENT_BYTES) return
        synchronized(session.segmentCacheLock) {
            if (activeSession !== session) return
            val existing = session.segmentCache.remove(targetUrl)
            if (existing != null) {
                session.segmentCacheBytes -= existing.bytes.size
            }
            session.segmentCache[targetUrl] = data
            session.segmentCacheBytes += data.bytes.size
            val it = session.segmentCache.entries.iterator()
            while ((session.segmentCacheBytes > SEGMENT_CACHE_MAX_BYTES || session.segmentCache.size > 18) && it.hasNext()) {
                val eldest = it.next()
                session.segmentCacheBytes -= eldest.value.bytes.size
                it.remove()
            }
        }
    }

    private fun getCachedSegment(session: SessionState, targetUrl: String): CachedSegmentData? {
        synchronized(session.segmentCacheLock) {
            return session.segmentCache[targetUrl]
        }
    }

    private fun scheduleSegmentLookahead(session: SessionState, currentUrl: String) {
        val nextUrls = session.nextSegmentsMap[currentUrl] ?: return
        for (nextUrl in nextUrls) {
            if (activeSession !== session) return
            if (getCachedSegment(session, nextUrl) != null) continue
            if (!isSafeExternalHttpUrl(nextUrl) || AdBlocker.isBlockedUrl(nextUrl, false)) continue
            val created = CompletableFuture<CachedSegmentData?>()
            val prev = session.inFlightPrefetches.putIfAbsent(nextUrl, created)
            if (prev != null) continue
            try {
                segmentPrefetchExecutor.execute {
                    var result: CachedSegmentData? = null
                    try {
                        if (activeSession === session) {
                            result = fetchSegmentForCache(session, nextUrl)
                            if (result != null) {
                                putCachedSegment(session, nextUrl, result)
                            }
                        }
                    } catch (_: Exception) {
                    } finally {
                        created.complete(result)
                        session.inFlightPrefetches.remove(nextUrl, created)
                    }
                }
            } catch (_: Exception) {
                created.complete(null)
                session.inFlightPrefetches.remove(nextUrl, created)
            }
        }
    }

    private fun fetchSegmentForCache(session: SessionState, targetUrl: String): CachedSegmentData? {
        val conn = openConnectionWithHeaderFallback(
            targetUrl,
            session.headers,
            resolveCookieHeader(targetUrl, session.cookieHeader, session.embedReferer),
            rangeHeader = null,
            timeoutMs = 10000,
            embedReferer = session.embedReferer,
            forceIdentityEncoding = true
        )
        return try {
            val status = conn.responseCode
            if (status !in 200..299) return null
            val ct = (conn.contentType ?: "").lowercase(Locale.ROOT)
            val targetPath = try { Uri.parse(targetUrl).path?.lowercase(Locale.ROOT) ?: "" } catch (_: Exception) { "" }
            val respEncoding = conn.contentEncoding?.lowercase(Locale.ROOT)
            val isIdentityBody = respEncoding.isNullOrBlank() || respEncoding == "identity"

            var bodyStream: InputStream = conn.inputStream
            var strippedFakePrefix = false
            var unwrappedMime: String? = null
            if (isIdentityBody && status == 200) {
                val (unwrappedStream, wasTrimmed, detectedMime) = unwrapDisguisedSegmentStream(bodyStream, targetPath)
                bodyStream = unwrappedStream
                strippedFakePrefix = wasTrimmed
                unwrappedMime = detectedMime
            }

            val bytes = readBoundedBytes(bodyStream, MAX_SINGLE_CACHED_SEGMENT_BYTES) ?: return null
            val isDisguisedCt = ct.startsWith("image/") || ct.startsWith("font/") || ct.startsWith("text/") || ct.contains("octet-stream")
            val mime = when {
                strippedFakePrefix -> unwrappedMime ?: if (targetPath.endsWith(".m4s")) "video/iso.segment" else "video/mp2t"
                ct.startsWith("audio/") -> ct.substringBefore(";").trim()
                ct.contains("mp4") -> "video/mp4"
                targetPath.endsWith(".m4s") -> "video/iso.segment"
                targetPath.endsWith(".mp4") || targetPath.endsWith(".m4v") -> "video/mp4"
                targetPath.endsWith(".m4a") -> "audio/mp4"
                targetPath.endsWith(".aac") -> "audio/aac"
                isDisguisedCt -> unwrappedMime ?: "video/mp2t"
                ct.isNotBlank() -> ct.substringBefore(";").trim()
                else -> "video/mp2t"
            }
            CachedSegmentData(bytes, mime)
        } finally {
            conn.disconnect()
        }
    }

    private fun cachedSegmentResponse(data: CachedSegmentData): WebResourceResponse {
        val respHeaders = corsHeaders().apply {
            put("Accept-Ranges", "bytes")
            put("Content-Length", data.bytes.size.toString())
            put("Cache-Control", "public, max-age=300")
        }
        return WebResourceResponse(
            data.mime,
            null,
            200,
            "OK",
            respHeaders,
            ByteArrayInputStream(data.bytes)
        )
    }

    private fun serveHlsSubresource(
        session: SessionState,
        uri: Uri,
        request: WebResourceRequest
    ): WebResourceResponse {
        val targetUrl = uri.getQueryParameter("u") ?: return errorResponse(400, "Missing target")
        val kind = uri.getQueryParameter("kind") ?: "segment"
        if (!isSafeExternalHttpUrl(targetUrl) || AdBlocker.isBlockedUrl(targetUrl, false)) {
            return errorResponse(403, "Forbidden")
        }

        var rangeHeader: String? = null
        request.requestHeaders?.forEach { (k, v) ->
            if (k.equals("range", ignoreCase = true) && !v.isNullOrBlank()) {
                rangeHeader = v
            }
        }

        if (kind == "segment" && rangeHeader.isNullOrBlank()) {
            scheduleSegmentLookahead(session, targetUrl)
            getCachedSegment(session, targetUrl)?.let { cached ->
                return cachedSegmentResponse(cached)
            }
            session.inFlightPrefetches[targetUrl]?.let { pending ->
                try {
                    val awaited = pending.get(10, TimeUnit.SECONDS)
                    if (awaited != null) {
                        return cachedSegmentResponse(awaited)
                    }
                } catch (_: Exception) {
                }
            }
        }

        return try {
            val isBinarySubresource = kind == "segment" || kind == "key"
            val conn = openConnectionWithHeaderFallback(
                targetUrl,
                session.headers,
                resolveCookieHeader(targetUrl, session.cookieHeader, session.embedReferer),
                rangeHeader = if (kind == "manifest") null else rangeHeader,
                timeoutMs = 12000,
                embedReferer = session.embedReferer,
                forceIdentityEncoding = isBinarySubresource
            )
            val status = conn.responseCode
            if (status !in 200..299 && status != 206) {
                conn.disconnect()
                return errorResponse(502, "Upstream $status")
            }

            val ct = (conn.contentType ?: "").lowercase(Locale.ROOT)
            val targetPath = try { Uri.parse(targetUrl).path?.lowercase(Locale.ROOT) ?: "" } catch (_: Exception) { "" }
            val expectsManifest = kind == "manifest" ||
                (kind != "segment" && kind != "key" && (targetPath.endsWith(".m3u8") || ct.contains("mpegurl")))

            if (expectsManifest) {
                val bytes = readBoundedBytes(conn.inputStream, 3 * 1024 * 1024)
                conn.disconnect()
                if (bytes == null) return errorResponse(502, "Empty manifest")
                val text = stripUtf8Bom(bytes.toString(Charsets.UTF_8))
                if (text.startsWith("#EXTM3U")) {
                    var textToRewrite = text
                    if (!text.contains("#EXT-X-STREAM-INF")) {
                        val analysis = analyzeMediaPlaylist(text)
                        if (analysis.bumperTrimmedText != null) {
                            textToRewrite = analysis.bumperTrimmedText
                            if (analysis.bumperDurationSec >= 8.0) {
                                session.bumperStripped = true
                            }
                        }
                    }
                    val rewrittenText = rewriteManifest(textToRewrite, conn.url?.toString() ?: targetUrl, session)
                    val outBytes = rewrittenText.toByteArray(Charsets.UTF_8)
                    val respHeaders = corsHeaders().apply {
                        put("Cache-Control", "no-store")
                        put("Content-Length", outBytes.size.toString())
                    }
                    return WebResourceResponse(
                        "application/vnd.apple.mpegurl",
                        "utf-8",
                        200,
                        "OK",
                        respHeaders,
                        ByteArrayInputStream(outBytes)
                    )
                }
                val respHeaders = corsHeaders().apply {
                    put("Content-Length", bytes.size.toString())
                }
                return WebResourceResponse(
                    ct.ifBlank { "application/octet-stream" },
                    null,
                    200,
                    "OK",
                    respHeaders,
                    ByteArrayInputStream(bytes)
                )
            }

            val respEncoding = conn.contentEncoding?.lowercase(Locale.ROOT)
            val isIdentityBody = respEncoding.isNullOrBlank() || respEncoding == "identity"

            var bodyStream: InputStream = conn.inputStream
            var strippedFakePrefix = false
            var unwrappedMime: String? = null
            if (kind == "segment" && isIdentityBody && status == 200 && rangeHeader.isNullOrBlank()) {
                val (unwrappedStream, wasTrimmed, detectedMime) = unwrapDisguisedSegmentStream(bodyStream, targetPath)
                bodyStream = unwrappedStream
                strippedFakePrefix = wasTrimmed
                unwrappedMime = detectedMime
            }

            val isDisguisedCt = ct.startsWith("image/") || ct.startsWith("font/") || ct.startsWith("text/") || ct.contains("octet-stream")
            val mime = when {
                kind == "key" -> "application/octet-stream"
                strippedFakePrefix -> unwrappedMime ?: if (targetPath.endsWith(".m4s")) "video/iso.segment" else "video/mp2t"
                ct.startsWith("audio/") -> ct.substringBefore(";").trim()
                ct.contains("mp4") -> "video/mp4"
                ct.contains("mpegurl") -> "application/vnd.apple.mpegurl"
                targetPath.endsWith(".m4s") -> "video/iso.segment"
                targetPath.endsWith(".mp4") || targetPath.endsWith(".m4v") -> "video/mp4"
                targetPath.endsWith(".m4a") -> "audio/mp4"
                targetPath.endsWith(".aac") -> "audio/aac"
                kind == "segment" && isDisguisedCt -> unwrappedMime ?: "video/mp2t"
                ct.isNotBlank() -> ct.substringBefore(";").trim()
                else -> "video/mp2t"
            }

            val respHeaders = corsHeaders().apply {
                if (!strippedFakePrefix) {
                    put("Accept-Ranges", "bytes")
                    conn.getHeaderField("Content-Range")?.let { put("Content-Range", it) }
                    val len = conn.contentLengthLong
                    if (len > 0 && isIdentityBody) put("Content-Length", len.toString())
                }
                put("Cache-Control", if (status == 206) "no-store" else "public, max-age=300")
            }
            val reason = if (status == 206) "Partial Content" else "OK"
            WebResourceResponse(
                mime,
                null,
                status,
                reason,
                respHeaders,
                ConnectionClosingInputStream(bodyStream, conn)
            )
        } catch (_: Exception) {
            errorResponse(502, "Proxy failure")
        }
    }

    private data class UnwrapResult(
        val stream: InputStream,
        val wasTrimmed: Boolean,
        val detectedMime: String?
    )

    private fun unwrapDisguisedSegmentStream(raw: InputStream, targetPath: String): UnwrapResult {
        val peekSize = 4096
        val pb = PushbackInputStream(raw, peekSize)
        val buf = ByteArray(peekSize)
        var filled = 0
        while (filled < buf.size) {
            val n = pb.read(buf, filled, buf.size - filled)
            if (n <= 0) break
            filled += n
        }
        if (filled <= 0) return UnwrapResult(pb, false, null)

        val trimOffset = findDisguisedSegmentPayloadOffset(buf, filled)
        val effectiveStart = if (trimOffset in 1 until filled) trimOffset else 0
        val detectedMime = detectUnwrappedSegmentMime(buf, effectiveStart, filled, targetPath)
        return if (trimOffset in 1 until filled) {
            pb.unread(buf, trimOffset, filled - trimOffset)
            UnwrapResult(pb, true, detectedMime)
        } else {
            pb.unread(buf, 0, filled)
            UnwrapResult(pb, false, detectedMime)
        }
    }

    private fun detectUnwrappedSegmentMime(buf: ByteArray, start: Int, len: Int, targetPath: String): String? {
        val avail = len - start
        if (avail < 8) return null
        if (avail >= 190 && buf[start] == 0x47.toByte() && buf[start + 188] == 0x47.toByte()) {
            return "video/mp2t"
        }
        if (isIsoBmffFourCcAt(buf, start + 4)) {
            return when {
                targetPath.endsWith(".m4a") -> "audio/mp4"
                targetPath.endsWith(".mp4") || targetPath.endsWith(".m4v") -> "video/mp4"
                else -> "video/iso.segment"
            }
        }
        val b0 = buf[start].toInt() and 0xFF
        val b1 = buf[start + 1].toInt() and 0xFF
        val b2 = buf[start + 2].toInt() and 0xFF
        if ((b0 == 0x49 && b1 == 0x44 && b2 == 0x33) || isAdtsHeaderAt(buf, start, len)) {
            return "audio/aac"
        }
        return null
    }

    private fun isAdtsHeaderAt(buf: ByteArray, idx: Int, len: Int): Boolean {
        if (idx + 7 > len) return false
        val b0 = buf[idx].toInt() and 0xFF
        val b1 = buf[idx + 1].toInt() and 0xFF
        if (b0 != 0xFF || (b1 and 0xF6) != 0xF0) return false
        val frameLen = (((buf[idx + 3].toInt() and 0x03) shl 11) or
            ((buf[idx + 4].toInt() and 0xFF) shl 3) or
            ((buf[idx + 5].toInt() and 0xE0) ushr 5))
        if (frameLen !in 7..8192) return false
        if (idx + frameLen + 2 <= len) {
            val nb0 = buf[idx + frameLen].toInt() and 0xFF
            val nb1 = buf[idx + frameLen + 1].toInt() and 0xFF
            return nb0 == 0xFF && (nb1 and 0xF6) == 0xF0
        }
        return true
    }

    private fun isIsoBmffFourCcAt(buf: ByteArray, idx: Int): Boolean {
        return (buf[idx] == 0x66.toByte() && buf[idx + 1] == 0x74.toByte() && buf[idx + 2] == 0x79.toByte() && buf[idx + 3] == 0x70.toByte()) || // ftyp
            (buf[idx] == 0x73.toByte() && buf[idx + 1] == 0x74.toByte() && buf[idx + 2] == 0x79.toByte() && buf[idx + 3] == 0x70.toByte()) || // styp
            (buf[idx] == 0x6D.toByte() && buf[idx + 1] == 0x6F.toByte() && buf[idx + 2] == 0x6F.toByte() && buf[idx + 3] == 0x66.toByte()) || // moof
            (buf[idx] == 0x6D.toByte() && buf[idx + 1] == 0x6F.toByte() && buf[idx + 2] == 0x6F.toByte() && buf[idx + 3] == 0x76.toByte()) || // moov
            (buf[idx] == 0x73.toByte() && buf[idx + 1] == 0x69.toByte() && buf[idx + 2] == 0x64.toByte() && buf[idx + 3] == 0x78.toByte()) || // sidx
            (buf[idx] == 0x65.toByte() && buf[idx + 1] == 0x6D.toByte() && buf[idx + 2] == 0x73.toByte() && buf[idx + 3] == 0x67.toByte()) || // emsg
            (buf[idx] == 0x70.toByte() && buf[idx + 1] == 0x72.toByte() && buf[idx + 2] == 0x66.toByte() && buf[idx + 3] == 0x74.toByte()) // prft
    }

    private fun findDisguisedSegmentPayloadOffset(buf: ByteArray, len: Int): Int {
        if (len < 16) return 0
        // Already valid MPEG-TS, ISO BMFF, ID3 or ADTS AAC right at byte 0
        if (len >= 190 && buf[0] == 0x47.toByte() && buf[188] == 0x47.toByte()) {
            return 0
        }
        if (isIsoBmffFourCcAt(buf, 4)) {
            return 0
        }
        if (buf[0] == 0x49.toByte() && buf[1] == 0x44.toByte() && buf[2] == 0x33.toByte()) {
            return 0
        }
        if (isAdtsHeaderAt(buf, 0, len)) {
            return 0
        }

        // Search up to 4096B for 3 consecutive periodic 0x47 MPEG-TS sync bytes
        val tsLimit3 = len - 377
        if (tsLimit3 >= 1) {
            for (i in 1..tsLimit3) {
                if (buf[i] == 0x47.toByte() && buf[i + 188] == 0x47.toByte() && buf[i + 376] == 0x47.toByte()) {
                    return i
                }
            }
        }
        // Fallback for short tail slices or disguised audio segments: require image/font disguised prefix
        val b0 = buf[0].toInt() and 0xFF
        val b1 = buf[1].toInt() and 0xFF
        val b2 = buf[2].toInt() and 0xFF
        val b3 = buf[3].toInt() and 0xFF
        val isDisguisedPrefix = (b0 == 0x89 && b1 == 0x50 && b2 == 0x4E && b3 == 0x47) ||
            (b0 == 0x47 && b1 == 0x49 && b2 == 0x46 && b3 == 0x38) ||
            (b0 == 0xFF && b1 == 0xD8 && b2 == 0xFF) ||
            (b0 == 0x42 && b1 == 0x4D) ||
            (b0 == 0x52 && b1 == 0x49 && b2 == 0x46 && b3 == 0x46) ||
            (b0 == 0x77 && b1 == 0x4F && b2 == 0x46) // wOFF / wOF2
        val tsLimit2 = len - 189
        if (isDisguisedPrefix && tsLimit2 >= 4) {
            for (i in 4..tsLimit2) {
                if (buf[i] == 0x47.toByte() && buf[i + 188] == 0x47.toByte()) {
                    return i
                }
            }
        }

        // Fallback: search for ISO BMFF fMP4 box ('ftyp', 'styp', 'moof', 'moov', 'sidx', ...) with valid size header
        val mp4Limit = len - 8
        if (mp4Limit >= 8) {
            for (i in 8..mp4Limit) {
                if (isIsoBmffFourCcAt(buf, i)) {
                    val boxSize = ((buf[i - 4].toInt() and 0xFF) shl 24) or
                        ((buf[i - 3].toInt() and 0xFF) shl 16) or
                        ((buf[i - 2].toInt() and 0xFF) shl 8) or
                        (buf[i - 1].toInt() and 0xFF)
                    if (boxSize in 8..16_777_216) {
                        return i - 4
                    }
                }
            }
        }

        // Fallback for disguised split audio (.aac) segments (whether image-prefixed or obfuscated header)
        if (len > 20) {
            val id3Limit = len - 10
            for (i in 4..id3Limit) {
                if (buf[i] == 0x49.toByte() && buf[i + 1] == 0x44.toByte() && buf[i + 2] == 0x33.toByte()) {
                    val vMaj = buf[i + 3].toInt() and 0xFF
                    val s0 = buf[i + 6].toInt() and 0xFF
                    val s1 = buf[i + 7].toInt() and 0xFF
                    val s2 = buf[i + 8].toInt() and 0xFF
                    val s3 = buf[i + 9].toInt() and 0xFF
                    if (vMaj in 2..4 && s0 < 0x80 && s1 < 0x80 && s2 < 0x80 && s3 < 0x80) return i
                }
            }
            val adtsLimit = len - 14
            for (i in 4..adtsLimit) {
                if (isAdtsHeaderAt(buf, i, len) && (isDisguisedPrefix || ((buf[i + 3].toInt() and 0x03) shl 11 or ((buf[i + 4].toInt() and 0xFF) shl 3) or ((buf[i + 5].toInt() and 0xE0) ushr 5)) + i + 2 <= len)) {
                    return i
                }
            }
        }
        return 0
    }

    private fun serveDirectMedia(session: SessionState, request: WebResourceRequest): WebResourceResponse {
        val targetUrl = session.capturedUrl ?: return errorResponse(404, "Missing media")
        if (!isSafeExternalHttpUrl(targetUrl)) return errorResponse(403, "Forbidden")

        var rangeHeader: String? = null
        request.requestHeaders?.forEach { (k, v) ->
            if (k.equals("range", ignoreCase = true) && !v.isNullOrBlank()) {
                rangeHeader = v
            }
        }

        return try {
            val conn = openConnectionWithHeaderFallback(
                targetUrl,
                session.headers,
                resolveCookieHeader(targetUrl, session.cookieHeader, session.embedReferer),
                rangeHeader = rangeHeader,
                timeoutMs = 15000,
                embedReferer = session.embedReferer,
                forceIdentityEncoding = true
            )
            val status = conn.responseCode
            if (status !in 200..299 && status != 206) {
                conn.disconnect()
                return errorResponse(502, "Upstream $status")
            }

            val mime = (conn.contentType ?: "video/mp4").substringBefore(";").trim()
            val respEncoding = conn.contentEncoding?.lowercase(Locale.ROOT)
            val isIdentityBody = respEncoding.isNullOrBlank() || respEncoding == "identity"
            val respHeaders = corsHeaders().apply {
                put("Accept-Ranges", "bytes")
                conn.getHeaderField("Content-Range")?.let { put("Content-Range", it) }
                val len = conn.contentLengthLong
                if (len > 0 && isIdentityBody) put("Content-Length", len.toString())
                put("Cache-Control", "no-store")
            }
            val reason = if (status == 206) "Partial Content" else "OK"
            WebResourceResponse(
                mime,
                null,
                status,
                reason,
                respHeaders,
                ConnectionClosingInputStream(conn.inputStream, conn)
            )
        } catch (_: Exception) {
            errorResponse(502, "Media proxy failure")
        }
    }

    private fun serveSubtitle(session: SessionState, uri: Uri): WebResourceResponse {
        val targetUrl = uri.getQueryParameter("u") ?: return errorResponse(400, "Missing sub")
        if (!isSafeExternalHttpUrl(targetUrl) || AdBlocker.isBlockedUrl(targetUrl, false)) {
            return errorResponse(403, "Forbidden")
        }

        var text = fetchTextWithSession(targetUrl, session, 10000)
            ?: return errorResponse(502, "Subtitle error")

        if (!text.trimStart().startsWith("WEBVTT")) {
            val converted = text.replace(Regex("(\\d{2}:\\d{2}:\\d{2}),(\\d{3})"), "$1.$2")
            text = "WEBVTT\n\n$converted"
        }

        val bytes = text.toByteArray(Charsets.UTF_8)
        val headers = corsHeaders().apply {
            put("Cache-Control", "public, max-age=3600")
            put("Content-Length", bytes.size.toString())
        }
        return WebResourceResponse(
            "text/vtt",
            "utf-8",
            200,
            "OK",
            headers,
            ByteArrayInputStream(bytes)
        )
    }

    private fun isUnsupportedAudioLine(line: String): Boolean {
        return Regex("(ac-3|ec-3|eac3|dts|mlp|truehd)", RegexOption.IGNORE_CASE).containsMatchIn(line) &&
            !Regex("mp4a", RegexOption.IGNORE_CASE).containsMatchIn(line)
    }

    private fun extractGroupId(line: String): String {
        val m = Regex("GROUP-ID=\"([^\"]+)\"", RegexOption.IGNORE_CASE).find(line)
        return m?.groupValues?.getOrNull(1) ?: ""
    }

    private fun extractAudioGroupAttr(line: String): String {
        val m = Regex("AUDIO=\"([^\"]+)\"", RegexOption.IGNORE_CASE).find(line)
        return m?.groupValues?.getOrNull(1) ?: ""
    }

    private fun rewriteManifest(manifestText: String, manifestUrl: String, session: SessionState): String {
        val lines = manifestText.split(Regex("\\r?\\n"))
        val audioLines = lines.filter {
            it.trimStart().startsWith("#EXT-X-MEDIA:") && it.uppercase(Locale.ROOT).contains("TYPE=AUDIO")
        }
        val hasMseAudioMedia = audioLines.any { !isUnsupportedAudioLine(it) }
        val usableAudioLines = if (hasMseAudioMedia) audioLines.filter { !isUnsupportedAudioLine(it) } else audioLines

        val usableGroupSet = HashSet<String>()
        val droppedAudioGroups = HashSet<String>()
        val ptGroupSet = HashSet<String>()
        val origGroupSet = HashSet<String>()
        for (al in usableAudioLines) {
            val gid = extractGroupId(al)
            usableGroupSet.add(gid)
            if (isPtAudioLine(al)) ptGroupSet.add(gid) else origGroupSet.add(gid)
        }
        if (hasMseAudioMedia) {
            for (al in audioLines) {
                val gid = extractGroupId(al)
                if (gid.isNotBlank() && !usableGroupSet.contains(gid)) {
                    droppedAudioGroups.add(gid)
                }
            }
        }

        val stripAudioVariants = hasAnyVideoVariant(manifestText)
        val hasAvcVariant = lines.any { raw ->
            val t = raw.trim()
            t.startsWith("#EXT-X-STREAM-INF:") &&
                !isAudioOnlyStreamInf(t) &&
                Regex("CODECS=\"[^\"]*(avc1|avc3)", RegexOption.IGNORE_CASE).containsMatchIn(t)
        }
        val hasMseAudioVariant = lines.any { raw ->
            val t = raw.trim()
            val audioGid = extractAudioGroupAttr(t)
            t.startsWith("#EXT-X-STREAM-INF:") &&
                !isAudioOnlyStreamInf(t) &&
                !isUnsupportedAudioLine(t) &&
                (audioGid.isBlank() || !droppedAudioGroups.contains(audioGid))
        }
        val selectedDefaultGroups = HashSet<String>()
        var nextBareIsVariant = false
        var skipNextVariantUri = false
        val orderedSegUrls = ArrayList<String>()

        val out = StringBuilder(manifestText.length + 1024)
        for (rawLine in lines) {
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) {
                out.append('\n')
                continue
            }

            if (trimmed.startsWith("#")) {
                if (trimmed.startsWith("#EXT-X-STREAM-INF:")) {
                    val isHevcOnly = hasAvcVariant &&
                        Regex("CODECS=\"[^\"]*(hev1|hvc1|av01)", RegexOption.IGNORE_CASE).containsMatchIn(trimmed) &&
                        !Regex("CODECS=\"[^\"]*(avc1|avc3)", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)
                    val audioGid = extractAudioGroupAttr(trimmed)
                    val pointsToDroppedGroup = hasMseAudioVariant && audioGid.isNotBlank() && droppedAudioGroups.contains(audioGid)
                    val isDolbyOnlyVariant = hasMseAudioVariant && (isUnsupportedAudioLine(trimmed) || pointsToDroppedGroup)
                    if ((stripAudioVariants && isAudioOnlyStreamInf(trimmed)) || isHevcOnly || isDolbyOnlyVariant) {
                        skipNextVariantUri = true
                        continue
                    }
                    skipNextVariantUri = false
                    nextBareIsVariant = true
                } else if (trimmed.startsWith("#EXTINF:")) {
                    nextBareIsVariant = false
                    skipNextVariantUri = false
                }

                var updated = rawLine

                if (trimmed.startsWith("#EXT-X-MEDIA:") && trimmed.uppercase(Locale.ROOT).contains("TYPE=AUDIO")) {
                    if (hasMseAudioMedia && isUnsupportedAudioLine(trimmed)) {
                        continue
                    }
                    val gid = extractGroupId(trimmed)
                    val isPt = isPtAudioLine(trimmed)
                    val hasPtInGroup = ptGroupSet.contains(gid)
                    val hasOrigInGroup = origGroupSet.contains(gid)
                    val matchesWanted = if (session.audioPref == "original") {
                        if (hasOrigInGroup) !isPt else true
                    } else {
                        if (hasPtInGroup) isPt else true
                    }
                    val isWinner = matchesWanted && selectedDefaultGroups.add(gid)
                    val defaultFlag = if (isWinner) "YES" else "NO"
                    updated = if (Regex("DEFAULT=(YES|NO)", RegexOption.IGNORE_CASE).containsMatchIn(updated)) {
                        updated.replace(Regex("DEFAULT=(YES|NO)", RegexOption.IGNORE_CASE), "DEFAULT=$defaultFlag")
                    } else {
                        "$updated,DEFAULT=$defaultFlag"
                    }
                    updated = if (Regex("AUTOSELECT=(YES|NO)", RegexOption.IGNORE_CASE).containsMatchIn(updated)) {
                        updated.replace(Regex("AUTOSELECT=(YES|NO)", RegexOption.IGNORE_CASE), "AUTOSELECT=YES")
                    } else {
                        "$updated,AUTOSELECT=YES"
                    }
                }

                updated = rewriteTagUriAttributes(updated, manifestUrl, session)
                out.append(updated).append('\n')
                continue
            }

            if (skipNextVariantUri) {
                skipNextVariantUri = false
                continue
            }

            val resolved = resolveUrl(manifestUrl, trimmed)
            val kind = if (nextBareIsVariant || trimmed.lowercase(Locale.ROOT).contains(".m3u8")) {
                "manifest"
            } else {
                orderedSegUrls.add(resolved)
                "segment"
            }
            nextBareIsVariant = false
            out.append(buildLocalHlsProxyUrl(session.sessionId, kind, resolved)).append('\n')
        }

        if (orderedSegUrls.size > 1) {
            for (i in 0 until orderedSegUrls.lastIndex) {
                val endIdx = minOf(i + 4, orderedSegUrls.size)
                session.nextSegmentsMap[orderedSegUrls[i]] = orderedSegUrls.subList(i + 1, endIdx).toList()
            }
        }
        return out.toString()
    }

    private fun rewriteTagUriAttributes(line: String, manifestUrl: String, session: SessionState): String {
        val kind = when {
            line.startsWith("#EXT-X-KEY:") || line.startsWith("#EXT-X-SESSION-KEY:") -> "key"
            line.startsWith("#EXT-X-MAP:") -> "segment"
            line.startsWith("#EXT-X-MEDIA:") && line.uppercase(Locale.ROOT).contains("TYPE=SUBTITLES") -> "manifest"
            else -> "manifest"
        }
        val matcher = URI_ATTR_PATTERN.matcher(line)
        val sb = StringBuffer()
        while (matcher.find()) {
            val rel = matcher.group(1) ?: ""
            val abs = resolveUrl(manifestUrl, rel)
            val proxied = buildLocalHlsProxyUrl(session.sessionId, kind, abs)
            matcher.appendReplacement(sb, Matcher.quoteReplacement("URI=\"$proxied\""))
        }
        matcher.appendTail(sb)
        return sb.toString()
    }

    private fun buildLocalHlsProxyUrl(sid: String, kind: String, targetUrl: String): String {
        val encoded = URLEncoder.encode(targetUrl, "UTF-8")
        return "/__native_stream/hls?sid=${Uri.encode(sid)}&kind=$kind&u=$encoded"
    }

    private data class PlaylistAnalysis(
        val totalDurationSec: Double,
        val bumperTrimmedText: String?,
        val bumperDurationSec: Double = 0.0
    )

    private fun analyzeMediaPlaylist(text: String): PlaylistAnalysis {
        val lines = text.split(Regex("\\r?\\n"))
        var totalDur = 0.0
        var firstBlockDur = 0.0
        var firstDiscontinuityLineIdx = -1
        var seenAnyExtInf = false

        for (i in lines.indices) {
            val l = lines[i].trim()
            if (l.startsWith("#EXTINF:")) {
                seenAnyExtInf = true
                val durStr = l.substringAfter("#EXTINF:").substringBefore(",").trim()
                val d = durStr.toDoubleOrNull() ?: 0.0
                totalDur += d
                if (firstDiscontinuityLineIdx == -1) {
                    firstBlockDur += d
                }
            } else if (l == "#EXT-X-DISCONTINUITY" && seenAnyExtInf && firstDiscontinuityLineIdx == -1) {
                firstDiscontinuityLineIdx = i
            }
        }

        // Only strip a leading stitched bumper block if it's cleanly delimited by EXT-X-DISCONTINUITY,
        // is between 2s and 28s long, and leaves > 60s of real content afterward.
        var trimmed: String? = null
        if (firstDiscontinuityLineIdx > 0 && firstBlockDur in 2.0..28.0 && (totalDur - firstBlockDur) >= 60.0) {
            val sb = StringBuilder()
            var skippedFirstSection = false
            for (i in lines.indices) {
                val l = lines[i].trim()
                if (!skippedFirstSection) {
                    if (i == 0 || (l.startsWith("#EXTM3U") || l.startsWith("#EXT-X-VERSION") ||
                                l.startsWith("#EXT-X-TARGETDURATION") || l.startsWith("#EXT-X-MEDIA-SEQUENCE") ||
                                l.startsWith("#EXT-X-PLAYLIST-TYPE") || l.startsWith("#EXT-X-INDEPENDENT-SEGMENTS") ||
                                l.startsWith("#EXT-X-ALLOW-CACHE"))
                    ) {
                        sb.append(lines[i]).append('\n')
                    } else if (i == firstDiscontinuityLineIdx) {
                        skippedFirstSection = true
                    }
                    continue
                }
                sb.append(lines[i]).append('\n')
            }
            val result = sb.toString()
            if (result.contains("#EXTINF:")) {
                trimmed = result
            }
        }

        return PlaylistAnalysis(
            totalDurationSec = totalDur,
            bumperTrimmedText = trimmed,
            bumperDurationSec = if (trimmed != null) firstBlockDur else 0.0
        )
    }

    private fun isPtAudioLine(line: String): Boolean {
        return Regex("LANGUAGE=\"(por|pt|pt-BR|pt_BR|pt-PT|pb)\"", RegexOption.IGNORE_CASE).containsMatchIn(line) ||
            Regex("NAME=\"[^\"]*(Portug|Dublado|Brasil|PT-BR)", RegexOption.IGNORE_CASE).containsMatchIn(line)
    }

    private fun hasAnyVideoVariant(manifestText: String): Boolean {
        val streamInfLines = manifestText.split(Regex("\\r?\\n"))
            .map { it.trim() }
            .filter { it.startsWith("#EXT-X-STREAM-INF:") }
        if (streamInfLines.isEmpty()) return false
        return streamInfLines.any { !isAudioOnlyStreamInf(it) }
    }

    private fun isAudioOnlyStreamInf(line: String): Boolean {
        val upper = line.uppercase(Locale.ROOT)
        if (upper.contains("VIDEO=\"NONE\"") || upper.contains("VIDEO=NONE")) return true
        if (upper.contains("RESOLUTION=")) return false
        val codecsMatch = Regex("CODECS=\"([^\"]+)\"", RegexOption.IGNORE_CASE).find(line) ?: return false
        val codecs = codecsMatch.groupValues[1].lowercase(Locale.ROOT)
        val hasVideoCodec = Regex("(avc1|avc3|hev1|hvc1|vp08|vp09|vp8|vp9|av01|mp4v|dvh1|dvhe)").containsMatchIn(codecs)
        val hasAudioCodec = Regex("(mp4a|ac-3|ec-3|opus|vorbis|flac|mp3)").containsMatchIn(codecs)
        return hasAudioCodec && !hasVideoCodec
    }

    private fun looksLikeAudioOnlyMediaPlaylist(playlistUrl: String, text: String): Boolean {
        val path = try {
            Uri.parse(playlistUrl).path?.lowercase(Locale.ROOT) ?: ""
        } catch (_: Exception) {
            ""
        }
        if (Regex("(^|[/._-])(audio|sound|mp4a|aac|track[-_]?a|stream[-_]?a|audio[-_]?track)([/._-]|$)").containsMatchIn(path)) {
            return true
        }
        val sampleLines = text.split(Regex("\\r?\\n"))
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .take(8)
            .toList()
        if (sampleLines.isEmpty()) return false
        return sampleLines.all { seg ->
            val clean = seg.substringBefore('?').substringBefore('#').lowercase(Locale.ROOT)
            clean.endsWith(".aac") ||
                clean.endsWith(".m4a") ||
                clean.endsWith(".mp3") ||
                clean.endsWith(".opus") ||
                clean.endsWith(".ac3") ||
                clean.endsWith(".ec3")
        }
    }

    private fun isLikelyStreamCandidate(rawUrl: String, hintKind: String?): Boolean {
        if (!isSafeExternalHttpUrl(rawUrl)) return false
        if (AdBlocker.isBlockedUrl(rawUrl, false)) return false

        val lower = rawUrl.lowercase(Locale.ROOT)
        val uri = try { Uri.parse(rawUrl) } catch (_: Exception) { return false }
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        val path = uri.path?.lowercase(Locale.ROOT) ?: ""

        if (host == "love-flix.vercel.app" ||
            host.contains("challenges.cloudflare.com") ||
            host.contains("cloudflareinsights.com") ||
            host.contains("themoviedb.org") ||
            host.contains("tmdb.org")
        ) {
            return false
        }

        // Ignore obvious static binary assets, images, fonts, and individual media segments.
        // When JS explicitly verified #EXTM3U (hintKind == "hls"), allow disguised CDN extensions (e.g. .png/.webp/.woff2).
        val hasDisguisedKeyword = lower.contains("m3u8") ||
            lower.contains(".m3u") ||
            lower.contains("/hls") ||
            lower.contains("/hlsv") ||
            lower.contains("type=hls") ||
            lower.contains("format=hls") ||
            lower.contains("playlist") ||
            lower.contains("manifest") ||
            lower.contains("master")
        if (hintKind == "hls") {
            if (SEGMENT_OR_MEDIA_CONFIRMED_IGNORED_EXTENSIONS.any { path.endsWith(it) } && !hasDisguisedKeyword) {
                return false
            }
        } else if (hintKind == "sniff") {
            if (SNIFF_EXCLUDED_EXTENSIONS.any { path.endsWith(it) } && !hasDisguisedKeyword) {
                return false
            }
        } else if (hasDisguisedKeyword) {
            if (HLS_CONFIRMED_IGNORED_EXTENSIONS.any { path.endsWith(it) } && !hasDisguisedKeyword) {
                return false
            }
        } else if (NON_STREAM_EXTENSIONS.any { path.endsWith(it) }) {
            return false
        }

        // Ignore obvious ad / bumper / selo / decoy / preview filenames
        if (BUMPER_URL_HINTS.any { lower.contains(it) }) {
            return false
        }

        if (hintKind == "hls" || hintKind == "mp4" || hintKind == "sniff") return true
        return path.contains(".m3u8") ||
            path.contains(".m3u") ||
            path.contains(".mp4") ||
            path.contains(".webm") ||
            path.contains(".mkv") ||
            path.contains(".txt") ||
            lower.contains("m3u8") ||
            lower.contains("/hls") ||
            lower.contains("/hlsv") ||
            lower.contains("/stream/") ||
            lower.contains("type=hls") ||
            lower.contains("format=hls") ||
            lower.contains("playlist") ||
            lower.contains("manifest") ||
            lower.contains("master") ||
            lower.contains("mime=application/vnd.apple.mpegurl")
    }

    private fun isSafeExternalHttpUrl(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val url = try { URL(rawUrl) } catch (_: Exception) { return false }
        val proto = url.protocol.lowercase(Locale.ROOT)
        if (proto != "http" && proto != "https") return false
        val host = url.host.lowercase(Locale.ROOT).trim()
        if (host.isEmpty() || host == "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
            return false
        }
        if (host == "127.0.0.1" || host == "0.0.0.0" || host == "::1" || host == "[::1]") {
            return false
        }
        if (host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.")) {
            return false
        }
        if (Regex("^172\\.(1[6-9]|2\\d|3[0-1])\\.").containsMatchIn(host)) {
            return false
        }
        val now = System.currentTimeMillis()
        safeHostCache[host]?.let { (safe, ts) ->
            if ((now - ts) < 90_000L) return safe
        }
        val resolvedSafe = try {
            val addr = InetAddress.getByName(host)
            if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress || addr.isSiteLocalAddress || addr.isMulticastAddress) {
                false
            } else if (addr is Inet6Address) {
                val b = addr.address
                (b[0].toInt() and 0xfe) != 0xfc
            } else if (addr is Inet4Address) {
                val b = addr.address
                val b0 = b[0].toInt() and 0xFF
                val b1 = b[1].toInt() and 0xFF
                !(b0 == 100 && b1 in 64..127)
            } else {
                true
            }
        } catch (_: Exception) {
            true
        }
        if (safeHostCache.size > 128) safeHostCache.clear()
        safeHostCache[host] = resolvedSafe to now
        return resolvedSafe
    }

    private fun sanitizeHeaders(raw: Map<String, String>, defaultUa: String = DEFAULT_USER_AGENT): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        var hasUa = false
        for ((k, v) in raw) {
            val lk = k.lowercase(Locale.ROOT)
            if (
                lk == "referer" ||
                lk == "origin" ||
                lk == "user-agent" ||
                lk == "accept-language" ||
                lk == "authorization" ||
                lk == "sec-ch-ua" ||
                lk == "sec-ch-ua-mobile" ||
                lk == "sec-ch-ua-platform"
            ) {
                if (!v.contains('\r') && !v.contains('\n') && v.length <= 1024) {
                    out[k] = v
                    if (lk == "user-agent") hasUa = true
                }
            }
        }
        if (!hasUa && defaultUa.isNotBlank()) {
            out["User-Agent"] = defaultUa
        }
        return out
    }

    private fun resolveCookieHeader(
        url: String,
        fallbackCookie: String?,
        embedReferer: String? = null
    ): String {
        val cmCookie = try {
            CookieManager.getInstance().getCookie(url)
        } catch (_: Exception) {
            null
        }
        if (!cmCookie.isNullOrBlank()) return cmCookie
        if (!fallbackCookie.isNullOrBlank()) return fallbackCookie
        if (!embedReferer.isNullOrBlank()) {
            val urlHost = try { Uri.parse(url).host?.lowercase(Locale.ROOT) } catch (_: Exception) { null }
            val refHost = try { Uri.parse(embedReferer).host?.lowercase(Locale.ROOT) } catch (_: Exception) { null }
            if (!urlHost.isNullOrBlank() && !refHost.isNullOrBlank() &&
                (urlHost == refHost || urlHost.endsWith(".$refHost") || refHost.endsWith(".$urlHost"))
            ) {
                val refCookie = try { CookieManager.getInstance().getCookie(embedReferer) } catch (_: Exception) { null }
                if (!refCookie.isNullOrBlank()) return refCookie
            }
        }
        return ""
    }

    private fun openUpstreamConnection(
        targetUrl: String,
        headers: Map<String, String>,
        cookieHeader: String,
        rangeHeader: String?,
        timeoutMs: Int,
        forceIdentityEncoding: Boolean = false
    ): HttpURLConnection {
        var currentUrl = targetUrl
        for (hop in 0..4) {
            if (!isSafeExternalHttpUrl(currentUrl)) {
                throw SecurityException("Blocked unsafe redirect target")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                requestMethod = "GET"
                setRequestProperty("Accept", "*/*")
                val ua = headers.entries.firstOrNull { it.key.equals("user-agent", true) }?.value
                    ?: DEFAULT_USER_AGENT
                setRequestProperty("User-Agent", ua)
                headers.entries.firstOrNull { it.key.equals("referer", true) }?.value?.let {
                    setRequestProperty("Referer", it)
                }
                headers.entries.firstOrNull { it.key.equals("origin", true) }?.value?.let {
                    setRequestProperty("Origin", it)
                }
                val acceptLang = headers.entries.firstOrNull { it.key.equals("accept-language", true) }?.value
                    ?: "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
                setRequestProperty("Accept-Language", acceptLang)
                headers.entries.firstOrNull { it.key.equals("authorization", true) }?.value?.let {
                    setRequestProperty("Authorization", it)
                }
                if (cookieHeader.isNotBlank()) {
                    setRequestProperty("Cookie", cookieHeader)
                }
                if (!rangeHeader.isNullOrBlank()) {
                    setRequestProperty("Range", rangeHeader)
                    setRequestProperty("Accept-Encoding", "identity")
                } else {
                    val lowTarget = currentUrl.lowercase(Locale.ROOT)
                    if (forceIdentityEncoding || lowTarget.contains(".ts") || lowTarget.contains(".m4s") || lowTarget.contains(".mp4") || lowTarget.contains(".webm")) {
                        setRequestProperty("Accept-Encoding", "identity")
                    }
                }
            }
            val code = conn.responseCode
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (!loc.isNullOrBlank() && hop < 4) {
                    currentUrl = resolveUrl(currentUrl, loc)
                    continue
                }
            }
            return conn
        }
        throw IllegalStateException("Too many redirects")
    }

    private fun openConnectionWithHeaderFallback(
        targetUrl: String,
        sessionHeaders: Map<String, String>,
        cookieHeader: String,
        rangeHeader: String?,
        timeoutMs: Int,
        embedReferer: String? = null,
        forceIdentityEncoding: Boolean = false
    ): HttpURLConnection {
        val host = try { Uri.parse(targetUrl).host?.lowercase(Locale.ROOT) ?: "" } catch (_: Exception) { "" }
        val session = activeSession
        val strategies = ArrayList<Map<String, String>>(5)
        val seenKeys = HashSet<String>()

        fun addStrat(map: Map<String, String>) {
            val ref = map.entries.firstOrNull { it.key.equals("referer", true) }?.value ?: ""
            val org = map.entries.firstOrNull { it.key.equals("origin", true) }?.value ?: ""
            if (seenKeys.add("$ref|$org")) {
                strategies.add(map)
            }
        }

        if (host.isNotBlank() && session != null) {
            session.workingHeadersByHost[host]?.let { addStrat(it) }
        }
        addStrat(sessionHeaders)
        if (!embedReferer.isNullOrBlank() && isSafeExternalHttpUrl(embedReferer)) {
            val embedHeaders = LinkedHashMap(sessionHeaders)
            embedHeaders["Referer"] = embedReferer
            originOfUrl(embedReferer)?.let { embedHeaders["Origin"] = it }
            addStrat(embedHeaders)
        }
        originOfUrl(targetUrl)?.let { origin ->
            val selfHeaders = LinkedHashMap(sessionHeaders)
            selfHeaders["Referer"] = "$origin/"
            selfHeaders["Origin"] = origin
            addStrat(selfHeaders)
        }
        val cleanNoRef = LinkedHashMap<String, String>()
        for ((k, v) in sessionHeaders) {
            if (!k.equals("referer", true) && !k.equals("origin", true)) {
                cleanNoRef[k] = v
            }
        }
        addStrat(cleanNoRef)

        for ((idx, stratHeaders) in strategies.withIndex()) {
            var attempt = 0
            while (attempt < 2) {
                try {
                    val conn = openUpstreamConnection(targetUrl, stratHeaders, cookieHeader, rangeHeader, timeoutMs, forceIdentityEncoding)
                    val code = conn.responseCode
                    if ((code == 400 || code == 401 || code == 403) && idx < strategies.lastIndex) {
                        conn.disconnect()
                        break
                    }
                    if (code in 200..299 || code == 206) {
                        if (host.isNotBlank() && session != null) {
                            session.workingHeadersByHost[host] = stratHeaders
                        }
                    }
                    return conn
                } catch (e: IOException) {
                    if (attempt == 0) {
                        attempt++
                        try { Thread.sleep(100L) } catch (_: InterruptedException) {}
                        continue
                    }
                    if (idx == strategies.lastIndex) throw e
                    break
                }
            }
        }
        return openUpstreamConnection(targetUrl, sessionHeaders, cookieHeader, rangeHeader, timeoutMs, forceIdentityEncoding)
    }

    private fun fetchTextWithSession(targetUrl: String, session: SessionState, timeoutMs: Int): String? {
        val conn = openConnectionWithHeaderFallback(
            targetUrl,
            session.headers,
            resolveCookieHeader(targetUrl, session.cookieHeader, session.embedReferer),
            rangeHeader = null,
            timeoutMs = timeoutMs,
            embedReferer = session.embedReferer
        )
        return try {
            if (conn.responseCode !in 200..299) null
            else readBoundedBytes(conn.inputStream, 3 * 1024 * 1024)?.toString(Charsets.UTF_8)
        } finally {
            conn.disconnect()
        }
    }

    private fun parseTotalLength(conn: HttpURLConnection): Long {
        val contentRange = conn.getHeaderField("Content-Range")
        if (!contentRange.isNullOrBlank() && contentRange.contains('/')) {
            val totalPart = contentRange.substringAfterLast('/').trim()
            val parsed = totalPart.toLongOrNull()
            if (parsed != null && parsed > 0) return parsed
        }
        return conn.contentLengthLong
    }

    private fun readManifestIfExtM3u(input: InputStream?, maxBytes: Int): String? {
        if (input == null) return null
        val buf = ByteArray(16384)
        val out = java.io.ByteArrayOutputStream()
        var total = 0
        var headerVerified = false
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) return null
            out.write(buf, 0, n)
            if (!headerVerified && total >= 32) {
                val head = stripUtf8Bom(out.toByteArray().toString(Charsets.UTF_8))
                if (head.length >= 7) {
                    if (!head.startsWith("#EXTM3U")) {
                        return null
                    }
                    headerVerified = true
                }
            }
        }
        val full = stripUtf8Bom(out.toByteArray().toString(Charsets.UTF_8))
        return if (full.startsWith("#EXTM3U")) full else null
    }

    private fun readBoundedBytes(input: InputStream?, maxBytes: Int): ByteArray? {
        if (input == null) return null
        val buf = ByteArray(16384)
        val out = java.io.ByteArrayOutputStream()
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) return null
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun resolveUrl(baseUrl: String, relative: String): String {
        return try {
            URL(URL(baseUrl), relative).toString()
        } catch (_: Exception) {
            relative
        }
    }

    private fun corsHeaders(): MutableMap<String, String> = linkedMapOf(
        "Access-Control-Allow-Origin" to "*",
        "Access-Control-Allow-Methods" to "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers" to "Range, Content-Type",
        "Access-Control-Expose-Headers" to "Content-Length, Content-Range"
    )

    private fun errorResponse(code: Int, reason: String): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            code,
            reason,
            corsHeaders(),
            ByteArrayInputStream(reason.toByteArray(Charsets.UTF_8))
        )
    }

    private class ConnectionClosingInputStream(
        inner: InputStream,
        private val conn: HttpURLConnection
    ) : FilterInputStream(inner) {
        override fun close() {
            try {
                super.close()
            } finally {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    companion object {
        private const val CACHE_TTL_MS = 360_000L
        private const val SEGMENT_CACHE_MAX_BYTES = 20 * 1024 * 1024
        private const val MAX_SINGLE_CACHED_SEGMENT_BYTES = 5 * 1024 * 1024

        private const val DEFAULT_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

        private val URI_ATTR_PATTERN = Pattern.compile("URI=\"([^\"]+)\"")

        private val SEGMENT_OR_MEDIA_CONFIRMED_IGNORED_EXTENSIONS = listOf(
            ".ts", ".m4s", ".aac", ".m4a", ".mp3", ".opus", ".vtt", ".srt"
        )

        private val HLS_CONFIRMED_IGNORED_EXTENSIONS = listOf(
            ".png", ".jpg", ".jpeg", ".gif", ".webp",
            ".svg", ".ico", ".woff", ".woff2", ".ttf", ".eot", ".ts", ".m4s",
            ".aac", ".m4a", ".mp3", ".opus", ".vtt", ".srt"
        )

        private val SNIFF_EXCLUDED_EXTENSIONS = listOf(
            ".js", ".mjs", ".css", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".eot",
            ".ts", ".m4s", ".aac", ".m4a", ".mp3", ".opus", ".vtt", ".srt", ".html", ".htm", ".xml"
        )

        private val NON_STREAM_EXTENSIONS = listOf(
            ".js", ".mjs", ".css", ".png", ".jpg", ".jpeg", ".gif", ".webp",
            ".svg", ".ico", ".woff", ".woff2", ".ttf", ".eot", ".ts", ".m4s",
            ".aac", ".m4a", ".mp3", ".opus", ".vtt", ".srt", ".html", ".htm", ".xml"
        )

        private val BUMPER_URL_HINTS = listOf(
            "oferecimento",
            "superflix-intro",
            "superflix-selo",
            "preroll",
            "pre-roll",
            "vast",
            "vpaid",
            "/ads/",
            "doubleclick",
            "lv_0_20261031",
            "dummy",
            "decoy",
            "placeholder",
            "sample",
            "teaser",
            "trailer",
            "blank",
            "clickplay",
            "fake-video"
        )
    }
}
