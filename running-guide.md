## Run Mokuro Reader on Windows 11 (Docker)

This guide shows how to build and run the app using Docker Desktop on Windows 11.

### Prerequisites
- Docker Desktop for Windows installed (WSL 2 backend enabled)
- A writable drive path shared with Docker Desktop (File Sharing)
- PowerShell

### 1) Open a PowerShell window
```powershell
cd D:\docker_prjct\mokuro-reader
```

### 2) Build the Docker image
```powershell
docker build -t mokuro-reader:latest .
```
- If you prefer building without changing directories:
```powershell
docker build -t mokuro-reader:latest D:\docker_prjct\mokuro-reader
```

### 3) Run the container
```powershell
docker run -d --name mokuro-reader -p 3000:3000 mokuro-reader:latest
```
- Visit: `http://localhost:3000`
- If port 3000 is taken, change the host port (left side) e.g. `-p 8080:3000` and open `http://localhost:8080`.

Notes:
- The container listens on `0.0.0.0:3000` (configured via `HOST=0.0.0.0`).
- Kuromoji dictionaries required by furigana are baked into the image and served statically at `/kuromoji/dict`.

### 4) Manage the container
- Stop:
```powershell
docker stop mokuro-reader
```
- Start:
```powershell
docker start mokuro-reader
```
- Logs:
```powershell
docker logs -f mokuro-reader
```
- Remove:
```powershell
docker rm -f mokuro-reader
```

### 5) Rebuild after updates
If you pull new code or change dependencies, rebuild:
```powershell
cd D:\docker_prjct\mokuro-reader
docker build -t mokuro-reader:latest .
docker stop mokuro-reader 2>$null; docker rm mokuro-reader 2>$null
docker run -d --name mokuro-reader -p 3000:3000 mokuro-reader:latest
```

### Troubleshooting
- Drive sharing prompt: allow Docker Desktop to access `D:`.
- Port in use: map a different host port with `-p 8080:3000`.
- Corporate proxy: ensure Docker has proxy settings configured (Docker Desktop → Settings → Resources → Proxies).
- WSL 2 backend: recommend enabling WSL 2 in Docker Desktop for best performance.

### Local development with live reload (optional)
If you want to develop locally without Docker:
```bash
npm install
npm run dev
```
Then open `http://localhost:5173`. Furigana works offline; dictionaries are copied during build and dynamically loaded at runtime.

---

## Docker configuration (current) and future options

### Current setup (Dockerfile)
- Multi-stage build with Node 20 slim
- `npm ci` installs dependencies; app builds with `npm run build`
- Dev dependencies are pruned for a smaller runtime image
- Runtime exposes and listens on port `3000`
- Entrypoint runs the built SvelteKit server: `node build/index.js`

Environment variables you can override at `docker run` time:
- `PORT` (default `3000`) — container listen port. If you change it, also map it, e.g. `-e PORT=8080 -p 8080:8080`.
- `NODE_ENV` (default `production`)

### Optional enhancements (future)
- Non-root user:
  - Add `USER node` in the runtime stage for better security.
- Healthcheck:
  - Add a Docker `HEALTHCHECK` (requires a tiny HTTP client) to let orchestrators detect service health.
- Reverse proxy / TLS:
  - Put behind Nginx, Caddy, or Traefik for HTTPS, compression, and rate limiting.
- Docker Compose:
  - Provide a `docker-compose.yml` for one-command run and easy port/env configuration.
- Multi-arch images:
  - Use `docker buildx build --platform linux/amd64,linux/arm64` to publish universal images.
- Build caching:
  - Use dependency caching strategies; consider `pnpm` if desired (requires lockfile/tooling changes).
- Resource limits:
  - Constrain CPU/RAM with `--cpus` and `--memory` if running on shared hosts.
