package com.inkyank.myfit;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.inkyank.myfit.health.MyFitNativePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge is created in super.onCreate().
        registerPlugin(MyFitNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        registerBackHandler();
    }

    // Hardware/gesture Back returns to the previous MyFit screen; only when
    // there is none does Android's default run (leaving the app).
    private void registerBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                BackAction action = BackAction.resolve(webView != null, webView != null && webView.canGoBack());

                if (action == BackAction.WEB_HISTORY_BACK) {
                    webView.goBack();
                    return;
                }

                // Hand this press to the system default, then re-arm.
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
