package com.vexon.campus.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.PowerManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Tracks live connectivity, metered cellular status, Android Data Saver,
 * Battery Saver, and app foreground state so polling, sockets, and images
 * adapt automatically to save data and battery.
 */
object NetworkState {
    private val _isOnline = MutableStateFlow(true)
    val isOnline: StateFlow<Boolean> = _isOnline.asStateFlow()

    private val _isMetered = MutableStateFlow(false)
    val isMetered: StateFlow<Boolean> = _isMetered.asStateFlow()

    private val _isForeground = MutableStateFlow(true)
    val isForeground: StateFlow<Boolean> = _isForeground.asStateFlow()

    private var appContext: Context? = null

    val isDataSaver: Boolean
        get() {
            val ctx = appContext ?: return false
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            return _isMetered.value && cm.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
        }

    val isBatterySaver: Boolean
        get() {
            val ctx = appContext ?: return false
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
            return pm.isPowerSaveMode
        }

    fun init(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        refresh(cm)

        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        runCatching {
            cm.registerNetworkCallback(req, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = refresh(cm)
                override fun onLost(network: Network) = refresh(cm)
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = refresh(cm)
            })
        }
    }

    fun setForeground(foreground: Boolean) {
        _isForeground.value = foreground
    }

    private fun refresh(cm: ConnectivityManager) {
        val active = cm.activeNetwork
        val caps = active?.let { cm.getNetworkCapabilities(it) }
        val online = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        // Fall back to NET_CAPABILITY_INTERNET if VALIDATED is absent on local/emulator networks.
        _isOnline.value = online || caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        _isMetered.value = cm.isActiveNetworkMetered
    }
}
