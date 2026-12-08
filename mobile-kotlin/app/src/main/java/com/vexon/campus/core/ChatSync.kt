package com.vexon.campus.core

import com.vexon.campus.push.ChatAlerts
import com.vexon.campus.push.Push
import com.vexon.campus.ui.InAppBanner
import com.vexon.campus.nav.Nav
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.JsonElement

/** Account/session-owned receipts and authoritative unread summary. Never increments a badge. */
object ChatSync {
    private var scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val unread = MutableStateFlow<Int?>(null)
    val receipts = MutableStateFlow<Map<String, JsonElement>>(emptyMap())
    private data class ReadTarget(val id: String, val createdAt: String?)

    private val pending = linkedMapOf<String, MutableSet<String>>()
    private val reads = linkedMapOf<String, ReadTarget>()
    private val ackedReads = mutableMapOf<String, ReadTarget>()
    private var flushJob: Job? = null
    private var summaryJob: Job? = null
    private val summary = ChatUnreadTracker()
    private var deliveryStoreKey: String? = null
    var visibleConversation: String? = null
        private set

    fun valid(session: Long) = Auth.generation == session && Auth.user.id != null
    fun requireSession(session: Long) { if (!valid(session)) throw CancellationException("Chat session changed") }

    fun reset() {
        scope.cancel()
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        unread.value = null
        receipts.value = emptyMap()
        pending.clear(); reads.clear(); ackedReads.clear(); visibleConversation = null
        val nextKey = Auth.chatSessionKey?.let { "chat_pending:$it" }
        if (deliveryStoreKey != nextKey) deliveryStoreKey?.let { SecureStore.delete(it) }
        deliveryStoreKey = nextKey
        // Only actual received records enter this queue. Persist IDs, never bodies
        // or keys; restore only for the same server session after process death.
        nextKey?.let { key ->
            SecureStore.get(key)?.let(::parseJson)?.obj?.forEach { (conversation, ids) ->
                if (ApiPath.isObjectId(conversation)) {
                    val validIds = ids.strings.filter { ApiPath.isObjectId(it) }.toMutableSet()
                    if (validIds.isNotEmpty()) pending[conversation] = validIds
                }
            }
        }
        flushJob = null; summaryJob = null; summary.reset(Auth.generation)
        InAppBanner.dismiss()
        E2e.resetSession()
        ChatAlerts.clear()
        if (Auth.user.id != null && pending.isNotEmpty()) flush()
    }

    private fun savePending() {
        // A temporarily unavailable Keystore must not crash the live event
        // collector. The in-memory queue still retries during this session.
        deliveryStoreKey?.let { runCatching { SecureStore.set(it, toJson(pending).toString()) } }
    }

    suspend fun request(session: Long, method: String, path: String, body: Any? = null): JsonElement =
        Http.request(method, path, body = body, chatSession = session)

    fun refresh() {
        if (Auth.user.id == null) return
        summary.invalidate()
        if (summaryJob?.isActive == true) return
        val session = Auth.generation
        summaryJob = scope.launch {
            do {
                val atStart = summary.ticket()
                try {
                    val result = request(session, "GET", "/chat/unread")
                    requireSession(session)
                    // If a read/message arrived during this fetch, fetch again before publishing.
                    if (summary.accept(atStart, result)) unread.value = summary.count
                } catch (e: CancellationException) { throw e } catch (_: Exception) { break }
            } while (atStart != summary.ticket())
        }
    }

    fun mergeReceipt(conversation: String, messageId: String, receipt: JsonElement?) {
        val key = "$conversation/$messageId"
        val merged = ChatState.merge(receipts.value[key], receipt) ?: return
        receipts.value = receipts.value + (key to merged)
    }

    fun received(conversation: String, messages: List<JsonElement>, session: Long = Auth.generation) {
        if (!valid(session)) return
        val user = Auth.user.id ?: return
        for (message in messages) {
            val id = message.id ?: continue
            mergeReceipt(conversation, id, message["receipt"])
            if (ChatState.canDeliver(message, user)) pending.getOrPut(conversation) { linkedSetOf() }.add(id)
        }
        savePending()
        flush()
    }

    fun viewing(conversation: String?) {
        visibleConversation = conversation
        if (conversation == null) reads.clear()
    }

