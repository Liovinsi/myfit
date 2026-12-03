package com.inkyank.myfit

import org.junit.Assert.assertEquals
import org.junit.Test

class BackNavigationTest {
    @Test fun previousScreenExists_goesBackInsideTheApp() {
        assertEquals(BackAction.WEB_HISTORY_BACK, BackAction.resolve(webViewAvailable = true, webViewCanGoBack = true))
    }

    @Test fun firstScreen_usesSystemDefault() {
        assertEquals(BackAction.SYSTEM_DEFAULT, BackAction.resolve(webViewAvailable = true, webViewCanGoBack = false))
    }

    @Test fun noWebViewYet_usesSystemDefaultInsteadOfCrashing() {
        assertEquals(BackAction.SYSTEM_DEFAULT, BackAction.resolve(webViewAvailable = false, webViewCanGoBack = true))
    }
}
