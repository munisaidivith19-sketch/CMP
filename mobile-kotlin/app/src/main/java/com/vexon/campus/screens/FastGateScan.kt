package com.vexon.campus.screens

import android.media.AudioManager
import android.media.ToneGenerator
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vexon.campus.core.Api
import com.vexon.campus.core.ApiException
import com.vexon.campus.core.GateQr
import com.vexon.campus.core.QueryClient
import com.vexon.campus.core.bool
import com.vexon.campus.core.errMsg
import com.vexon.campus.core.get
import com.vexon.campus.core.str
import com.vexon.campus.ui.QrScanner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalTime
import java.time.format.DateTimeFormatter

private data class FastScan(val id: String, val outcome: String, val message: String, val name: String? = null, val roll: String? = null, val direction: String? = null, val at: LocalTime = LocalTime.now())

/** Rows kept on screen; the counters cover every scan since the scanner was opened. */
private const val KEEP_ROWS = 12
private val UNFINISHED = setOf("sending", "checking")

private val TIME = DateTimeFormatter.ofPattern("HH:mm:ss")

/** Pauses between asks while a scan's result is unclear (about a minute in all). */
private val CONFIRM_WAITS_MS = longArrayOf(0, 1_000, 2_000, 4_000, 8_000, 15_000, 30_000)

/**
 * Supermarket-style gate scanning: the camera stays on and every QR shown to
 * it is verified AND recorded in one server call (exit for a gate pass QR,
 * return for a Return QR). No Verify / Confirm taps. The server decides each
 * result; each scan has its own id, so a retry after a dropped connection
 * can never record twice (and the server answers a re-scan of the same
 * student at the same gate within a minute with the earlier result).
 *
 * When the answer is unclear (no connection, timeout, server busy or still
 * finishing), the row says "Checking…" and the same scan is asked again for
 * about a minute. Only a clear answer from the server ends it; after that
 * minute the guard is told to check the student's pass, never "scan again".
 */
@Composable
fun FastGateScan(open: Boolean, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<FastScan>() }
    val totals = remember { mutableStateMapOf<String, Int>() } // finished scans by outcome
    var flash by remember { mutableStateOf<String?>(null) }
    var flashSeq by remember { mutableStateOf(0) }
    val tone = remember { runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) }.getOrNull() }
    DisposableEffect(Unit) { onDispose { tone?.release() } }

    fun show(outcome: String) {
        runCatching {
            when (outcome) {
                "success" -> tone?.startTone(ToneGenerator.TONE_PROP_BEEP, 90)
                "duplicate" -> tone?.startTone(ToneGenerator.TONE_PROP_BEEP2, 160)
                else -> tone?.startTone(ToneGenerator.TONE_SUP_ERROR, 300)
            }
        }
        totals[outcome] = (totals[outcome] ?: 0) + 1
        flash = if (outcome == "unknown") "failed" else outcome
        val mine = ++flashSeq
        scope.launch { delay(450); if (flashSeq == mine) flash = null }
    }

    fun replace(id: String, next: FastScan) {
        val i = items.indexOfFirst { it.id == id }
        if (i >= 0) items[i] = next
    }

    fun send(payload: String) {
        val id = GateQr.newScanId()
        items.add(0, FastScan(id, "sending", "Checking…"))
        // A scan still waiting for its answer is never dropped from the list.
        while (items.size > KEEP_ROWS) {
            val oldest = items.indexOfLast { it.outcome !in UNFINISHED }
            if (oldest < 0) break
            items.removeAt(oldest)
        }
        scope.launch {
            // Same scanId every time, so the server records this scan at most once.
            for (wait in CONFIRM_WAITS_MS) {
                if (wait > 0) delay(wait)
                try {
                    val r = Api.submitGateScan(id, payload)
                    if (r["pending"].bool) {
                        // The server is still finishing this scan: ask again shortly.
                        replace(id, FastScan(id, "checking", "Checking with the server…"))
                        continue
                    }
                    val outcome = r["outcome"].str ?: "failed"
                    val s = r["student"]
                    replace(id, FastScan(id, outcome, r["message"].str ?: "", s["name"].str, s["rollNo"].str, r["direction"].str))
                    show(outcome)
                    return@launch
                } catch (e: CancellationException) {
                    throw e // the scanner was closed: stop quietly
                } catch (e: Exception) {
                    val unclear = e is ApiException && (e.isNetwork || e.status >= 500 || e.status == 429)
                    if (!unclear) {
                        // A clear refusal (e.g. signed out, not allowed): nothing was recorded.
                        replace(id, FastScan(id, "failed", errMsg(e, "This scan was not recorded.")))
                        show("failed")
                        return@launch
                    }
                    replace(id, FastScan(id, "checking", "Checking with the server…"))
                }
            }
            replace(id, FastScan(id, "unknown", "Could not confirm — check this student's gate pass before letting them pass."))
            show("unknown")
        }
    }

    QrScanner(
        open,
        {
            QueryClient.invalidate("GatePass")
            onClose()
        },
        { value -> send(value) },
        title = "Fast scan — exit & return",
        continuous = true,
        flash = flash,
    ) {
        val ok = totals["success"] ?: 0
        val rep = totals["duplicate"] ?: 0
        val bad = (totals["rejected"] ?: 0) + (totals["failed"] ?: 0)
        val open = items.count { it.outcome in UNFINISHED }
        val unsure = totals["unknown"] ?: 0
        Text("$ok recorded · $rep repeat · $bad refused" + (if (open > 0) " · $open checking" else "") + (if (unsure > 0) " · $unsure not confirmed" else ""), color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(RoundedCornerShape(50)).background(Color(0x99000000)).padding(horizontal = 12.dp, vertical = 4.dp))
        if (items.isNotEmpty()) {
            Column(Modifier.fillMaxWidth().heightIn(max = 230.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items.forEachIndexed { i, it -> ScanRow(it, big = i == 0) }
            }
        }
    }
}

@Composable
private fun ScanRow(item: FastScan, big: Boolean) {
    val bg = when (item.outcome) {
        "success" -> Color(0xE6047857)
        "duplicate", "unknown" -> Color(0xE6B45309)
        "sending", "checking" -> Color(0xB3000000)
        else -> Color(0xE6BE123C)
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(bg).padding(horizontal = 12.dp, vertical = if (big) 10.dp else 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            val title = if (item.name != null) listOfNotNull(item.name, item.roll).joinToString(" · ") else item.message
            Text(title, color = Color.White, fontSize = if (big) 16.sp else 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (item.name != null) Text(item.message, color = Color(0xE6FFFFFF), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (item.outcome == "success") {
            Text(if (item.direction == "in") "IN" else "OUT", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = if (big) 15.sp else 11.sp,
                modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Color(0x33FFFFFF)).padding(horizontal = 8.dp, vertical = 2.dp))
        }
        Text(item.at.format(TIME), color = Color(0xB3FFFFFF), fontSize = 10.sp)
    }
}
