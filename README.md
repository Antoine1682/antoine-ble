# Name auf dem Ninebot Max G3

Diese Seite baut im Browser eine flashbare Zip-Datei. Darin steht der eingegebene Name unten auf dem Display. Es gibt keinen Upload und keinen Server.

Nur für das **Ninebot Max G3** mit **BLE 0.4.5**. Nicht auf andere Modelle flashen. In `info.json` ist `enforceModel` auf `false` gesetzt, das Modell wird also nicht geprüft.

Flashen auf eigene Gefahr, mit den üblichen Tools.

Die Seite ist kostenlos. Wenn jemand dieses Display für Geld verkauft hat: [tiktok.com/@ant0ine211](https://www.tiktok.com/@ant0ine211).

Der LZO-Kompressor in `js/lzo999.wasm` stammt aus liblzo 2.10 (GPLv2, `vendor/lzo/COPYING`). Neu bauen mit `vendor/lzo/build.sh`.
