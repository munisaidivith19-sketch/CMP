package com.vexon.campus.push

import android.app.KeyguardManager
import android.app.NotificationManager
import androidx.core.app.NotificationManagerCompat
import com.vexon.campus.VexonApp
import com.vexon.campus.core.*
import com.vexon.campus.ui.InAppBanner
import kotlinx.coroutines.*
import kotlinx.serialization.json.JsonElement

/** Both transports use the same account-scoped presentation and deduplication. */
object ChatAlerts {
    private var scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val claims = ChatAlertClaims()
    fun clear() {
        scope.cancel(); scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        claims.clear()
        // Only chat notifications posted by this coordinator, not other categories.
        runCatching {
            val context = VexonApp.instance
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.activeNotifications.filter { it.tag == "chat" }.forEach { manager.cancel(it.tag, it.id) }
        }
    }

    fun previewsEnabled(user: String) = SecureStore.get("chat_previews:$user") != "false"
    fun setPreviews(user: String, enabled: Boolean) = SecureStore.set("chat_previews:$user", enabled.toString())
    fun savePrefs(user: String, prefs: JsonElement) = SecureStore.set("chat_prefs:$user", prefs.toString())

    /** No session/record could be fetched in time: display no sender or message text. */
    suspend fun generic(data: Map<String, String>) = withContext(Dispatchers.Main.immediate) {
        val user = Auth.user.id ?: SecureStore.get("chat_account") ?: return@withContext
        if (data["recipientId"] != null && data["recipientId"] != user) return@withContext
        if (Auth.readRefreshToken() == null || !notificationsEnabled()) return@withContext
        val prefs = SecureStore.get("chat_prefs:$user")?.let(::parseJson) ?: Auth.user["notificationPrefs"]
        if ("chat" in prefs["disabled"].strings) return@withContext
        val conversation = data["conversationId"]
        if (Push.foreground && ChatSync.visibleConversation == conversation) return@withContext
        val id = data["messageId"] ?: data["notificationId"] ?: data["transportId"] ?: "legacy"
        if (!claim(user, conversation ?: "legacy", id)) return@withContext
        val target = if (data["recipientId"] == user && ApiPath.isObjectId(conversation.orEmpty())) "/chat/$conversation" else "/chat"
        if (Push.foreground) InAppBanner.showChat("New message", "New message", target)
        else Push.show(VexonApp.instance, "New message", "New message", target, "chat", id, chatAlert = true)
    }

    @Synchronized
    private fun claim(user: String, conversation: String, id: String): Boolean {
        val storedKey = "chat_alerts:$user"
        val seen = SecureStore.get(storedKey)?.split('\n').orEmpty()
        val key = "$conversation/$id"
        if (key in seen || !claims.claim("$user|$key")) return false
        runCatching { SecureStore.set(storedKey, (seen + key).takeLast(500).joinToString("\n")) }
        return true
    }

    private fun notificationsEnabled(): Boolean {
        val context = VexonApp.instance
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel("messages_popup")
        return Push.permissionGranted(context) && NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            channel?.importance != NotificationManager.IMPORTANCE_NONE
    }

    private suspend fun allowed(session: Long, user: String): Boolean {
        val prefs = withTimeoutOrNull(1000) {
            try { ChatSync.request(session, "GET", "/notifications/preferences").also { savePrefs(user, it) } }
            catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        } ?: SecureStore.get("chat_prefs:$user")?.let(::parseJson) ?: Auth.user["notificationPrefs"]
        return notificationsEnabled() && "chat" !in prefs["disabled"].strings
    }

    fun socket(conversation: String, message: JsonElement, session: Long = Auth.generation) {
        val user = Auth.user.id ?: return
        if (!ChatSync.valid(session) || !ChatState.canDeliver(message, user)) return
        scope.launch {
            try { present(session, user, conversation, message.id.orEmpty(), message) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (ChatSync.valid(session)) runCatching { generic(mapOf("recipientId" to user, "conversationId" to conversation, "messageId" to message.id.orEmpty())) }
            }
        }
    }

    /** Runs inside FCM's callback with a bounded budget; no unowned network coroutine. */
    suspend fun push(data: Map<String, String>) {
        // Process may have been started by FCM without an Activity.
        if (Auth.user == null) {
            ServerConfig.loadOverride()
            if (withTimeoutOrNull(2500) { Auth.refreshSession() } !is RefreshResult.Ok) { generic(data); return }
        }
        val user = Auth.user.id ?: return
        val session = Auth.generation
        // New payloads are tied to their intended account. Legacy payloads use a neutral fallback.
        if (data["recipientId"] != null && data["recipientId"] != user) return
        val conversation = data["conversationId"]
        val id = data["messageId"]
        if (!ApiPath.isObjectId(conversation.orEmpty()) || !ApiPath.isObjectId(id.orEmpty())) {
            if (allowed(session, user) && ChatSync.valid(session) && !(Push.foreground && Realtime.connected)) generic(data)
            return
        }
        var record: JsonElement? = null
        var denied = false
        withTimeoutOrNull(3000) {
            try {
                record = ChatSync.request(session, "GET", "/chat/conversations/${oid(conversation!!)}/messages/${oid(id!!)}")
            } catch (e: CancellationException) { throw e } catch (e: ApiException) {
                denied = e.status in listOf(401, 403, 404)
            } catch (_: Exception) { /* generic fallback */ }
        }
        if (!ChatSync.valid(session) || denied) return
        // IDs alone are not delivery evidence. Only the actual authorized record is acknowledged.
        val hasDeliverable = record?.let { actual ->
            if (!ChatState.canDeliver(actual, user)) return
            withContext(Dispatchers.Main.immediate) { ChatSync.received(conversation!!, listOf(actual), session) }
            true
        } ?: false
        withContext(Dispatchers.Main.immediate) { ChatSync.refresh() }
        // A legacy payload with no account binding must not expose a delayed sender/title.
        present(session, user, conversation!!, id!!, record, trustedPayload = data["recipientId"] == user)
        if (hasDeliverable) withTimeoutOrNull(2000) { ChatSync.awaitReceipts() }
    }

    private suspend fun present(session: Long, user: String, conversation: String, id: String, record: JsonElement?, trustedPayload: Boolean = true) {
        if (!allowed(session, user) || !ChatSync.valid(session)) return
        val context = VexonApp.instance
        val unlocked = context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true
        val previewAllowed = trustedPayload && unlocked && previewsEnabled(user)
        val text = if (previewAllowed && record != null) withTimeoutOrNull(500) { E2e.preview(user, conversation, record) } else null
        withContext(Dispatchers.Main.immediate) {
            if (!ChatSync.valid(session)) return@withContext
            val surface = chatAlertSurface(ChatSync.valid(session), notificationsEnabled(), Push.foreground,
                ChatSync.visibleConversation == conversation && com.vexon.campus.nav.Nav.stack.lastOrNull()?.route?.path == "/chat/$conversation")
            if (surface == ChatAlertSurface.NONE) {
                if (ChatSync.valid(session)) claim(user, conversation, id)
                return@withContext
            }
            // Persist only IDs, so FCM retries after process death also stay silent.
            if (!claim(user, conversation, id)) return@withContext
            val showPreview = previewAllowed && previewsEnabled(user) && context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true
            val title = if (showPreview) record["sender"]["name"].str ?: "New message" else "New message"
            val body = ChatState.preview(text, showPreview)
            if (surface == ChatAlertSurface.BANNER) InAppBanner.showChat(title, body, "/chat/$conversation")
            else Push.show(context, title, body, "/chat/$conversation", "chat", id, chatAlert = true)
        }
    }
}
