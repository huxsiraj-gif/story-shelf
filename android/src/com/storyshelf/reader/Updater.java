package com.storyshelf.reader;

import android.content.Context;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Iterator;

/**
 * Keeps the web app inside the APK up to date without reinstalling.
 *
 * The APK carries a copy of the web app (assets/www, with its version.json). When the website has a newer
 * version, the files that differ from the APK's copy are downloaded into files/www, checked against their
 * SHA-256, and served from there from then on (same private address, so stories and settings are kept).
 * A release that needs newer Android code says so with minApk; then only the "new Android app" notice shows.
 */
class Updater {
    static String BASE = "https://huxsiraj-gif.github.io/story-shelf/"; // not final only so tests can point it elsewhere

    interface Listener {
        void ready(String version);
        void apkAvailable(String url, String version);
    }

    private final Context ctx;
    private final int apkVersion;

    Updater(Context ctx, int apkVersion) { this.ctx = ctx; this.apkVersion = apkVersion; }

    private File liveDir() { return new File(ctx.getFilesDir(), "www"); }

    /** A file of the web app: the downloaded copy if there is one, otherwise the APK's own. */
    InputStream open(String rel) throws IOException {
        File f = new File(liveDir(), rel);
        if (f.isFile()) return new FileInputStream(f);
        return ctx.getAssets().open("www/" + rel);
    }

    private JSONObject bundled() {
        try { return new JSONObject(readAll(ctx.getAssets().open("www/version.json"))); }
        catch (Exception e) { return null; }
    }

    private JSONObject live() {
        File f = new File(liveDir(), "version.json");
        if (!f.isFile()) return null;
        try { return new JSONObject(readAll(new FileInputStream(f))); }
        catch (Exception e) { return null; }
    }

    /** On start: drop a downloaded copy that an installed APK has caught up with, or that needs a newer APK. */
    void tidy() {
        deleteAll(new File(ctx.getFilesDir(), "www-next")); // left by an interrupted or rejected download
        deleteAll(new File(ctx.getFilesDir(), "www-old"));
        JSONObject b = bundled(), l = live();
        if (l == null) { if (liveDir().exists()) deleteAll(liveDir()); return; }
        if (b == null || compare(l.optString("version"), b.optString("version")) <= 0 || l.optInt("minApk", 0) > apkVersion) deleteAll(liveDir());
    }

    /** Checks the website in the background; tells the listener what it finds. */
    void check(final Listener listener) {
        new Thread(new Runnable() {
            public void run() {
                try { checkNow(listener); } catch (Exception ignored) { } // offline or interrupted: try again next time
            }
        }).start();
    }

    private void checkNow(Listener listener) throws Exception {
        JSONObject remote = new JSONObject(get(BASE + "version.json?t=" + System.currentTimeMillis()));
        String version = remote.getString("version");
        String apkUrl = remote.optString("apkUrl", BASE + "dhivehi-vaahaka.apk");
        if (remote.optInt("apk", 0) > apkVersion && apkUrl.startsWith(BASE)) listener.apkAvailable(apkUrl, version);

        JSONObject bundled = bundled(), current = live();
        if (bundled == null) return;
        if (current == null) current = bundled;
        if (compare(version, current.optString("version")) <= 0) return;   // nothing newer
        if (remote.optInt("minApk", 0) > apkVersion) return;               // needs the new Android app first

        JSONObject want = remote.getJSONObject("files"), inApk = bundled.getJSONObject("files");
        JSONObject have = live() != null ? live().optJSONObject("files") : null;
        File next = new File(ctx.getFilesDir(), "www-next");
        deleteAll(next);
        if (!next.mkdirs()) throw new IOException("no space");
        Iterator<String> names = want.keys();
        while (names.hasNext()) {
            String name = names.next();
            if (name.contains("..") || name.startsWith("/")) throw new IOException("bad name");
            String sha = want.getJSONObject(name).getString("sha256");
            if (inApk.has(name) && sha.equals(inApk.getJSONObject(name).optString("sha256"))) continue; // the APK has it
            File dest = new File(next, name);
            File parent = dest.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("no space");
            File old = new File(liveDir(), name);
            if (have != null && have.has(name) && sha.equals(have.getJSONObject(name).optString("sha256")) && old.isFile()) copy(new FileInputStream(old), dest);
            else download(BASE + name + "?v=" + version, dest);
            if (!sha.equals(sha256(dest))) throw new IOException("checksum mismatch: " + name);
        }
        write(new File(next, "version.json"), remote.toString());

        File previous = new File(ctx.getFilesDir(), "www-old");
        deleteAll(previous);
        if (liveDir().exists() && !liveDir().renameTo(previous)) throw new IOException("swap failed");
        if (!next.renameTo(liveDir())) { previous.renameTo(liveDir()); throw new IOException("swap failed"); }
        deleteAll(previous);
        listener.ready(version);
    }

    /** 1.19 vs 1.2: compared number by number (1.19 is newer). */
    static int compare(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? parse(x[i]) : 0, q = i < y.length ? parse(y[i]) : 0;
            if (p != q) return p < q ? -1 : 1;
        }
        return 0;
    }

    private static int parse(String s) { try { return Integer.parseInt(s); } catch (NumberFormatException e) { return 0; } }

    private static HttpURLConnection connect(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setRequestProperty("Cache-Control", "no-cache");
        if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
        return c;
    }

    private static String get(String url) throws IOException { return readAll(connect(url).getInputStream()); }

    private static void download(String url, File dest) throws IOException { copy(connect(url).getInputStream(), dest); }

    private static void copy(InputStream in, File dest) throws IOException {
        OutputStream out = new FileOutputStream(dest);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally { in.close(); out.close(); }
    }

    private static void write(File f, String text) throws IOException {
        OutputStream out = new FileOutputStream(f);
        try { out.write(text.getBytes("UTF-8")); } finally { out.close(); }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally { in.close(); }
        return out.toString("UTF-8");
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        InputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        } finally { in.close(); }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static void deleteAll(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteAll(k);
        f.delete();
    }
}
