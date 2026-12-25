# China edition deployment (`ibm-rs240-lan202`)

The China edition runs the same Worker source as the international edition.
Only this directory, environment variables and `wrangler.jsonc` differ.

| | |
|:---|:---|
| Public site | `https://visiongo.com.cn` (`www` redirects to it) |
| Host directory | `~/VISIONGO/visiongo.app` |
| Runtime | bundled Node 24 in `runtime/bin/node` running `deploy/server.mjs` |
| Service | `visiongo-website.service`, loopback `127.0.0.1:8600` |
| Ingress | FRP route `visiongo-website.internal` (from `~/VISIONGO/opc/deploy/frp/frpc.toml`), Host rewritten to `visiongo.com.cn`, public Nginx in front |
| Database | `data/website.sqlite` via `deploy/database.mjs` |
| Secrets | `.env` (mode 600), never synced or overwritten |

- `server.mjs` serves `dist/` as `ASSETS`, provides the D1-compatible `DB`,
  `ctx.waitUntil`, and runs `scheduled()` every five minutes. `PUBLIC_ORIGIN`
  is required: it fixes the request origin (FRP can rewrite forwarded protocol
  headers) and defines the accepted Host names.
- `database.mjs` implements the D1 subset the Worker uses (`prepare`, `bind`,
  `first`, `all`, `run`, `batch`). Migrations in `migrations/` are applied once,
  in order, at startup; changing an applied file stops the service from starting.

## Deploy

```sh
deploy/deploy-cn.sh        # or: npm run deploy:cn
```

Run it from a clean checkout at `origin/main` (it refuses otherwise). It

1. builds in a git worktree of `origin/main` under `/srv/secure/build/website-cn-<time>`
   (on the encrypted disk, never `/tmp`) with `PUBLIC_ORIGIN=https://visiongo.com.cn`
   and the ICP filing number `VITE_ICP_RECORD` (`npm test` and `npm run build:server`),
   and removes that worktree afterwards;
2. opens **one** ssh connection that backs up `data/website.sqlite` with SQLite's
   online backup API into `~/VISIONGO/visiongo.app-backups/`, deletes backups older
   than the newest `KEEP_BACKUPS` (default 10), and unpacks only `dist/`,
   `server-build/`, `deploy/`, `migrations/` and `package.json`.

No source code goes to the host: the server bundle has no runtime dependencies and
`package.json` only marks it as an ES module. Nothing else on the host is changed or
deleted; `.env`, `data/` and `runtime/` stay. (Hosts deployed by the earlier script
still hold an old copy of the source tree, e.g. `src/`, `worker/`, `scripts/`; it is
not used by the service and can be removed by hand.)

The restart needs sudo, so the script prints the command to run on the host: it
installs `deploy/visiongo-website.service` if it changed, runs
`sudo systemctl restart visiongo-website` and checks `/api/health`.

`DEPLOY_HOST`, `DEPLOY_DIR`, `KEEP_BACKUPS` and `BUILD_ROOT` (must stay under
`/srv/secure`) override the defaults.

## Visitor address (rate limits)

`server.mjs` reads the visitor's address from the header named by
`TRUSTED_PROXY_IP_HEADER` (default `X-Real-IP`) and passes it to the Worker as
`CF-Connecting-IP`. The header is honoured only when the connection comes from a
loopback or private address (the FRP/nginx hop); otherwise the socket address is
used. The public nginx must set it, and FRP must pass it through unchanged:

```nginx
proxy_set_header X-Real-IP $remote_addr;
```

Without it every visitor shares the proxy's address, so rate limits (sign-in,
codes, inquiries) would hit all visitors at once; the service logs a one-time
warning when requests arrive without the header.

## Operations

```sh
sudo systemctl status visiongo-website
sudo journalctl -u visiongo-website -n 50 --no-pager
curl http://127.0.0.1:8600/api/health
```

Never restore an older database backup over newer customer data, and never copy
data between this database and Cloudflare D1.

## Deploying to another host

`DEPLOY_HOST=<ssh alias> DEPLOY_DIR=<dir under the account's home> deploy/deploy-cn.sh` ships the
same build to any host. The unit file is rendered on the host with the deploying account
(`User=`/`Group=`) and the site directory (`WorkingDirectory`, `DATABASE_PATH`, `ReadWritePaths`).
A new host needs, before the first start: Node 24 at `<site>/runtime/bin/node`, `<site>/.env`
(mode 0600) holding the secrets listed in `.env.example` (copied by the user, never by a script),
the database at `<site>/data/website.sqlite` (or an empty `data/` for a fresh one), and the
public nginx proxying the domain to `127.0.0.1:8600` with `proxy_set_header X-Real-IP $remote_addr;`.
