package com.loveflix.app

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.loveflix.app.databinding.ActivityMainBinding
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private enum class ExtractorUiMode {
        HIDDEN,
        CHALLENGE,
        FALLBACK_PLAYER
    }

    private lateinit var binding: ActivityMainBinding
    private var customFullscreenView: View? = null
    private var customFullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var lastBackPressedAt = 0L
    private var hasMainFrameError = false
    private var isIntroAnimationFinished = false
    private var isInitialPageFinished = false
    private var splashPausedPositionMs = 0
    private val splashSafetyHandler = Handler(Looper.getMainLooper())
    private val chatNoticeHideRunnable = Runnable {
        binding.sessaoFlixChatNoticeOverlay.visibility = View.GONE
    }

    // Dedicated Native Canal 2 & 3 Extractor / Fallback Player State
    private val nativeStreamProxy = NativeStreamProxy()
    private val streamProbeExecutor = Executors.newFixedThreadPool(8)

    @Volatile
    private var canal2Active = false
    @Volatile
    private var canal2PrewarmOnly = false
    @Volatile
    private var canal2IntroPlaying = false
    private var canal2NativeFullscreen = false
    @Volatile
    private var canal2AudioPref = "pt"
    @Volatile
    private var canal2Channel = 2
    @Volatile
    private var canal2ExtractorMode = true
    @Volatile
    private var canal2UiMode = ExtractorUiMode.HIDDEN
    @Volatile
    private var canal2StreamSessionId: String? = null
    private var canal2TargetUrl: String? = null
    @Volatile
    private var canal2LastEmbedUrl: String? = null
    @Volatile
    private var canal2LastCommittedStreamUrl: String? = null
    private var canal2LastBoundsJson = "{}"
    private var canal2DocStartScript: ScriptHandler? = null
    @Volatile
    private var canal2WrapperHtml: String? = null

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileUploadCallback ?: return@registerForActivityResult
            fileUploadCallback = null
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            callback.onReceiveValue(uris)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setupWindowInsets()
        configureSystemBars(fullscreen = false)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        startLaunchIntroVideo()
        setupWebView()
        setupCanal2WebView()
        setupBackNavigation()

        binding.webView.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
            if (canal2Active && ((right - left) != (oldRight - oldLeft) || (bottom - top) != (oldBottom - oldTop))) {
                applyCanal2Bounds(canal2LastBoundsJson)
            }
        }

        binding.retryButton.setOnClickListener {
            hasMainFrameError = false
            isIntroAnimationFinished = true
            isInitialPageFinished = false
            binding.offlineOverlay.visibility = View.GONE
            binding.splashOverlay.visibility = View.VISIBLE
            binding.splashOverlay.alpha = 1f
            binding.splashVideoView.visibility = View.GONE
            binding.splashSlowNetworkSpinner.visibility = View.VISIBLE
            binding.webView.reload()
        }

        val initialUrl = resolveStartUrl(intent)
        binding.webView.loadUrl(initialUrl)
    }

    private fun startLaunchIntroVideo() {
        isIntroAnimationFinished = false
        splashPausedPositionMs = 0
        binding.splashOverlay.visibility = View.VISIBLE
        binding.splashOverlay.alpha = 1f
        binding.splashVideoView.visibility = View.VISIBLE
        binding.splashSlowNetworkSpinner.visibility = View.GONE

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            binding.splashVideoView.setAudioFocusRequest(AudioManager.AUDIOFOCUS_NONE)
        }

        val videoUri = Uri.parse("android.resource://$packageName/${R.raw.loveflix_launch_intro}")
        binding.splashVideoView.setVideoURI(videoUri)

        binding.splashVideoView.setOnPreparedListener { mediaPlayer ->
            mediaPlayer.isLooping = false
            binding.splashVideoView.start()
        }

        binding.splashVideoView.setOnCompletionListener {
            onLaunchIntroCompleted()
        }

        binding.splashVideoView.setOnErrorListener { _, _, _ ->
            onLaunchIntroCompleted()
            true
        }

        splashSafetyHandler.removeCallbacksAndMessages(null)
        splashSafetyHandler.postDelayed({
            if (!isIntroAnimationFinished) {
                onLaunchIntroCompleted()
            }
        }, 8500L)
    }

    private fun onLaunchIntroCompleted() {
        if (isIntroAnimationFinished) return
        isIntroAnimationFinished = true
        splashSafetyHandler.removeCallbacksAndMessages(null)

        if (hasMainFrameError) {
            binding.splashOverlay.visibility = View.GONE
            binding.offlineOverlay.visibility = View.VISIBLE
            return
        }

        if (!isInitialPageFinished) {
            binding.splashSlowNetworkSpinner.visibility = View.VISIBLE
        }
        maybeDismissSplash()
    }

    private fun maybeDismissSplash() {
        if (!isIntroAnimationFinished || !isInitialPageFinished || hasMainFrameError) return
        if (binding.splashOverlay.visibility != View.VISIBLE) return

        binding.splashSlowNetworkSpinner.visibility = View.GONE
        binding.splashOverlay.animate()
            .alpha(0f)
            .setDuration(240)
            .withEndAction {
                binding.splashOverlay.visibility = View.GONE
                binding.splashOverlay.alpha = 1f
                try {
                    binding.splashVideoView.stopPlayback()
                } catch (_: Exception) {
                }
            }
            .start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepUrl = resolveStartUrl(intent)
        if (deepUrl != BuildConfig.APP_URL) {
            binding.webView.loadUrl(deepUrl)
        }
    }

    private fun resolveStartUrl(intent: Intent?): String {
        val data = intent?.data
        if (data != null && data.scheme == "https" && data.host == "love-flix.vercel.app") {
            return data.toString()
        }
        return BuildConfig.APP_URL
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val webView = binding.webView
        val settings = webView.settings

        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(true)

        // Identify cleanly as standard mobile Chrome so external stream embeds do not restrict WebView
        val baseUa = WebSettings.getDefaultUserAgent(this)
        settings.userAgentString = baseUa
            .replace("; wv)", ")")
            .replace("Version/4.0 ", "")

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(LoveFlixNativeBridge(), "LoveFlixNative")

        webView.webViewClient = object : WebViewClient() {

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                nativeStreamProxy.handleProxyRequest(request)?.let { return it }
                val url = request?.url?.toString() ?: return null
                if (AdBlocker.isBlockedUrl(url, request.isForMainFrame)) {
                    return AdBlocker.emptyResponse()
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val raw = uri.toString()

                // Block ad redirects, store hijacks, and unknown external intents
                if (AdBlocker.isBlockedUrl(raw, request.isForMainFrame)) {
                    return true
                }

                val scheme = uri.scheme?.lowercase() ?: return true
                if (scheme != "http" && scheme != "https") {
                    return true
                }

                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                view?.evaluateJavascript(AdBlocker.ANTI_POPUP_JS, null)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(AdBlocker.ANTI_POPUP_JS, null)
                if (!hasMainFrameError) {
                    isInitialPageFinished = true
                    binding.offlineOverlay.visibility = View.GONE
                    maybeDismissSplash()
                }
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    hasMainFrameError = true
                    if (isIntroAnimationFinished) {
                        binding.splashOverlay.visibility = View.GONE
                        binding.offlineOverlay.visibility = View.VISIBLE
                    }
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                // Strictly block pop-up windows and ad tabs from embedded video players
                return false
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) {
                    callback?.onCustomViewHidden()
                    return
                }
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }

                customFullscreenView = view
                customFullscreenCallback = callback
                binding.fullscreenContainer.addView(view)
                binding.fullscreenContainer.visibility = View.VISIBLE
                binding.webView.visibility = View.INVISIBLE

                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                configureSystemBars(fullscreen = true)
                binding.webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('loveflix:native-fullscreen-changed', { detail: { fullscreen: true } }));",
                    null
                )
            }

            override fun onHideCustomView() {
                exitCustomFullscreen()
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "image/*"
                        }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    fileUploadCallback = null
                    false
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupCanal2WebView() {
        val c2 = binding.canal2WebView
        val settings = c2.settings

        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(true)

        val baseUa = WebSettings.getDefaultUserAgent(this)
        settings.userAgentString = baseUa
            .replace("; wv)", ")")
            .replace("Version/4.0 ", "")

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(c2, true)

        c2.addJavascriptInterface(Canal2JsBridge(), "LoveFlixCanal2Bridge")

        binding.canal2CloseBtn.setOnClickListener {
            dispatchEventToMainWebView("loveflix:canal2-close")
        }
        binding.canal2FullscreenBtn.setOnClickListener {
            dispatchEventToMainWebView("loveflix:canal2-toggle-fullscreen")
        }

        c2.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url?.toString() ?: return null
                if (url.startsWith(Canal2Automation.WRAPPER_PATH_PREFIX)) {
                    val html = canal2WrapperHtml
                        ?: "<!doctype html><html><body style='background:#000'></body></html>"
                    return WebResourceResponse(
                        "text/html",
                        "utf-8",
                        200,
                        "OK",
                        mapOf("Cache-Control" to "no-store"),
                        ByteArrayInputStream(html.toByteArray(Charsets.UTF_8))
                    )
                }
                if (AdBlocker.isBlockedUrl(url, request.isForMainFrame)) {
                    return AdBlocker.emptyResponse()
                }
                val sid = canal2StreamSessionId
                if (canal2Active && canal2ExtractorMode && !sid.isNullOrBlank() && !nativeStreamProxy.hasCapturedStream(sid)) {
                    val lower = url.lowercase(Locale.ROOT)
                    val pathLower = request.url?.path?.lowercase(Locale.ROOT) ?: ""
                    val hostLower = request.url?.host?.lowercase(Locale.ROOT) ?: ""
                    val rawHeaders = request.requestHeaders ?: emptyMap()
                    val secFetchDest = rawHeaders.entries
                        .firstOrNull { it.key.equals("sec-fetch-dest", true) }
                        ?.value
                        ?.lowercase(Locale.ROOT)
                        ?: ""
                    val acceptHeader = rawHeaders.entries
                        .firstOrNull { it.key.equals("accept", true) }
                        ?.value
                        ?.lowercase(Locale.ROOT)
                        ?: ""
                    if (
                        !request.isForMainFrame &&
                        hostLower.isNotBlank() &&
                        !hostLower.contains("cloudflare") &&
                        !hostLower.contains("turnstile") &&
                        !hostLower.contains("hcaptcha") &&
                        !hostLower.contains("recaptcha") &&
                        !hostLower.contains("love-flix.vercel.app") &&
                        (
                            secFetchDest == "iframe" ||
                                pathLower.endsWith(".html") ||
                                pathLower.endsWith(".htm") ||
                                pathLower.contains("/embed") ||
                                pathLower.contains("/player") ||
                                pathLower.contains("/watch/") ||
                                pathLower.contains("/iframe/") ||
                                pathLower.contains("/e/") ||
                                pathLower.contains("/v/") ||
                                pathLower.contains("/f/") ||
                                pathLower.contains("/d/")
                        )
                    ) {
                        canal2LastEmbedUrl = url
                    }
                    val embedFallbackRef = canal2LastEmbedUrl ?: canal2TargetUrl
                    val headers = if (rawHeaders.keys.none { it.equals("referer", true) } && !embedFallbackRef.isNullOrBlank()) {
                        rawHeaders.toMutableMap().apply { put("Referer", embedFallbackRef) }
                    } else {
                        rawHeaders
                    }
                    val acceptHint = if (acceptHeader.contains("mpegurl")) "hls" else null
                    if (lower.contains(".vtt") || lower.contains(".srt")) {
                        val cookie = try { CookieManager.getInstance().getCookie(url) } catch (_: Exception) { null }
                        streamProbeExecutor.execute {
                            nativeStreamProxy.registerSubtitle(sid, url, null, null, headers, cookie)
                        }
                    } else if (
                        (isPotentialNativeStreamUrl(lower, pathLower) || acceptHeader.contains("mpegurl") || acceptHeader.contains("video/")) &&
                        (!isIgnoredStaticAssetPath(pathLower) || hasDisguisedStreamKeyword(lower) || acceptHeader.contains("mpegurl"))
                    ) {
                        probeCandidateAsync(sid, url, headers, acceptHint, embedFallbackRef)
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                val raw = uri.toString()
                if (request.isForMainFrame && !raw.startsWith(Canal2Automation.WRAPPER_PATH_PREFIX) && raw != "about:blank") {
                    return true
                }
                if (AdBlocker.isBlockedUrl(raw, request.isForMainFrame)) {
                    return true
                }
                val scheme = uri.scheme?.lowercase() ?: return true
                if (scheme != "http" && scheme != "https") {
                    return true
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (canal2Active && view != null) {
                    val fallbackJs = Canal2Automation.buildDocumentStartScript(canal2AudioPref, canal2IntroPlaying)
                    view.evaluateJavascript(fallbackJs, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (canal2Active && view != null) {
                    val fallbackJs = Canal2Automation.buildDocumentStartScript(canal2AudioPref, canal2IntroPlaying)
                    view.evaluateJavascript(fallbackJs, null)
                    view.evaluateJavascript(
                        "window.__lfSetAudioPref && window.__lfSetAudioPref(${JSONObject.quote(canal2AudioPref)});" +
                            "window.__lfSetIntroState && window.__lfSetIntroState(${if (canal2IntroPlaying) "true" else "false"});",
                        null
                    )
                }
                CookieManager.getInstance().flush()
            }
        }

        c2.webChromeClient = object : WebChromeClient() {
            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                return false
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) {
                    callback?.onCustomViewHidden()
                    return
                }
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }

                customFullscreenView = view
                customFullscreenCallback = callback
                binding.fullscreenContainer.addView(view)
                binding.fullscreenContainer.visibility = View.VISIBLE
                binding.webView.visibility = View.INVISIBLE
                binding.canal2Container.visibility = View.GONE

                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                configureSystemBars(fullscreen = true)
            }

            override fun onHideCustomView() {
                exitCustomFullscreen()
            }
        }
    }

    private fun refreshCanal2DocumentStartScript(targetUrl: String?) {
        canal2DocStartScript?.remove()
        canal2DocStartScript = null
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            val script = Canal2Automation.buildDocumentStartScript(
                canal2AudioPref,
                canal2IntroPlaying
            )
            val explicitOrigins = mutableSetOf(
                "https://love-flix.vercel.app",
                "https://superflixapi.boats",
                "https://*.superflixapi.boats",
                "https://superflixapi.fun",
                "https://*.superflixapi.fun",
                "https://*.superflixapi.asia",
                "https://*.superflixapi.app",
                "https://streambetter.me",
                "https://*.streambetter.me",
                "https://streambetter.lol",
                "https://*.streambetter.lol",
                "https://*.streambetter.xyz"
            )
            if (!targetUrl.isNullOrBlank()) {
                try {
                    val uri = Uri.parse(targetUrl)
                    val scheme = uri.scheme?.lowercase(Locale.ROOT)
                    val host = uri.host?.lowercase(Locale.ROOT)
                    if (!scheme.isNullOrBlank() && !host.isNullOrBlank()) {
                        explicitOrigins.add("$scheme://$host")
                        explicitOrigins.add("$scheme://*.$host")
                    }
                } catch (_: Exception) {
                }
            }
            canal2DocStartScript = try {
                WebViewCompat.addDocumentStartJavaScript(
                    binding.canal2WebView,
                    script,
                    setOf("*")
                )
            } catch (_: IllegalArgumentException) {
                try {
                    WebViewCompat.addDocumentStartJavaScript(
                        binding.canal2WebView,
                        script,
                        explicitOrigins
                    )
                } catch (_: Exception) {
                    null
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun applyCanal2Bounds(boundsJson: String) {
        canal2LastBoundsJson = boundsJson
        if (!canal2Active) {
            binding.canal2Container.visibility = View.GONE
            binding.canal2Container.passThroughTouches = false
            return
        }

        val parsed = try {
            JSONObject(boundsJson)
        } catch (_: Exception) {
            JSONObject()
        }

        val visible = parsed.optBoolean("visible", true)
        if (!visible) {
            binding.canal2Container.visibility = View.GONE
            binding.canal2Container.passThroughTouches = false
            return
        }

        val containerW = if (binding.webView.width > 0) {
            binding.webView.width
        } else {
            resources.displayMetrics.widthPixels
        }
        val containerH = if (binding.webView.height > 0) {
            binding.webView.height
        } else {
            resources.displayMetrics.heightPixels
        }

        val leftRatio = parsed.optDouble("left", 0.0).coerceIn(0.0, 1.0)
        val topRatio = parsed.optDouble("top", 0.0).coerceIn(0.0, 1.0)
        val widthRatio = parsed.optDouble("width", 1.0).coerceIn(0.0, 1.0)
        val heightRatio = parsed.optDouble("height", 1.0).coerceIn(0.0, 1.0)
        val showFloatingControls = parsed.optBoolean("showFloatingControls", false)

        val leftPx = (leftRatio * containerW).roundToInt()
        val topPx = (topRatio * containerH).roundToInt()
        val wPx = (widthRatio * containerW).roundToInt().coerceAtLeast(1)
        val hPx = (heightRatio * containerH).roundToInt().coerceAtLeast(1)

        val lp = (binding.canal2Container.layoutParams as? FrameLayout.LayoutParams)
            ?: FrameLayout.LayoutParams(wPx, hPx)
        lp.width = wPx
        lp.height = hPx
        lp.leftMargin = leftPx
        lp.topMargin = topPx
        binding.canal2Container.layoutParams = lp

        if (customFullscreenView != null) {
            binding.canal2Container.visibility = View.GONE
            return
        }

        val showInteractiveOverlay = !canal2PrewarmOnly &&
            !canal2IntroPlaying &&
            (canal2UiMode == ExtractorUiMode.CHALLENGE || canal2UiMode == ExtractorUiMode.FALLBACK_PLAYER)

        binding.canal2Container.visibility = View.VISIBLE
        binding.canal2Container.alpha = 1f
        if (showInteractiveOverlay) {
            binding.canal2Container.passThroughTouches = false
            binding.canal2FloatingControls.visibility = if (showFloatingControls) View.VISIBLE else View.GONE
            binding.canal2Container.bringToFront()
        } else {
            // canal2Container stays behind binding.webView at alpha = 1.0f while extracting
            // or while Love Flix's opening intro plays, keeping 100% hidden until needed.
            binding.canal2Container.passThroughTouches = true
            binding.canal2FloatingControls.visibility = View.GONE
            binding.webView.bringToFront()
        }
        if (binding.fullscreenContainer.visibility == View.VISIBLE) {
            binding.fullscreenContainer.bringToFront()
        }
        if (binding.splashOverlay.visibility == View.VISIBLE) {
            binding.splashOverlay.bringToFront()
        }
        if (binding.offlineOverlay.visibility == View.VISIBLE) {
            binding.offlineOverlay.bringToFront()
        }
    }

    private fun loadUrlInEmbedWrapper(
        url: String,
        channel: Int,
        audioPref: String,
        introPlaying: Boolean
    ) {
        canal2WrapperHtml = Canal2Automation.buildEmbedWrapperHtml(url, audioPref, introPlaying)
        val wrapperUrl = "${Canal2Automation.WRAPPER_PATH_PREFIX}?ch=$channel&t=${System.currentTimeMillis()}"
        binding.canal2WebView.loadUrl(wrapperUrl)
    }

    private fun stopExtractorWebViewOnly() {
        canal2Active = false
        canal2PrewarmOnly = false
        canal2ExtractorMode = false
        canal2UiMode = ExtractorUiMode.HIDDEN
        canal2TargetUrl = null
        canal2LastEmbedUrl = null
        canal2DocStartScript?.remove()
        canal2DocStartScript = null
        canal2WrapperHtml = null
        binding.canal2Container.passThroughTouches = true
        binding.canal2Container.visibility = View.GONE
        binding.canal2FloatingControls.visibility = View.GONE
        try {
            binding.canal2WebView.evaluateJavascript(
                "(function(){document.querySelectorAll('video,audio').forEach(function(m){try{m.muted=true;m.pause();m.removeAttribute('src');m.load();}catch(e){}});})();",
                null
            )
            binding.canal2WebView.stopLoading()
            binding.canal2WebView.loadUrl("about:blank")
        } catch (_: Exception) {
        }
    }

    private fun closeCanal2Native() {
        nativeStreamProxy.clearSession()
        canal2StreamSessionId = null
        canal2LastCommittedStreamUrl = null
        canal2IntroPlaying = false
        canal2PrewarmOnly = false
        stopExtractorWebViewOnly()
        binding.canal2Container.passThroughTouches = false
        splashSafetyHandler.removeCallbacks(chatNoticeHideRunnable)
        binding.sessaoFlixChatNoticeOverlay.visibility = View.GONE
    }

    private fun isIgnoredStaticAssetPath(pathLower: String): Boolean {
        return pathLower.endsWith(".js") ||
            pathLower.endsWith(".mjs") ||
            pathLower.endsWith(".css") ||
            pathLower.endsWith(".png") ||
            pathLower.endsWith(".jpg") ||
            pathLower.endsWith(".jpeg") ||
            pathLower.endsWith(".gif") ||
            pathLower.endsWith(".webp") ||
            pathLower.endsWith(".svg") ||
            pathLower.endsWith(".ico") ||
            pathLower.endsWith(".woff") ||
            pathLower.endsWith(".woff2") ||
            pathLower.endsWith(".ttf") ||
            pathLower.endsWith(".eot") ||
            pathLower.endsWith(".ts") ||
            pathLower.endsWith(".m4s") ||
            pathLower.endsWith(".aac") ||
            pathLower.endsWith(".m4a") ||
            pathLower.endsWith(".mp3") ||
            pathLower.endsWith(".html") ||
            pathLower.endsWith(".htm") ||
            pathLower.endsWith("robots.txt") ||
            pathLower.endsWith("ads.txt")
    }

    private fun hasDisguisedStreamKeyword(lower: String): Boolean {
        return lower.contains("m3u8") ||
            lower.contains(".m3u") ||
            lower.contains("/hls") ||
            lower.contains("/hlsv") ||
            lower.contains("type=hls") ||
            lower.contains("format=hls") ||
            lower.contains("playlist") ||
            lower.contains("manifest") ||
            lower.contains("master")
    }

    private fun isPotentialNativeStreamUrl(lower: String, pathLower: String): Boolean {
        return lower.contains(".m3u8") ||
            lower.contains(".m3u") ||
            lower.contains(".mp4") ||
            lower.contains(".webm") ||
            lower.contains(".mkv") ||
            lower.contains("mime=application/vnd.apple.mpegurl") ||
            pathLower.endsWith(".txt") ||
            lower.contains("/hls") ||
            lower.contains("/hlsv") ||
            lower.contains("/stream/") ||
            lower.contains("type=hls") ||
            lower.contains("format=hls") ||
            lower.contains("playlist") ||
            lower.contains("manifest") ||
            pathLower.contains("master")
    }

    private fun dispatchNativeStreamReady(result: NativeStreamProxy.CaptureResult) {
        val payload = JSONObject().apply {
            put("channel", result.channel)
            put("sessionId", result.sessionId)
            put("streamUrl", result.streamUrl)
            put("streamKind", result.streamKind)
            put("subtitles", JSONArray(result.subtitlesJson))
            put("bumperStripped", result.bumperStripped)
        }.toString()
        binding.webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('loveflix:native-stream-ready', { detail: $payload }));",
            null
        )
    }

    private fun probeCandidateAsync(
        sid: String,
        url: String,
        headers: Map<String, String>,
        hintKind: String?,
        embedReferer: String? = null,
        prefetchedManifestText: String? = null
    ) {
        val cookie = try {
            CookieManager.getInstance().getCookie(url)
        } catch (_: Exception) {
            null
        }
        streamProbeExecutor.execute {
            val result = nativeStreamProxy.probeAndRegisterCandidate(
                sid,
                url,
                headers,
                cookie,
                hintKind,
                embedReferer,
                prefetchedManifestText
            )
                ?: return@execute
            val committedUrl = nativeStreamProxy.getSessionCapturedUrl(result.sessionId)
            runOnUiThread {
                if (!canal2Active || canal2StreamSessionId != result.sessionId) {
                    return@runOnUiThread
                }
                val wasPrewarmOnly = canal2PrewarmOnly
                stopExtractorWebViewOnly()
                if (!wasPrewarmOnly) {
                    canal2LastCommittedStreamUrl = committedUrl
                    dispatchNativeStreamReady(result)
                }
            }
        }
    }

    private fun dispatchEventToMainWebView(eventName: String) {
        runOnUiThread {
            val safeEvent = JSONObject.quote(eventName)
            binding.webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent($safeEvent));",
                null
            )
        }
    }

    private inner class LoveFlixNativeBridge {
        @JavascriptInterface
        fun isNativeApp(): Boolean = true

        @JavascriptInterface
        fun openCanal2(
            url: String,
            audioPref: String,
            introPlaying: Boolean,
            boundsJson: String
        ) {
            openNativeChannel(2, url, audioPref, introPlaying, boundsJson)
        }

        @JavascriptInterface
        fun prewarmNativeChannel(
            channel: Int,
            url: String,
            audioPref: String
        ) {
            if (!Canal2Automation.isAllowedCanal2Url(url)) return
            val safeChannel = if (channel == 3) 3 else 2
            val safeAudio = if (audioPref == "original") "original" else "pt"
            runOnUiThread {
                // Never interrupt an active full player extraction
                if (canal2Active && !canal2PrewarmOnly) return@runOnUiThread
                if (canal2Active && canal2PrewarmOnly && canal2Channel == safeChannel && canal2TargetUrl == url && canal2AudioPref == safeAudio) {
                    return@runOnUiThread
                }
                val ua = binding.canal2WebView.settings.userAgentString
                val sid = nativeStreamProxy.startSession(safeChannel, safeAudio, ua, url)
                val cached = nativeStreamProxy.tryRestoreCachedCapture(sid, safeChannel, url, safeAudio)
                if (cached != null) {
                    // Already warm in LRU cache
                    nativeStreamProxy.clearSession()
                    canal2StreamSessionId = null
                    stopExtractorWebViewOnly()
                    return@runOnUiThread
                }
                canal2StreamSessionId = sid
                canal2Channel = safeChannel
                canal2Active = true
                canal2PrewarmOnly = true
                canal2ExtractorMode = true
                canal2UiMode = ExtractorUiMode.HIDDEN
                canal2TargetUrl = url
                canal2LastEmbedUrl = null
                canal2AudioPref = safeAudio
                canal2IntroPlaying = true
                refreshCanal2DocumentStartScript(url)
                applyCanal2Bounds("""{"left":0,"top":0,"width":1,"height":1,"visible":true}""")
                loadUrlInEmbedWrapper(url, safeChannel, safeAudio, true)
            }
        }

        @JavascriptInterface
        fun cancelPrewarm() {
            runOnUiThread {
                if (canal2PrewarmOnly) {
                    closeCanal2Native()
                }
            }
        }

        @JavascriptInterface
        fun invalidateNativeChannelCache(channel: Int, url: String) {
            val safeChannel = if (channel == 3) 3 else 2
            nativeStreamProxy.invalidateCache(safeChannel, url)
        }

        @JavascriptInterface
        fun reportNativePlaybackFailed(channel: Int, url: String) {
            val safeChannel = if (channel == 3) 3 else 2
            val failedUrl = canal2LastCommittedStreamUrl
            canal2LastCommittedStreamUrl = null
            nativeStreamProxy.reportPlaybackFailure(safeChannel, url, failedUrl)
        }

        @JavascriptInterface
        fun clearNativePlaybackFailures(channel: Int, url: String) {
            val safeChannel = if (channel == 3) 3 else 2
            nativeStreamProxy.clearRejectionState(safeChannel, url)
        }

        @JavascriptInterface
        fun openNativeChannel(
            channel: Int,
            url: String,
            audioPref: String,
            introPlaying: Boolean,
            boundsJson: String
        ) {
            if (!Canal2Automation.isAllowedCanal2Url(url)) return
            val safeChannel = if (channel == 3) 3 else 2
            val safeAudio = if (audioPref == "original") "original" else "pt"
            runOnUiThread {
                // Promote matching in-flight background pre-warm seamlessly without reloading Turnstile/player
                if (
                    canal2Active &&
                    canal2PrewarmOnly &&
                    canal2Channel == safeChannel &&
                    canal2TargetUrl == url &&
                    canal2AudioPref == safeAudio &&
                    !canal2StreamSessionId.isNullOrBlank()
                ) {
                    canal2PrewarmOnly = false
                    canal2IntroPlaying = introPlaying
                    applyCanal2Bounds(boundsJson)
                    val jsFlag = if (introPlaying) "true" else "false"
                    val jsAudio = JSONObject.quote(safeAudio)
                    binding.canal2WebView.evaluateJavascript(
                        "(function(){ window.__lfSetAudioPref && window.__lfSetAudioPref($jsAudio); window.__lfSetIntroState && window.__lfSetIntroState($jsFlag); })();",
                        null
                    )
                    if (canal2UiMode == ExtractorUiMode.CHALLENGE) {
                        dispatchEventToMainWebView("loveflix:canal2-challenge-visible")
                    }
                    return@runOnUiThread
                }

                val ua = binding.canal2WebView.settings.userAgentString
                val sid = nativeStreamProxy.startSession(safeChannel, safeAudio, ua, url)
                canal2StreamSessionId = sid
                canal2Channel = safeChannel
                canal2PrewarmOnly = false
                canal2AudioPref = safeAudio
                canal2IntroPlaying = introPlaying

                // Check 6-minute warm capture cache for instant playback
                val cached = nativeStreamProxy.tryRestoreCachedCapture(sid, safeChannel, url, safeAudio)
                if (cached != null) {
                    val committedUrl = nativeStreamProxy.getSessionCapturedUrl(sid)
                    stopExtractorWebViewOnly()
                    canal2StreamSessionId = sid
                    canal2LastCommittedStreamUrl = committedUrl
                    binding.webView.postDelayed({
                        if (canal2StreamSessionId == sid) {
                            dispatchNativeStreamReady(cached)
                        }
                    }, 40L)
                    return@runOnUiThread
                }

                canal2Active = true
                canal2ExtractorMode = true
                canal2UiMode = ExtractorUiMode.HIDDEN
                canal2TargetUrl = url
                canal2LastEmbedUrl = null
                canal2LastCommittedStreamUrl = null
                refreshCanal2DocumentStartScript(url)
                applyCanal2Bounds(boundsJson)
                loadUrlInEmbedWrapper(url, safeChannel, safeAudio, introPlaying)
            }
        }

        @JavascriptInterface
        fun openNativeFallbackPlayer(
            channel: Int,
            url: String,
            audioPref: String,
            introPlaying: Boolean,
            boundsJson: String
        ) {
            if (!Canal2Automation.isAllowedCanal2Url(url)) return
            val safeChannel = if (channel == 3) 3 else 2
            val safeAudio = if (audioPref == "original") "original" else "pt"
            runOnUiThread {
                nativeStreamProxy.clearSession()
                canal2StreamSessionId = null
                canal2Channel = safeChannel
                canal2Active = true
                canal2PrewarmOnly = false
                canal2ExtractorMode = false
                canal2UiMode = ExtractorUiMode.HIDDEN
                canal2TargetUrl = url
                canal2LastEmbedUrl = null
                canal2LastCommittedStreamUrl = null
                canal2AudioPref = safeAudio
                canal2IntroPlaying = introPlaying
                refreshCanal2DocumentStartScript(url)
                applyCanal2Bounds(boundsJson)
                loadUrlInEmbedWrapper(url, safeChannel, safeAudio, introPlaying)
            }
        }

        @JavascriptInterface
        fun updateCanal2Bounds(boundsJson: String) {
            runOnUiThread {
                applyCanal2Bounds(boundsJson)
            }
        }

        @JavascriptInterface
        fun setCanal2IntroActive(introPlaying: Boolean) {
            runOnUiThread {
                canal2IntroPlaying = introPlaying
                if (canal2Active) {
                    applyCanal2Bounds(canal2LastBoundsJson)
                    val jsFlag = if (introPlaying) "true" else "false"
                    binding.canal2WebView.evaluateJavascript(
                        "window.__lfSetIntroState && window.__lfSetIntroState($jsFlag);",
                        null
                    )
                }
            }
        }

        @JavascriptInterface
        fun setNativeFullscreen(fullscreen: Boolean) {
            runOnUiThread {
                canal2NativeFullscreen = fullscreen
                requestedOrientation = if (fullscreen) {
                    ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                } else {
                    ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                }
                configureSystemBars(fullscreen = fullscreen)
                binding.canal2FullscreenBtn.text = if (fullscreen) "Sair tela cheia" else "Tela cheia"
                val jsFlag = if (fullscreen) "true" else "false"
                binding.webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('loveflix:native-fullscreen-changed', { detail: { fullscreen: $jsFlag } }));",
                    null
                )
            }
        }

        @JavascriptInterface
        fun closeCanal2() {
            runOnUiThread {
                closeCanal2Native()
            }
        }

        @JavascriptInterface
        fun showSessaoFlixChatNotice() {
            runOnUiThread {
                val isLandscape =
                    resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
                val nativeOverlayActive = customFullscreenView != null ||
                    (canal2Active &&
                        binding.canal2Container.visibility == View.VISIBLE &&
                        !binding.canal2Container.passThroughTouches)
                if (!isLandscape || !nativeOverlayActive) return@runOnUiThread

                splashSafetyHandler.removeCallbacks(chatNoticeHideRunnable)
                binding.sessaoFlixChatNoticeOverlay.visibility = View.VISIBLE
                binding.sessaoFlixChatNoticeOverlay.bringToFront()
                splashSafetyHandler.postDelayed(chatNoticeHideRunnable, 4500L)
            }
        }

        @JavascriptInterface
        fun hideSessaoFlixChatNotice() {
            runOnUiThread {
                splashSafetyHandler.removeCallbacks(chatNoticeHideRunnable)
                binding.sessaoFlixChatNoticeOverlay.visibility = View.GONE
            }
        }
    }

    private inner class Canal2JsBridge {
        @JavascriptInterface
        fun getChannel(): Int = canal2Channel

        @JavascriptInterface
        fun getAudioPref(): String = canal2AudioPref

        @JavascriptInterface
        fun isIntroPlaying(): Boolean = canal2IntroPlaying

        @JavascriptInterface
        fun isExtractorMode(): Boolean = canal2ExtractorMode

        @JavascriptInterface
        fun isPrewarmOnly(): Boolean = canal2PrewarmOnly

        @JavascriptInterface
        fun hasCapturedStream(): Boolean = nativeStreamProxy.hasCapturedStream(canal2StreamSessionId)

        @JavascriptInterface
        fun isChallengeVisible(): Boolean = canal2UiMode == ExtractorUiMode.CHALLENGE

        @JavascriptInterface
        fun getInitialServerSkipCount(): Int = nativeStreamProxy.getRejectedServerCount(canal2Channel, canal2TargetUrl)

        @JavascriptInterface
        fun onControlFrameAttached(@Suppress("UNUSED_PARAMETER") url: String) {
            // Document-start script confirmed active inside SuperFlix / StreamBetter frame
        }

        private fun buildJsProbeHeaders(pageUrl: String, referrerUrl: String): Pair<LinkedHashMap<String, String>, String?> {
            val headers = LinkedHashMap<String, String>()
            val effectiveRef = when {
                pageUrl.startsWith("http") -> pageUrl
                referrerUrl.startsWith("http") -> referrerUrl
                !canal2TargetUrl.isNullOrBlank() -> canal2TargetUrl!!
                else -> ""
            }
            if (effectiveRef.isNotBlank()) {
                headers["Referer"] = effectiveRef
                try {
                    val u = Uri.parse(effectiveRef)
                    if (!u.scheme.isNullOrBlank() && !u.host.isNullOrBlank()) {
                        headers["Origin"] = "${u.scheme}://${u.host}"
                    }
                } catch (_: Exception) {
                }
            }
            val ua = try { binding.canal2WebView.settings.userAgentString } catch (_: Exception) { null }
            if (!ua.isNullOrBlank()) {
                headers["User-Agent"] = ua
            }
            val embedRef = if (effectiveRef.isNotBlank()) effectiveRef else canal2LastEmbedUrl
            return Pair(headers, embedRef)
        }

        @JavascriptInterface
        fun onJsManifestCaptured(
            url: String,
            manifestText: String,
            pageUrl: String,
            referrerUrl: String
        ) {
            val sid = canal2StreamSessionId ?: return
            if (!canal2Active || !canal2ExtractorMode || nativeStreamProxy.hasCapturedStream(sid)) return
            val (headers, embedRef) = buildJsProbeHeaders(pageUrl, referrerUrl)
            probeCandidateAsync(sid, url, headers, "hls", embedRef, manifestText)
        }

        @JavascriptInterface
        fun onJsStreamCandidate(
            url: String,
            kindHint: String,
            pageUrl: String,
            referrerUrl: String
        ) {
            val sid = canal2StreamSessionId ?: return
            if (!canal2Active || !canal2ExtractorMode || nativeStreamProxy.hasCapturedStream(sid)) return
            val (headers, embedRef) = buildJsProbeHeaders(pageUrl, referrerUrl)
            probeCandidateAsync(sid, url, headers, kindHint.ifBlank { null }, embedRef, null)
        }

        @JavascriptInterface
        fun onJsSubtitleCandidate(
            url: String,
            label: String,
            lang: String,
            pageUrl: String
        ) {
            val sid = canal2StreamSessionId ?: return
            if (!canal2Active || !canal2ExtractorMode) return
            val headers = LinkedHashMap<String, String>()
            if (pageUrl.startsWith("http")) {
                headers["Referer"] = pageUrl
            }
            val cookie = try { CookieManager.getInstance().getCookie(url) } catch (_: Exception) { null }
            streamProbeExecutor.execute {
                nativeStreamProxy.registerSubtitle(sid, url, label, lang, headers, cookie)
            }
        }

        @JavascriptInterface
        fun nativeTapAt(normX: Double, normY: Double): Boolean {
            val xRatio = normX.coerceIn(0.01, 0.99).toFloat()
            val yRatio = normY.coerceIn(0.01, 0.99).toFloat()
            runOnUiThread {
                val webView = binding.canal2WebView
                val w = webView.width
                val h = webView.height
                if (!canal2Active || binding.canal2Container.visibility != View.VISIBLE || w <= 0 || h <= 0) {
                    return@runOnUiThread
                }

                val x = w * xRatio
                val y = h * yRatio
                val downTime = SystemClock.uptimeMillis()

                val props = arrayOf(
                    MotionEvent.PointerProperties().apply {
                        id = 0
                        toolType = MotionEvent.TOOL_TYPE_FINGER
                    }
                )
                val downCoords = arrayOf(
                    MotionEvent.PointerCoords().apply {
                        this.x = x
                        this.y = y
                        pressure = 0.85f
                        size = 0.08f
                    }
                )

                val downEvent = MotionEvent.obtain(
                    downTime,
                    downTime,
                    MotionEvent.ACTION_DOWN,
                    1,
                    props,
                    downCoords,
                    0,
                    0,
                    1f,
                    1f,
                    0,
                    0,
                    InputDevice.SOURCE_TOUCHSCREEN,
                    0
                )
                try {
                    webView.dispatchTouchEvent(downEvent)
                } finally {
                    downEvent.recycle()
                }

                webView.postDelayed({
                    if (!canal2Active || binding.canal2Container.visibility != View.VISIBLE) return@postDelayed
                    val moveTime = SystemClock.uptimeMillis()
                    val moveCoords = arrayOf(
                        MotionEvent.PointerCoords().apply {
                            this.x = x + 0.6f
                            this.y = y + 0.4f
                            pressure = 0.85f
                            size = 0.08f
                        }
                    )
                    val moveEvent = MotionEvent.obtain(
                        downTime,
                        moveTime,
                        MotionEvent.ACTION_MOVE,
                        1,
                        props,
                        moveCoords,
                        0,
                        0,
                        1f,
                        1f,
                        0,
                        0,
                        InputDevice.SOURCE_TOUCHSCREEN,
                        0
                    )
                    try {
                        webView.dispatchTouchEvent(moveEvent)
                    } finally {
                        moveEvent.recycle()
                    }
                }, 22L)

                webView.postDelayed({
                    if (!canal2Active || binding.canal2Container.visibility != View.VISIBLE) return@postDelayed
                    val upTime = SystemClock.uptimeMillis()
                    val upCoords = arrayOf(
                        MotionEvent.PointerCoords().apply {
                            this.x = x + 0.6f
                            this.y = y + 0.4f
                            pressure = 0f
                            size = 0.08f
                        }
                    )
                    val upEvent = MotionEvent.obtain(
                        downTime,
                        upTime,
                        MotionEvent.ACTION_UP,
                        1,
                        props,
                        upCoords,
                        0,
                        0,
                        1f,
                        1f,
                        0,
                        0,
                        InputDevice.SOURCE_TOUCHSCREEN,
                        0
                    )
                    try {
                        webView.dispatchTouchEvent(upEvent)
                    } finally {
                        upEvent.recycle()
                    }
                }, 60L)
            }
            return true
        }

        private fun promoteToFallbackPlayer() {
            if (!canal2Active || canal2PrewarmOnly) return
            val sid = canal2StreamSessionId
            if (!sid.isNullOrBlank() && nativeStreamProxy.hasCapturedStream(sid)) return
            canal2ExtractorMode = false
            canal2UiMode = ExtractorUiMode.FALLBACK_PLAYER
            applyCanal2Bounds(canal2LastBoundsJson)
            val jsIntro = if (canal2IntroPlaying) "true" else "false"
            val jsAudio = JSONObject.quote(canal2AudioPref)
            binding.canal2WebView.evaluateJavascript(
                "window.__lfSetAudioPref && window.__lfSetAudioPref($jsAudio);" +
                    "window.__lfSetIntroState && window.__lfSetIntroState($jsIntro);",
                null
            )
            dispatchEventToMainWebView("loveflix:canal2-video-alive")
        }

        @JavascriptInterface
        fun onVideoAlive() {
            runOnUiThread {
                promoteToFallbackPlayer()
            }
        }

        @JavascriptInterface
        fun onChallengeVisible() {
            runOnUiThread {
                if (!canal2Active || canal2PrewarmOnly) return@runOnUiThread
                val sid = canal2StreamSessionId
                if (!sid.isNullOrBlank() && nativeStreamProxy.hasCapturedStream(sid)) return@runOnUiThread
                canal2UiMode = ExtractorUiMode.CHALLENGE
                applyCanal2Bounds(canal2LastBoundsJson)
                dispatchEventToMainWebView("loveflix:canal2-challenge-visible")
            }
        }

        @JavascriptInterface
        fun onChallengeCleared() {
            runOnUiThread {
                if (!canal2Active) return@runOnUiThread
                if (canal2UiMode == ExtractorUiMode.CHALLENGE) {
                    canal2UiMode = ExtractorUiMode.HIDDEN
                    applyCanal2Bounds(canal2LastBoundsJson)
                }
                dispatchEventToMainWebView("loveflix:canal2-challenge-cleared")
            }
        }

        @JavascriptInterface
        fun onFallbackPlayerReady() {
            runOnUiThread {
                promoteToFallbackPlayer()
            }
        }

        @JavascriptInterface
        fun onUnavailable() {
            runOnUiThread {
                val wasPrewarmOnly = canal2PrewarmOnly
                closeCanal2Native()
                if (!wasPrewarmOnly) {
                    dispatchEventToMainWebView("loveflix:canal2-unavailable")
                }
            }
        }
    }

    private fun exitCustomFullscreen() {
        val fsView = customFullscreenView ?: return
        binding.fullscreenContainer.removeView(fsView)
        binding.fullscreenContainer.visibility = View.GONE
        binding.webView.visibility = View.VISIBLE

        customFullscreenView = null
        customFullscreenCallback?.onCustomViewHidden()
        customFullscreenCallback = null

        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        configureSystemBars(fullscreen = false)
        splashSafetyHandler.removeCallbacks(chatNoticeHideRunnable)
        binding.sessaoFlixChatNoticeOverlay.visibility = View.GONE
        binding.webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('loveflix:native-fullscreen-changed', { detail: { fullscreen: false } }));",
            null
        )

        if (canal2Active) {
            applyCanal2Bounds(canal2LastBoundsJson)
        }
    }

    private fun setupWindowInsets() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(binding.rootContainer) { view, windowInsets ->
            if (customFullscreenView != null) {
                view.setPadding(0, 0, 0, 0)
            } else {
                val safeInsets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
                )
                val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
                val bottomPadding = maxOf(safeInsets.bottom, imeInsets.bottom)
                view.setPadding(safeInsets.left, safeInsets.top, safeInsets.right, bottomPadding)
            }
            windowInsets
        }
        ViewCompat.requestApplyInsets(binding.rootContainer)
    }

    private fun configureSystemBars(fullscreen: Boolean) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false

        if (fullscreen) {
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
        ViewCompat.requestApplyInsets(binding.rootContainer)
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customFullscreenView != null) {
                    exitCustomFullscreen()
                    return
                }
                if (canal2Active) {
                    dispatchEventToMainWebView("loveflix:canal2-close")
                    return
                }
                if (binding.webView.canGoBack()) {
                    binding.webView.goBack()
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressedAt < 2000) {
                    finish()
                } else {
                    lastBackPressedAt = now
                    Toast.makeText(
                        this@MainActivity,
                        getString(R.string.back_exit_prompt),
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })
    }

    override fun onPause() {
        super.onPause()
        if (!isIntroAnimationFinished && binding.splashVideoView.isPlaying) {
            splashPausedPositionMs = binding.splashVideoView.currentPosition
            binding.splashVideoView.pause()
        }
        binding.webView.onPause()
        binding.canal2WebView.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onResume() {
        super.onResume()
        binding.webView.onResume()
        binding.canal2WebView.onResume()
        if (!isIntroAnimationFinished && binding.splashOverlay.visibility == View.VISIBLE) {
            if (splashPausedPositionMs > 0) {
                binding.splashVideoView.seekTo(splashPausedPositionMs)
            }
            binding.splashVideoView.start()
        }
        if (customFullscreenView != null || canal2NativeFullscreen) {
            configureSystemBars(fullscreen = true)
        }
    }

    override fun onDestroy() {
        splashSafetyHandler.removeCallbacksAndMessages(null)
        try {
            binding.splashVideoView.stopPlayback()
        } catch (_: Exception) {
        }
        nativeStreamProxy.clearSession()
        streamProbeExecutor.shutdownNow()
        canal2DocStartScript?.remove()
        canal2DocStartScript = null
        customFullscreenCallback = null
        fileUploadCallback?.onReceiveValue(null)
        fileUploadCallback = null
        binding.canal2WebView.destroy()
        binding.webView.destroy()
        super.onDestroy()
    }
}
