#!/bin/bash

# Environment Setup
export ANDROID_HOME=$HOME/android-sdk
export PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/34.0.0
export JAVA_HOME=$(dirname $(dirname $(readlink -f $(which java))))

# Defaults to the whole site; pass a single tool folder to wrap just that.
#
#   npm run apk:build                   # the whole site
#   ./scripts/spit-apk.sh habit-tracker

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR=$(realpath "${1:-$REPO_ROOT}")
APP_NAME=$(basename "$TARGET_DIR")
PACKAGE_NAME="com.tibi.${APP_NAME//[^a-zA-Z0-9]/}"

echo "🚀 Starting APK Build Process for: $APP_NAME"

# 1. Create build directory in internal storage
BUILD_DIR="$HOME/build-temp-$APP_NAME"
echo "⚠️  Preparing project in $BUILD_DIR..."
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/www"
cp -r "$TARGET_DIR"/* "$BUILD_DIR/www/"
cd "$BUILD_DIR" || exit

# 2. Capacitor Initialization
echo "📦 Installing stable Capacitor packages..."
npm init -y
npm install @capacitor/cli@6.1.2 @capacitor/core@6.1.2 @capacitor/android@6.1.2 --save --force

# Force Secure Context and point to www
cat > capacitor.config.json <<EOF
{
  "appId": "$PACKAGE_NAME",
  "appName": "$APP_NAME",
  "webDir": "www",
  "server": {
    "androidScheme": "https",
    "hostname": "localhost"
  }
}
EOF

# 3. Initialize Android Platform
echo "🤖 Adding Android platform..."
npx cap add android

# 4. Force SDK 34
echo "📝 Forcing SDK 34..."
find android -name "build.gradle" -exec sed -i 's/compileSdk.*/compileSdk 34/g' {} +
find android -name "build.gradle" -exec sed -i 's/targetSdk.*/targetSdk 34/g' {} +

# 5. Sync/Copy assets
echo "🔄 Syncing assets..."
npx cap copy

# 6. The "Deep AAPT2 Hijack" (Search everywhere in .gradle)
echo "🔧 Deep Hijacking Gradle's AAPT2..."
NATIVE_AAPT2=$(which aapt2)
find $HOME/.gradle -name "aapt2" -type f | while read -r line; do
    echo "Swapping: $line"
    rm "$line"
    ln -s "$NATIVE_AAPT2" "$line"
done

# 7. Build the APK
echo "🏗️  Compiling APK with Gradle..."
cd android || exit

# Ensure local.properties is set
cat > local.properties <<EOF
sdk.dir=$ANDROID_HOME
android.aapt2FromMaven=false
android.aapt2=$NATIVE_AAPT2
EOF

# Build with memory constraints and skip daemon
./gradlew assembleDebug -Pandroid.aapt2=$NATIVE_AAPT2 --no-daemon

# 8. Locate and Output the APK
APK_PATH=$(find app/build/outputs/apk/debug/ -name "*.apk" | head -n 1)

if [ -f "$APK_PATH" ]; then
    echo "✅ SUCCESS!"
    FINAL_DEST="$TARGET_DIR/$APP_NAME-debug.apk"
    cp "$APK_PATH" "$FINAL_DEST"
    echo "📍 APK Location: $FINAL_DEST"
else
    echo "❌ Build failed. Check the logs above."
fi
