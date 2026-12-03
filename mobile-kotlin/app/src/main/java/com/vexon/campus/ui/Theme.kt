package com.vexon.campus.ui

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vexon.campus.R

/**
 * Vexon design tokens (port of src/theme.js). Crisp white glass cards
 * with black text; the brand colour is JNN red. The app has one (light) look.
 */
object C {
    val bg = Color(0xFFF4F3F5)
    val card = Color(0xF0FFFFFF) // the glass card
    /** Opaque panels: text boxes, menus, dialogs, sheets, other people's chat bubbles. */
    val surface = Color.White
    /** Translucent white panel. */
    fun glass(alpha: Float) = Color.White.copy(alpha = alpha)
    val border = Color(0x14000000)
    /** Stronger outline for controls floating on a map (readable over any tiles). */
    val controlBorder = Color(0xFF9A9AA2)
    val divider = Color(0x12000000)
    /** Main text. */
    val ink = Color.Black
    val soft = Color(0xFF3F3F46)
    val muted = Color(0xFF62626B)
    val primary50 = Color(0xFFFDF0F0)
    val primary100 = Color(0xFFF9DCDC)
    val primary300 = Color(0xFFF08C8C)
    val primary400 = Color(0xFFE23B3B)
    val primary = Color(0xFFCB0101)
    val primary600 = Color(0xFFA80000)
    val success = Color(0xFF10B981)
    val successSoft = Color(0x1F10B981)
    val danger = Color(0xFFF43F5E)
    val dangerSoft = Color(0x1FF43F5E)
    val dangerBorder = Color(0x4DF43F5E)
    val dangerText = Color(0xFFBE123C)
    val warning = Color(0xFFF59E0B)
    val warningSoft = Color(0x26F59E0B)
    val warningText = Color(0xFFB45309)
    val info = Color(0xFF0EA5E9)
    val infoSoft = Color(0x1F0EA5E9)
    val neutralSoft = Color(0x1F71717A)
    val primarySoft = Color(0x1ACB0101)
    val white = Color.White
    val whiteGlass = glass(0.75f)
    val amberText = Color(0xFFB45309)
    val roseText = Color(0xFFBE123C)
    val emeraldText = Color(0xFF047857)
    val skyText = Color(0xFF0369A1)
    val slateText = Color(0xFF52525B)
}

object Grad {
    val primary = listOf(Color(0xFFDE1F1F), Color(0xFFCB0101), Color(0xFFA80000))
    val hero = listOf(Color(0xFFD90404), Color(0xFFCB0101), Color(0xFFB00018))
    val emerald = listOf(Color(0xFF34D399), Color(0xFF14B8A6))
    val rose = listOf(Color(0xFFE5484D), Color(0xFFB00018))
    val amber = listOf(Color(0xFFFBBF24), Color(0xFFF97316))

    fun linear(colors: List<Color>) = Brush.linearGradient(colors)
}

val Jakarta = FontFamily(
    Font(R.font.jakarta_regular, FontWeight.Normal),
    Font(R.font.jakarta_semibold, FontWeight.SemiBold),
    Font(R.font.jakarta_bold, FontWeight.Bold),
    Font(R.font.jakarta_extrabold, FontWeight.ExtraBold),
)

/** Text variants of `<T v="…">`. */
object Type {
    val h1 get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.ExtraBold, fontSize = 26.sp, color = C.ink, letterSpacing = (-0.5).sp)
    val h2 get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = C.ink, letterSpacing = (-0.3).sp)
    val h3 get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = C.ink)
    val body get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Normal, fontSize = 14.sp, color = C.ink, lineHeight = 20.sp)
    val strong get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = C.ink)
    val small get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = C.soft)
    val label get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Bold, fontSize = 11.sp, color = C.soft, letterSpacing = 0.8.sp)
    // Gate codes read aloud at the gate.
    val code get() = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.ExtraBold, fontSize = 40.sp, lineHeight = 52.sp, letterSpacing = 6.sp, color = C.ink)
}

object Radius {
    val sm = 12.dp
    val md = 18.dp
    val lg = 24.dp
    val xl = 28.dp
}

@Composable
fun VexonTheme(content: @Composable () -> Unit) {
    val scheme = lightColorScheme(
        primary = C.primary, onPrimary = Color.White, background = C.bg, onBackground = C.ink,
        surface = Color.White, onSurface = C.ink, error = C.danger,
    )
    MaterialTheme(colorScheme = scheme) {
        // Text without an explicit colour follows the theme too.
        CompositionLocalProvider(LocalContentColor provides C.ink, content = content)
    }
}

// ── Roles & academic constants (same rules as the server) ────────────────

