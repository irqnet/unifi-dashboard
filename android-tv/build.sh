#!/bin/sh
# Builds the Android TV app (APK) for one dashboard:
#   android-tv/build.sh https://status.example.com [output directory]
# Needs these Debian/Ubuntu packages (no Android Studio, no Gradle):
#   default-jdk-headless aapt apksigner dalvik-exchange zipalign libandroid-23-java
# The signing key is created on the first run. Keep it: Android installs an update only
# if it is signed with the same key. ANDROID_TV_KEYSTORE sets another location.
set -eu

url=${1:-}
case "$url" in
  https://?*) cleartext=false ;;
  http://?*) cleartext=true ;;
  *) echo "Usage: $0 https://status.example.com [output directory]" >&2; exit 1 ;;
esac
url=${url%/}
case "$url" in
  *[!A-Za-z0-9.:/_-]*) echo "Unexpected character in the address: $url" >&2; exit 1 ;;
esac

dir=$(cd "$(dirname "$0")" && pwd)
out=${2:-$dir/dist}
keystore=${ANDROID_TV_KEYSTORE:-$dir/release.keystore}
sdk=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
pass=unifi-dashboard # protects nothing by itself: keep the key file private
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cp -R "$dir/app" "$tmp/app"
mkdir "$tmp/gen" "$tmp/classes"
sed "s|__DASHBOARD_URL__|$url|" "$dir/app/res/values/config.xml" > "$tmp/app/res/values/config.xml"
sed "s|=\"__CLEARTEXT__\"|=\"$cleartext\"|" "$dir/app/AndroidManifest.xml" > "$tmp/app/AndroidManifest.xml"
version=$(sed -n 's/.*versionName="\([^"]*\)".*/\1/p' "$dir/app/AndroidManifest.xml")

aapt package -f -m -J "$tmp/gen" -M "$tmp/app/AndroidManifest.xml" -S "$tmp/app/res" -I "$sdk" -F "$tmp/app.apk"
find "$tmp/app/src" "$tmp/gen" -name '*.java' > "$tmp/sources"
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$sdk" -d "$tmp/classes" "@$tmp/sources"
dalvik-exchange --dex --min-sdk-version=21 --output="$tmp/classes.dex" "$tmp/classes"
(cd "$tmp" && aapt add app.apk classes.dex > /dev/null)
zipalign -f 4 "$tmp/app.apk" "$tmp/aligned.apk"

if [ ! -f "$keystore" ]; then
  keytool -genkeypair -keystore "$keystore" -storetype PKCS12 -storepass "$pass" -alias app \
    -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=UniFi Dashboard"
  echo "New signing key: $keystore (keep it for updates)"
fi
apk="$out/unifi-dashboard-tv_$version.apk"
apksigner sign --ks "$keystore" --ks-pass "pass:$pass" --ks-key-alias app --out "$apk" "$tmp/aligned.apk"
rm -f "$apk.idsig"
echo "$apk"
