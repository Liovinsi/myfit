package com.inkyank.myfit

// What the Android Back button does. Capacitor's core has no Back handling
// (that lives in the separate @capacitor/app plugin), so without this the
// system default ran on every screen and closed the app.
//
// React Router navigations are WebView history entries, so "can go back"
// means there is a previous MyFit screen to return to.
enum class BackAction {
    // Go to the previous screen inside the app.
    WEB_HISTORY_BACK,

    // No previous screen (e.g. the first screen opened): let Android handle
    // it, which leaves the app the normal way.
    SYSTEM_DEFAULT;

    companion object {
        @JvmStatic
        fun resolve(webViewAvailable: Boolean, webViewCanGoBack: Boolean): BackAction =
            if (webViewAvailable && webViewCanGoBack) WEB_HISTORY_BACK else SYSTEM_DEFAULT
    }
}
