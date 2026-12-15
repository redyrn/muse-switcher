package id.redy.museswitcher.nativeapp

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private val Bg = Color(0xFF171512)
private val Surface = Color(0xFF221F1A)
private val Accent = Color(0xFFE07B39)
private val Muted = Color(0xFFB8AFA3)

data class FoundFile(val name: String, val uri: Uri, val location: String)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = Accent, background = Bg, surface = Surface)) {
                App()
            }
        }
    }
}

@Composable
fun App() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) }
    var accounts by remember { mutableStateOf<List<Account>>(emptyList()) }
    var groups by remember { mutableStateOf<List<Group>>(emptyList()) }
    var backupContent by remember { mutableStateOf<String?>(null) }
    var backupName by remember { mutableStateOf("") }
    var passphrase by remember { mutableStateOf("") }
    var importing by remember { mutableStateOf(false) }
    var foundFiles by remember { mutableStateOf<List<FoundFile>?>(null) }

    LaunchedEffect(Unit) {
        val (a, g) = withContext(Dispatchers.IO) { StateStore.load(ctx) }
        accounts = a; groups = g
    }
    fun toast(msg: String) = Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show()

    fun readUri(uri: Uri, name: String) {
        scope.launch {
            try {
                val content = withContext(Dispatchers.IO) {
                    ctx.contentResolver.openInputStream(uri)?.bufferedReader()?.readText()
                        ?: throw IllegalStateException("File tidak bisa dibaca")
                }
                require(content.length <= 50 * 1024 * 1024) { "File backup terlalu besar (maksimal 50 MB)" }
                backupContent = content; backupName = name
                toast("File dipilih: $name")
            } catch (e: Exception) { toast("File tidak bisa dibaca: ${e.message}") }
        }
    }
    fun displayName(uri: Uri): String {
        ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
            val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (i >= 0 && c.moveToFirst()) return c.getString(i) ?: "file backup"
        }
        return uri.lastPathSegment ?: "file backup"
    }

    // Decisive fix (Realme Android 13 field proof, v0.1.2): BOTH system
    // pickers (OPEN_DOCUMENT and GET_CONTENT chooser) hang with no callback
    // on this phone, and the watchdog never reached the built-in list.
    // So the built-in Download/Documents scan is now the PRIMARY path:
    // tap -> scan -> modal immediately. The system picker survives only
    // as an optional secondary button inside the modal.
    var picking by remember { mutableStateOf(false) }
    fun finishPicking() { picking = false }

    fun builtInList() {
        toast("Menampilkan daftar file backup dari folder Download…")
        scope.launch {
            try {
                val (files, errors) = withContext(Dispatchers.IO) { scanBackupFiles(ctx) }
                foundFiles = files // modal shows even when empty, with guidance
                if (files.isEmpty()) {
                    toast("Tidak ada file .musebackup/.json ditemukan. Pindahkan file backup ke folder Download dulu, lalu coba lagi." +
                        if (errors.isNotEmpty()) " Detail: " + errors.joinToString("; ") else "")
                }
            } catch (e: Exception) {
                foundFiles = emptyList()
                toast("Gagal memindai folder Download: ${e.message}")
            } finally { finishPicking() }
        }
    }
    fun hasHandler(intent: Intent): Boolean = try {
        ctx.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY) != null
    } catch (e: Exception) { false }

    val systemPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        finishPicking()
        val uri = r.data?.data
        if (r.resultCode == Activity.RESULT_OK && uri != null) readUri(uri, displayName(uri))
        else toast("Tidak ada file dipilih.")
    }
    // Optional secondary path only, from inside the built-in modal.
    fun systemPicker() {
        if (picking) { toast("Pemilih file sedang dibuka…"); return }
        picking = true
        val openDoc = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "*/*"; addCategory(Intent.CATEGORY_OPENABLE)
        }
        val getContent = Intent(Intent.ACTION_GET_CONTENT).apply {
            type = "*/*"; addCategory(Intent.CATEGORY_OPENABLE)
        }
        try {
            when {
                hasHandler(openDoc) -> { toast("Membuka pemilih file sistem…"); systemPickerLauncher.launch(openDoc) }
                hasHandler(getContent) -> { toast("Membuka pemilih file sistem…")
                    systemPickerLauncher.launch(Intent.createChooser(getContent, "Pilih file backup")) }
                else -> { finishPicking(); toast("Pemilih file sistem tidak tersedia di HP ini. Pakai daftar dari folder Download."); return }
            }
        } catch (e: Exception) {
            finishPicking(); toast("Pemilih file sistem gagal dibuka: ${e.message}"); return
        }
        // Anti-stuck: if the system picker hangs with no callback (proven
        // on Realme), reset the flag so the built-in list stays usable.
        scope.launch {
            delay(PickerLogic.WATCHDOG_TIMEOUT_MS)
            if (picking) { finishPicking(); toast("Pemilih file sistem tidak merespons. Pakai daftar dari folder Download.") }
        }
    }
    // v0.1.3 (Realme Android 13 field proof): backup file clearly in
    // Download (101 KB) but built-in list empty — scoped storage hides
    // other apps' files from MediaStore + File API. Fix: all-files
    // access (MANAGE_EXTERNAL_STORAGE) via Settings, then auto re-scan
    // on return so Redy never has to tap Pilih file twice.
    var awaitingAllFiles by remember { mutableStateOf(false) }
    fun isAllFilesManager(): Boolean =
        Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager()
    fun onReturnFromAllFilesSettings() {
        if (!awaitingAllFiles) return
        awaitingAllFiles = false
        if (isAllFilesManager()) toast("Akses semua file aktif. Memindai folder Download…")
        else toast("Akses semua file belum diaktifkan, daftar file tetap ditampilkan seadanya.")
        builtInList()
    }
    val allFilesLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()) { onReturnFromAllFilesSettings() }
    // Backup trigger: some OEM Settings screens return without a result
    // callback; ON_RESUME catches the return either way (flag consumed
    // once, so no double scan).
    DisposableEffect(ctx) {
        val lifecycle = (ctx as? ComponentActivity)?.lifecycle
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) onReturnFromAllFilesSettings()
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer) }
    }
    fun requestAllFilesAccess() {
        toast("Android 13 membatasi folder Download. Aktifkan \u201CIzinkan akses untuk mengelola semua file\u201D untuk Muse Switcher, lalu kembali \u2014 daftar backup dipindai otomatis.")
        awaitingAllFiles = true
        finishPicking()
        val appIntent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
            Uri.parse("package:" + ctx.packageName))
        val allIntent = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
        try { allFilesLauncher.launch(appIntent) }
        catch (e: Exception) {
            try { allFilesLauncher.launch(allIntent) }
            catch (e2: Exception) {
                awaitingAllFiles = false
                toast("Pengaturan akses semua file gagal dibuka: ${e2.message}")
                builtInList()
            }
        }
    }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) toast("Izin penyimpanan ditolak, daftar file tetap ditampilkan.")
        builtInList()
    }

    fun pickFile() {
        if (picking) { finishPicking() } // never stay stuck: tap resets
        picking = true
        // Android 11+/13: scoped storage hides Download backups; all-files
        // access first (Settings), auto re-scan on return. Once granted,
        // the direct File scan sees Download/Documents.
        if (PickerLogic.shouldRequestAllFilesAccess(Build.VERSION.SDK_INT, isAllFilesManager())) {
            requestAllFilesAccess(); return
        }
        // Android <=32 without all-files flow: storage permission helps scan.
        val granted = ContextCompat.checkSelfPermission(
            ctx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        if (PickerLogic.shouldRequestStoragePermission(Build.VERSION.SDK_INT, granted)) {
            toast("Meminta izin penyimpanan…")
            try { permissionLauncher.launch(Manifest.permission.READ_EXTERNAL_STORAGE) }
            catch (e: Exception) { builtInList() }
        } else builtInList()
    }
    fun runImport() {
        val content = backupContent ?: run { toast("Pilih file backup dulu."); return }
        importing = true
        scope.launch {
            try {
                val result = withContext(Dispatchers.Default) { Backup.import(content, passphrase) }
                withContext(Dispatchers.IO) { StateStore.save(ctx, result.accounts, result.groups) }
                accounts = result.accounts; groups = result.groups
                passphrase = ""; backupContent = null; backupName = ""
                toast("Impor berhasil: ${result.accounts.size} akun, ${result.groups.size} grup.")
                tab = 0
            } catch (e: Exception) { toast(e.message ?: "Impor gagal") }
            importing = false
        }
    }

    var updateBusy by remember { mutableStateOf(false) }
    var updateStatus by remember { mutableStateOf("") }
    var availableUpdate by remember { mutableStateOf<UpdateInfo?>(null) }
    fun checkUpdate() {
        updateBusy = true; updateStatus = "Memeriksa update ke GitHub…"
        scope.launch {
            try {
                val info = withContext(Dispatchers.IO) { Updater.checkLatest() }
                val current = Updater.currentVersion(ctx)
                when {
                    info == null -> { availableUpdate = null; updateStatus = "Belum ada rilis Android di repo." }
                    UpdateLogic.isNewer(info.version, current) -> {
                        availableUpdate = info
                        updateStatus = "Update tersedia: v${info.version} (${UpdateLogic.formatSize(info.sizeBytes)})."
                    }
                    else -> { availableUpdate = null; updateStatus = "Sudah versi terbaru (v$current)." }
                }
            } catch (e: Exception) { updateStatus = e.message ?: "Gagal memeriksa update." }
            updateBusy = false
        }
    }
    fun downloadAndInstall(info: UpdateInfo) {
        if (!Updater.canInstall(ctx)) {
            toast("Izinkan \u201CInstall aplikasi tidak dikenal\u201D untuk Muse Switcher, lalu ketuk Update lagi.")
            try { ctx.startActivity(Updater.unknownAppsSettingsIntent(ctx)) }
            catch (e: Exception) { toast("Pengaturan izin install gagal dibuka: ${e.message}") }
            return
        }
        updateBusy = true; updateStatus = "Mengunduh v${info.version}…"
        scope.launch {
            try {
                val apk = withContext(Dispatchers.IO) {
                    Updater.download(ctx, info) { pct ->
                        scope.launch { updateStatus = if (pct >= 0) "Mengunduh v${info.version}… $pct%" else "Mengunduh v${info.version}…" }
                    }
                }
                updateStatus = "Unduhan selesai. Membuka pemasang…"
                ctx.startActivity(Updater.installIntent(ctx, apk))
            } catch (e: Exception) { updateStatus = e.message ?: "Update gagal." }
            updateBusy = false
        }
    }

    Scaffold(
        containerColor = Bg,
        bottomBar = {
            NavigationBar(containerColor = Surface) {
                NavigationBarItem(selected = tab == 0, onClick = { tab = 0 },
                    icon = { Icon(Icons.Filled.AccountCircle, "Akun") }, label = { Text("Akun") })
                NavigationBarItem(selected = tab == 1, onClick = { tab = 1 },
                    icon = { Icon(Icons.Filled.Group, "Grup") }, label = { Text("Grup") })
                NavigationBarItem(selected = tab == 2, onClick = { tab = 2 },
                    icon = { Icon(Icons.Filled.Settings, "Pengaturan") }, label = { Text("Pengaturan") })
            }
        }
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().padding(horizontal = 20.dp)) {
            Spacer(Modifier.height(20.dp))
            Text("Muse Switcher", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text("Siapkan akun Muse kamu", color = Muted)
            Spacer(Modifier.height(16.dp))
            when (tab) {
                0 -> {
                    Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF3A2A1C))) {
                        Text("Native v0.1.7 — setiap akun punya sesi login sendiri di HP ini. Login sekali per akun, sesi tersimpan terpisah.",
                            Modifier.padding(14.dp), color = Color(0xFFF0C9A8))
                    }
                    Spacer(Modifier.height(16.dp))
                    if (accounts.isEmpty()) {
                        Text("Belum ada akun", fontWeight = FontWeight.Bold)
                        Text("Impor backup dari Windows di tab Pengaturan.", color = Muted)
                    } else LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        itemsIndexed(accounts) { index, account ->
                            Card(Modifier.fillMaxWidth().clickable {
                                val slot = index % ACCOUNT_ACTIVITIES.size
                                ctx.startActivity(Intent(ctx, ACCOUNT_ACTIVITIES[slot])
                                    .putExtra("accountId", account.id)
                                    .putExtra("accountLabel", account.email ?: account.alias))
                            }, colors = CardDefaults.cardColors(containerColor = Surface)) {
                                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(44.dp).clip(CircleShape).background(Accent),
                                        contentAlignment = Alignment.Center) {
                                        Text(account.alias.take(1).uppercase(), fontWeight = FontWeight.Bold, color = Color.White)
                                    }
                                    Spacer(Modifier.width(14.dp))
                                    Column {
                                        Text(account.alias, fontWeight = FontWeight.SemiBold)
                                        Text(account.email ?: account.displayName ?: account.authState, color = Muted)
                                        if (account.hasCookies) Text("Ada sesi dari Windows", color = Accent)
                                    }
                                }
                            }
                        }
                    }
                }
                1 -> {
                    if (groups.isEmpty()) {
                        Text("Belum ada grup", fontWeight = FontWeight.Bold)
                        Text("Impor backup dari Windows untuk melihat daftar grupmu.", color = Muted)
                    } else LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(groups) { g ->
                            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Surface)) {
                                Column(Modifier.padding(16.dp)) {
                                    Text(g.name, fontWeight = FontWeight.SemiBold)
                                    Text("${g.memberCount} anggota · kirim pesan grup dari HP belum tersedia di v1", color = Muted)
                                }
                            }
                        }
                    }
                }
                else -> {
                    Text("Impor data dari Windows", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    Text("1. Ekspor backup di Muse Switcher Windows dan buat kata sandi backup.\n2. Pindahkan file .musebackup ke folder Download HP ini.\n3. Pilih file-nya di sini, lalu masukkan kata sandi yang sama.", color = Muted)
                    Spacer(Modifier.height(16.dp))
                    OutlinedButton(onClick = { pickFile() }, Modifier.fillMaxWidth()) {
                        Text(if (backupName.isBlank()) "Pilih file .musebackup / .json" else backupName)
                    }
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(value = passphrase, onValueChange = { passphrase = it },
                        label = { Text("Kata sandi backup") }, singleLine = true,
                        visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(12.dp))
                    Button(onClick = { runImport() }, enabled = !importing, modifier = Modifier.fillMaxWidth()) {
                        Text(if (importing) "Mengimpor…" else "Impor sekarang")
                    }
                    Spacer(Modifier.height(24.dp))
                    Text("Update aplikasi", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    Text("Versi saat ini: v${Updater.currentVersion(ctx)}", color = Muted)
                    if (updateStatus.isNotBlank()) Text(updateStatus, color = Muted)
                    Spacer(Modifier.height(12.dp))
                    OutlinedButton(onClick = { checkUpdate() }, enabled = !updateBusy, modifier = Modifier.fillMaxWidth()) {
                        Text(if (updateBusy) "Memeriksa…" else "Cek Update")
                    }
                    availableUpdate?.let { info ->
                        Spacer(Modifier.height(12.dp))
                        Button(onClick = { downloadAndInstall(info) }, enabled = !updateBusy, modifier = Modifier.fillMaxWidth()) {
                            Text(if (updateBusy) updateStatus.ifBlank { "Mengunduh…" }
                                 else "Update ke v${info.version} (${UpdateLogic.formatSize(info.sizeBytes)})")
                        }
                        Text("Update ditimpa langsung, data dan sesi login tidak terhapus.", color = Muted)
                    }
                    Spacer(Modifier.height(24.dp))
                    Text("Tentang", fontWeight = FontWeight.Bold)
                    Text("Muse Switcher Android Native v0.1.7 — Kotlin + Jetpack Compose. Sesi login terpisah per akun (maksimal 8 slot).", color = Muted)
                    Spacer(Modifier.height(16.dp))
                    OutlinedButton(onClick = {
                        scope.launch { withContext(Dispatchers.IO) { StateStore.clear(ctx) }
                            accounts = emptyList(); groups = emptyList(); toast("Data lokal dihapus.") }
                    }) { Text("Hapus data lokal") }
                }
            }
        }
    }

    foundFiles?.let { files ->
        AlertDialog(onDismissRequest = { foundFiles = null },
            title = { Text("Pilih file backup") },
            text = {
                Column {
                    if (files.isEmpty()) Text("Tidak ada file .musebackup/.json yang terlihat di folder Download atau Documents. Pastikan file backup ada di folder Download dan akses semua file aktif, lalu ketuk Pilih file lagi.", color = Muted)
                    LazyColumn {
                    items(files) { f ->
                        Column(Modifier.fillMaxWidth().clickable {
                            foundFiles = null; readUri(f.uri, f.name)
                        }.padding(vertical = 10.dp)) {
                            Text(f.name, fontWeight = FontWeight.SemiBold)
                            Text(f.location, color = Muted)
                        }
                    }
                    }
                    Spacer(Modifier.height(8.dp))
                    if (PickerLogic.shouldRequestAllFilesAccess(Build.VERSION.SDK_INT, isAllFilesManager()))
                        TextButton(onClick = { foundFiles = null; requestAllFilesAccess() }) { Text("Izinkan akses semua file") }
                    TextButton(onClick = { foundFiles = null; systemPicker() }) { Text("Buka pemilih file sistem") }
                }
            },
            confirmButton = { TextButton(onClick = { foundFiles = null }) { Text("Batal") } })
    }
}

