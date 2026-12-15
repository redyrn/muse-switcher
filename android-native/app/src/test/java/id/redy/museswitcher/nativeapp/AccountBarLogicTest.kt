package id.redy.museswitcher.nativeapp

import org.junit.Assert.*
import org.junit.Test

class AccountBarLogicTest {
    @Test fun backUsesWebHistoryFirst() {
        assertEquals(AccountBarLogic.BackAction.WEB_HISTORY,
            AccountBarLogic.backAction(canGoBack = true))
    }
    @Test fun backReturnsToListWhenNoHistory() {
        assertEquals(AccountBarLogic.BackAction.RETURN_TO_LIST,
            AccountBarLogic.backAction(canGoBack = false))
    }
    @Test fun labelFallsBackToSlot() {
        assertEquals("Akun 3", AccountBarLogic.label(null, 3))
        assertEquals("Akun 3", AccountBarLogic.label("  ", 3))
        assertEquals("a@b.id", AccountBarLogic.label(" a@b.id ", 3))
    }
}
