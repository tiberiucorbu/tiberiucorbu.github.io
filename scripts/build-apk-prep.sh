#!/bin/bash
#
# Writes a Capacitor config into a folder so it can be wrapped as an APK.
# Defaults to the whole site; pass a single tool folder to wrap just that.
#
#   npm run apk:prep                        # the whole site
#   ./scripts/build-apk-prep.sh habit-tracker

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR=$(realpath "${1:-$REPO_ROOT}")
APP_NAME=$(basename "$TARGET_DIR")
PACKAGE_NAME="com.tibi.${APP_NAME//[^a-zA-Z0-9]/}"

echo "🚀 Preparing APK project for: $APP_NAME"
cd "$TARGET_DIR" || exit

# 1. Initialize Capacitor
if [ ! -f "capacitor.config.json" ]; then
    echo "📦 Initializing Capacitor..."
    npx cap init "$APP_NAME" "$PACKAGE_NAME" --web-dir .
fi

# 2. Force Secure Context (HTTPS) configuration
echo "🔒 Configuring Secure Context (HTTPS) for JS features..."
cat > capacitor.config.json <<EOF
{
  "appId": "$PACKAGE_NAME",
  "appName": "$APP_NAME",
  "webDir": ".",
  "server": {
    "androidScheme": "https",
    "hostname": "localhost"
  },
  "android": {
    "webContentsDebuggingEnabled": true
  }
}
EOF

# 3. Update manifest.json if it exists
if [ -f "manifest.json" ]; then
    echo "📱 Optimizing manifest.json for standalone mode..."
    sed -i 's/"display": ".*"/"display": "standalone"/' manifest.json
fi

echo "✅ Preparation complete!"
echo "Next steps:"
echo "1. Move this folder to a PC/Mac with Android Studio."
echo "2. Run: npx cap add android"
echo "3. Run: npx cap build android"
