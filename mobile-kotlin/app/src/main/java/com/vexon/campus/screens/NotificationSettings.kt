package com.vexon.campus.screens

import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material3.Text
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.vexon.campus.ui.Grad
import com.vexon.campus.ui.Jakarta
import com.vexon.campus.ui.LiquidBackdrop
import com.vexon.campus.ui.LiquidButton
import com.vexon.campus.ui.LiquidGlassButton
import com.vexon.campus.ui.liquidGlass
import com.vexon.campus.ui.rememberReducedMotion
import com.vexon.campus.ui.rise
import com.vexon.campus.ui.glass
import com.vexon.campus.ui.entrance
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.vexon.campus.core.Api
import com.vexon.campus.core.errMsg
import com.vexon.campus.core.get
import com.vexon.campus.core.int
import com.vexon.campus.core.id
import com.vexon.campus.core.jsonOf
import com.vexon.campus.core.rememberMutation
import com.vexon.campus.core.strings
import com.vexon.campus.push.NotificationGate
import com.vexon.campus.push.Push
import com.vexon.campus.ui.Backdrop
import com.vexon.campus.ui.Button
import com.vexon.campus.ui.C
import com.vexon.campus.ui.Card
import com.vexon.campus.ui.Chip
import com.vexon.campus.ui.Dialogs
import com.vexon.campus.ui.ErrorState
import com.vexon.campus.ui.H2
import com.vexon.campus.ui.Header
import com.vexon.campus.ui.Label
import com.vexon.campus.ui.Loading
import com.vexon.campus.ui.RowCard
import com.vexon.campus.ui.Screen
import com.vexon.campus.ui.Small
import com.vexon.campus.ui.Strong
import com.vexon.campus.ui.Variant
import kotlinx.coroutines.launch

private val CATEGORY_LABELS = linkedMapOf(
    "chat" to ("Chat messages" to "New messages in your conversations"),
    "reminder" to ("Next-period reminders" to "Before each class you teach"),
    "student_entry" to ("Student campus entry" to "When a student of your class returns to campus"),
    "timetable" to ("Timetable changes" to "Changes to your periods"),
    "event" to ("Events" to "New and updated events"),
    "announcement" to ("Announcements" to "Announcements for you"),
    "transport" to ("College bus" to "Trip started, bus approaching your stop, delays"),
)

/**
 * Notification settings: the system permission (with a path to Android
 * settings when it was denied) and the optional categories. Safety and duty
 * notifications — SOS, gate-pass decisions, your own attendance, substitute
 * classes, exams — cannot be switched off.
 */
