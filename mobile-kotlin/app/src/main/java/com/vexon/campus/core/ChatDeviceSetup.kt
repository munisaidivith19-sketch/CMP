package com.vexon.campus.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async

/** Share setup within a session, but allow a new attempt after any failed job. */
class ChatDeviceSetup<T>(private val scope: CoroutineScope) {
    private var owner: String? = null
    private var pending: Deferred<T>? = null

    suspend fun get(session: String, setup: suspend () -> T): T {
        val job = synchronized(this) {
            if (owner != session || pending == null || pending?.isCancelled == true) {
                pending?.cancel()
                owner = session
                pending = scope.async { setup() }
            }
            pending!!
        }
        return try { job.await() } catch (error: Exception) {
            // Cancellation of one waiter must not discard setup still used by another.
            if (job.isCompleted) synchronized(this) { if (pending === job) pending = null }
            throw error
        }
    }

    @Synchronized fun reset() { pending?.cancel(); pending = null; owner = null }
}
