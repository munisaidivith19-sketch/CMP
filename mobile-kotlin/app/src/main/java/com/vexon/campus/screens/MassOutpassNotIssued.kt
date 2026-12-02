package com.vexon.campus.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.vexon.campus.core.Api
import com.vexon.campus.core.Fmt
import com.vexon.campus.core.get
import com.vexon.campus.core.int
import com.vexon.campus.core.list
import com.vexon.campus.core.str
import com.vexon.campus.ui.Badge
import com.vexon.campus.ui.C
import com.vexon.campus.ui.Card
import com.vexon.campus.ui.Small
import com.vexon.campus.ui.Strong
import com.vexon.campus.ui.Tone
import com.vexon.campus.ui.YEAR_LABELS
import kotlinx.serialization.json.JsonElement

/* ── Mass outpass: students not issued a pass, and why ──────────── */

/** Short label + colour per reason (same as the website). Failures come first. */
private val NOT_ISSUED = linkedMapOf(
    "create_failed" to ("Failed" to Tone.Danger),
    "invalid_record" to ("Failed: incomplete record" to Tone.Danger),
    "no_parent_phone" to ("No parent mobile" to Tone.Warning),
    "already_outside" to ("Already outside" to Tone.Info),
    "already_approved" to ("Already has a pass" to Tone.Neutral),
)
private val ORDER = NOT_ISSUED.keys.toList()

private fun reasonLabel(r: String?) = NOT_ISSUED[r]?.first ?: r.orEmpty()
private fun reasonTone(r: String?) = NOT_ISSUED[r]?.second ?: Tone.Neutral

private fun classLine(n: JsonElement): String = listOfNotNull(
    n["department"].str,
    n["year"].int?.let { YEAR_LABELS[it] ?: "Year $it" },
    n["section"].str?.let { "Sec $it" },
).joinToString(" · ")

/** Counts per reason, e.g. "2 · Failed  5 · No parent mobile". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NotIssuedSummary(entries: List<JsonElement>) {
    val counts = ORDER.map { r -> r to entries.count { it["reason"].str == r } }.filter { it.second > 0 }
    if (counts.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        counts.forEach { (r, c) -> Badge("$c · ${reasonLabel(r)}", reasonTone(r)) }
    }
}

/** Every student left out with the reason (staff also see the technical detail of a failure). */
@Composable
fun NotIssuedList(entries: List<JsonElement>) {
    val rows = entries.sortedWith(compareBy({ ORDER.indexOf(it["reason"].str) }, { it["rollNo"].str.orEmpty() }))
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        rows.forEach { n ->
            Card(Wide, gap = 4.dp) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(Modifier.weight(1f)) {
                        Strong(n["name"].str ?: "Student", maxLines = 1)
                        Small(listOfNotNull(n["rollNo"].str, classLine(n).ifBlank { null }).joinToString(" · "), color = C.muted, maxLines = 2)
                    }
                    Badge(reasonLabel(n["reason"].str), reasonTone(n["reason"].str))
                }
                Small(n["reasonText"].str)
                n["detail"].str?.let { Small("Detail: $it", color = C.roseText) }
            }
        }
    }
}

/**
 * Students left out of a recent mass outpass, on the gate pass screen. Staff see
 * their own scope (Principal: everyone, HOD: department, faculty: class); a
 * student sees a notice about themselves. Nothing shows when empty.
 */
@Composable
fun MassOutpassNotIssued(student: Boolean) {
    val q = Api.massOutpassNotIssued()
    val items = q.data["items"].list
    if (items.isEmpty()) return

    if (student) {
        items.forEach { mo ->
            mo["notIssued"].list.forEach { n ->
                Card(Wide, background = C.warningSoft, gap = 4.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Warning, null, Modifier.size(20.dp), tint = C.amberText)
                        Strong("No pass was issued for you in the mass outpass “${mo["description"].str.orEmpty()}”", Modifier.weight(1f))
                    }
                    Small(n["reasonText"].str)
                    Small("${Fmt.classDay(mo["fromDate"])} → ${Fmt.classDay(mo["toDate"])} · authorised ${Fmt.dateTime(mo["createdAt"])}", color = C.muted)
                }
            }
        }
        return
    }

    Card(Wide, gap = 12.dp) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Rounded.PersonOff, null, Modifier.size(20.dp), tint = C.roseText)
            Strong("Mass outpass: students not issued a pass", Modifier.weight(1f))
        }
        Small("Students left out of a recent institutional mass outpass, and why. Failed ones need action.", color = C.muted)
        items.forEach { mo ->
            val entries = mo["notIssued"].list
            Strong(mo["description"].str)
            Small(
                buildString {
                    append("${Fmt.classDay(mo["fromDate"])} → ${Fmt.classDay(mo["toDate"])} · authorised ${Fmt.dateTime(mo["createdAt"])}")
                    mo["by"]["name"].str?.let { append(" by $it") }
                    mo["issuedCount"].int?.let { append(" · $it of ${mo["totalHostelers"].int ?: 0} hostellers got a pass") }
                },
                color = C.muted,
            )
            NotIssuedSummary(entries)
            NotIssuedList(entries)
        }
    }
}