@Composable
fun NotificationSettingsScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val q = Api.notificationPrefs()
    val save = rememberMutation()
    var permission by remember { mutableStateOf(Push.permissionGranted(context)) }
    var batteryRestricted by remember { mutableStateOf(Push.batteryRestricted(context)) }
    // Coming back from Android settings: re-read the permission and battery setting.
    LifecycleResumeEffect(Unit) {
        permission = Push.permissionGranted(context)
        batteryRestricted = Push.batteryRestricted(context)
        onPauseOrDispose {}
    }
    val previewUser = com.vexon.campus.core.Auth.user.id.orEmpty()
    var chatPreviews by remember(previewUser) { mutableStateOf(com.vexon.campus.push.ChatAlerts.previewsEnabled(previewUser)) }
    val role = me().role
    val teaches = role in setOf("faculty", "hod")

    fun update(disabled: List<String>? = null, minutes: Int? = null) = save.launch(onError = { Dialogs.alert("Could not save", errMsg(it)) }) {
        Api.updateNotificationPrefs(jsonOf(*listOfNotNull(disabled?.let { "disabled" to it }, minutes?.let { "reminderMinutes" to it }).toTypedArray()))
    }

    Screen {
        Header("Notifications", "Choose what reaches this phone", back = true)
        RowCard(Wide) {
            Column(Modifier.weight(1f)) { Strong("Chat previews"); Small("Show message text on this device when unlocked") }
            Switch(checked = chatPreviews, onCheckedChange = {
                chatPreviews = it
                com.vexon.campus.push.ChatAlerts.setPreviews(previewUser, it)
            })
        }
        RowCard(Wide, background = if (permission) C.successSoft else C.warningSoft) {
            androidx.compose.material3.Icon(if (permission) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsOff, null, tint = if (permission) C.emeraldText else C.amberText)
            Column(Modifier.weight(1f)) {
                Strong(if (permission) "Notifications are on" else "Notifications are off")
                Small(
                    when {
                        !Push.available(context) -> "Push is not configured in this build — you still see everything under Alerts."
                        permission -> "Urgent alerts can appear on top of other apps; the text stays hidden on the lock screen."
                        else -> "You still see everything under Alerts. Turn them on to be told when the app is closed."
                    }
                )
            }
        }
        if (!permission) {
            Button("Turn on notifications", {
                scope.launch {
                    val granted = Push.permissionRequester?.invoke() == true
                    permission = granted || Push.permissionGranted(context)
                    if (permission) Push.register(context.applicationContext)
                    else runCatching {
                        context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }
            }, Wide)
        }
        if (permission && batteryRestricted && Push.available(context)) {
            RowCard(Wide, background = C.warningSoft) {
                androidx.compose.material3.Icon(Icons.Rounded.Info, null, tint = C.amberText)
                Column(Modifier.weight(1f)) {
                    Strong("Notifications may arrive late")
                    Small(
                        "Battery saving can stop JNN in the background. In the list that opens, choose All apps → JNN → Don't optimise. " +
                            "On Xiaomi, Redmi, Oppo, Vivo or Realme phones also turn on Autostart for JNN in the phone's settings."
                    )
                }
            }
            Button("Allow in background", {
                runCatching { context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onFailure {
                        runCatching {
                            context.startActivity(
                                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    }
            }, Wide)
        }
        Button("Android notification settings", {
            runCatching { context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }, Wide, variant = Variant.Outline)

        val data = q.data
        when {
            data == null && q.error != null -> ErrorState(q.error) { q.refetch() }
            data == null -> Loading()
            else -> {
                val disabled = data["disabled"].strings
                val optional = data["optional"].strings
                Label("What to receive")
                Card(Wide, gap = 4.dp) {
                    CATEGORY_LABELS.filterKeys { it in optional && (teaches || it !in setOf("reminder", "student_entry")) }.forEach { (key, label) ->
                        val on = key !in disabled
                        androidx.compose.foundation.layout.Row(
                            Modifier.semantics { contentDescription = "${label.first}: ${if (on) "on" else "off"}" },
                            verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Strong(label.first)
                                Small(label.second, color = C.muted)
                            }
                            Switch(
                                checked = on,
                                enabled = !save.isLoading,
                                onCheckedChange = { checked -> update(disabled = if (checked) disabled - key else disabled + key) },
                                colors = SwitchDefaults.colors(checkedTrackColor = C.primary),
                            )
                        }
                    }
                }
                if (teaches && "reminder" !in disabled) {
                    Label("Remind me before class")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(5, 10, 15, 20, 30).forEach { m -> Chip("$m min", (data["reminderMinutes"].int ?: 10) == m) { update(minutes = m) } }
                    }
                }
                Small("Emergency alerts, gate-pass decisions, your attendance, substitute classes and exam changes always arrive.", Wide, C.muted)
            }
        }
    }
}

/**
 * Shown instead of the main app while a signed-in user has notifications off
 * (see NotificationGate). It never opens the system dialog by itself: the
 * user taps Enable, and MainActivity re-checks on every resume, so turning
 * notifications on in Settings and coming back continues automatically.
 */
@Composable
fun NotificationsRequiredScreen(status: NotificationGate.Status) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var signingOut by remember { mutableStateOf(false) }
    var settingsFailed by remember { mutableStateOf(false) }

    fun openSettings() {
        settingsFailed = !NotificationGate.openSettings(context)
    }

    fun enable() {
        busy = true
        settingsFailed = false
        scope.launch {
            try {
                if (NotificationGate.canPrompt(Build.VERSION.SDK_INT, Push.permissionGranted(context))) {
                    val askable = status == NotificationGate.Status.CanRequest
                    val granted = Push.permissionRequester?.invoke() == true
                    // The user just answered the dialog: respect "Don't allow" rather than jump to Settings.
                    if (granted || askable) return@launch
                }
                // No dialog is available (or it was refused for good): Settings is the only way.
                openSettings()
            } finally {
                busy = false
            }
        }
    }

    val calm = rememberReducedMotion()
    val textSoft = C.soft
    Box(Modifier.fillMaxSize().background(C.bg)) {
        LiquidBackdrop(calm)
        Box(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding(), contentAlignment = Alignment.Center) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(20.dp).widthIn(max = 460.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // Bell in a glass orb, like the logo on the sign-in screen.
                Box(Modifier.rise(0, calm).size(96.dp).liquidGlass(CircleShape), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(60.dp).clip(CircleShape).background(Brush.linearGradient(Grad.primary)), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.NotificationsOff, null, Modifier.size(30.dp), tint = Color.White)
                    }
                }
                Spacer(Modifier.height(22.dp))
                Column(
                    Modifier.fillMaxWidth().rise(80, calm).liquidGlass(RoundedCornerShape(32.dp)).padding(horizontal = 20.dp, vertical = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    H2("Notifications Required", Modifier.semantics { heading() }, align = TextAlign.Center)
                    Text(
                        "Notifications are required to use JNN. Please enable notifications to continue using the app and receive important updates.",
                        color = textSoft, fontFamily = Jakarta, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center,
                    )
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(C.primarySoft).padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Rounded.Info, null, Modifier.size(18.dp), tint = C.primary600)
                        Small(
                            if (status == NotificationGate.Status.CanRequest) "Tap Enable Notifications and choose Allow."
                            else "Notifications are turned off for JNN. Tap Open Settings, switch notifications on, then come back — JNN continues automatically.",
                            Modifier.weight(1f), textSoft,
                        )
                    }
                    if (settingsFailed) {
                        Small(
                            "Settings could not be opened. Open your phone's Settings → Apps → JNN → Notifications and switch them on.",
                            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            color = C.dangerText,
                            align = TextAlign.Center,
                        )
                    }
                    Spacer(Modifier.height(2.dp))
                    LiquidButton("Enable Notifications", { enable() }, loading = busy, enabled = !signingOut, icon = Icons.Rounded.NotificationsActive)
                    LiquidGlassButton("Open Settings", { settingsFailed = false; openSettings() }, enabled = !signingOut, icon = Icons.Rounded.Settings)
                }
                Spacer(Modifier.height(14.dp))
                Box(Modifier.rise(160, calm)) {
                    Button("Sign out", {
                        signingOut = true
                        scope.launch { try { signOutThisDevice() } finally { signingOut = false } }
                    }, variant = Variant.Ghost, loading = signingOut, icon = Icons.AutoMirrored.Rounded.Logout)
                }
            }
        }
    }
}
