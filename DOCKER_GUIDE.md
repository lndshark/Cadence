# Running Cadence with Docker

This guide explains how to build, run, and manage **Cadence** on your own server using Docker and Docker Compose.

---

## 🚀 Quick Start (1-Minute Setup)

### 1. Requirements
- A server with **Docker** and **Docker Compose** installed ([Install Docker Guide](https://docs.docker.com/engine/install/)).
- Git installed (or transfer this project folder to your server).

### 2. Run the Container
From the root of the project directory on your server, run:

```bash
docker compose up -d --build
```

That's it! The container will:
1. Build the frontend production bundle.
2. Prepare the SQLite database and backend service.
3. Start the server on port `3000`.

Open your browser and navigate to:
```
http://<YOUR_SERVER_IP>:3000
```

---

## 💾 Persistent Data Storage

Your data is safely mapped to your host server's local directory via Docker volumes. Even if you restart, update, or delete the container, **no data is ever lost**:

| Host Folder | Container Path | Purpose |
| :--- | :--- | :--- |
| `./data/` | `/app/data` | SQLite database (`ledger.sqlite`) storing users, students, transactions, and settings |
| `./uploads/` | `/app/uploads` | Uploaded organization logos, receipt images, and attached documents |
| `./backups/` | `/app/backups` | Saved SQLite backup files created via the Settings dashboard |

---

## ⚙️ Configuration & Custom Port

To change the external port (for example, to port `8080` instead of `3000`):

Create a `.env` file in the same directory:
```bash
HOST_PORT=8080
```

Then restart:
```bash
docker compose up -d
```

---

## 📋 Common Docker Commands

- **View live server logs:**
  ```bash
  docker compose logs -f
  ```

- **Stop the application:**
  ```bash
  docker compose down
  ```

- **Restart the application:**
  ```bash
  docker compose restart
  ```

- **Update to the latest code:**
  ```bash
  git pull
  docker compose up -d --build
  ```

---

## 🔒 Custom Domain & HTTPS Setup (Recommended)

To run the app on a domain with automatic SSL (e.g. `https://cadence.yourorganization.org`):

### Option A: Using Caddy (Easiest)
Install Caddy on your server and put this in `/etc/caddy/Caddyfile`:
```caddy
cadence.yourorganization.org {
    reverse_proxy localhost:3000
}
```
Reload Caddy (`sudo systemctl reload caddy`), and HTTPS will be configured automatically.

### Option B: Using Nginx
Add a reverse proxy block in your Nginx configuration:
```nginx
server {
    server_name cadence.yourorganization.org;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Then run `certbot --nginx` to obtain a free SSL certificate.

---

## 📦 Backing Up & Restoring

1. **One-Click Web Backup:** Go to **Settings → Backup & Restore Manager** inside the app to download an instant `.sqlite` snapshot.
2. **File-level Backup:** You can simply copy the `./data/ledger.sqlite` file to any safe location at any time.

---

## 🛠️ Troubleshooting & Clean Builds

- **Clean Rebuild:** If you ever run into cached build layer issues when rebuilding:
  ```bash
  docker compose build --no-cache
  docker compose up -d
  ```

- **Inspect Live Container Logs:**
  ```bash
  docker compose logs -f cadence
  ```

- **Check Container Health Status:**
  ```bash
  docker ps -a
  ```

- **Architecture Support:**
  The container uses `node:22-bookworm-slim` (standard glibc), providing full cross-platform compatibility across Intel/AMD (`x86_64`) and ARM64 servers (Apple Silicon, Raspberry Pi, AWS Graviton).

