package id.redy.museswitcher.nativeapp

/** Pure decision logic for the backup picker, unit-tested without Android. */
object PickerLogic {
    /**
     * READ_EXTERNAL_STORAGE only exists up to API 32 (manifest maxSdkVersion=32).
     * On Android 13+ (API 33+) requesting it is meaningless and the callback may
     * never fire, so skip straight to the picker chain there.
     */
    fun shouldRequestStoragePermission(sdkInt: Int, alreadyGranted: Boolean): Boolean =
        sdkInt <= 32 && !alreadyGranted

    enum class Stage { PERMISSION, BUILT_IN_LIST, SYSTEM_PICKER, DONE }

    /**
     * Primary path is ALWAYS the built-in Download/Documents list.
     * Field proof (Realme Android 13, v0.1.1): both system pickers hang
     * with no callback, so they are only an optional secondary button.
     */
    fun primaryStage(): Stage = Stage.BUILT_IN_LIST

    fun nextStage(stage: Stage): Stage = when (stage) {
        Stage.PERMISSION -> Stage.BUILT_IN_LIST
        Stage.BUILT_IN_LIST -> Stage.DONE
        Stage.SYSTEM_PICKER -> Stage.BUILT_IN_LIST
        Stage.DONE -> Stage.DONE
    }

    const val WATCHDOG_TIMEOUT_MS = 3_000L
}
