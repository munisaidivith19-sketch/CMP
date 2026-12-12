package com.vexon.campus.core

import android.content.Context
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File

/**
 * Persistent queue for chat messages written while offline. Flushed automatically
 * when connectivity returns or the app comes to the foreground, and wiped on sign-out.
 */
object OfflineOutbox {
    private data class QueuedMsg(val conversationId: String, val text: String, val replyTo: String?, val createdAtMs: Long)

    private val mutex = Mutex()
    private val file: File by lazy { File(VexonAppFileRoot.dir, "offline_outbox.json") }

    private object VexonAppFileRoot {
        val dir: File get() = com.vexon.campus.VexonApp.instance.filesDir
    }

    suspend fun enqueue(conversationId: String, text: String, replyTo: String? = null) {
        mutex.withLock {
            val list = readLocked().toMutableList()
            list += QueuedMsg(conversationId, text, replyTo, System.currentTimeMillis())
            writeLocked(list.takeLast(50))
        }
    }

    suspend fun flush() {
        if (!NetworkState.isOnline.value || Auth.user == null) return
        val pending = mutex.withLock { readLocked() }
        if (pending.isEmpty()) return

        val remaining = mutableListOf<QueuedMsg>()
        var sentAny = false
        for (item in pending) {
            if (!NetworkState.isOnline.value) {
                remaining += item
                continue
            }
            val ok = runCatching {
                val extra = item.replyTo?.let { mapOf("replyTo" to it) } ?: emptyMap()
                val sent = E2e.send(item.conversationId, item.text, extra) { payload ->
                    Api.sendMessage(item.conversationId, payload)
                }
                ChatSync.received(item.conversationId, listOf(sent), Auth.generation)
            }.isSuccess
            if (ok) sentAny = true else remaining += item
        }

        mutex.withLock { writeLocked(remaining) }
        if (sentAny) QueryClient.invalidate("Chat")
    }

    fun clearAll() {
        runCatching { if (file.exists()) file.delete() }
    }

    private fun readLocked(): List<QueuedMsg> {
        if (!file.isFile) return emptyList()
        val arr = parseJson(runCatching { file.readText() }.getOrNull().orEmpty()) as? JsonArray ?: return emptyList()
        return arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val cid = obj["conversationId"].str ?: return@mapNotNull null
            val txt = obj["text"].str ?: return@mapNotNull null
            val reply = obj["replyTo"].text
            val at = obj["createdAtMs"]?.let { (it as? JsonPrimitive)?.content?.toLongOrNull() } ?: 0L
            QueuedMsg(cid, txt, reply, at)
        }
    }

    private fun writeLocked(list: List<QueuedMsg>) {
        runCatching {
            if (list.isEmpty()) {
                if (file.exists()) file.delete()
            } else {
                val arr = JsonArray(list.map {
                    jsonOf(
                        "conversationId" to it.conversationId,
                        "text" to it.text,
                        "replyTo" to it.replyTo,
                        "createdAtMs" to it.createdAtMs,
                    )
                })
                file.writeText(arr.toString())
            }
        }
    }
}
