package site.nifael06.subtitlestudio.displaycontrol

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlin.math.ceil

@InvokeArg
class ToggleArgs {
    var enabled: Boolean = false
}

@InvokeArg
class OrientationArgs {
    var mode: String = "auto"
}

@InvokeArg
class UriArgs {
    var uri: String = ""
}

@InvokeArg
class StatusBarStyleArgs {
    var light: Boolean = false
}

@InvokeArg
class BrightnessArgs {
    var brightness: Double = 1.0
}

@TauriPlugin
class DisplayControlPlugin(private val activity: Activity) : Plugin(activity) {
    private var hostWebView: WebView? = null
    private var lastInsetCss: String? = null
    private var backPressedCallback: OnBackPressedCallback? = null
    private var lightStatusBarIcons: Boolean = false

    override fun load(webView: WebView) {
        super.load(webView)
        hostWebView = webView
        activity.runOnUiThread {
            val window = activity.window
            val decor = window.decorView
            val controller = WindowInsetsControllerCompat(window, decor)
            controller.isAppearanceLightStatusBars = lightStatusBarIcons
            controller.isAppearanceLightNavigationBars = lightStatusBarIcons
            ViewCompat.setOnApplyWindowInsetsListener(decor) { view, insets ->
                pushSafeAreaInsets(insets, force = false)
                ViewCompat.onApplyWindowInsets(view, insets)
            }
            ViewCompat.getRootWindowInsets(decor)?.let { insets ->
                pushSafeAreaInsets(insets, force = true)
            }
            ViewCompat.requestApplyInsets(decor)

            // Intercept Android Back button / gesture so fullscreen minimizes cleanly
            // and the JS shell can present a double-check Exit App confirmation dialog.
            val componentActivity = activity as? ComponentActivity
            if (componentActivity != null && backPressedCallback == null) {
                val callback = object : OnBackPressedCallback(true) {
                    override fun handleOnBackPressed() {
                        val wv = hostWebView
                        if (wv == null) {
                            isEnabled = false
                            componentActivity.onBackPressedDispatcher.onBackPressed()
                            return
                        }
                        val js =
                            "window.dispatchEvent(new CustomEvent('subtitle-studio:android-back', { cancelable: true }));"
                        wv.post {
                            try {
                                wv.evaluateJavascript(js, null)
                            } catch (_: Exception) {
                                // Ignore if WebView is being destroyed
                            }
                        }
                    }
                }
                backPressedCallback = callback
                componentActivity.onBackPressedDispatcher.addCallback(componentActivity, callback)
            }
        }
    }

    private fun readSafeAreaDp(insets: WindowInsetsCompat?): DoubleArray {
        val bars = insets?.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        val density = activity.resources.displayMetrics.density.toDouble().coerceAtLeast(1.0)
        val top = ((bars?.top ?: 0).toDouble() / density).coerceAtLeast(0.0)
        val right = ((bars?.right ?: 0).toDouble() / density).coerceAtLeast(0.0)
        val bottom = ((bars?.bottom ?: 0).toDouble() / density).coerceAtLeast(0.0)
        val left = ((bars?.left ?: 0).toDouble() / density).coerceAtLeast(0.0)
        return doubleArrayOf(top, right, bottom, left)
    }

