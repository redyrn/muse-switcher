package id.redy.museswitcher.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DataDirectoryGuardTest {
    @Test fun firstOpenSetsSuffix() =
        assertTrue(DataDirectoryGuard.shouldSetSuffix(false))
    @Test fun reopenSameProcessDoesNotSetSuffixAgain() =
        assertFalse(DataDirectoryGuard.shouldSetSuffix(true))
    @Test fun suffixIsStablePerSlotAndAccount() {
        assertEquals(DataDirectoryGuard.suffix(1, "abc"),
            DataDirectoryGuard.suffix(1, "abc"))
        assertTrue(DataDirectoryGuard.suffix(1, "abc") !=
            DataDirectoryGuard.suffix(2, "abc"))
    }
}
