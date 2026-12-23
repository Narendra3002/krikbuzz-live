const express = require('express');
const cors = require('cors');
const http = require('http');
const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
app.use(cors());
app.use(express.json());

const users = [];
const JWT_SECRET = process.env.JWT_SECRET || "krikbuzz-secret-123";
const ADMIN_EMAIL = "narendrasai3002@gmail.com";

// --- Health - MUST be {status:"ok"} ---
app.get('/api/health', (req, res) => res.json({ status: "ok" }));

// --- Auth ---
app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !password || !name) return res.status(400).json({ error: "missing fields" });
  if (users.find(u => u.email === email)) return res.status(400).json({ error: "user exists" });
  const hash = await bcrypt.hash(password, 10);
  const role = email === ADMIN_EMAIL ? "admin" : "fan";
  const user = { id: Date.now().toString(), email, name, password: hash, role };
  users.push(user);
  const token = jwt.sign({ id: user.id, role: user.role, email, name }, JWT_SECRET);
  res.json({ token, user: { id: user.id, email, name, role: user.role } });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const user = users.find(u => u.email === email);
  if (!user) return res.status(401).json({ error: "invalid" });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(401).json({ error: "invalid" });
  const token = jwt.sign({ id: user.id, role: user.role, email: user.email, name: user.name }, JWT_SECRET);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

function authOptional(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (token) {
    try { req.user = jwt.verify(token, JWT_SECRET); } catch {}
  }
  next();
}
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "login required" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== "admin") return res.status(403).json({ error: "admin only" });
    req.user = decoded; next();
  } catch { return res.status(401).json({ error: "invalid token" }); }
}

// --- State ---
const matches = [{ id: "demo", title: "India vs Australia - Demo", status: "live" }];
let balls = [];
let seqCounter = 0;
let predictions = []; // {id,matchId,userId,user,innings,over,bucket,prediction,points,scored}
let chats = [];
let score = { runs: 0, wickets: 0, legalBalls: 0, innings: 1 };
let batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
let striker = 0;
let batsmanTotals = {}; // name -> total runs in match
let overRuns = {}; // "innings-over" -> runs

function bucketFor(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}
function bucketsAdjacent(a, b) {
  const order = ["0-5", "6-10", "11+"];
  return Math.abs(order.indexOf(a) - order.indexOf(b)) === 1;
}
function currentOver() {
  return Math.floor(score.legalBalls / 6);
}
function scoreOver(innings, over) {
  const key = `${innings}-${over}`;
  const actual = overRuns[key] || 0;
  const actualBucket = bucketFor(actual);
  predictions.filter(p => p.matchId === "demo" && p.innings === innings && p.over === over && !p.scored).forEach(p => {
    if (p.bucket === actualBucket) p.points = 10;
    else if (bucketsAdjacent(p.bucket, actualBucket)) p.points = 3;
    else p.points = 0;
    p.scored = true;
  });
  console.log(`Over ${over} scored: ${actual} runs = ${actualBucket}`);
}

// --- Matches & Balls ---
app.get('/api/matches', (req, res) => res.json(matches));
app.get('/api/matches/:id/balls', (req, res) => {
  const since = parseInt(req.query.since || "0");
  res.json({ balls: balls.filter(b => b.matchId === req.params.id && b.seq > since) });
});

// --- Predictions: NEW CONTRACT ---
app.post('/api/matches/:id/predictions', authOptional, (req, res) => {
  const { innings, over, bucket } = req.body;
  const inn = parseInt(innings ?? score.innings);
  const ov = parseInt(over ?? currentOver());
  if (!["0-5", "6-10", "11+"].includes(bucket)) return res.status(400).json({ error: "bucket must be 0-5, 6-10 or 11+" });
  // Lock: if over already started
  if (inn < score.innings) return res.status(400).json({ error: "over already finished - locked" });
  if (inn === score.innings && ov < currentOver()) return res.status(400).json({ error: "over already finished - locked" });
  if (inn === score.innings && ov === currentOver() && score.legalBalls % 6 !== 0) return res.status(400).json({ error: "over already started - locked" });
  const userId = req.user?.id || req.body.user || "Anonymous";
  const userName = req.user?.name || req.body.user || "Anonymous";
  if (predictions.find(p => p.matchId === req.params.id && p.userId === userId && p.innings === inn && p.over === ov))
    return res.status(400).json({ error: "already predicted this over" });
  const p = { id: Date.now().toString(), matchId: req.params.id, userId, user: userName, innings: inn, over: ov, bucket, prediction: `Over ${ov}: ${bucket} runs`, points: 0, scored: false, time: new Date().toISOString() };
  predictions.push(p);
  res.json(p);
});
app.get('/api/matches/:id/predictions', (req, res) => {
  res.json(predictions.filter(p => p.matchId === req.params.id));
});
// Old frontend route - keep for backward compat
app.post('/api/matches/:id/predict', (req, res) => {
  const { user, prediction } = req.body;
  if (!prediction) return res.status(400).json({ error: "missing prediction" });
  const p = { id: Date.now().toString(), matchId: req.params.id, userId: user || "Anonymous", user: user || "Anonymous", prediction, points: 0, scored: false, time: new Date().toISOString() };
  predictions.push(p);
  res.json(p);
});

