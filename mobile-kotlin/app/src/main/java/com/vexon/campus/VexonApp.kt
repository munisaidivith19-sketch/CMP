package com.vexon.campus

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import com.vexon.campus.core.Auth
import com.vexon.campus.core.CrashReporter
import com.vexon.campus.core.Http
import com.vexon.campus.core.NetworkState
import com.vexon.campus.core.OfflineCache
import com.vexon.campus.core.QueryClient
import com.vexon.campus.core.Realtime
import com.vexon.campus.core.SecureStore
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

class VexonApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        instance = this
        SecureStore.init(this)
        NetworkState.init(this)
        OfflineCache.init(this)
        CrashReporter.init(this)
        Http.wakeServer()

        QueryClient.scope.launch {
            NetworkState.isOnline.collectLatest { online ->
                if (online && Auth.user != null) {
                    com.vexon.campus.core.OfflineOutbox.flush()
                }
            }
        }

        // RTK Query's refetchOnFocus: on Android the app "focuses" when it returns to
        // the foreground — reconnect the socket and refetch what is on screen.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            private var started = false
            override fun onStart(owner: LifecycleOwner) {
                NetworkState.setForeground(true)
                com.vexon.campus.push.Push.foreground = true
                com.vexon.campus.core.ChatSync.foreground()
                if (started && Auth.user != null) {
                    Realtime.onForeground()
                    QueryClient.refetchActive()
                    QueryClient.scope.launch { com.vexon.campus.core.OfflineOutbox.flush() }
                    // Make sure the server still has this phone's push token.
                    QueryClient.scope.launch { com.vexon.campus.push.Push.registerIfStale(this@VexonApp) }
                }
                started = true
            }

            override fun onStop(owner: LifecycleOwner) {
                NetworkState.setForeground(false)
                com.vexon.campus.push.Push.foreground = false
                Realtime.onBackground()
            }
        })
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components { add(OkHttpNetworkFetcherFactory(callFactory = { Http.client })) }
            .build()

    companion object {
        lateinit var instance: VexonApp
            private set
    }
}