/**
 * Built-in primary scan: Download/Documents via MediaStore (Downloads +
 * Files collections) and direct File API, plus the app external files dir.
 * Returns files + exact scan errors so failures are never silent.
 */
fun scanBackupFiles(ctx: android.content.Context): Pair<List<FoundFile>, List<String>> {
    val found = LinkedHashMap<String, FoundFile>()
    val errors = mutableListOf<String>()
    fun add(name: String, uri: Uri, loc: String) {
        if (name.endsWith(".musebackup", true) || name.endsWith(".json", true))
            found.putIfAbsent(name.lowercase() + "|" + loc.trim('/').lowercase(), FoundFile(name, uri, loc))
    }
    if (Build.VERSION.SDK_INT >= 29) {
        // MediaStore Downloads collection (proper Android 10+/13 path).
        try {
            val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
            ctx.contentResolver.query(collection,
                arrayOf(MediaStore.Downloads._ID, MediaStore.Downloads.DISPLAY_NAME),
                null, null, null)?.use { c ->
                val idI = c.getColumnIndexOrThrow(MediaStore.Downloads._ID)
                val nameI = c.getColumnIndexOrThrow(MediaStore.Downloads.DISPLAY_NAME)
                while (c.moveToNext()) {
                    val uri = Uri.withAppendedPath(collection, c.getLong(idI).toString())
                    add(c.getString(nameI) ?: continue, uri, "Download")
                }
            }
        } catch (e: Exception) { errors += "MediaStore Download: ${e.message}" }
        // MediaStore Files collection, filtered to backup extensions.
        try {
            val collection = MediaStore.Files.getContentUri("external")
            ctx.contentResolver.query(collection,
                arrayOf(MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.DISPLAY_NAME,
                    MediaStore.Files.FileColumns.RELATIVE_PATH),
                "${MediaStore.Files.FileColumns.DISPLAY_NAME} LIKE ? OR ${MediaStore.Files.FileColumns.DISPLAY_NAME} LIKE ?",
                arrayOf("%.musebackup", "%.json"), null)?.use { c ->
                val idI = c.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID)
                val nameI = c.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME)
                val pathI = c.getColumnIndex(MediaStore.Files.FileColumns.RELATIVE_PATH)
                while (c.moveToNext()) {
                    val uri = Uri.withAppendedPath(collection, c.getLong(idI).toString())
                    add(c.getString(nameI) ?: continue, uri,
                        if (pathI >= 0) (c.getString(pathI) ?: "Download") else "Download")
                }
            }
        } catch (e: Exception) { errors += "MediaStore Files: ${e.message}" }
    }
    val dirs = mutableListOf<Pair<File?, String>>(
        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS) to "Download",
        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS) to "Documents",
        ctx.getExternalFilesDir(null) to "Folder aplikasi",
        ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) to "Folder aplikasi/Download")
    for ((dir, loc) in dirs) {
        try {
            val listed = dir?.listFiles()
            if (dir != null && listed == null)
                errors += "$loc: tidak bisa dibaca (akses ditolak / scoped storage)"
            listed?.forEach { f: File -> if (f.isFile) add(f.name, Uri.fromFile(f), loc) }
        } catch (e: Exception) { errors += "$loc: ${e.message}" }
    }
    return found.values.take(50) to errors
}
