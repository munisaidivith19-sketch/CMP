package com.vexon.campus.core

/**
 * Links that come from other people's content (job posts, achievement proof,
 * mentor profiles, skill-wallet projects, attachments) are opened in another
 * app. Only these schemes are allowed, so such a link can never deep-link
 * into an arbitrary installed app (payment, intent:, file:, content: …).
 */
object ExternalLink {
    private val ALLOWED = setOf("http", "https", "mailto", "tel", "geo")

    /** The trimmed link when it is safe to hand to ACTION_VIEW, else null. */
    fun safe(url: String?): String? {
        val u = url?.trim().orEmpty()
        if (u.isEmpty() || u.any { it.isISOControl() }) return null
        val colon = u.indexOf(':')
        if (colon <= 0) return null
        val scheme = u.substring(0, colon).lowercase()
        if (scheme !in ALLOWED) return null
        // Web links need a real host ("https://host…").
        if (scheme == "http" || scheme == "https") {
            val rest = u.substring(colon + 1)
            if (!rest.startsWith("//") || rest.length <= 2 || rest[2] == '/') return null
        }
        return u
    }
}