    private fun pushSafeAreaInsets(insets: WindowInsetsCompat, force: Boolean) {
        val webView = hostWebView ?: return
        val dp = readSafeAreaDp(insets)
        val topPx = ceil(dp[0]).toInt()
        val rightPx = ceil(dp[1]).toInt()
        val bottomPx = ceil(dp[2]).toInt()
        val leftPx = ceil(dp[3]).toInt()

        val signature = "$topPx,$rightPx,$bottomPx,$leftPx"
        if (!force && signature == lastInsetCss) {
            return
        }
        lastInsetCss = signature

        val js = """
            (function(){
              var r = document.documentElement;
              if (!r) return;
              r.style.setProperty('--native-safe-top', '${topPx}px');
              r.style.setProperty('--native-safe-right', '${rightPx}px');
              r.style.setProperty('--native-safe-bottom', '${bottomPx}px');
              r.style.setProperty('--native-safe-left', '${leftPx}px');
              window.dispatchEvent(new Event('resize'));
            })();
        """.trimIndent()
        webView.post {
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
                // Ignore if WebView is being destroyed
            }
        }
    }

    @Command
    fun getSafeAreaInsets(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                val rootInsets = ViewCompat.getRootWindowInsets(activity.window.decorView)
                val dp = readSafeAreaDp(rootInsets)
                val result = JSObject()
                result.put("top", dp[0])
                result.put("right", dp[1])
                result.put("bottom", dp[2])
                result.put("left", dp[3])
                invoke.resolve(result)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "Failed to read Android safe-area insets")
            }
        }
    }

    @Command
    fun setFullscreen(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ToggleArgs::class.java)
            val enabled = args.enabled
            activity.runOnUiThread {
                try {
                    val window = activity.window
                    WindowCompat.setDecorFitsSystemWindows(window, !enabled)
                    val controller = WindowInsetsControllerCompat(window, window.decorView)
                    if (enabled) {
                        controller.systemBarsBehavior =
                            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        controller.hide(WindowInsetsCompat.Type.systemBars())
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            val params = window.attributes
                            params.layoutInDisplayCutoutMode =
                                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                            window.attributes = params
                        }
                    } else {
                        controller.show(WindowInsetsCompat.Type.systemBars())
                        controller.isAppearanceLightStatusBars = lightStatusBarIcons
                        controller.isAppearanceLightNavigationBars = lightStatusBarIcons
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            val params = window.attributes
                            params.layoutInDisplayCutoutMode =
                                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                            window.attributes = params
                        }
                    }
                    ViewCompat.requestApplyInsets(window.decorView)
                    val result = JSObject()
                    result.put("applied", true)
                    result.put("active", enabled)
                    invoke.resolve(result)
                } catch (ex: Exception) {
                    invoke.reject(ex.message ?: "Failed to update Android fullscreen state")
                }
            }
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for setFullscreen")
        }
    }

    @Command
    fun setKeepScreenOn(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ToggleArgs::class.java)
            val enabled = args.enabled
            activity.runOnUiThread {
                try {
                    val window = activity.window
                    if (enabled) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                    val result = JSObject()
                    result.put("applied", true)
                    result.put("active", enabled)
                    invoke.resolve(result)
                } catch (ex: Exception) {
                    invoke.reject(ex.message ?: "Failed to update Android keep-screen-on flag")
                }
            }
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for setKeepScreenOn")
        }
    }

    private fun supportsOrientationLockOnDevice(): Boolean {
        // Android 16 (API 36) and large-screen tablet OEMs (sw600dp+) ignore app-level
        // requestedOrientation calls; only advertise orientation lock on phone-sized displays.
        return activity.resources.configuration.smallestScreenWidthDp < 600
    }

    @Command
    fun setOrientation(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(OrientationArgs::class.java)
            val normalized = args.mode.trim().lowercase()
            if (!supportsOrientationLockOnDevice()) {
                val result = JSObject()
                result.put("applied", false)
                result.put("active", false)
                invoke.resolve(result)
                return
            }
            val requested = when (normalized) {
                "landscape" -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                "auto" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                else -> {
                    invoke.reject("Invalid orientation mode '${args.mode}': expected 'auto', 'landscape', or 'portrait'.")
                    return
                }
            }
            activity.runOnUiThread {
                try {
                    activity.requestedOrientation = requested
                    val result = JSObject()
                    result.put("applied", true)
                    result.put("active", normalized != "auto")
                    invoke.resolve(result)
                } catch (ex: Exception) {
                    invoke.reject(ex.message ?: "Failed to update Android orientation")
                }
            }
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for setOrientation")
        }
    }

    @Command
    fun getDisplayCapabilities(invoke: Invoke) {
        activity.runOnUiThread {
            ViewCompat.getRootWindowInsets(activity.window.decorView)?.let { insets ->
                pushSafeAreaInsets(insets, force = true)
            }
        }
        val result = JSObject()
        result.put("supportsFullscreen", true)
        result.put("supportsKeepScreenOn", true)
        result.put("supportsOrientationLock", supportsOrientationLockOnDevice())
        result.put("platform", "android")
        invoke.resolve(result)
    }

    @Command
    fun exitApp(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                backPressedCallback?.isEnabled = false
                val result = JSObject()
                result.put("applied", true)
                result.put("active", false)
                invoke.resolve(result)
                activity.finishAffinity()
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "Failed to exit Android activity")
            }
        }
    }

    private fun isOpaqueNumericName(candidate: String?): Boolean {
        val trimmed = candidate?.trim().orEmpty()
        if (trimmed.isEmpty()) return true
        val stem = trimmed.substringBeforeLast('.')
        return stem.isEmpty() || stem.all { it.isDigit() }
    }

    private fun queryDisplayNameForUri(parsed: Uri): String? {
        var displayName: String? = null
        try {
            activity.contentResolver.query(
                parsed,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0 && cursor.moveToFirst()) {
                    displayName = cursor.getString(idx)?.trim()?.takeIf { it.isNotEmpty() }
                }
            }

            // If DISPLAY_NAME was missing or an opaque numeric MediaStore ID (e.g. 1000077770 or 1000077770.mkv),
            // try MediaStore.MediaColumns.TITLE first.
            if (isOpaqueNumericName(displayName)) {
                activity.contentResolver.query(
                    parsed,
                    arrayOf(MediaStore.MediaColumns.TITLE),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    val idx = cursor.getColumnIndex(MediaStore.MediaColumns.TITLE)
                    if (idx >= 0 && cursor.moveToFirst()) {
                        val title = cursor.getString(idx)?.trim()?.takeIf { it.isNotEmpty() }
                        if (title != null && !isOpaqueNumericName(title)) {
                            displayName = title
                        }
                    }
                }
            }

            // Fallback: read embedded container title (MKV/MP4 title tag) if the provider still hid the filename.
            if (isOpaqueNumericName(displayName)) {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(activity, parsed)
                    val metaTitle = retriever
                        .extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)
                        ?.trim()
                        ?.takeIf { it.isNotEmpty() }
                    if (metaTitle != null && !isOpaqueNumericName(metaTitle)) {
                        displayName = metaTitle
                    }
                } catch (_: Exception) {
                    // Ignore container metadata read errors
                } finally {
                    try {
                        retriever.release()
                    } catch (_: Exception) {
                        // Ignore release errors
                    }
                }
            }
        } catch (_: Exception) {
            // Fall back cleanly if the content provider denies metadata access
        }
        return displayName
    }

    @Command
    fun resolveDisplayName(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(UriArgs::class.java)
            val raw = args.uri.trim()
            val displayName = if (raw.startsWith("content://", ignoreCase = true)) {
                queryDisplayNameForUri(Uri.parse(raw))
            } else {
                null
            }
            val result = JSObject()
            if (displayName != null) {
                result.put("name", displayName)
            }
            invoke.resolve(result)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for resolveDisplayName")
        }
    }

    @Command
    fun pickVideoDocument(invoke: Invoke) {
        try {
            // Use ACTION_OPEN_DOCUMENT instead of ACTION_GET_CONTENT so Android 13+ opens
            // DocumentsUI / system file browser instead of the anonymized Photo Picker
            // (which replaces real filenames with opaque numeric IDs like 1000077770.mkv).
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(
                    Intent.EXTRA_MIME_TYPES,
                    arrayOf(
                        "video/*",
                        "application/x-matroska",
                        "video/x-matroska",
                        "video/mp4",
                        "video/webm",
                        "video/quicktime",
                        "video/x-msvideo",
                        "video/mp2t",
                        "video/x-flv"
                    )
                )
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "onPickVideoDocumentResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Failed to open Android video document picker")
        }
    }

    @ActivityCallback
    fun onPickVideoDocumentResult(invoke: Invoke, result: ActivityResult) {
        try {
            val response = JSObject()
            response.put("supported", true)
            if (result.resultCode != Activity.RESULT_OK) {
                response.put("cancelled", true)
                invoke.resolve(response)
                return
            }

            val uri: Uri? = result.data?.data
            if (uri == null) {
                response.put("cancelled", true)
                invoke.resolve(response)
                return
            }

            try {
                activity.contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: Exception) {
                // Non-persistable providers still grant session-scoped read access
            }

            val resolvedName = queryDisplayNameForUri(uri)
            response.put("cancelled", false)
            response.put("uri", uri.toString())
            if (resolvedName != null) {
                response.put("name", resolvedName)
            }
            invoke.resolve(response)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Failed to read picked Android video document")
        }
    }

    @Command
    fun setStatusBarStyle(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StatusBarStyleArgs::class.java)
            val light = args.light
            activity.runOnUiThread {
                try {
                    lightStatusBarIcons = light
                    val window = activity.window
                    val controller = WindowInsetsControllerCompat(window, window.decorView)
                    controller.isAppearanceLightStatusBars = light
                    controller.isAppearanceLightNavigationBars = light
                    val result = JSObject()
                    result.put("applied", true)
                    result.put("active", light)
                    invoke.resolve(result)
                } catch (ex: Exception) {
                    invoke.reject(ex.message ?: "Failed to update Android status bar style")
                }
            }
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for setStatusBarStyle")
        }
    }

    @Command
    fun getScreenBrightness(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                val windowBrightness = activity.window.attributes.screenBrightness
                val current: Double = if (windowBrightness in 0.0f..1.0f) {
                    windowBrightness.toDouble()
                } else {
                    try {
                        val raw = Settings.System.getInt(
                            activity.contentResolver,
                            Settings.System.SCREEN_BRIGHTNESS,
                            180
                        )
                        val maxScale = if (raw > 255) 4095.0 else 255.0
                        (raw.toDouble() / maxScale).coerceIn(0.05, 1.0)
                    } catch (_: Exception) {
                        0.75
                    }
                }
                val result = JSObject()
                result.put("applied", true)
                result.put("brightness", current)
                invoke.resolve(result)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "Failed to read Android screen brightness")
            }
        }
    }

    @Command
    fun setScreenBrightness(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(BrightnessArgs::class.java)
            val clamped = args.brightness.coerceIn(0.01, 1.0)
            activity.runOnUiThread {
                try {
                    val window = activity.window
                    val params = window.attributes
                    params.screenBrightness = clamped.toFloat()
                    window.attributes = params
                    val result = JSObject()
                    result.put("applied", true)
                    result.put("brightness", clamped)
                    invoke.resolve(result)
                } catch (ex: Exception) {
                    invoke.reject(ex.message ?: "Failed to update Android screen brightness")
                }
            }
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Invalid arguments for setScreenBrightness")
        }
    }
}
