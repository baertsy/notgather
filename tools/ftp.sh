#!/usr/bin/env bash
# Egy fájl feltöltése titkosított FTP-n: FTP_DIR/CEL/index.html. A GitHub-művelet (ftp.yml) hívja.
set -euo pipefail
hiba() { echo "::error::$1"; exit 1; }
FILE=$1
for v in CEL FTP_SERVER FTP_USERNAME FTP_PASSWORD; do [ -n "${!v:-}" ] || hiba "Hiányzó beállítás: $v (Settings → Secrets and variables → Actions)"; done
DIR=${FTP_DIR:-}; DIR=${DIR#/}; DIR=${DIR%/}
[[ "$DIR$CEL" =~ ^[A-Za-z0-9._/-]+$ ]] || hiba "Az FTP_DIR csak betűt, számot, pontot, kötőjelet és / jelet tartalmazhat"
SRV=${FTP_SERVER#*://}; SRV=${SRV%%/*}
# A tanúsítvány a tárhelyszolgáltató szerverének nevére szól, ezért azon a néven csatlakozunk,
# de csak akkor, ha az ugyanaz a gép, mint az FTP_SERVER.
if [ -n "${FTP_NEV:-}" ]; then
  ip() { getent ahostsv4 "$1" | awk 'NR==1{print $1}'; }
  A=$(ip "${SRV%%:*}"); B=$(ip "$FTP_NEV")
  [ -n "$A" ] && [ "$A" = "$B" ] || hiba "Az FTP_SERVER és a(z) $FTP_NEV nem ugyanaz a gép. Ha költözött a tárhely, írd át az FTP_NEV sort a .github/workflows/ftp.yml fájlban."
  SRV=$FTP_NEV
fi

# A jelszó nem parancssori paraméterként megy, hanem a szabványos bemeneten.
esc() { local s=${1//\\/\\\\}; printf '%s' "${s//\"/\\\"}"; }
ftp() { printf 'user = "%s:%s"\n' "$(esc "$FTP_USERNAME")" "$(esc "$FTP_PASSWORD")" | curl -K - --ssl-reqd --silent --show-error --connect-timeout 20 --max-time 180 "$@"; }

lista() { ftp --list-only "ftp://$SRV/${1:+$1/}" 2>/dev/null | tr -d '\r' | sed 's|.*/||' | grep -vE '^\.*$' || true; }
# Iroda mappája az, ahol az api/inc/bootstrap.php megvan.
iroda() { grep -qx 'bootstrap.php' <<< "$(lista "${1:+$1/}api/inc")"; }

if ! ftp --list-only "ftp://$SRV/" > /dev/null; then
  # Gyakori ok: a tanúsítvány a tárhelyszolgáltató szerverének nevére szól, nem a saját domainre.
  H=${SRV%%:*}; P=21; [[ "$SRV" == *:* ]] && P=${SRV##*:}
  echo "A szerver tanúsítványa ezekre a nevekre szól:"
  timeout 20 openssl s_client -connect "$H:$P" -starttls ftp < /dev/null 2> /dev/null | openssl x509 -noout -issuer -ext subjectAltName 2> /dev/null || echo "(nem olvasható)"
  echo "Az IP-cím visszafelé: $(getent hosts "$(getent ahostsv4 "$H" | awk 'NR==1{print $1}')" | awk '{print $2}')"
  hiba "Nem sikerült belépni az FTP-szerverre"
fi
if [ -n "$DIR" ]; then
  iroda "$DIR" || hiba "Ez nem az iroda mappája (nincs benne api/inc/bootstrap.php): /$DIR"
else
  # Megkeressük: a belépési mappa, a webgyökér, és ezek közvetlen almappái.
  TALALT=()
  for g in "" public_html www htdocs web; do
    if iroda "$g"; then TALALT+=("$g"); fi
    while read -r d; do
      [[ "$d" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ && ! "$d" =~ \.(php|html?|txt|zip|png|jpg|ico|css|js|log)$ ]] || continue
      p=${g:+$g/}$d
      [[ "$p" =~ ^(public_html|www|htdocs|web|mail|ssl|logs|etc|tmp|api|assets)$ ]] && continue
      if iroda "$p"; then TALALT+=("$p"); fi
    done <<< "$(lista "$g")"
  done
  # cPanelen a www a public_html másik neve
  if [[ " ${TALALT[*]-} " == *" public_html"* ]]; then
    for i in "${!TALALT[@]}"; do [[ "${TALALT[$i]}" == www || "${TALALT[$i]}" == www/* ]] && unset "TALALT[$i]"; done
  fi
  [ ${#TALALT[@]} -gt 0 ] || hiba "Nem találom az iroda mappáját (api/inc/bootstrap.php). Add meg az FTP_DIR változóban."
  [ ${#TALALT[@]} -eq 1 ] || hiba "Több iroda is van: $(printf '/%s ' "${TALALT[@]}"). Add meg az FTP_DIR változóban, melyik kell."
  DIR="${TALALT[*]}"
fi
BASE="ftp://$SRV/${DIR:+$DIR/}"

ftp --ftp-create-dirs -T "$FILE" "${BASE}${CEL}/index.html" || hiba "A feltöltés nem sikerült"
ftp -o /tmp/ng-vissza.html "${BASE}${CEL}/index.html" || hiba "A feltöltött fájl nem olvasható vissza"
cmp -s "$FILE" /tmp/ng-vissza.html || hiba "A feltöltött fájl eltér az eredetitől, indítsd újra a műveletet"
echo "Kész: /${DIR:+$DIR/}$CEL/index.html ($(wc -c < "$FILE") bájt, visszaolvasva egyezik)"
