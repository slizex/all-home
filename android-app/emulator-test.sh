#!/usr/bin/env bash
# Rauchtest der All-Home-App im Android-Emulator (GitHub Actions, Abbild google_apis = adb root).
#  1. ohne Netz      → Offline-Seite aus der APK
#  2. mit Netz       → All-Home-Anmeldung live, Versionszeile beweist Brücke + Plugin „AllHome“
#  3a. Symbol       → App-Symbol hell/dunkel folgt dem Modus (Launcher-Zwischenspeicher, Job, App-Start)
#  3. dunkel         → Darstellung im Nachtmodus
#  4. Schutz an      → FLAG_SECURE am Fenster
#  5. Sperre an      → PIN-Abfrage, Abbrechen lässt das Sperrbild stehen, „Entsperren“ + PIN öffnet
#  6. Verknüpfung, Teilen ohne Datei → kein Absturz
#  7. allhome://start ohne Paketangabe (wie aus AllTrack „Zu All-Home“) → App kommt nach vorn
# Bildschirmfotos (ohne Bildschirmschutz), Bildschirmtexte und ein gefiltertes Protokoll landen in emulator-ergebnis/.
set -u
APK="$1"
PKG=de.slizex.allhome
AKT=$PKG/.MainActivity
OUT=emulator-ergebnis
mkdir -p "$OUT"
FEHLER=0
ok() { echo "::notice title=Emulator::$1"; }
nein() { echo "::error title=Emulator::$1"; FEHLER=1; }
foto() { adb exec-out screencap -p > "$OUT/$1.png"; }
# uiautomator bricht im Emulator gelegentlich ab („Bad file descriptor“) – bis zu dreimal versuchen
text() {
  for v in 1 2 3; do
    adb shell rm -f /sdcard/ui.xml > /dev/null 2>&1
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
    adb exec-out cat /sdcard/ui.xml > "$OUT/$1.xml" 2> /dev/null
    if grep -q "<hierarchy" "$OUT/$1.xml"; then return 0; fi
    sleep 2
  done
  return 1
}
hat() { grep -q "$2" "$OUT/$1.xml"; }
# WebView baut seinen Bildschirmtext verzögert auf – bis zu n Sekunden auf das Muster warten
warte() {
  local ende=$((SECONDS + $3))
  while [ $SECONDS -lt $ende ]; do
    if text "$1" && hat "$1" "$2"; then return 0; fi
    sleep 2
  done
  return 1
}
# Mitte eines nativen Elements mit genau diesem Text antippen
tippe() {
  local b
  b=$(tr '>' '\n' < "$OUT/$1.xml" | grep "text=\"$2\"" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  [ -n "$b" ] || return 1
  set -- $b
  adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 ))
}
vorne() { adb shell dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity" | sed 's/^ *//' | tr -d '\r'; }
starten() { adb shell am start -W -n "$AKT" > /dev/null; }
# Einstellungen der App direkt setzen (sperre, bildschirmschutz) – nur mit adb root möglich
prefs() {
  adb shell am force-stop "$PKG"
  local u
  u=$(adb shell stat -c %u "/data/data/$PKG" | tr -d '\r')
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n    <boolean name="sperre" value="%s" />\n    <boolean name="bildschirmschutz" value="%s" />\n    <boolean name="eingerichtet" value="true" />\n</map>\n' "$1" "$2" > /tmp/allhome_app.xml
  adb push /tmp/allhome_app.xml /data/local/tmp/allhome_app.xml > /dev/null
  adb shell "mkdir -p /data/data/$PKG/shared_prefs && cp /data/local/tmp/allhome_app.xml /data/data/$PKG/shared_prefs/allhome_app.xml && chown -R $u:$u /data/data/$PKG/shared_prefs && chmod 771 /data/data/$PKG/shared_prefs && chmod 660 /data/data/$PKG/shared_prefs/allhome_app.xml && restorecon -R /data/data/$PKG/shared_prefs"
}

adb root > /dev/null 2>&1; sleep 3; adb wait-for-device
adb install -r "$APK" > /dev/null || { nein "Installation fehlgeschlagen"; exit 1; }
ok "Installiert: $(adb shell dumpsys package $PKG | grep -m1 versionName | tr -d ' \r') · Android $(adb shell getprop ro.build.version.release | tr -d '\r') · WebView $(adb shell dumpsys package com.google.android.webview | grep -m1 versionName | tr -d ' \r')"
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell wm dismiss-keyguard > /dev/null 2>&1
adb logcat -c

# 1. ohne Netz
prefs false false
adb shell svc wifi disable; adb shell svc data disable; sleep 3
starten; sleep 8
warte 1-offline "Keine Verbindung" 20; foto 1-offline
if hat 1-offline "Keine Verbindung"; then ok "Ohne Netz: Offline-Seite"; else nein "Ohne Netz: Offline-Seite fehlt (vorne: $(vorne))"; fi

# 2. mit Netz – die Offline-Seite versucht es selbst wieder
adb shell svc wifi enable; adb shell svc data enable
warte 2-anmeldung "All-Home-App" 90; sleep 1; foto 2-anmeldung
if hat 2-anmeldung "Anmelden"; then ok "Mit Netz: All-Home-Anmeldung geladen"; else nein "Mit Netz: Anmeldung nicht geladen"; fi
if hat 2-anmeldung "All-Home-App"; then ok "Brücke und Plugin AllHome laufen (Versionszeile)"; else nein "Versionszeile fehlt – Brücke oder Plugin?"; fi

SYMBOLNAME="All-Home"
# 3a. App-Symbol folgt hell/dunkel – auch wenn der Launcher Symbole zwischenspeichert (ColorOS).
#     Gemessen wird die mittlere Helligkeit in der Mitte des Symbols in der App-Übersicht (0 = schwarz, 100 = weiß).
read -r BR HO <<< "$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1 | tr 'x' ' ')"
helligkeit() { # x0 y0 x1 y1 → 0..100 aus einem rohen Bildschirmabzug (ohne Bildbibliothek)
  adb exec-out screencap > /tmp/roh.bin
  python3 - "$@" <<'PY'
import struct, sys
x0, y0, x1, y1 = map(int, sys.argv[1:5])
d = open('/tmp/roh.bin', 'rb').read()
w, h = struct.unpack('<II', d[:8])
kopf = len(d) - w * h * 4
s = n = 0
for y in range(max(0, y0), min(h, y1), 2):
    for x in range(max(0, x0), min(w, x1), 2):
        o = kopf + (y * w + x) * 4
        s += 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]
        n += 1
print(round(s / n / 2.55) if n else '')
PY
}
symbol() { # $1 Name → Helligkeit des Symbols „$SYMBOLNAME“ in der App-Übersicht (leer = nicht gefunden)
  adb shell input keyevent 3; sleep 2
  adb shell input swipe $((BR / 2)) $((HO * 3 / 4)) $((BR / 2)) $((HO / 5)) 250; sleep 3
  text "$1" || true; foto "$1"
  local b
  b=$(tr '>' '\n' < "$OUT/$1.xml" | grep -E "(text|content-desc)=\"$SYMBOLNAME\"" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' ')
  [ -n "$b" ] || { echo ""; return; }
  set -- $b
  local h=$(( $4 - $2 )) cx=$(( ($1 + $3) / 2 ))
  local cy=$(( $2 + h * 38 / 100 )) s=$(( h * 12 / 100 ))
  helligkeit $((cx - s)) $((cy - s)) $((cx + s)) $((cy + s))
}
adb shell cmd uimode night no; sleep 1
starten; sleep 4                                   # App einmal im Hellen: Zustand gemerkt, Job geplant
S1=$(symbol 3a-symbol-hell)
adb shell cmd uimode night yes; sleep 10           # App im Hintergrund: Job stößt den Launcher an
S2=$(symbol 3a-symbol-dunkel)
adb shell am force-stop "$PKG"                     # ohne App und Job: zeigt der Launcher das alte Symbol?
adb shell cmd uimode night no; sleep 6
S3=$(symbol 3a-symbol-hell-gestoppt)
starten; sleep 5                                   # App-Start gleicht aus
S4=$(symbol 3a-symbol-hell-nach-start)
adb shell input keyevent 3
echo "Symbol-Helligkeit: hell $S1 · dunkel (App im Hintergrund) $S2 · hell nach Stopp $S3 · hell nach App-Start $S4" >> "$OUT/ablauf.txt"
if [ -n "$S1" ] && [ -n "$S2" ] && [ -n "$S4" ] && [ "$S1" -gt 50 ] && [ "$S2" -lt 50 ] && [ "$S4" -gt 50 ]; then
  ok "Symbol folgt hell/dunkel: hell $S1 · dunkel $S2 · nach Stopp $S3 · nach App-Start $S4"
