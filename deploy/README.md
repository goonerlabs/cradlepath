# Put CradlePath on a server

You need Node.js 22.18 or later in `/opt/node`, Docker, nginx, certbot, and a domain that points to the server.
Before real data goes in, a person must approve the consent text in `src/account/consent.ts`.

## The first time

1. Make the user and the folders:
   ```
   useradd --system --home-dir /srv/cradlepath --shell /usr/sbin/nologin cradlepath
   mkdir -p /srv/cradlepath/shared /srv/cradlepath/backup && chmod 700 /srv/cradlepath/shared /srv/cradlepath/backup
   git clone https://github.com/goonerlabs/cradlepath /srv/cradlepath/app
   cd /srv/cradlepath/app && npm ci --omit=dev --ignore-scripts
   ```
2. Make a password with `openssl rand -hex 24`. Put it in two files, and run `chmod 600` on both:
   - `vi /srv/cradlepath/shared/database.env`: `POSTGRES_PASSWORD=...`
   - `vi /srv/cradlepath/shared/app.env`: `DATABASE_URL=postgres://cradlepath:...@127.0.0.1:5446/cradlepath`
3. For the emails, add `RESEND_API_KEY`, `EMAIL_FROM` and `WEBSITE_URL` to `app.env`. Without them, the app sends nothing.
4. Start the database and the app:
   ```
   docker compose -f deploy/database.yml up -d --wait
   cp deploy/cradlepath.service deploy/cradlepath-backup.service deploy/cradlepath-backup.timer /etc/systemd/system/
   systemctl daemon-reload && systemctl enable --now cradlepath cradlepath-backup.timer
   curl http://127.0.0.1:4050/api/health
   ```
5. Copy `nginx-cradlepath.conf` to the nginx folder and put your domain in it. Run `nginx -t`, reload nginx, and run
   `certbot --nginx -d YOUR-DOMAIN`. Look at the changed file: the port 80 part must also have `access_log off`.

## A new version

```
cd /srv/cradlepath/app && deploy/backup.sh && git pull --ff-only && npm ci --omit=dev --ignore-scripts && systemctl restart cradlepath
```

The app changes the tables by itself when it starts. If the health address does not answer, look at `journalctl -u cradlepath -n 50`.

## Safety copies

- Each night, `backup.sh` saves a copy in `/srv/cradlepath/backup` and removes the copies older than 14 days.
- The copies have private data and are not encrypted. They are on the same disk, so a broken disk loses them too.
- To put a copy back, stop the app and run:
  ```
  docker exec -i cradlepath-db-1 pg_restore -U cradlepath -d cradlepath --clean --if-exists --single-transaction < COPY.dump
  ```
  A record that a parent deleted after that copy comes back. Delete it again.
