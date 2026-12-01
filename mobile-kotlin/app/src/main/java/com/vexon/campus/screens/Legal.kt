package com.vexon.campus.screens

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Policy
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.vexon.campus.BuildConfig
import com.vexon.campus.core.Api
import com.vexon.campus.core.CrashReporter
import com.vexon.campus.core.Legal
import com.vexon.campus.core.get
import com.vexon.campus.core.int
import com.vexon.campus.core.str
import com.vexon.campus.nav.Nav
import com.vexon.campus.ui.Body
import com.vexon.campus.ui.Button
import com.vexon.campus.ui.C
import com.vexon.campus.ui.Card
import com.vexon.campus.ui.H2
import com.vexon.campus.ui.Header
import com.vexon.campus.ui.InfoRow
import com.vexon.campus.ui.MarkdownText
import com.vexon.campus.ui.QueryContent
import com.vexon.campus.ui.RowCard
import com.vexon.campus.ui.Screen
import com.vexon.campus.ui.SectionTitle
import com.vexon.campus.ui.Small
import com.vexon.campus.ui.Strong
import com.vexon.campus.ui.Variant
import kotlinx.serialization.json.JsonElement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Checkbox
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import com.vexon.campus.core.ApiException
import com.vexon.campus.core.Auth
import com.vexon.campus.core.QueryClient
import com.vexon.campus.core.errMsg
import com.vexon.campus.core.rememberMutation
import com.vexon.campus.ui.Dialogs
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/* ── Terms and Conditions / Privacy Policy / About the App ─────────── */

/** The profile's "About the App" section: exactly the three entries in [Legal.ABOUT_ENTRIES]. */
@Composable
fun AboutTheAppSection() {
    SectionTitle("About the App")
    Legal.ABOUT_ENTRIES.forEach { entry ->
        val icon = when (entry.path) {
            "/terms" -> Icons.Rounded.Description
            "/privacy-policy" -> Icons.Rounded.Policy
            else -> Icons.Rounded.Info
        }
        RowCard(Wide, onClick = { Nav.push(entry.path) }) {
            Icon(icon, null, Modifier.size(20.dp), tint = C.primary)
            Strong(entry.label, Modifier.weight(1f))
        }
    }
}

/** One policy's published text, version and effective date. Rendered as plain text (MarkdownText), never HTML. */
@Composable
private fun PolicyBody(doc: JsonElement) {
    Card(Wide, gap = 10.dp) {
        H2(doc["title"].str, Modifier.semantics { heading() })
        Small("Version ${doc["version"].int ?: "—"} · Effective ${Legal.formatEffective(doc["effectiveAt"].str)}", color = C.muted)
        MarkdownText(doc["content"].str)
    }
}

@Composable
fun PolicyScreen(policyId: String) {
    val q = Api.legalPolicy(policyId)
    Screen(refreshing = q.isFetching, onRefresh = { q.refetch() }) {
        Header(if (policyId == Legal.TERMS) "Terms and Conditions" else "Privacy Policy", back = true, titleMaxLines = 2)
        QueryContent(q) { PolicyBody(it) }
    }
}

@Composable
fun AboutAppScreen() {
    Screen {
        Header("About the App", back = true)
        Card(Wide, gap = 8.dp) {
            H2(Legal.APP_NAME)
            Body(
                "${Legal.APP_NAME} is the campus platform of ${Legal.INSTITUTION}. It brings attendance, timetables, announcements, events and clubs, " +
                    "gate passes, hostel and transport information, complaints, chat and study tools together for students, faculty and staff on the web, Android and iOS."
            )
        }
        Card(Wide) {
            InfoRow("Application", Legal.APP_NAME)
            InfoRow("Version", "${BuildConfig.VERSION_NAME} (Android)")
            InfoRow("Institution", Legal.INSTITUTION)
            // Not shown as a link until the College confirms its official address.
            InfoRow("Official website", "To be announced by the College")
        }
        Button("Terms and Conditions", { Nav.push("/terms") }, Wide, variant = Variant.Outline, icon = Icons.Rounded.Description)
        Button("Privacy Policy", { Nav.push("/privacy-policy") }, Wide, variant = Variant.Outline, icon = Icons.Rounded.Policy)
        // Debug builds only (BuildConfig.DEBUG is a constant, so R8 removes this from release).
        if (BuildConfig.DEBUG && CrashReporter.enabled) {
            Button("Test Crash", { CrashReporter.testCrash() }, Wide, variant = Variant.Ghost)
        }
    }
}

/**
 * First sign-in of a new chairman, AO, faculty or principal account: their
 * edition of the Terms must be accepted before anything else, even choosing a
 * password. Shown instead of the whole app, once. The server refuses every
 * other API until then (firstSignInTermsGate).
 */
@Composable
fun TermsAcceptanceRequiredScreen() {
    val q = Api.legalPolicy(Legal.TERMS)
    val accept = rememberMutation()
    val scope = rememberCoroutineScope()
    var agreed by remember { mutableStateOf(false) }
    var signingOut by remember { mutableStateOf(false) }
    Screen(refreshing = q.isFetching, onRefresh = { q.refetch() }) {
        Header("Terms and Conditions", titleMaxLines = 2)
        Body("This is a one-time step for your new account. Please read and agree to the Terms and Conditions. After that, you will set your own password and enter the app.")
        QueryContent(q) { doc ->
            PolicyBody(doc)
            Card(Wide, gap = 12.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = agreed, onCheckedChange = { agreed = it })
                    Body("I have read and agree to the Terms and Conditions.", Modifier.padding(start = 4.dp))
                }
                Button("Agree and continue", {
                    accept.launch(onError = { e ->
                        // A newer version was published while reading: show it and ask again.
                        if (e is ApiException && e.data["code"].str == "POLICY_VERSION_CHANGED") {
                            agreed = false
                            QueryClient.invalidate("LegalPolicy")
                        }
                        Dialogs.alert("Could not continue", errMsg(e))
                    }) {
                        val legal = Api.acceptTerms(doc["version"].int ?: 0)
                        val user = Auth.user as? JsonObject
                        if (user != null) Auth.setUser(JsonObject(user + ("legal" to legal)))
                    }
                }, Wide, loading = accept.isLoading, enabled = agreed)
            }
        }
        Button("Sign out", {
            signingOut = true
            scope.launch { try { signOutThisDevice() } finally { signingOut = false } }
        }, variant = Variant.Ghost, loading = signingOut)
    }
}
