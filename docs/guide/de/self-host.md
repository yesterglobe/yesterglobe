---

title: Den Geschichtsatlas selbst betreiben, mit Docker
description: Eine eigene Kopie des Geschichtsatlas für Schule, Museum oder Heimnetz: ein Befehl mit Docker, ein kleiner Server reicht. Ohne Datenbank und ohne Schlüssel.
group: use
order: 11
---

# Den Atlas selbst betreiben

Für ein Museum, eine Schule ohne Internet oder einfach so: Der ganze Atlas steckt in einem einzigen Paket.

## Ausprobieren

Mit [Docker](https://docs.docker.com/get-docker/) genügt ein Befehl:

```sh
docker run --rm -p 4180:4180 ghcr.io/yesterglobe/yesterglobe
```

Danach läuft er auf `http://localhost:4180`. Eine Datenbank oder Schlüssel für andere Dienste braucht er nicht.

## Was er braucht

- etwa 200 MB Arbeitsspeicher und ein paar Gigabyte Platz auf der Platte
- einen Browser mit WebGL 2, also jeden aktuellen

Bilder, Höhendaten und Auszüge aus Wikipedia holt der Server beim ersten Mal aus dem Netz und merkt sie sich. Ohne Internet läuft der Atlas auch, nur ohne diese.

## Im Internet anbieten

Der Ordner `deploy` enthält alles für einen kleinen Server mit HTTPS und automatischen Aktualisierungen. Die Schritte stehen unter [Hosting](../../hosting.md) (englisch).

Wer eine Seite öffentlich anbietet, braucht in Deutschland meist ein Impressum. Der Atlas erzeugt die Seite dafür aus einer kleinen Datei.

## Eigene Inhalte

Lade das Projekt von GitHub, ergänze Daten in `data/datasets` und baue das Paket selbst:

```sh
docker build -t mein-atlas .
```

Du darfst alles verändern. Der Code steht unter der MIT-Lizenz, die Daten unter den Lizenzen, die auf der [Seite über die Daten](/de/data) stehen. Wenn deine Ergänzung auch anderen hilft, freuen wir uns über einen [Beitrag](index.md).
