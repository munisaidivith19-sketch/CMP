package com.vexon.campus

import com.vexon.campus.core.*
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.*
import org.junit.Test
import kotlinx.coroutines.*

class ChatPhase2Test {
    private val user = "6650a1b2c3d4e5f601234567"
    private val other = "6650a1b2c3d4e5f601234568"
    private fun message(n: Int) = jsonOf("_id" to "6650a1b2c3d4e5f6012345${n.toString().padStart(2, '0')}",
        "sender" to other, "createdAt" to "2026-12-04T10:00:00Z", "e2e" to jsonOf("ct" to "encrypted"))
    private fun summary(total: Int, conversations: Int) = jsonOf("total" to total, "conversations" to conversations)

    @Test fun failedSetupRetriesWithoutReplacingTheSavedKey() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val setup = ChatDeviceSetup<E2eCrypto.DeviceKey>(scope)
            val saved = E2eCrypto.newDeviceKey().copy(deviceId = "existing-device")
            var attempts = 0
            suspend fun register(): E2eCrypto.DeviceKey {
                if (++attempts == 1) throw java.io.IOException("offline")
                return saved
            }
            try { setup.get("account/session", ::register); fail("Expected registration failure") } catch (_: java.io.IOException) {}
            assertEquals(saved, setup.get("account/session", ::register))
            assertEquals(saved, setup.get("account/session", ::register))
            assertEquals(2, attempts)
            setup.reset()
            assertEquals(saved, setup.get("account/session2", ::register))
            assertEquals(3, attempts)
        } finally { scope.cancel() }
    }

    @Test fun accountSwitchCancelsOldPendingSetupAndKeepsNewSessionResult() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        try {
            val setup = ChatDeviceSetup<String>(scope)
            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            val old = scope.async { setup.get("account-A/session-1") { started.complete(Unit); release.await(); "old key" } }
            started.await()
            assertEquals("new key", setup.get("account-B/session-2") { "new key" })
            release.complete(Unit)
            try { old.await(); fail("Old account work must be cancelled") } catch (_: CancellationException) {}
            assertEquals("new key", setup.get("account-B/session-2") { error("Must reuse B's completed setup") })
        } finally { scope.cancel() }
    }

    @Test fun badgeCountsConversationsWithoutChangingRowMessageCounts() {
        val row = jsonOf("unreadCount" to 5)
        assertEquals(1, ChatState.unreadConversations(summary(5, 1)))
        assertEquals(5, row["unreadCount"].int)
        assertEquals(2, ChatState.unreadConversations(summary(25, 2)))
        assertNull(ChatState.unreadConversations(jsonOf("total" to 25)))
        assertEquals(0, ChatState.unreadConversations(summary(0, 0)))
    }

    @Test fun partialRemoteReadsAndReconnectUseLatestAuthoritativeSummary() {
        val tracker = ChatUnreadTracker()
        tracker.reset(1)
        assertTrue(tracker.accept(tracker.ticket(), summary(5, 1)))
        assertEquals(1, tracker.count)
        val inFlight = tracker.ticket()
        tracker.invalidate() // a remote read arrives during a fetch
        assertFalse(tracker.accept(inFlight, summary(0, 0)))
        assertTrue(tracker.accept(tracker.ticket(), summary(3, 1))) // partial read leaves one conversation
        repeat(3) { tracker.invalidate() } // duplicate socket/push updates never increment
        assertTrue(tracker.accept(tracker.ticket(), summary(3, 1)))
        assertEquals(1, tracker.count)
        tracker.invalidate() // reconnect after final read on web
        assertTrue(tracker.accept(tracker.ticket(), summary(0, 0)))
        assertEquals(0, tracker.count)
        val oldSession = tracker.ticket()
        tracker.reset(2)
        assertNull(tracker.count)
        assertFalse(tracker.accept(oldSession, summary(9, 2)))
    }

    @Test fun receiptsNeverDowngradeUnderReorderedEventsAndHistory() {
        val sent = jsonOf("state" to "sent", "deliveredCount" to 0, "readCount" to 0)
        val delivered = jsonOf("state" to "delivered", "deliveredCount" to 2, "readCount" to 1)
        val read = jsonOf("state" to "read", "deliveredCount" to 2, "readCount" to 2)
        var receipt: JsonElement? = sent
        for (update in listOf(delivered, sent, delivered, read, sent, delivered, read)) receipt = ChatState.merge(receipt, update)
        assertEquals("read", ChatState.state(receipt))
        assertEquals(delivered, ChatState.merge(delivered, sent))
        val legacy = jsonOf("state" to "unknown", "legacy" to true, "readCount" to 1)
        assertEquals("unknown", ChatState.state(ChatState.merge(null, legacy)))
        assertEquals("unknown", ChatState.state(null))
    }

    @Test fun actualEncryptedRecordsCanBeDeliveredButPushIdsCannot() {
        assertTrue(ChatState.canDeliver(message(1), user)) // decryptability is irrelevant
        assertFalse(ChatState.canDeliver(jsonOf("messageId" to message(1).id), user))
        assertFalse(ChatState.canDeliver(message(1).with("sender" to user), user))
        assertFalse(ChatState.canDeliver(message(1).with("receiptEligible" to false), user))
        assertFalse(ChatState.canDeliver(message(1).with("deletedAt" to "now"), user))
    }

    @Test fun readBoundaryOnlyCoversVisibleMessagesInTheForegroundThread() {
        val records = listOf(message(1), message(2), message(3))
        assertEquals(message(2).id, ChatState.readBoundary(records, listOf(message(1).id!!, message(2).id!!), true, true))
        assertNull(ChatState.readBoundary(records, listOf(message(3).id!!), false, true))
        assertNull(ChatState.readBoundary(records, listOf(message(3).id!!), true, false))
        assertNull(ChatState.readBoundary(emptyList(), listOf(message(3).id!!), true, true))
        assertNull(ChatState.readBoundary(records, emptyList(), true, true)) // preview fetch alone
    }

    @Test fun previewsRespectSettingsAndDeduplicateBothTransports() {
        assertEquals(ChatAlertSurface.BANNER, chatAlertSurface(true, true, true, false))
        assertEquals(ChatAlertSurface.SYSTEM, chatAlertSurface(true, true, false, false))
        assertEquals(ChatAlertSurface.NONE, chatAlertSurface(true, true, true, true))
        assertEquals(ChatAlertSurface.NONE, chatAlertSurface(false, true, true, false))
        assertEquals(ChatAlertSurface.NONE, chatAlertSurface(true, false, false, false))
        assertEquals("Hello", ChatState.preview("Hello", true))
        for (text in listOf(null, "", E2e.FAILED, E2e.NO_KEY, E2e.PENDING)) assertEquals("New message", ChatState.preview(text, true))
        assertEquals("New message", ChatState.preview("private", false))
        val alerts = ChatAlertClaims()
        assertTrue(alerts.claim("account1/session1/chat/message"))
        assertFalse(alerts.claim("account1/session1/chat/message"))
        assertTrue(alerts.claim("account2/session2/chat/message"))
        alerts.clear()
        assertTrue(alerts.claim("account1/session3/chat/message"))
    }

    @Test fun cachedFailureCannotMaskAnotherEnvelopeOrAccount() {
        val missing = jsonOf("epk" to "e", "iv" to "i", "keys" to emptyList<String>())
        val complete = missing.with("keys" to listOf(jsonOf("d" to "device", "wk" to "wrapped")))
        assertNotEquals(ChatState.cacheKey(user, "chat", missing), ChatState.cacheKey(user, "chat", complete))
        assertNotEquals(ChatState.cacheKey(user, "chat", complete), ChatState.cacheKey(other, "chat", complete))
        assertNotEquals(ChatState.cacheKey(user, "chat", complete), ChatState.cacheKey(user, "another", complete))
    }

    @Test fun savedIdentityReadsHistoryAfterRelaunchAndNewDeviceOnlyReadsFutureMessages() {
        val original = E2eCrypto.newDeviceKey().copy(deviceId = "saved-device")
        val envelope = E2eCrypto.encrypt("chat", "saved history", listOf(E2eCrypto.Recipient(original.deviceId!!, original.publicSpki)))
        // Same SecureStore fields reconstituted; no process-memory plaintext cache.
        val persisted = jsonOf("deviceId" to original.deviceId, "privateKey" to original.privatePkcs8, "publicKey" to original.publicSpki).toString()
        val restored = parseJson(persisted)!!
        assertEquals("saved history", E2eCrypto.decrypt("chat", envelope, restored["deviceId"].str!!, restored["privateKey"].str!!))
        val newcomer = E2eCrypto.newDeviceKey().copy(deviceId = "new-device")
        assertThrows(E2eCrypto.NoKeyForDevice::class.java) { E2eCrypto.decrypt("chat", envelope, newcomer.deviceId!!, newcomer.privatePkcs8) }
        val next = E2eCrypto.encrypt("chat", "next", listOf(original, newcomer).map { E2eCrypto.Recipient(it.deviceId!!, it.publicSpki) })
        assertEquals("next", E2eCrypto.decrypt("chat", next, newcomer.deviceId!!, newcomer.privatePkcs8))
    }

    @Test fun monotonicReadBoundaryAndRankMergeAndAvatarFallback() {
        val olderDelivered = jsonOf("state" to "delivered", "deliveredCount" to 3, "readCount" to 2)
        val read = jsonOf("state" to "read", "deliveredCount" to 1, "readCount" to 1)
        assertEquals("read", ChatState.state(ChatState.merge(olderDelivered, read)))

        assertTrue(ChatState.isNewerBoundary(null, null, "2026-12-04T10:00:00Z", message(1).id!!))
        assertFalse(ChatState.isNewerBoundary("2026-12-04T10:00:00Z", message(2).id!!, "2026-12-04T10:00:00Z", message(1).id!!))
        assertFalse(ChatState.isNewerBoundary("2026-12-04T10:00:00Z", message(2).id!!, "2026-12-04T10:00:00Z", message(2).id!!))
        assertTrue(ChatState.isNewerBoundary("2026-12-04T10:00:00Z", message(2).id!!, "2026-12-04T10:00:00Z", message(3).id!!))
        assertTrue(ChatState.isNewerBoundary("2026-12-04T10:00:00Z", message(3).id!!, "2026-12-04T10:01:00Z", message(1).id!!))

        assertNotNull(ServerConfig.assetUrl("/uploads/avatar.png"))
        assertNotNull(ServerConfig.assetUrl("https://cdn.example.com/avatar.png"))
        assertNull(ServerConfig.assetUrl(null))
        assertNull(ServerConfig.assetUrl("   "))
        assertNull(ServerConfig.assetUrl("//evil.example/avatar.png"))
    }
}
