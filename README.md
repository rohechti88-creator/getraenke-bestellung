# Getränke-Bestellung (Louis & Nico)

Bestellseite für die Geburtstagsfeier. Gäste tippen Getränke an, an der Theke kommt ein Bon mit Nummer raus.

- `index.html` – die Bestellseite (läuft komplett offline)
- `sw.js` – speichert die Seite auf dem iPad, wenn sie über GitHub Pages geöffnet wird
- `druckbruecke-party.js` – Party-Druckbrücke für den Mac: liefert die Seite ans iPad aus und schickt die Bons direkt an den Epson-Bondrucker (ESC/POS, Port 9100, gleiche Technik wie die CaSa Druck-Brücke)

## Druckbrücke auf dem Mac einrichten (einmal)

Terminal öffnen (cmd + Leertaste, `Terminal`, Enter) und diese Zeile einfügen, Enter:

```
mkdir -p ~/Party-Bestellung && printf '%s\n' '#!/bin/bash' 'cd ~/Party-Bestellung' 'for f in index.html sw.js druckbruecke-party.js; do curl -fsSL -m 8 -o "$f.neu" "https://raw.githubusercontent.com/rohechti88-creator/getraenke-bestellung/main/$f" && mv "$f.neu" "$f"; rm -f "$f.neu"; done' 'node druckbruecke-party.js' > ~/Desktop/"Party-Druckbrücke starten.command" && chmod +x ~/Desktop/"Party-Druckbrücke starten.command" && open ~/Desktop/"Party-Druckbrücke starten.command"
```

Danach liegt auf dem Schreibtisch **Party-Druckbrücke starten**. Doppelklick startet sie (holt vorher die neueste Version, wenn Internet da ist).

## Netz

| Gerät | Adresse |
|---|---|
| MacBook (USB-LAN-Adapter) | 192.168.0.10 |
| iPad (USB-C-LAN-Adapter) | 192.168.0.20 |
| Epson (Küchendrucker Mondo) | 192.168.0.129 |

Alle drei am Switch, Maske 255.255.255.0, Router leer. Auf dem iPad die Seite öffnen: `http://192.168.0.10:9181`
