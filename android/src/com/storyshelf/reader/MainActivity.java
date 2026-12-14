package com.storyshelf.reader;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Vibrator;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import org.json.JSONObject;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Dhivehi Vaahaka for Android.
 * The web app is packed inside the APK (assets/www) and served to the WebView from a private
 * https address, so it opens without any network, fully offline, with nothing added by a host.
 * New versions of the web app arrive without reinstalling: see Updater.
 * (The package name stays com.storyshelf.reader so installed copies can update.)
 */
public class MainActivity extends Activity {
    // Reserved by Android for serving an app's own assets to its WebView; never reaches the network.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int PICK_PDF = 1;
    private static final int SAVE_FILE = 2;
    private static final int ASK_MIC = 3;

    private WebView web;
    private ValueCallback<Uri[]> pendingPick;
    private PermissionRequest pendingMic;   // the page asked for the microphone; waiting for Android's answer
    private boolean fullscreen = false;
    private OutputStream saveOut;
    private Updater updater;
    private boolean pageLoaded = false;
    private String pendingJs = "";      // update notices that arrived before the page was ready
    private long lastCheck = 0;

    /** Lets the reader hide the phone's status and navigation bars while a story is open. */
    public class Bridge {
        @JavascriptInterface
        public void setFullscreen(final boolean on) {
            runOnUiThread(new Runnable() {
                public void run() { fullscreen = on; applySystemBars(); }
            });
        }

        /** The page's opening screen has faded: the status bar goes back from teal to the app's cream. */
        @JavascriptInterface
        public void openingDone() {
            runOnUiThread(new Runnable() { public void run() { endOpening(); } });
        }

        @JavascriptInterface
        public boolean canRecord() { return true; }   // this app version lets the page use the microphone

        /** Reading sideways (Rotate, or playing a recording): turn the screen to landscape, or let it follow the phone again. */
        @JavascriptInterface
        public void setLandscape(final boolean on) {
            runOnUiThread(new Runnable() {
                public void run() {
                    setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                }
            });
        }

        /** A short buzz, e.g. when it is the player's turn in a game. */

        @JavascriptInterface
        public void vibrate(long ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                long t = Math.max(10, Math.min(ms, 600));
                v.vibrate(t);
            } catch (Exception ignored) { }
        }

