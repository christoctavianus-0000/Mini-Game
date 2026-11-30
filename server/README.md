# Mini Game Cloud Save & Auth Server

Hono + Drizzle ORM + Neon PostgreSQL + Better Auth (`bearer()`) API server for the **Mini Game** suite (`Bravely Default II - BnD`, `Digimon Digital Card Battle`, `FF8 - Triple Triad`, and the root Arcade Hub).

## Quick Start (Local)

```powershell
cd "d:\My AI Project\Mini Game\server"
npm.cmd install
Copy-Item .env.example .env.local
# Set DATABASE_URL, DATABASE_URL_UNPOOLED, and BETTER_AUTH_SECRET in .env.local
npm.cmd run db:push
npm.cmd run dev
```

Health check: `GET http://127.0.0.1:3001/api/health`

## Deploy to Vercel (\$0/mo Hobby)

1. Import `christoctavianus-0000/Mini-Game` on Vercel with **Root Directory** set to `server` (Vercel automatically detects `src/index.ts` as a zero-config Hono app).
2. Connect your **Neon PostgreSQL** database (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`) and push schema via `npx.cmd drizzle-kit push --force`.
3. Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (`https://<your-api>.vercel.app`), `ALLOWED_ORIGINS=https://christoctavianus-0000.github.io`, and optional `GITHUB_CLIENT_ID/SECRET`, `GOOGLE_CLIENT_ID/SECRET`.
4. Update `<meta name="mini-game-api-url" content="https://<your-api>.vercel.app">` in `../index.html` and `VITE_MINI_GAME_API_URL` in each game build.

## Self-Host on a VPS (Docker Compose)

```sh
docker compose up -d --build
```