else
  echo "::warning title=Symbol::Messung auffällig: hell $S1 · dunkel $S2 · nach Stopp $S3 · nach App-Start $S4 (0 = schwarz, 100 = weiß)"
fi

# 3. dunkel
adb shell cmd uimode night yes; sleep 1
adb shell am force-stop "$PKG"; starten
warte 3-dunkel "Anmelden" 30; foto 3-dunkel
adb shell cmd uimode night no; sleep 1

# 4. Bildschirmschutz
prefs false true
# Der Emulator beendet Apps gelegentlich, wenn die Google-Play-Dienste neu starten – dann noch einmal starten
SICHER=0
for v in 1 2 3; do
  starten; sleep 8
  if vorne | grep -q "$PKG" && adb shell dumpsys window windows | grep -A40 "$PKG/$PKG.MainActivity" | grep "fl=" | grep -q "SECURE"; then SICHER=1; break; fi
done
if [ $SICHER = 1 ]; then ok "Bildschirmschutz: Fenster ist FLAG_SECURE"; else nein "Bildschirmschutz: FLAG_SECURE fehlt (vorne: $(vorne))"; fi
foto 4-schutz-schwarz

# 5. App-Sperre mit Geräte-PIN
adb shell locksettings set-pin 2580 > /dev/null
adb shell wm dismiss-keyguard > /dev/null 2>&1
# Neue Geräte-PIN startet die Google-Play-Dienste neu – Android beendet dabei Apps, die deren Schriften nutzen.
# Abwarten, sonst misst der Test diesen Neustart statt der App.
sleep 30
prefs true false
starten; sleep 4
warte 5-sperre "All-Home entsperren" 15; foto 5-sperre
echo "vorne vor PIN: $(vorne)" >> "$OUT/ablauf.txt"
if hat 5-sperre "All-Home entsperren"; then ok "Sperre: PIN-Abfrage erscheint beim Start"; else nein "Sperre: keine Abfrage (vorne: $(vorne))"; fi
# Abfrage abbrechen → das native Sperrbild bleibt; über „Entsperren“ erneut.
# Das erste „Zurück“ schließt nur die Tastatur der PIN-Eingabe, das zweite die Abfrage.
adb shell input keyevent 4; sleep 1
adb shell input keyevent 4; sleep 2
warte 5c-sperrbild "All-Home ist gesperrt" 10; foto 5c-sperrbild
if hat 5c-sperrbild "All-Home ist gesperrt" && hat 5c-sperrbild "Entsperren"; then ok "Sperre: Abbrechen lässt das Sperrbild stehen"; else nein "Sperre: nach Abbrechen kein Sperrbild"; fi
tippe 5c-sperrbild "Entsperren"; sleep 2
warte 5d-erneut "All-Home entsperren" 10 || nein "Sperre: „Entsperren“ öffnet keine Abfrage"
adb shell input text 2580; sleep 1
adb shell input keyevent 66; sleep 3
echo "vorne nach PIN: $(vorne)" >> "$OUT/ablauf.txt"
warte 6-entsperrt "Anmelden" 20; foto 6-entsperrt
if hat 6-entsperrt "Anmelden" && ! hat 6-entsperrt "All-Home ist gesperrt"; then ok "Sperre: nach PIN wieder offen"; else nein "Sperre: nach PIN nicht offen (vorne: $(vorne))"; fi
adb shell locksettings clear --old 2580 > /dev/null

