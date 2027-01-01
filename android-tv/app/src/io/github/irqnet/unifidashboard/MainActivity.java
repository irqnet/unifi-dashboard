package io.github.irqnet.unifidashboard;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Shows the dashboard's TV page full screen. Pairing, layout and refreshing all happen in the page. */
public class MainActivity extends Activity {
    private static final int BACKGROUND = Color.rgb(0x0a, 0x0d, 0x12);
    private static final long RETRY_MS = 5000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable load = new Runnable() {
        @Override
        public void run() {
            failed = false;
            web.loadUrl(url + "/tv");
        }
    };
    private String url;
    private WebView web;
    private TextView status;
    private boolean failed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        url = getString(R.string.dashboard_url);

        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The page is scaled down (see tv-mode.ts) and must not be affected by the system's font size
        settings.setTextZoom(100);
        settings.setMinimumFontSize(1);
        settings.setMinimumLogicalFontSize(1);
        // How the page recognises this app (see tv-mode.ts)
        settings.setUserAgentString(settings.getUserAgentString() + " UnifiDashboardTV/1.0");
        web.setWebViewClient(new Client());

        // Covers the page, and with it the browser's own error page, until it has loaded
        status = new TextView(this);
        status.setBackgroundColor(BACKGROUND);
        status.setTextColor(Color.rgb(0xd7, 0xde, 0xe9));
        status.setTextSize(24);
        status.setGravity(Gravity.CENTER);
        status.setText(R.string.connecting);

        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        root.addView(status);
        setContentView(root);
        load.run();
    }

    private void retryLater() {
        failed = true;
        status.setText(R.string.retry);
        status.setVisibility(View.VISIBLE);
        handler.removeCallbacks(load);
        handler.postDelayed(load, RETRY_MS);
    }

    private class Client extends WebViewClient {
        @Override
        public void onPageFinished(WebView view, String page) {
            // Also called after an error
            if (!failed) status.setVisibility(View.GONE);
        }

        // Called for the page only, never for images or requests made by it
        @Override
        @SuppressWarnings("deprecation")
        public void onReceivedError(WebView view, int code, String description, String failingUrl) {
            retryLater();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) retryLater();
        }

        // E.g. 502 from a reverse proxy while the dashboard restarts
        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame()) retryLater();
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler ssl, SslError error) {
            ssl.cancel();
            retryLater();
        }

        // Stay on the dashboard: a TV has no address bar to get back
        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String target) {
            Uri to = Uri.parse(target);
            Uri home = Uri.parse(url);
            return !(String.valueOf(home.getScheme()).equals(to.getScheme())
                    && String.valueOf(home.getAuthority()).equalsIgnoreCase(to.getAuthority()));
        }
    }

    /** Back leaves the app; otherwise it would keep running behind the home screen. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_UP) finish();
        return true;
    }

    @Override
    protected void onStart() {
        super.onStart();
        web.onResume();
        web.resumeTimers();
    }

    @Override
    protected void onStop() {
        // No requests while another app is in front
        web.onPause();
        web.pauseTimers();
        CookieManager.getInstance().flush();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(load);
        web.resumeTimers(); // shared by all WebViews of the process
        web.destroy();
        super.onDestroy();
    }
}
