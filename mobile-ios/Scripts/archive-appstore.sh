#!/usr/bin/env bash
# Builds the App Store package (.ipa) for JNN.
#
#   bash Scripts/archive-appstore.sh
#
# Needs: Xcode signed in to the Apple developer account (Xcode → Settings →
# Accounts) and VEXON_DEVELOPMENT_TEAM set in Config/Local.xcconfig.
# Output: build/AppStore/VEXON.ipa — upload it with the Transporter app, or
# upload the archive from Xcode's Organizer instead.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! grep -Eq '^[[:space:]]*VEXON_DEVELOPMENT_TEAM[[:space:]]*=[[:space:]]*[A-Z0-9]{10}' Config/Local.xcconfig 2>/dev/null; then
  echo "Set VEXON_DEVELOPMENT_TEAM = <your 10-character team id> in Config/Local.xcconfig first." >&2
  exit 1
fi

bash Scripts/generate-project.sh

ARCHIVE=build/AppStore/VEXON.xcarchive
rm -rf build/AppStore
xcodebuild -project VEXON.xcodeproj -scheme VEXON -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates archive

xcodebuild -exportArchive -archivePath "$ARCHIVE" \
  -exportOptionsPlist Scripts/ExportOptions-AppStore.plist \
  -exportPath build/AppStore -allowProvisioningUpdates

echo "Done: $(pwd)/build/AppStore/VEXON.ipa"