// --- Leaderboard: SUM of scored points ---
app.get('/api/matches/:id/leaderboard', (req, res) => {
  const map = {};
  predictions.filter(p => p.matchId === req.params.id).forEach(p => {
    if (!map[p.user]) map[p.user] = { user: p.user, points: 0, predictions: 0 };
    map[p.user].predictions += 1;
    map[p.user].points += (p.points || 0);
  });
  res.json(Object.values(map).sort((a, b) => b.points - a.points));
});

// --- Chat: rate limit + moderation 422 ---
const chatTimes = {}; // key -> [timestamps]
const BANNED = ["fuck", "shit", "bitch", "bastard", "idiot", "hate you", "kill you"];
app.post('/api/matches/:id/chat', authOptional, (req, res) => {
  const text = req.body.text ?? req.body.message;
  const userName = req.user?.name || req.body.user || "Anonymous";
  if (!text || !text.trim()) return res.status(400).json({ error: "empty" });
  const lower = text.toLowerCase();
  if (BANNED.some(w => lower.includes(w))) return res.status(422).json({ error: "message blocked by moderation" });
  const key = req.user?.id || req.ip;
  const now = Date.now();
  chatTimes[key] = (chatTimes[key] || []).filter(t => now - t < 10000);
  if (chatTimes[key].length >= 5) return res.status(429).json({ error: "rate limit: 5 messages per 10 seconds" });
  chatTimes[key].push(now);
  const c = { id: Date.now().toString(), matchId: req.params.id, user: userName, message: text, text, time: new Date().toISOString() };
  chats.push(c);
  broadcastToMatch(req.params.id, { type: "chat", chat: c });
  res.json(c);
});
app.get('/api/matches/:id/chat', (req, res) => {
  res.json(chats.filter(c => c.matchId === req.params.id).slice(-50));
});

// --- Ask the match: GROUNDED ONLY ---
app.post('/api/matches/:id/ask', (req, res) => {
  const question = (req.body.question || "").toLowerCase();
  if (!question.trim()) return res.status(400).json({ error: "missing question" });
  // Refuse future / outside-match
  if (/will|tomorrow|next match|who will win|predict.*win|weather|outside/.test(question))
    return res.json({ answer: "I don't have that data. I can only answer from this live match's stored balls." });
  const top = Object.entries(batsmanTotals).sort((a, b) => b[1] - a[1])[0];
  const runRate = score.legalBalls ? (score.runs / (score.legalBalls / 6)).toFixed(2) : "0.00";
  if (/top scorer|highest scorer|most runs|best batter/.test(question)) {
    if (!top) return res.json({ answer: "No runs scored yet in this match." });
    return res.json({ answer: `Top scorer is ${top[0]} with ${top[1]} runs. Current score is ${score.runs}/${score.wickets}.` });
  }
  if (/score|how many runs|current/.test(question))
    return res.json({ answer: `Current score is ${score.runs}/${score.wickets} in ${(score.legalBalls / 6).toFixed(1)} overs. Run rate is ${runRate}.` });
  if (/wicket/.test(question))
    return res.json({ answer: `${score.wickets} wickets have fallen. Current score is ${score.runs}/${score.wickets}.` });
  if (/run rate|rr/.test(question))
    return res.json({ answer: `Current run rate is ${runRate} runs per over.` });
  if (/last ball|previous ball/.test(question)) {
    const last = balls[balls.length - 1];
    if (!last) return res.json({ answer: "No balls bowled yet." });
    return res.json({ answer: `Last ball: ${last.commentary}. Score is ${last.totalRuns}/${last.totalWickets}.` });
  }
  return res.json({ answer: "I don't have that data from this match. Ask about score, top scorer, wickets, run rate, or last ball." });
});

