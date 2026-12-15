package id.redy.museswitcher.nativeapp

import org.junit.Assert.*
import org.junit.Test

class PickerLogicTest {
    @Test fun permissionRequestedOnlyUpToApi32() {
        assertTrue(PickerLogic.shouldRequestStoragePermission(26, false))
        assertTrue(PickerLogic.shouldRequestStoragePermission(32, false))
        assertFalse(PickerLogic.shouldRequestStoragePermission(33, false))
        assertFalse(PickerLogic.shouldRequestStoragePermission(35, false))
    }
    @Test fun permissionSkippedWhenGranted() {
        assertFalse(PickerLogic.shouldRequestStoragePermission(32, true))
        assertFalse(PickerLogic.shouldRequestStoragePermission(33, true))
    }
    @Test fun allFilesAccessRequestedFromApi30WhenNotManager() {
        assertFalse(PickerLogic.shouldRequestAllFilesAccess(26, false))
        assertFalse(PickerLogic.shouldRequestAllFilesAccess(29, false))
        assertTrue(PickerLogic.shouldRequestAllFilesAccess(30, false))
        assertTrue(PickerLogic.shouldRequestAllFilesAccess(33, false)) // Realme Android 13
        assertTrue(PickerLogic.shouldRequestAllFilesAccess(35, false))
    }
    @Test fun allFilesAccessSkippedWhenAlreadyManager() {
        assertFalse(PickerLogic.shouldRequestAllFilesAccess(30, true))
        assertFalse(PickerLogic.shouldRequestAllFilesAccess(33, true))
    }
    @Test fun builtInListIsPrimaryPath() {
        assertEquals(PickerLogic.Stage.BUILT_IN_LIST, PickerLogic.primaryStage())
        assertEquals(PickerLogic.Stage.BUILT_IN_LIST, PickerLogic.nextStage(PickerLogic.Stage.PERMISSION))
        assertEquals(PickerLogic.Stage.BUILT_IN_LIST, PickerLogic.nextStage(PickerLogic.Stage.ALL_FILES_ACCESS))
        assertEquals(PickerLogic.Stage.BUILT_IN_LIST, PickerLogic.nextStage(PickerLogic.Stage.SYSTEM_PICKER))
        assertEquals(PickerLogic.Stage.DONE, PickerLogic.nextStage(PickerLogic.Stage.BUILT_IN_LIST))
    }
}
