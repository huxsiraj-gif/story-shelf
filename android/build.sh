#!/usr/bin/env bash
# Builds dhivehi-vaahaka.apk (with the web app packed inside) without Gradle, using the Android tools from Ubuntu's packages:
#   sudo apt-get install android-sdk-platform-23 android-sdk-build-tools apksigner zipalign
# Signing key: KEYSTORE=/path/story-shelf.keystore KEYSTORE_PASS=... ./build.sh
# Keep the same keystore for every update: Android only installs an update signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
JAR="$SDK/platforms/android-23/android.jar"
# Resources need Android 12 (API 31) for the launch screen settings in res/values-v31; the code still builds against API 23.
# Get it from https://dl.google.com/android/repository/platform-31_r01.zip into $SDK/platforms/android-31.
RES_JAR="$SDK/platforms/android-31/android.jar"
DX="$SDK/build-tools/29.0.3/dx"
: "${KEYSTORE:?Set KEYSTORE to the signing keystore}"; : "${KEYSTORE_PASS:?Set KEYSTORE_PASS}"
python3 ../tools/make-version.py   # the version list the apps update from (commit version.json too)
rm -rf build && mkdir -p build/gen build/classes build/assets/www/brand
# The web app goes inside the APK, so the app needs no website and no network.
(cd .. && cp -r index.html app.js manifest.webmanifest icon.svg icon-192.png icon-512.png apple-touch-icon.png install-qr.svg version.json lib fonts dict android/build/assets/www/ && cp brand/background.jpg brand/splash-art.svg android/build/assets/www/brand/)
aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$RES_JAR"
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$JAR" -d build/classes \
  $(find src build/gen -name '*.java')
"$DX" --dex --min-sdk-version=21 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -A build/assets -I "$RES_JAR" -F build/unaligned.apk
(cd build && aapt add unaligned.apk classes.dex >/dev/null)
zipalign -f -p 4 build/unaligned.apk build/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out dhivehi-vaahaka.apk build/aligned.apk
apksigner verify --print-certs dhivehi-vaahaka.apk | head -3
echo "Built $(pwd)/dhivehi-vaahaka.apk"
