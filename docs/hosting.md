# Hosting

The atlas is one container image with everything in it: data, API and web app. It needs no database and no
secrets, about 300 MB of memory and a few gigabytes of disk. Any server that runs Docker will do.

```
merge into main → GitHub builds and tries the image → the server fetches it → the atlas is up to date
```

The server asks for a new image every five minutes. Nobody pushes to it, so GitHub holds no key to the
server. Whoever takes over the repository could change the atlas, but not the machine it runs on.

| File                                          | What it does                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| [`Dockerfile`](../Dockerfile)                 | Builds the image, for Intel, AMD and ARM                               |
| [`image.yml`](../.github/workflows/image.yml) | Builds and tries it on GitHub, publishes it to `ghcr.io` after a merge |
| [`deploy/compose.yml`](../deploy/compose.yml) | The atlas and Caddy, both without rights and with a read-only disk     |
| [`deploy/Caddyfile`](../deploy/Caddyfile)     | HTTPS certificates, redirects, no log of visitors                      |
| [`deploy/setup.sh`](../deploy/setup.sh)       | Installs Docker, automatic security updates and the timer              |
| [`deploy/update.sh`](../deploy/update.sh)     | What the timer runs                                                    |

## Set up a server

You need a server with a current Ubuntu LTS and your SSH key on it. The smallest one is enough: with one
processor and 400 MB of memory, 50 readers at once were no problem. Only ports 22, 80 and 443 (TCP and UDP)
have to be open.

1. Point the names to the server. Each name needs an `A` record with the IPv4 address and an `AAAA` record
   with the IPv6 address. That is the address of the server, usually ending in `::1`, not the network that ends
   in `::`. Replace **both** if there are old ones, or some visitors end up at the old place.
   Leave `MX` records alone, they are for mail.

   | Domain            | Names      |
   | ----------------- | ---------- |
   | `yesterglobe.org` | `@`, `www` |
   | `yesterglobe.com` | `@`, `www` |

2. Copy the folder `deploy` to the server:

   ```sh
   ssh root@SERVER mkdir -p /opt/yesterglobe
   scp -r deploy/. root@SERVER:/opt/yesterglobe
   ```

3. Say who runs the site. On the server, copy `config/operator.example.json` to `config/operator.json` and
   fill it in. Without `phone` or `host` the page leaves them out. If the address is on a website of yours, give
   `name` and `website` instead of `address` and `email`. That website then needs a legal notice of its own.
4. For other domains, copy `.env.example` to `.env` and change them there.
5. Start it. This takes about two minutes:

   ```sh
   ssh root@SERVER /opt/yesterglobe/setup.sh
   ```

Caddy fetches the certificates by itself as soon as the names point to the server.

## Legal notice and privacy

`operator.json` turns into a page under `/legal`, in German and English. The start page and "About" link to
it. The file stays on the server and Git ignores it, because it holds a private address.

The text is in [`legal.ts`](../apps/api/src/legal.ts). It is written for a person in Germany and for exactly
this setup: no cookies, no statistics, no log of visitors. It is not legal advice. If you add a log, a
counter or a form, change the text first. If a company runs the server for you, conclude its contract for
data processing (Art. 28 GDPR).

## Look after it

Run these in `/opt/yesterglobe`:

```sh
docker compose ps                                 # is it running
docker compose logs --tail 50                     # what it says
systemctl list-timers yesterglobe-update.timer    # when it looks for a new version
./update.sh                                       # do not wait for the timer
```

- **Go back to an older version.** Set `ATLAS_VERSION` in `.env` to the full id of a commit on `main` and run
  `./update.sh`. Remove the line to follow `main` again.
- **Change the setup.** Changes in `deploy/` do not reach a server by themselves. Copy the folder again and
  run `setup.sh`. Your `.env` and `operator.json` stay.
- **Backups.** There is nothing to back up except those two files. The rest comes from Git or is fetched
  again.
- **Disk.** Terrain and pictures are kept up to 4 GB, then the ones unused for longest are removed.
  `ATLAS_CACHE_MB` changes the limit.
- **Addresses.** Pages name their own address, for search engines and previews. They take it from the request.
  If a proxy in front changes the name, set `ATLAS_URL` to the public address, such as
  `https://yesterglobe.org`.

## Without a server

```sh
docker run --rm -p 4180:4180 ghcr.io/yesterglobe/yesterglobe    # http://localhost:4180

docker build -t yesterglobe .                                    # the same from your own copy
```
