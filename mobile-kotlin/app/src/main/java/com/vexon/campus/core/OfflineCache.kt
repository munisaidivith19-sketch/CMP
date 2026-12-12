package com.vexon.campus.core

import android.content.Context
import kotlinx.serialization.json.JsonElement
import java.io.File
import java.security.MessageDigest

/**
 * Lightweight JSON disk cache for essential GET queries (Stale-While-Revalidate).
 * Capped at 12 MB with automatic oldest-entry eviction, and wiped completely on sign-out.
 */
object OfflineCache {
    data class CachedEntry(val json: JsonElement, val savedAtMs: Long)

    private const val MAX_BYTES = 12L * 1024L * 1024L
    private const val META_PREFIX = "meta_"
    private var dir: File? = null

    private val CACHEABLE_PREFIXES = listOf(
        "/dashboard",
        "/auth/me",
        "/timetable",
        "/gate-pass",
        "/exams",
        "/holidays",
        "/announcements",
        "/chat/conversations",
        "/attendance",
    )

    fun init(context: Context) {
        dir = File(context.applicationContext.filesDir, "offline_cache").apply { mkdirs() }
    }

    fun isCacheable(key: String): Boolean {
        val path = key.substringBefore('?')
        return CACHEABLE_PREFIXES.any { path.startsWith(it) }
    }

    fun read(key: String): CachedEntry? {
        val root = dir ?: return null
        if (!isCacheable(key)) return null
        val file = File(root, "${hash(key)}.json")
        if (!file.isFile) return null
        return runCatching {
            val raw = file.readText()
            val parsed = parseJson(raw) ?: return null
            CachedEntry(parsed, file.lastModified())
        }.getOrNull()
    }

    fun write(key: String, json: JsonElement) {
        val root = dir ?: return
        if (!isCacheable(key)) return
        runCatching {
            val file = File(root, "${hash(key)}.json")
            file.writeText(json.toString())
            file.setLastModified(System.currentTimeMillis())
            trimIfNeeded(root)
        }
    }

    fun clearAll() {
        val root = dir ?: return
        runCatching {
            root.listFiles()?.forEach { it.delete() }
        }
    }

    private fun trimIfNeeded(root: File) {
        val files = root.listFiles()?.filter { it.isFile && !it.name.startsWith(META_PREFIX) } ?: return
        var total = files.sumOf { it.length() }
        if (total <= MAX_BYTES) return
        files.sortedBy { it.lastModified() }.forEach { f ->
            if (total <= MAX_BYTES) return
            val len = f.length()
            if (f.delete()) total -= len
        }
    }

    private fun hash(s: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(s.toByteArray())
        return bytes.joinToString("") { "%02x".format(it) }.take(32)
    }
}
