---

title: Run the history atlas yourself with Docker
description: Your own copy of the history atlas for a school, a museum or your home network: one Docker command, a small server is enough. No database, no keys.
group: use
order: 11
---

# Run the atlas yourself

For a museum, a school without internet or just because: the whole atlas comes in a single package.

## Try it

With [Docker](https://docs.docker.com/get-docker/) one command is enough:

```sh
docker run --rm -p 4180:4180 ghcr.io/yesterglobe/yesterglobe
```

Then it runs on `http://localhost:4180`. It needs no database and no keys for other services.

## What it needs

- about 200 MB of memory and a few gigabytes of disk
- a browser with WebGL 2, so any current one

The server fetches pictures, elevation data and extracts from Wikipedia from the net the first time and remembers them. The atlas also runs without internet, only without these.

## Offer it on the internet

The folder `deploy` has everything for a small server with HTTPS and automatic updates. [Hosting](../../hosting.md) explains the steps.

Whoever offers a public site in Germany usually needs a legal notice. The atlas makes the page for it from a small file.

## Your own contents

Get the project from GitHub, add data in `data/datasets` and build the package yourself:

```sh
docker build -t my-atlas .
```

You may change everything. The code is under the MIT licence, the data under the licences given on the [page about the data](/en/data). If your addition helps others too, we are happy about a [contribution](index.md).
