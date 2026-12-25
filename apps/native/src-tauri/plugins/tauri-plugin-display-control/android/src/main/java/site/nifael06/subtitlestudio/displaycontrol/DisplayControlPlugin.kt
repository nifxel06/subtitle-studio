package site.nifael06.subtitlestudio.displaycontrol

import android.app.Activity
import android.content.pm.ActivityInfo
import android.os.Build
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class ToggleArgs {
    var enabled: Boolean = false
}

@InvokeArg
class OrientationArgs {
    var mode: String = "auto"
}

@TauriPlugin
class DisplayControlPlugin(private val activity: Activity) : Plugin(activity) {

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
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            val params = window.attributes
                            params.layoutInDisplayCutoutMode =
                                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                            window.attributes = params
                        }
                    }
                    window.decorView.requestApplyInsets()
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

    @Command
    fun setOrientation(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(OrientationArgs::class.java)
            val normalized = args.mode.trim().lowercase()
            val requested = when (normalized) {
                "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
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
        val result = JSObject()
        result.put("supportsFullscreen", true)
        result.put("supportsKeepScreenOn", true)
        result.put("supportsOrientationLock", true)
        result.put("platform", "android")
        invoke.resolve(result)
    }
}
