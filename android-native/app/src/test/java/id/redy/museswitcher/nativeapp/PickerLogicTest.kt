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
    @Test fun fallbackChainOrder() {
        assertEquals(PickerLogic.Stage.OPEN_DOCUMENT, PickerLogic.nextStage(PickerLogic.Stage.PERMISSION))
        assertEquals(PickerLogic.Stage.GET_CONTENT, PickerLogic.nextStage(PickerLogic.Stage.OPEN_DOCUMENT))
        assertEquals(PickerLogic.Stage.BUILT_IN_LIST, PickerLogic.nextStage(PickerLogic.Stage.GET_CONTENT))
        assertEquals(PickerLogic.Stage.DONE, PickerLogic.nextStage(PickerLogic.Stage.BUILT_IN_LIST))
    }
}