    fun readVisible(conversation: String, throughMessageId: String, session: Long, createdAt: String? = null) {
        if (!valid(session) || !Push.foreground || visibleConversation != conversation || Nav.stack.lastOrNull()?.route?.path != "/chat/$conversation") return
        val acked = ackedReads[conversation]
        if (acked != null && !ChatState.isNewerBoundary(acked.createdAt, acked.id, createdAt, throughMessageId)) return
        val queued = reads[conversation]
        if (queued != null && !ChatState.isNewerBoundary(queued.createdAt, queued.id, createdAt, throughMessageId)) return
        reads[conversation] = ReadTarget(throughMessageId, createdAt)
        flush()
    }

    fun foreground() { refresh(); flush() }
    suspend fun awaitReceipts() { flushJob?.join() }

    private fun flush() {
        if (Auth.user.id == null || flushJob?.isActive == true) return
        val session = Auth.generation
        flushJob = scope.launch {
            var failures = 0
            while (valid(session) && (pending.isNotEmpty() || reads.isNotEmpty())) {
                try {
                    pending.entries.firstOrNull()?.let { (conversation, ids) ->
                        val batch = ids.take(100)
                        try {
                            val result = request(session, "POST", "/chat/conversations/${oid(conversation)}/delivered", jsonOf("messageIds" to batch))
                            requireSession(session)
                            result["receipts"].list.forEach { r -> r["messageId"].str?.let { mergeReceipt(conversation, it, r["receipt"]) } }
                            ids.removeAll(batch.toSet())
                        } catch (e: ApiException) {
                            requireSession(session)
                            if (e.status !in listOf(403, 404, 422)) throw e
                            // A deleted/ineligible message must not discard receipt
                            // evidence for the other valid records in this batch.
                            for (messageId in batch) {
                                try {
                                    val result = request(session, "POST", "/chat/conversations/${oid(conversation)}/delivered", jsonOf("messageIds" to listOf(messageId)))
                                    result["receipts"].list.forEach { r -> r["messageId"].str?.let { mergeReceipt(conversation, it, r["receipt"]) } }
                                } catch (single: ApiException) {
                                    requireSession(session)
                                    if (single.status !in listOf(403, 404, 422)) throw single
                                }
                                ids.remove(messageId)
                                savePending()
                            }
                        }
                        if (ids.isEmpty()) pending.remove(conversation)
                        savePending()
                    }
                    reads.entries.firstOrNull()?.let { (conversation, target) ->
                        if (Push.foreground && visibleConversation == conversation && Nav.stack.lastOrNull()?.route?.path == "/chat/$conversation") {
                            try {
                                request(session, "PATCH", "/chat/conversations/${oid(conversation)}/read", jsonOf("throughMessageId" to target.id))
                                requireSession(session)
                                val prev = ackedReads[conversation]
                                if (prev == null || ChatState.isNewerBoundary(prev.createdAt, prev.id, target.createdAt, target.id)) {
                                    ackedReads[conversation] = target
                                }
                                refresh()
                                QueryClient.invalidate("Chat")
                            } catch (e: ApiException) {
                                requireSession(session)
                                if (e.status !in listOf(403, 404, 422)) throw e
                            }
                        }
                        if (reads[conversation] == target) reads.remove(conversation)
                    }
                    failures = 0
                } catch (e: CancellationException) { throw e } catch (_: Exception) {
                    if (++failures >= 3) break // retain for reconnect/foreground retry
                    delay(500L shl failures)
                }
            }
        }
    }

    fun onEvent(event: Realtime.Event) {
        if (!valid(event.session)) return
        val p = event.args.firstOrNull()
        val conversation = p["conversationId"].str
        when (event.name) {
            "connect" -> foreground()
            "chat:message" -> {
                refresh()
                if (conversation != null) p["message"]?.let {
                    received(conversation, listOf(it), event.session)
                    ChatAlerts.socket(conversation, it, event.session)
                }
            }
            "chat:receipt" -> if (conversation != null) p["messageId"].str?.let { mergeReceipt(conversation, it, p["receipt"]) }
            "chat:unread", "chat:read", "chat:conversation", "chat:messageDeleted" -> refresh()
        }
    }
}
