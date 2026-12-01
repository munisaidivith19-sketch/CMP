package com.vexon.campus

import com.vexon.campus.push.Push
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Notification taps open only known app screens, on the right channel. */
class PushLinkTest {
    @Test
    fun knownScreensOpenAsIs() {
        assertEquals("/attendance", Push.safeLink("/attendance"))
        assertEquals("/gate-pass/abc123", Push.safeLink("/gate-pass/abc123"))
        assertEquals("/chat/abc", Push.safeLink("/chat/abc"))
        assertEquals("/attendance?tab=staff", Push.safeLink("/attendance?tab=staff"))
        assertEquals("/transport?bus=abc&stop=def", Push.safeLink("/transport?bus=abc&stop=def"))
    }

    @Test
    fun anythingElseFallsBackToTheNotificationList() {
        assertEquals("/notifications", Push.safeLink(null))
        assertEquals("/notifications", Push.safeLink(""))
        assertEquals("/notifications", Push.safeLink("https://evil.example/login"))
        assertEquals("/notifications", Push.safeLink("//evil.example"))
        assertEquals("/notifications", Push.safeLink("/admin/users"))
        assertEquals("/notifications", Push.safeLink("/attendance/../admin"))
        assertEquals("/notifications", Push.safeLink("/attendancex"))
    }

    @Test
    fun outsideLinksOpenOnlyKnownScreens() {
        // vexon://gate-pass/abc → host "gate-pass", path "/abc"
        assertEquals("/gate-pass/abc", Push.externalLink("gate-pass", "/abc", null))
        assertEquals("/attendance", Push.externalLink("attendance", "", null))
        assertEquals("/transport?bus=abc", Push.externalLink("transport", null, "bus=abc"))
        assertEquals("/notifications", Push.externalLink("notifications", null, null))
    }

    @Test
    fun outsideLinksToUnknownPlacesAreIgnored() {
        assertNull(Push.externalLink(null, null, null))                 // vexon://
        assertNull(Push.externalLink("admin", "/users", null))          // not an allowed screen
        assertNull(Push.externalLink("settings", "/security", null))
        assertNull(Push.externalLink("attendancex", null, null))
        assertNull(Push.externalLink("gate-pass", "/../admin", null))   // traversal
        assertNull(Push.externalLink("evil.example", "/login", null))
        assertNull(Push.externalLink("chat", null, "x=../admin"))      // traversal in the query
    }

    @Test
    fun anIdFromALinkNeverReachesTheServerUnchecked() {
        // vexon://gate-pass/%2E%2E decodes to ".."; the API path builder refuses it.
        assertEquals("/gate-pass/%2E%2E", Push.externalLink("gate-pass", "/%2E%2E", null))
        assertEquals(com.vexon.campus.core.ApiPath.INVALID, com.vexon.campus.core.ApiPath.oid(".."))
        assertNull(com.vexon.campus.core.ApiPath.url("https://tech.jnn.edu.in", "/gate-pass/.."))
    }

    @Test
    fun categoriesMapToTheirPopUpChannels() {
        assertEquals("alerts", Push.channelFor("sos"))
        assertEquals("alerts", Push.channelFor("gate_pass"))
        assertEquals("classes", Push.channelFor("reminder"))
        assertEquals("classes", Push.channelFor("substitute"))
        assertEquals("messages_popup", Push.channelFor("chat"))
        assertEquals("updates_popup", Push.channelFor("attendance"))
        assertEquals("updates_popup", Push.channelFor(null))
    }
}