        /** Backups: ask where to save, then the page sends the file in base64 pieces. */
        @JavascriptInterface
        public void startSave(final String name) {
            runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("application/octet-stream");
                    i.putExtra(Intent.EXTRA_TITLE, name);
                    try { startActivityForResult(i, SAVE_FILE); }
                    catch (ActivityNotFoundException e) { saveReady(false); }
                }
            });
        }

        @JavascriptInterface
        public boolean writeChunk(String base64) {
            if (saveOut == null) return false;
            try { saveOut.write(Base64.decode(base64, Base64.NO_WRAP)); return true; }
            catch (Exception e) { return false; }
        }

        @JavascriptInterface
        public boolean finishSave() {
            if (saveOut == null) return false;
            try { saveOut.close(); return true; }
            catch (IOException e) { return false; }
            finally { saveOut = null; }
        }
    }

    private void saveReady(final boolean ok) {
        runOnUiThread(new Runnable() {
            public void run() { web.evaluateJavascript("window.__saveReady && window.__saveReady(" + ok + ")", null); }
        });
    }

    // While the opening screen shows, the status and navigation bars are teal to match it.
    private boolean opening = true;
    private void endOpening() {
        if (!opening) return;
        opening = false;
        getWindow().setStatusBarColor(0xFFF4EDE1);
        getWindow().setNavigationBarColor(0xFFFFFDF8);
        applySystemBars();
    }

    private void applySystemBars() {
        View decor = getWindow().getDecorView();
        if (fullscreen) {
            // Immersive: bars hidden; a swipe from the edge shows them briefly.
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        } else {
            // dark status-bar icons on the light header, and dark navigation buttons on the light bar (Android 8+);
            // white ones on the teal opening screen
            int flags = 0;
            if (!opening && Build.VERSION.SDK_INT >= 23) flags |= 0x00002000;
            if (!opening && Build.VERSION.SDK_INT >= 26) flags |= 0x00000010;
            decor.setSystemUiVisibility(flags);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && fullscreen) applySystemBars();
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(0xFF0F5C6B);
        getWindow().setNavigationBarColor(0xFF0F5C6B);
        applySystemBars();
        // If the page never says its opening screen is done, go back to cream anyway.
        new Handler(getMainLooper()).postDelayed(new Runnable() { public void run() { endOpening(); } }, 6000);

        int apkVersion = 0;
        try { apkVersion = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception ignored) { }
        updater = new Updater(this, apkVersion);
        updater.tidy();

        web = new WebView(this);
        web.setBackgroundColor(0xFF0F5C6B); // the launch screen's teal until the page paints its own opening screen
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setUserAgentString(s.getUserAgentString() + " StoryShelfApp/1.0");
        // Only the app's own pages are ever shown here (other links open in the browser).
        web.addJavascriptInterface(new Bridge(), "VaahakaApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) return false; // our own pages stay in the app
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // other links open in the browser
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                return asset(u.getPath());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
                if (!pendingJs.isEmpty()) { web.evaluateJavascript(pendingJs, null); pendingJs = ""; }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) {
                    Toast.makeText(MainActivity.this, R.string.offline, Toast.LENGTH_LONG).show();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            /** Recording a reading: give the app's own page the microphone, asking Android once if needed. */
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                boolean ours = req.getOrigin() != null && HOST.equals(req.getOrigin().getHost());
                boolean mic = false;
                for (String r : req.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) mic = true;
                if (!ours || !mic) { req.deny(); return; }
                if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    return;
                }
                if (pendingMic != null) pendingMic.deny();
                pendingMic = req;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, ASK_MIC);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest req) {
                if (req == pendingMic) pendingMic = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                boolean pdf = false, image = false;
                for (String t : params.getAcceptTypes()) {
                    if (t != null && t.contains("pdf")) pdf = true;
                    if (t != null && t.startsWith("image")) image = true;
                }
                // PDFs for stories, the photo gallery for a background photo, any file for fonts
                // (fonts have no reliable file type on Android).
                pick.setType(pdf ? "application/pdf" : image ? "image/*" : "*/*");
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(Intent.createChooser(pick, getString(pdf ? R.string.choose_pdf : image ? R.string.choose_photo : R.string.choose_file)), PICK_PDF);
                    return true;
                } catch (ActivityNotFoundException e) {
                    pendingPick = null;
                    return false;
                }
            }
        });

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(START_URL);
    }

    /** Looks for a newer version (at most every 30 minutes, when the app comes to the front). */
    private void checkForUpdate() {
        if (System.currentTimeMillis() - lastCheck < 30 * 60 * 1000) return;
        lastCheck = System.currentTimeMillis();
        updater.check(new Updater.Listener() {
            public void ready(String version) { tellPage("window.__appUpdated && window.__appUpdated(" + JSONObject.quote(version) + ")"); }
            public void apkAvailable(String url, String version) { tellPage("window.__apkUpdate && window.__apkUpdate(" + JSONObject.quote(url) + "," + JSONObject.quote(version) + ")"); }
        });
    }

    private void tellPage(final String js) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (pageLoaded) web.evaluateJavascript(js, null);
                else pendingJs += js + ";";
            }
        });
    }

    /** Serves a file from assets/www for the app's private address. */
    private WebResourceResponse asset(String path) {
        if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-cache");
        if (path.contains("..")) return notFound(headers);
        try {
            InputStream in = updater.open(path.substring(1));
            String type = mime(path);
            String charset = type.startsWith("text/") || type.endsWith("json") ? "utf-8" : null;
            return new WebResourceResponse(type, charset, 200, "OK", headers, in);
        } catch (IOException e) {
            return notFound(headers);
        }
    }

    private static WebResourceResponse notFound(Map<String, String> headers) {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".mjs") || p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".webmanifest") || p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == SAVE_FILE) {
            boolean ok = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                try { saveOut = getContentResolver().openOutputStream(data.getData()); ok = saveOut != null; }
                catch (Exception e) { saveOut = null; }
            }
            saveReady(ok);
            return;
        }
        if (requestCode != PICK_PDF || pendingPick == null) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                result = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) result[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
        }
        pendingPick.onReceiveValue(result);
        pendingPick = null;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode != ASK_MIC || pendingMic == null) return;
        PermissionRequest req = pendingMic;
        pendingMic = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) req.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        else req.deny();
    }

    @Override
    public void onBackPressed() {
        // Back closes the open book / goes back a page inside the app before leaving it.
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); checkForUpdate(); }
}
