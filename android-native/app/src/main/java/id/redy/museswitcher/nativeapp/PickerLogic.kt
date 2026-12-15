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

    enum class Stage { PERMISSION, OPEN_DOCUMENT, GET_CONTENT, BUILT_IN_LIST, DONE }

    /** Next stage when the current one fails / has no handler / times out. */
    fun nextStage(stage: Stage): Stage = when (stage) {
        Stage.PERMISSION -> Stage.OPEN_DOCUMENT
        Stage.OPEN_DOCUMENT -> Stage.GET_CONTENT
        Stage.GET_CONTENT -> Stage.BUILT_IN_LIST
        Stage.BUILT_IN_LIST -> Stage.DONE
        Stage.DONE -> Stage.DONE
    }

    const val WATCHDOG_TIMEOUT_MS = 3_000L
}
