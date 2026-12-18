# CreatorHub release guide

Run commands from the source root unless using the extracted Node package. Local development still uses loopback HTTP. A production instance requires a separate MongoDB database and a trusted HTTPS reverse proxy. The release scripts do not publish the site.

## Prepare the host

1. Configure a domain and its DNS records for the server. Allow inbound HTTP and HTTPS to the proxy only. Keep the application port and MongoDB private.
2. Create a dedicated MongoDB account scoped to the CreatorHub database. Enable TLS for remote database connections, restrict database network access to the app host, and configure snapshots before inviting users.
3. Keep secrets in host-managed environment variables or a restricted file outside the source tree. Never put the database URL in the browser build. Rotate credentials if a secret is exposed.
4. Verify the hosting region and access policy for scripts, personal contact information and budgets. The application allows new accounts and does not verify email ownership. Confirm a collaborator's registered identity before sharing a confidential project.

## Docker Compose from source

Copy `deploy/.env.example` to a private file outside the checkout. Supply a bare hostname as DOMAIN, a MongoDB connection string with a database name as MONGODB_URI and a unique image tag as CREATORHUB_IMAGE. Use the same environment file for every command. These commands assume a Linux host.

```sh
docker compose --env-file /etc/creatorhub/runtime.env config --quiet
docker compose --env-file /etc/creatorhub/runtime.env build app
docker compose --env-file /etc/creatorhub/runtime.env up -d --wait
docker compose --env-file /etc/creatorhub/runtime.env ps
```

The Compose file starts the app and Caddy. It does not create MongoDB. Caddy manages HTTPS for the configured domain. Retain its data volume for certificate renewals. The app runs under the node user with Chromium for PDF generation. Only the proxy exposes ports. Start with one application replica because PDF concurrency and rate limits are process-local.

## Portable Node archive

Build with Node 24, local MongoDB, Microsoft Edge and both dependency trees installed. Run `npm run release --prefix server`. The archive contains the built client, server runtime, dependency lock, smoke tests and proxy template. Keep the archive and matching checksum together. On a Linux host verify using `sha256sum -c <archive>.sha256`, then extract into a new directory. On Windows compare `Get-FileHash` with the checksum file.

From the extracted directory run `npm ci --omit=dev --prefix server`. The API host needs Edge by default. For Linux with Chromium run `node server/node_modules/playwright-core/cli.js install --with-deps --only-shell chromium` and set PDF_BROWSER=chromium. Make the browser available to the account running Node. Run `npm run test:release --prefix server` in staging with a test MongoDB instance on loopback. The smoke tests create and remove only a random test database.

Configure the service using the following environment. The included Caddy template assumes Docker service discovery. For a native host replace `app:4000` with `127.0.0.1:4000` and supply DOMAIN to Caddy.

```ini
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
TRUST_PROXY_HOPS=1
PUBLIC_ORIGIN=https://creatorhub.example.com
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@CLUSTER/creatorhub
PDF_BROWSER=chromium
```

Run `npm start --prefix server` under a process supervisor. Use the actual HTTPS origin without a trailing slash. The proxy must preserve Host, set X-Forwarded-Proto, and overwrite untrusted forwarding headers. TRUST_PROXY_HOPS must match the proxy chain. Do not expose the backend directly.

## Verify and monitor

- Check `/healthz` for a live process and `/readyz` for MongoDB connectivity. Expect HTTP 200. Readiness returns 503 if the database is unavailable or the app is draining.
- Open the HTTPS site in a private session. Verify registration and sign-out, create a test project, save and reload a scene, export a PDF and verify access from a second account. Use synthetic data.
- Monitor readiness, 5xx responses, disk capacity, database storage and backup failures. Avoid logging request bodies, credentials or cookies. Grant at least 35 seconds for process shutdown.

## Backup and recovery

Use managed snapshots or coordinated backups of the entire database. Users, team membership, production records and budgets are in `users`. Revision bodies are in `drafts`. Back up both at the same point. For a standalone deployment pause writes while capturing a backup. Store encrypted copies outside the application host with restricted permissions.

Restore into a fresh isolated database first. Exclude sessions from a logical restore or invalidate restored sessions before exposing the recovered instance. Check project counts, recent edits, older draft bodies, owner-only budgets, team permissions and PDF export. Record the backup timestamp and restore duration. Rehearse recovery before launch and after changes to storage.

From the source checkout, set RESTORE_CHECK_URI to an isolated restored database using a read-only account. Run `node server/check-restore.mjs`. It reports counts only and exits unsuccessfully on empty accounts, missing draft references, broken team links or any retained sessions. Compare its counts against the source at backup time. A passing check alone cannot detect an entire missing account or validate the content of a script.

## Rollback

Keep the previous image tag or Node archive, runtime configuration and a pre-release snapshot. For Compose, set CREATORHUB_IMAGE to the previous local tag and use `docker compose --env-file /etc/creatorhub/runtime.env up -d --no-build --wait`. For Node, switch the supervisor back to the prior release directory and restart it. Verify readiness and login. If data formats changed, pause writes and verify compatibility in staging before switching. Restoring a snapshot can discard newer edits, so preserve recent data and obtain approval before any production database replacement.