// --- Admin ---
app.post('/api/admin/reset/:id', requireAdmin, (req, res) => {
  balls.length = 0; predictions.length = 0; chats.length = 0;
  seqCounter = 0; batsmanTotals = {}; overRuns = {};
  score = { runs: 0, wickets: 0, legalBalls: 0, innings: 1 };
  batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
  striker = 0;
  res.json({ ok: true, message: "Match reset" });
});
app.get('/api/admin/stats', (req, res) => {
  res.json({ totalUsers: users.length, totalPredictions: predictions.length, totalChats: chats.length, totalBalls: balls.length });
});
app.post('/api/matches/:id/simulate', requireAdmin, (req, res) => {
  const ball = simulateBall();
  res.json({ ok: true, ball });
});

// --- WebSocket ---
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const clients = new Set();
function broadcastToMatch(matchId, msg) {
  const data = JSON.stringify(msg);
  clients.forEach(ws => { if (ws.readyState === 1 && ws.matchId === matchId) ws.send(data); });
}
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/ws')) { ws.close(); return; }
  const matchId = url.searchParams.get('matchId') || 'demo';
  const since = parseInt(url.searchParams.get('since') || '0');
  ws.matchId = matchId; clients.add(ws);
  // 1. Replay missed balls FIRST, in order
  balls.filter(b => b.matchId === matchId && b.seq > since).sort((a, b) => a.seq - b.seq)
    .forEach(b => ws.send(JSON.stringify({ type: 'ball', ...b })));
  // 2. Then live
  ws.on('close', () => clients.delete(ws));
});

// --- Ball Simulator ---
function simulateBall() {
  const prevOver = currentOver();
  if (score.wickets >= 10 || score.legalBalls >= 120) {
    score = { runs: 0, wickets: 0, legalBalls: 0, innings: score.innings + 1 };
    batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
    striker = 0; overRuns = {};
    if (score.innings > 2) return null;
  }
  const outcomes = [0,0,0,1,1,1,1,2,4,4,6,0,1,2,4,"W"];
  const result = outcomes[Math.floor(Math.random() * outcomes.length)];
  let runs = 0, isWicket = false;
  if (result === "W") isWicket = true; else runs = result;
  score.runs += runs;
  if (isWicket) score.wickets += 1;
  score.legalBalls += 1;
  const key = `${score.innings}-${Math.floor((score.legalBalls - 1) / 6)}`;
  overRuns[key] = (overRuns[key] || 0) + runs;

  let batsman = batsmen[striker];
  batsman.runs += runs; batsman.balls += 1;
  batsmanTotals[batsman.name] = (batsmanTotals[batsman.name] || 0) + runs;
  if (isWicket) {
    batsman = { name: ["Gill","Iyer","Pant","Hardik"][Math.floor(Math.random()*4)], runs: 0, balls: 0 };
    batsmen[striker] = batsman;
  }
  if (runs % 2 === 1) striker = 1 - striker;
  if (score.legalBalls % 6 === 0) striker = 1 - striker;

  seqCounter += 1;
  const ball = {
    seq: seqCounter, matchId: "demo", innings: score.innings,
    over: Math.floor((score.legalBalls - 1) / 6),
    ballInOver: ((score.legalBalls - 1) % 6) + 1,
    batsman: batsman.name, runs, isWicket,
    totalRuns: score.runs, totalWickets: score.wickets,
    commentary: isWicket ? "WICKET! Big moment!" : `${batsman.name} scores ${runs} run(s)`,
    timestamp: new Date().toISOString()
  };
  balls.push(ball);
  // Score the over that just finished
  if (score.legalBalls % 6 === 0) scoreOver(score.innings, Math.floor((score.legalBalls - 1) / 6));
  // Broadcast via WS - never blocked
  broadcastToMatch("demo", { type: "ball", ...ball });
  console.log(`Ball ${ball.seq}: ${ball.commentary} | Score ${score.runs}/${score.wickets}`);
  return ball;
}
setInterval(simulateBall, 3000);
simulateBall();

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`Server running on ${PORT}`));