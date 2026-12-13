#!/usr/bin/env bash
# Builds Capsa from this folder and installs it for the current user: ~/.local/opt/Capsa, a menu entry and an icon. No root needed.
#   npm run models          (once; the smart-search models)
#   bash scripts/install-linux.sh
# Re-run it after pulling changes to update. Your library (Documents/Capsa or Documents/Mindspace) is never touched.
# Why not `npm run package:linux`? On very new Node versions the packager can stop silently while unpacking Electron; this uses unzip and asar instead.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD; WORK=${CAPSA_BUILD_DIR:-$HOME/.cache/capsa-build}; DEST=$HOME/.local/opt/Capsa
VER=$(node -p "require('./node_modules/electron/package.json').version")
ZIP=$(ls "$HOME"/.cache/electron/*/electron-v$VER-linux-x64.zip 2>/dev/null | head -1 || true)
if [ -z "$ZIP" ]; then echo "Downloading Electron $VER (Linux)…"; mkdir -p "$WORK"; ZIP=$WORK/electron-v$VER-linux-x64.zip; curl -fL -o "$ZIP" "https://github.com/electron/electron/releases/download/v$VER/electron-v$VER-linux-x64.zip"; fi
for f in siglip/onnx/vision_model_quantized.onnx ocr/det.onnx ort/ort-wasm-simd-threaded.wasm; do [ -f renderer/vendor/ai/$f ] || echo "WARNING: $f missing; run 'npm run models' or smart search will be off in this build."; done
rm -rf "$WORK/stage" "$WORK/electron"; mkdir -p "$WORK/stage/node_modules" "$WORK/stage/build" "$WORK/electron"
cp main.js preload.js sanitize.js store.js media.js ocr.js importers.js html-meta.js detect-web.js netguard.js ai.js package.json LICENSE README.md SECURITY.md THIRD_PARTY_NOTICES.md "$WORK/stage/"
cp -r renderer licenses "$WORK/stage/"; cp build/icon.png "$WORK/stage/build/"
npm ls --omit=dev --all --parseable 2>/dev/null | grep node_modules | sort -u | while read -r p; do rel=${p#"$ROOT"/node_modules/}; mkdir -p "$WORK/stage/node_modules/$(dirname "$rel")"; cp -a "$p" "$WORK/stage/node_modules/$rel"; done
unzip -q "$ZIP" -d "$WORK/electron"
rm -rf "$DEST"; mkdir -p "$HOME/.local/opt" "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
cp -a "$WORK/electron" "$DEST"; rm -f "$DEST/resources/default_app.asar"
node node_modules/@electron/asar/bin/asar.js pack "$WORK/stage" "$DEST/resources/app.asar"
mv "$DEST/electron" "$DEST/capsa"
node -e "require('./scripts/harden').harden('$DEST/capsa','linux').catch(e=>{console.error(e.message);process.exit(1)})"
cp build/icon.png "$HOME/.local/share/icons/hicolor/512x512/apps/capsa.png"
ln -sf "$DEST/capsa" "$HOME/.local/bin/capsa"
cat > "$HOME/.local/share/applications/capsa.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Capsa
GenericName=Personal library
Comment=Keep what matters: a private library for links, notes, images and PDFs
Exec=$DEST/capsa %U
Icon=capsa
Terminal=false
Categories=Utility;
StartupWMClass=Capsa
StartupNotify=true
DESK
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
rm -rf "$WORK/stage" "$WORK/electron"
echo "Installed Capsa to $DEST. Find it in your application menu, or run: capsa"