val ROLE_LABELS = mapOf(
    "student" to "Student", "club_admin" to "Club Admin", "faculty" to "Faculty", "hod" to "HOD", "principal" to "Principal",
    "admin" to "Admin", "security" to "Security", "dean" to "Dean", "ao" to "AO", "chairman" to "Chairman", "warden" to "Warden",
    "alumni" to "Alumni", "coe" to "COE", "office" to "Office", "transport" to "Transport",
)
val STUDENT_ROLES = setOf("student", "club_admin")
/** Can mark attendance / act on academic data. */
val STAFF = setOf("admin", "faculty", "hod")
/** College-wide academic visibility (mirrors server COLLEGE_WIDE_ROLES); all but admin read-only. */
val COLLEGE_WIDE = setOf("admin", "principal", "chairman", "dean", "ao")
/** Campus-wide academic READ (class timetable, attendance): the college-wide roles plus the COE. */
val ACADEMIC_OVERSIGHT = COLLEGE_WIDE + "coe" + "office"
/** Read attendance but never mark it (the COE and the Office included). */
val ATTENDANCE_READ_ONLY = setOf("principal", "chairman", "dean", "ao", "coe", "office")
/** Sees today's college (college-wide roles, COE) or department (HOD) attendance summary. */
val SUMMARY_VIEW = setOf("hod") + ACADEMIC_OVERSIGHT
/** May start a group chat; faculty groups wait for admin approval. */
val GROUP_CREATORS = setOf("admin", "hod", "faculty")
val DEPARTMENTS = listOf("CSE (Cyber Security)", "CSE", "AI & DS", "ECE", "VLSI", "Robotics", "Agri", "Bio Medical", "Science & Humanities")
const val FIRST_YEAR_HOD_DEPT = "Science & Humanities"
fun isFirstYearHod(role: String?, department: String?) = role == "hod" && department == FIRST_YEAR_HOD_DEPT
fun isBranchHod(role: String?, department: String?) = role == "hod" && department != FIRST_YEAR_HOD_DEPT
// A class is Department + Year + Section + Semester (same rule as the server).
val SECTIONS = listOf("A", "B", "C", "D", "E", "F", "G", "H", "J")
val ACADEMIC_YEARS = listOf(1, 2, 3, 4)
val YEAR_LABELS = mapOf(1 to "1st Year", 2 to "2nd Year", 3 to "3rd Year", 4 to "4th Year")
fun semestersOfYear(year: Int?): List<Int> = if (year == null || year == 0) emptyList() else listOf(year * 2 - 1, year * 2)

val GATE_PASS_REGARDING = mapOf("outing" to "Outing", "home" to "Home")

// Complaints — labels only (same as the web); routing/escalation rules live on the server.
val COMPLAINT_CATEGORY_LABELS = linkedMapOf(
    "academics" to "Academics",
    "ragging_harassment" to "Ragging & Harassment",
    "infrastructure" to "Infrastructure",
    "hostel" to "Hostel",
)
val COMPLAINT_SUBCATEGORY_OPTIONS: Map<String, List<Pair<String, String>>> = mapOf(
    "academics" to listOf("subject" to "Subject", "faculty_conduct" to "Faculty Conduct", "attendance" to "Attendance", "exam_and_evaluation" to "Exam and Evaluation"),
    "ragging_harassment" to emptyList(),
    "infrastructure" to listOf(
        "classroom" to "Classroom", "network" to "Network", "water" to "Water", "restroom" to "Restroom",
        "electronic_appliance" to "Electronic Appliance", "environment_and_pathway" to "Environment & Pathway",
    ),
    "hostel" to listOf(
        "mess" to "Mess", "electricity" to "Electricity", "water" to "Water", "housekeeping" to "Housekeeping",
        "pest_control" to "Pest Control", "laundry" to "Laundry", "network" to "Network", "restroom" to "Restroom",
    ),
)
val COMPLAINT_ESCALATE_TO_OPTIONS = mapOf(
    "academics" to listOf("faculty", "hod", "principal", "dean", "ao", "chairman"),
    "ragging_harassment" to listOf("hod", "principal", "dean", "ao", "chairman"),
    "infrastructure" to listOf("hod", "principal", "dean", "ao", "chairman"),
    "hostel" to listOf("warden", "ao", "chairman"),
)
val COMPLAINT_STATUSES = listOf("SUBMITTED", "IN_REVIEW", "IN_PROGRESS", "RESOLVED", "NOT_RESOLVED", "ESCALATED", "CANCELLED", "CLOSED")
val INDIAN_STATES = listOf(
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
    "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
    "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
    "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
    "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
    "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
)