# 6. Verknüpfung „Scannen“ und Teilen ohne Datei
prefs false false
adb shell am start -W -a android.intent.action.VIEW -d "allhome://scan" -n "$AKT" > /dev/null; sleep 6
adb shell am start -W -a android.intent.action.SEND -t application/pdf -n "$AKT" > /dev/null; sleep 2
warte 7-danach "Anmelden" 20; foto 7-danach
if hat 7-danach "Anmelden"; then ok "Verknüpfung und Teilen: App bleibt stabil"; else nein "Verknüpfung/Teilen: Anmeldung nicht sichtbar (vorne: $(vorne))"; fi

# 7. allhome://start wie aus der AllTrack-App: ohne Paketangabe, die App liegt vorher im Hintergrund
ZIEL=$(adb shell cmd package resolve-activity --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "allhome://start" | tail -1 | tr -d '\r')
echo "allhome://start → $ZIEL" >> "$OUT/ablauf.txt"
if [ "$ZIEL" = "$AKT" ]; then ok "allhome://start: Filter greift ($ZIEL)"; else nein "allhome://start: kein passender Filter ($ZIEL)"; fi
adb shell input keyevent 3; sleep 2
adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "allhome://start" > /dev/null; sleep 4
warte 8-start "Anmelden" 20; foto 8-start
if vorne | grep -q "$PKG" && hat 8-start "Anmelden"; then ok "allhome://start öffnet All-Home"; else nein "allhome://start öffnet All-Home nicht (vorne: $(vorne))"; fi

# Protokoll: nur die App, Capacitor, Biometrie/Anmeldedialog, Abstürze, Aktivitäten
adb logcat -d -v time > "$OUT/logcat-voll.txt"
grep -E "$PKG|Capacitor|AllHome|Biometric|AuthController|AuthService|KeyguardManager|ConfirmDeviceCredential|ActivityTaskManager: (START|Displayed)|AndroidRuntime" "$OUT/logcat-voll.txt" | grep -v "UiAutomation" | tail -400 > "$OUT/logcat.txt"
if grep -A3 "FATAL EXCEPTION" "$OUT/logcat-voll.txt" | grep -q "Process: $PKG"; then
  nein "Absturz der App: $(grep -A6 'FATAL EXCEPTION' "$OUT/logcat-voll.txt" | grep -A5 "Process: $PKG" | tr '\n' ' ' | cut -c1-500)"
else
  ok "Keine Abstürze der App im Protokoll"
fi
rm -f "$OUT/logcat-voll.txt"
exit $FEHLER
