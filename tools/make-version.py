#!/usr/bin/env python3
"""Writes version.json: the version list the apps use to update themselves.

The website and the Android app read it from https://huxsiraj-gif.github.io/story-shelf/version.json.
The Android app compares each file's SHA-256 with what it has and downloads only what changed.
Run it before every release (android/build.sh runs it), then commit version.json.

  version  - APP_VER in app.js (shown in the footer)
  apk      - versionCode of the newest Android app (android/AndroidManifest.xml)
  minApk   - the oldest Android app that can run this web version. Raise it to the new versionCode
             only when a release needs new Android code (for example a new bridge function).
"""
import hashlib, json, os, re

MIN_APK = 20  # Android app 1.19, the first that updates itself

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ["index.html", "app.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "install-qr.svg", "brand/background.jpg", "brand/splash-art.svg"]
for d in ("lib", "lib/wasm", "fonts", "fonts/dv", "dict"):
    for name in sorted(os.listdir(os.path.join(ROOT, d))):
        if not name.startswith("LICENSE") and os.path.isfile(os.path.join(ROOT, d, name)):
            FILES.append(f"{d}/{name}")

html = open(os.path.join(ROOT, "app.js"), encoding="utf-8").read()
version = re.search(r'const APP_VER = "([\d.]+)"', html).group(1)
apk = int(re.search(r'android:versionCode="(\d+)"', open(os.path.join(ROOT, "android/AndroidManifest.xml")).read()).group(1))

files = {}
for f in FILES:
    data = open(os.path.join(ROOT, f), "rb").read()
    files[f] = {"sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}

out = {"version": version, "apk": apk, "minApk": MIN_APK,
       "apkUrl": "https://huxsiraj-gif.github.io/story-shelf/dhivehi-vaahaka.apk", "files": files}
with open(os.path.join(ROOT, "version.json"), "w") as fh:
    json.dump(out, fh, indent=1)
print(f"version.json: v{version}, apk {apk}, minApk {MIN_APK}, {len(files)} files")
