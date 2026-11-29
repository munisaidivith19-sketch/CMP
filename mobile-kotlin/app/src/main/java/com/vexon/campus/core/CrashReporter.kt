package com.vexon.campus.core

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.crashlytics.FirebaseCrashlytics
import com.vexon.campus.BuildConfig

/**
 * Firebase Crashlytics behind one small object, so the rest of the app never
 * touches the SDK directly and keeps working when Firebase is not configured
 * (no app/google-services.json at build time → FIREBASE_ENABLED is false and
 * every call here does nothing).
 *
 * Privacy rules: Crashlytics data leaves the phone, so
 *  - the user id is the internal account id only, never a name, email, phone
 *    number or roll number;
 *  - custom keys and log lines describe app state ("screen", "role", "step"),
 *    never passwords, tokens, OTPs, message text, locations or other personal data;
 *  - exceptions are reported as they are; don't build exception messages that
 *    contain any of the above.
 *
 * Crash collection is always on in release builds; for debug builds see
 * vexon.crashlytics.debug in app/build.gradle.kts.
 */
object CrashReporter {
    private const val TAG = "CrashReporter"

    @Volatile private var crashlytics: FirebaseCrashlytics? = null

    /** True when this build reports to Crashlytics. */
    val enabled: Boolean get() = crashlytics != null

    /** Called once from VexonApp.onCreate. */
    fun init(context: Context) {
        if (!BuildConfig.FIREBASE_ENABLED) return
        crashlytics = try {
            if (FirebaseApp.getApps(context).isEmpty()) FirebaseApp.initializeApp(context)
            FirebaseCrashlytics.getInstance().also {
                it.setCustomKey("build_type", BuildConfig.BUILD_TYPE)
                // Host only (e.g. tech.jnn.edu.in): which server the crashing build talks to.
                it.setCustomKey("server", ServerConfig.defaultUrl.substringAfter("://").substringBefore('/'))
            }
        } catch (e: Exception) {
            Log.w(TAG, "Crashlytics is not available in this build")
            null
        }
    }

    /** The signed-in account's internal id, or null after sign-out. Never personal details. */
    fun setUserId(id: String?) {
        crashlytics?.setUserId(id.orEmpty())
    }

    fun setCustomKey(key: String, value: String) { crashlytics?.setCustomKey(key, value) }
    fun setCustomKey(key: String, value: Boolean) { crashlytics?.setCustomKey(key, value) }
    fun setCustomKey(key: String, value: Int) { crashlytics?.setCustomKey(key, value) }

    /** A breadcrumb that is sent with the next crash or non-fatal report. */
    fun log(message: String) {
        crashlytics?.log(message)
    }

    /** Report a caught exception as a non-fatal issue; the app carries on. */
    fun recordException(t: Throwable) {
        crashlytics?.recordException(t)
    }

    /** Debug-only "Test Crash" button (About the App). Crashes the app on purpose. */
    fun testCrash(): Nothing = throw RuntimeException("Test Crash")
}
