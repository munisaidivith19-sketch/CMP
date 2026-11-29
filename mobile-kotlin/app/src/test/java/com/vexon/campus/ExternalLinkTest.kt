package com.vexon.campus

import com.vexon.campus.core.ExternalLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ExternalLinkTest {
    @Test
    fun allowsWebMailPhoneAndMapLinks() {
        assertEquals("https://example.com/job", ExternalLink.safe(" https://example.com/job "))
        assertEquals("HTTP://example.com", ExternalLink.safe("HTTP://example.com"))
        assertEquals("mailto:a@b.co", ExternalLink.safe("mailto:a@b.co"))
        assertEquals("tel:+911234567890", ExternalLink.safe("tel:+911234567890"))
        assertEquals("geo:1.0,2.0?q=1.0,2.0", ExternalLink.safe("geo:1.0,2.0?q=1.0,2.0"))
    }

    @Test
    fun rejectsOtherAppsAndLocalSchemes() {
        listOf(
            "intent://scan/#Intent;scheme=zxing;end",
            "upi://pay?pa=x@y&am=999",
            "file:///data/data/com.vexon.campus/shared_prefs/x.xml",
            "content://com.vexon.campus.provider/x",
            "javascript:alert(1)",
            "market://details?id=x",
            "vexon://gate-pass/1",
            "https:/no-host",
            "https:///path",
            "https://",
            "example.com",
            ":nothing",
            "https://ex\u0000ample.com",
            "",
            null,
        ).forEach { assertNull(it, ExternalLink.safe(it)) }
    }
}
