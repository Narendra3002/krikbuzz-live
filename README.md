# Krikbuzz Live

Real-time IND vs AUS T20 match centre: live ball-by-ball simulation over WebSocket, AI commentary on every ball, Ask-the-Match, over predictions with leaderboard, moderated fan chat, wicket popups/notifications, and an installable offline PWA.

Live frontend: https://krikbuzz-live-sandy-six.vercel.app
Live API: https://krikbuzz-live-synb.onrender.com/api/health

## Features
- Live score, scorecard, CRR/RRR, target, innings break, result, auto next match
- WebSocket ball stream with replay from last sequence on reconnect
- AI commentary every ball, AI innings summary, Ask-the-Match with voice input
- AI fallback chain: Groq -> Gemini -> Cloudflare Workers AI, template fallback
- Auth with bcrypt password hashing and JWT, admin role from environment
- Predict next over runs (0-5 / 6-10 / 11+), 10 pts exact, 3 pts adjacent, leaderboard
- Fan chat with keyword + AI moderation and rate limiting (5 per 10 seconds)
- Wicket popup, toast for fours/sixes, browser and Web Push notifications
- PWA: installable, offline cached scorecard, service worker

## Architecture
- Frontend: React + Vite + Tailwind CSS, hosted on Vercel
- Backend: Node.js + Express + ws WebSocket, hosted on Render
- Persistence: Neon Postgres when DATABASE_URL is set, local data.json fallback
- Scaling: Redis pub/sub when REDIS_URL is set, single-instance otherwise
- AI: Groq primary, Gemini and Cloudflare fallbacks

## Run locally
Backend:
cd server && npm install && npm run dev

Frontend:
cd frontend && npm install && npm run dev

## Environment variables (server)
PORT=10000
AUTH_SECRET=long-random-secret
ADMIN_EMAIL=your-admin-email
ADMIN_PASSWORD=your-admin-password
GROQ_API_KEY=
GEMINI_API_KEY=
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_ACCOUNT_ID=
DATABASE_URL=neon-postgres-connection-string
REDIS_URL=optional
VAPID_PUBLIC_KEY=optional-for-web-push
VAPID_PRIVATE_KEY=optional-for-web-push

Generate VAPID keys:
npx web-push generate-vapid-keys

## API
GET  /api/health
GET  /api/matches
GET  /api/matches/demo
GET  /api/matches/demo/balls?since=0
POST /api/auth/signup
POST /api/auth/login
GET  /api/matches/demo/predictions
POST /api/matches/demo/predictions   (login required)
GET  /api/matches/demo/leaderboard
GET  /api/matches/demo/chat
POST /api/matches/demo/chat
POST /api/matches/demo/ask
GET  /api/push/vapid-public-key
POST /api/push/subscribe
GET  /api/admin/stats                (admin only)
POST /api/admin/reset/demo           (admin only)
POST /api/matches/demo/simulate    (admin only)
WS   /ws?matchId=demo&since=0

## Tests
cd server && npm test
API=http://localhost:10000 npm test

## Verified live checks
- Ball interval: 4 balls in 10 seconds on production.
- WebSocket fan-out: 50/50 clients received the same ball, 8ms spread (server/tests/load50.mjs).
- Chat rate limit: 5 messages allowed, next requests returned 429.
- Prediction: first submission 200, duplicate 400 Already predicted, locks when the over starts.
- Ask-the-Match: answered top scorer from match data, refused an unrelated weather question.
## Test logins
- Fan: demo@krikbuzz.live / Demo@1234
- Admin: krikbuzzadmin@gmail.com / krikbuzz@123

## Feature status
| Area | Status |
| --- | --- |
| Live score, scorecard, CRR/RRR, target, result, auto next match | Done |
| WebSocket ball stream with reconnect replay | Done |
| AI commentary, innings summary, Ask-the-Match | Done |
| Auth (bcrypt + JWT), admin role | Done |
| Over predictions + leaderboard | Done |
| Moderated fan chat with rate limiting | Done |
| Wicket popup, boundary toasts, Web Push | Done |
| Installable offline PWA | Done |
| Postgres persistence, Redis pub/sub + leader lock | Done |
| Automated API tests | Done |

## AI usage log
- Runtime commentary/summary/Ask-the-Match/moderation: Groq primary,
  Gemini and Cloudflare Workers AI fallbacks, template fallback last.
- Development: AI coding assistant used for implementation, debugging,
  deployment configuration, and documentation; all code reviewed and
  tested by the author before commit.
