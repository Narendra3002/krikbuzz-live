# Architecture

## Diagram
Browser PWA (React/Vite, Vercel)
  | HTTPS REST + WebSocket /ws?matchId=demo&since=<seq>
  v
Node.js API (Express + ws, Render)
  |-- Neon Postgres: users, match state, balls, predictions, chat, push subscriptions
  |-- Redis: pub/sub fan-out across instances + leader lock for simulator
  |-- AI chain: Groq -> Gemini -> Cloudflare Workers AI -> template fallback
  `-- Web Push (VAPID): wicket/result notifications

## Data flow
1. Leader instance (Redis lock, renewed by heartbeat) ticks the simulator.
2. Each ball gets a monotonic seq, is persisted, then published to Redis.
3. Every instance broadcasts Redis messages to its local WebSocket clients.
4. Reconnecting clients send last seq; server replays missed balls, no gaps/dupes.
5. AI commentary is generated per ball with provider fallback and template fallback,
   so a provider outage or rate limit never stalls the match.

## Data model
- users: id, name, email (unique), bcrypt password hash, role (fan/admin)
- match_state: match id, JSON state (score, innings, target, seq, status)
- balls: match id, seq, JSON ball event incl. commentary
- predictions: user, match, over, bucket, points after scoring
- chat: user, match, message, moderation status, timestamp
- push_subscriptions: endpoint, keys

Local fallback: without DATABASE_URL the server uses data.json;
without REDIS_URL it runs single-instance.

## Trade-offs
- Simulated feed instead of a paid live-data API: deterministic, free, always live
  for evaluation; ball engine is isolated so a real feed can replace it.
- JSON match state in Postgres over fully normalised tables: simpler recovery and
  replay; relational tables kept where queries matter (users, predictions, chat).
- Leader lock over queue-based simulation: one writer, no duplicate balls,
  automatic takeover when the leader dies or deploys.
- AI fallback chain over single provider: commentary survives rate limits;
  template fallback guarantees a line for every ball.

## What breaks first at 100,000 fans
- Single Render instance WebSocket connections/memory and egress break first,
  before Postgres, because every ball fans out to every socket.
- Mitigation already in place: Redis pub/sub lets multiple API instances share
  one simulator leader and fan out to their local sockets.
- Next steps: horizontal instances behind a load balancer, sticky-free WS
  reconnect with seq replay, CDN for static PWA assets, batched DB writes,
  and moving chat/AI calls to queues with stricter rate limits.
