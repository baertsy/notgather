#!/usr/bin/env bash
# Egy fájl feltöltése titkosított FTP-n: FTP_DIR/CEL/index.html. A GitHub-művelet (ftp.yml) hívja.
set -euo pipefail
hiba() { echo "::error::$1"; exit 1; }
FILE=$1
for v in CEL FTP_HOST FTP_USER FTP_PASSWORD; do [ -n "${!v:-}" ] || hiba "Hiányzó beállítás: $v (Settings → Secrets and variables → Actions)"; done
DIR=${FTP_DIR:-}; DIR=${DIR#/}; DIR=${DIR%/}
[[ "$DIR$CEL" =~ ^[A-Za-z0-9._/-]+$ ]] || hiba "Az FTP_DIR csak betűt, számot, pontot, kötőjelet és / jelet tartalmazhat"
BASE="ftp://$FTP_HOST/${DIR:+$DIR/}"

# A jelszó nem parancssori paraméterként megy, hanem a szabványos bemeneten.
esc() { local s=${1//\\/\\\\}; printf '%s' "${s//\"/\\\"}"; }
ftp() { printf 'user = "%s:%s"\n' "$(esc "$FTP_USER")" "$(esc "$FTP_PASSWORD")" | curl -K - --ssl-reqd --silent --show-error --connect-timeout 20 --max-time 180 "$@"; }

# Csak akkor töltünk fel, ha tényleg az iroda mappájában vagyunk: ott van az api/index.php.
LIST=$(ftp --list-only "${BASE}api/") || hiba "Nem sikerült belépni, vagy nincs api/ mappa itt: /$DIR. Ellenőrizd a belépési adatokat és az FTP_DIR értékét."
grep -Eq '(^|/)index\.php\s*$' <<< "$LIST" || hiba "Ez nem az iroda mappája (nincs benne api/index.php): /$DIR"

ftp --ftp-create-dirs -T "$FILE" "${BASE}${CEL}/index.html" || hiba "A feltöltés nem sikerült"
ftp -o /tmp/ng-vissza.html "${BASE}${CEL}/index.html" || hiba "A feltöltött fájl nem olvasható vissza"
cmp -s "$FILE" /tmp/ng-vissza.html || hiba "A feltöltött fájl eltér az eredetitől, indítsd újra a műveletet"
echo "Kész: /${DIR:+$DIR/}$CEL/index.html ($(wc -c < "$FILE") bájt, visszaolvasva egyezik)"
