# Shioru API

Backend API for [Shioru](https://shiorus.web.app/) dashboard — handles Discord OAuth2 authentication and guild configuration management.

Built with [Elysia](https://elysiajs.com/) + [Bun](https://bun.sh/) + [Firebase Admin SDK](https://firebase.google.com/docs/admin/setup).

## Prerequisites

- [Bun](https://bun.sh/) runtime installed
- A [Discord application](https://discord.com/developers/applications) with OAuth2 configured
- A [Firebase](https://firebase.google.com/) project with Realtime Database

## Setup

1. Clone the repository
2. Install dependencies:
   ```bash
   bun install
   ```
3. Copy `.env.example` to `.env` and fill in the values:
   ```bash
   cp .env.example .env
   ```

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `DISCORD_CLIENT_ID` | Discord OAuth2 client ID | — |
| `DISCORD_CLIENT_SECRET` | Discord OAuth2 client secret | — |
| `DISCORD_REDIRECT_URI` | OAuth2 callback URL; register the exact URL with Discord | — |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase service account (JSON string or file path) | — |
| `DATABASE_URL` | Firebase Realtime Database URL | — |
| `JWT_SECRET` | Secret key for JWT signing | — |
| `CRON_SECRET` | Secret of at least 32 characters for scheduled session cleanup | — |
| `ADMIN_OWNER_IDS` | Comma-separated Discord user IDs allowed to manage admin access | — |
| `FRONTEND_URL` | Frontend URL for CORS and redirects | `http://localhost:5173` |
| `PORT` | Server port | `3000` |
| `NODE_ENV` | Environment mode | `development` |
| `WORKERS` | Number of processes for `bun run start:cluster` | Available CPU parallelism |

## Development

```bash
bun run dev
```

The server starts at http://localhost:3000 with hot reload enabled.

Run `bun test` for the API test suite. Use `bun run start` to run one server process or `bun run start:cluster` to run multiple workers.

## API Endpoints

### Health

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | API status |
| `GET` | `/health` | Health check |

### Authentication (`/auth`)

| Method | Path | Description |
|---|---|---|
| `GET` | `/auth/login` | Initiate Discord OAuth2 flow |
| `GET` | `/auth/callback` | OAuth2 callback handler |
| `POST` | `/auth/logout` | Clear auth cookie |

### User (`/api`)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/me` | Get authenticated user info and manageable guilds |

### Guild Configuration (`/api/guilds`)

All guild routes require authentication and server ownership, `ADMINISTRATOR`, or `MANAGE_GUILD` permission. Manageable server results are cached for five minutes.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/guilds/:guildId` | Get full guild config |
| `GET` | `/api/guilds/:guildId/leaderboard` | Get the top server leaderboard entries |
| `GET` | `/api/guilds/:guildId/language` | Get language settings |
| `PUT` | `/api/guilds/:guildId/language` | Update language settings |
| `GET` | `/api/guilds/:guildId/djs` | Get DJ settings |
| `PUT` | `/api/guilds/:guildId/djs` | Update DJ settings |
| `GET` | `/api/guilds/:guildId/notification` | Get notification settings |
| `PUT` | `/api/guilds/:guildId/notification/:eventName` | Update notification event |
| `GET` | `/api/guilds/:guildId/antibot` | Get anti-bot settings |
| `PUT` | `/api/guilds/:guildId/antibot` | Update anti-bot settings |
| `GET` | `/api/guilds/:guildId/captcha` | Get captcha settings |
| `PUT` | `/api/guilds/:guildId/captcha` | Update captcha settings |
| `GET` | `/api/guilds/:guildId/chat` | Get chat conversations |
| `PUT` | `/api/guilds/:guildId/chat` | Update chat conversations |

## Project Structure

```
src/
├── index.ts             # Server entry point
├── routes/
│   ├── auth.ts          # Authentication endpoints
│   ├── api.ts           # User API endpoints
│   ├── guilds.ts        # Guild configuration endpoints
│   ├── admin.ts         # Bot administration endpoints
│   └── cron.ts          # Scheduled session cleanup
├── middleware/
│   ├── guildAdmin.ts    # Guild authorization & caching
│   └── rateLimit.ts     # Rate limiting
├── schemas/             # Session and admin data schemas
└── services/
    ├── discord.ts       # Discord OAuth2 & API
    ├── firebase.ts      # Firebase Realtime Database
    ├── jwt.ts           # JWT configuration
    └── session.ts       # Session validation and cleanup
```

## License

This project is licensed under the [MIT License](LICENSE).

## Bot administration

The website provides `/dashboard/admin` for bot-wide administration. Set `ADMIN_OWNER_IDS` to a comma-separated list of Discord user IDs in the API environment, and set a strong `JWT_SECRET`. Owners sign in through Discord and grant or revoke admin access under `/dashboard/admin/access`. Keep at least one owner ID configured. IDs in `ADMIN_OWNER_IDS` are owners and cannot be changed from the website.

The API stores Discord admin grants under `admin/access` and audit entries under `admin/auditLogs`; these are separate from the bot's Firebase Auth `access` node. The API service account must have database access. All admin API calls require a signed session and server-side authorization; writes also require an Origin matching `FRONTEND_URL`. Configure `FRONTEND_URL` as the exact browser origin without a trailing slash. Audit entries contain the actor ID, affected path, action and timestamp, not the edited content.

Guild and user listings are paged by ID and report the total number of records and pages. Each listing request currently reads the whole collection to calculate an exact count and page from a consistent snapshot; the overview and server leaderboard also read full collections. These requests may be expensive on a large database. Command statistics are cumulative successful executions; historical per-day data is not available. Admin access and audit endpoints are under `/api/admin`, alongside overview, statistics, chat, guilds, users and issues.

Deleting a user or server from the admin dashboard also removes related server leaderboard entries and, for a server, legacy per-user server leveling data. The operation scans collections and can race with concurrent writes. Reports, sessions, audit logs, data saved by other users, and backups are not deleted by these actions.


## Session and chat security

Production requires a unique `JWT_SECRET` of at least 32 bytes. OAuth callbacks require a short-lived state cookie, and sessions expire after seven days and can be revoked by logging out. Discord OAuth access tokens are stored in the server-only `sessions` database node, not in the browser's JWT. The Vercel cron job deletes up to 500 expired sessions daily after `CRON_SECRET` and the Realtime Database `sessions/expiresAt` index have been deployed. A backlog is processed over subsequent runs; failed jobs should be monitored and retried. For other hosting, schedule a daily GET to `/api/cron/cleanup-sessions` with `Authorization: Bearer <CRON_SECRET>`. Existing sessions issued before this change must sign in again. Set `FRONTEND_URL` to the exact website origin; authenticated guild and admin write requests require that origin.

The website API does not allow adding or modifying chat scripts. Existing scripts are read-only and may be retained or removed with their conversation. This does not disable execution of previously stored scripts in the bot; that must be addressed separately before treating untrusted stored scripts as safe. Leaderboard changes record a pending audit entry before the transaction, then mark it successful, failed, or conflicted.
