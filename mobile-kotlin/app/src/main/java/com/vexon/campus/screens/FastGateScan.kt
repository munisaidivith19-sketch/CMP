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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalTime
import java.time.format.DateTimeFormatter

private data class FastScan(val id: String, val outcome: String, val message: String, val name: String? = null, val roll: String? = null, val direction: String? = null, val at: LocalTime = LocalTime.now())

private val TIME = DateTimeFormatter.ofPattern("HH:mm:ss")

/**
 * Supermarket-style gate scanning: the camera stays on and every QR shown to
 * it is verified AND recorded in one server call (exit for a gate pass QR,
 * return for a Return QR). No Verify / Confirm taps. The server decides each
 * result; each scan has its own id, so a retry after a dropped connection
 * can never record twice.
 */
@Composable
fun FastGateScan(open: Boolean, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val items = remember { mutableStateListOf<FastScan>() }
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
        flash = outcome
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
        while (items.size > 12) items.removeAt(items.lastIndex)
        scope.launch {
            var attempt = 0
            while (true) {
                try {
                    val r = Api.submitGateScan(id, payload)
                    val pending = r["pending"].bool
                    val outcome = if (pending) "failed" else r["outcome"].str ?: "failed"
                    val s = r["student"]
                    replace(id, FastScan(id, outcome, if (pending) "Still checking — look the student up before letting them pass." else r["message"].str ?: "", s["name"].str, s["rollNo"].str, r["direction"].str))
                    show(outcome)
                    return@launch
                } catch (e: Throwable) {
                    val retry = (e is ApiException && (e.isNetwork || e.status >= 500)) && attempt < 2
                    if (retry) { attempt += 1; continue } // same scanId: recorded at most once
                    val msg = if (e is ApiException && e.status == 429) "Too many scans at once — wait a second and scan again." else errMsg(e, "Not sent — scan again.")
                    replace(id, FastScan(id, "failed", msg))
                    show("failed")
                    return@launch
                }
            }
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
        val ok = items.count { it.outcome == "success" }
        val rep = items.count { it.outcome == "duplicate" }
        val bad = items.count { it.outcome == "rejected" || it.outcome == "failed" }
        Text("$ok recorded · $rep repeat · $bad refused", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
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
        "duplicate" -> Color(0xE6B45309)
        "sending" -> Color(0xB3000000)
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
