#!/bin/sh
# Genera www/ para Capacitor a partir de cajero/ y dashboard/config.js,
# ajustando las rutas "../dashboard/" para que queden dentro de la app.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/android-app/www"
rm -rf "$DEST" && mkdir -p "$DEST/dashboard"
cp "$ROOT"/cajero/* "$DEST"/
cp "$ROOT/dashboard/config.js" "$ROOT/dashboard/styles.css" "$DEST/dashboard/"
sed -i '' 's#\.\./dashboard/#dashboard/#g' "$DEST/index.html" "$DEST/sw.js"
echo "www listo en $DEST"
