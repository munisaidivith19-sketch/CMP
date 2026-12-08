package com.vexon.campus.core

import kotlinx.serialization.json.JsonElement
import java.security.MessageDigest

/** Phase 1 aggregates are authoritative, including group and legacy rules. */
object ChatState {
    private val ranks = mapOf("unknown" to 0, "sent" to 1, "delivered" to 2, "read" to 3)
    fun state(receipt: JsonElement?): String = receipt["state"].str?.takeIf { it in ranks } ?: "unknown"
    fun merge(old: JsonElement?, incoming: JsonElement?): JsonElement? = when {
        incoming == null -> old
        old == null -> incoming
        ranks.getValue(state(old)) > ranks.getValue(state(incoming)) -> old
        ranks.getValue(state(incoming)) > ranks.getValue(state(old)) -> incoming
        (old["readCount"].int ?: 0) > (incoming["readCount"].int ?: 0) -> old
        (old["deliveredCount"].int ?: 0) > (incoming["deliveredCount"].int ?: 0) -> old
        else -> incoming
    }
    fun unreadConversations(summary: JsonElement?): Int? = summary["conversations"].int?.coerceAtLeast(0)
    fun readBoundaryMessage(messages: List<JsonElement>, visibleIds: List<String>, foreground: Boolean, correctThread: Boolean): JsonElement? =
        if (!foreground || !correctThread) null else messages.filter { it.id in visibleIds }
            .maxWithOrNull(compareBy<JsonElement> { it["createdAt"].str }.thenBy { it.id })
    fun readBoundary(messages: List<JsonElement>, visibleIds: List<String>, foreground: Boolean, correctThread: Boolean): String? =
        readBoundaryMessage(messages, visibleIds, foreground, correctThread)?.id
    fun isNewerBoundary(ackedCreatedAt: String?, ackedId: String?, candidateCreatedAt: String?, candidateId: String): Boolean {
        if (ackedId == null) return true
        if (ackedId == candidateId) return false
        val cmp = compareValuesBy(
            candidateCreatedAt to candidateId,
            ackedCreatedAt to ackedId,
            { it.first },
            { it.second },
        )
        return cmp > 0
    }
    fun canDeliver(message: JsonElement?, userId: String): Boolean =
        ApiPath.isObjectId(message.id.orEmpty()) && message["sender"].id != null && message["sender"].id != userId &&
            message["deletedAt"] == null && message["receiptEligible"].boolOrNull != false

    fun cacheKey(userId: String, conversationId: String, envelope: JsonElement): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(envelope.toString().toByteArray())
        return "$userId|$conversationId|" + digest.joinToString("") { "%02x".format(it) }
    }
    fun preview(text: String?, allowed: Boolean): String =
        text?.takeIf { allowed && it.isNotBlank() && it != E2e.PENDING && it != E2e.NO_KEY && it != E2e.FAILED }?.take(200) ?: "New message"
}

/** An event during a fetch invalidates that response; its successor is fetched before display. */
class ChatUnreadTracker {
    data class Ticket(val session: Long, val revision: Long)
    private var session = 0L
    private var revision = 0L
    var count: Int? = null
        private set
    fun reset(session: Long) { this.session = session; revision++; count = null }
    fun invalidate() { revision++ }
    fun ticket() = Ticket(session, revision)
    fun accept(ticket: Ticket, summary: JsonElement?): Boolean {
        if (ticket != this.ticket()) return false
        count = ChatState.unreadConversations(summary)
        return true
    }
}

enum class ChatAlertSurface { NONE, BANNER, SYSTEM }
fun chatAlertSurface(validSession: Boolean, enabled: Boolean, foreground: Boolean, sameThread: Boolean): ChatAlertSurface = when {
    !validSession || !enabled || (foreground && sameThread) -> ChatAlertSurface.NONE
    foreground -> ChatAlertSurface.BANNER
    else -> ChatAlertSurface.SYSTEM
}

/** Duplicate socket/push arrivals share one claim; stores identifiers, never text. */
class ChatAlertClaims(private val limit: Int = 500) {
    private val seen = LinkedHashSet<String>()
    @Synchronized fun claim(key: String): Boolean {
        if (!seen.add(key)) return false
        while (seen.size > limit) seen.remove(seen.first())
        return true
    }
    @Synchronized fun clear() = seen.clear()
}
