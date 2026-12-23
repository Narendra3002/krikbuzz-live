const express = require('express');
const cors = require('cors');
const app = express();
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(cors());
app.use(express.json());

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const users = [];
const JWT_SECRET = "krikbuzz-secret-123";
const ADMIN_EMAIL = "narendrasai3002@gmail.com";

app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !password || !name) return res.status(400).json({ error: "missing fields" });
  if (users.find(u => u.email === email)) return res.status(400).json({ error: "user exists" });
  const hash = await bcrypt.hash(password, 10);
  const role = email === ADMIN_EMAIL ? "admin" : "fan";
  const user = { id: Date.now().toString(), email, name, password: hash, role };
  users.push(user);
  const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET);
  res.json({ token, user: { id: user.id, email, name, role: user.role } });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const user = users.find(u => u.email === email);
  if (!user) return res.status(401).json({ error: "invalid" });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(401).json({ error: "invalid" });
  const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

// --- Matches & Balls ---
const matches = [{ id: "demo", title: "India vs Australia - Demo", status: "live" }];
let balls = [];
let seqCounter = 0;

app.get('/api/matches', (req, res) => {
  res.json(matches);
});

app.get('/api/matches/:id/balls', (req, res) => {
  const since = parseInt(req.query.since || "0");
  const filtered = balls.filter(b => b.matchId === req.params.id && b.seq > since);
  res.json({ balls: filtered });
});

// --- Predictions ---
let predictions = [];
app.post('/api/matches/:id/predict', (req, res) => {
  const { user, prediction } = req.body;
  if (!prediction) return res.status(400).json({ error: "missing prediction" });
  const p = { id: Date.now().toString(), matchId: req.params.id, user: user || "Anonymous", prediction, time: new Date().toISOString() };
  predictions.push(p);
  res.json(p);
});
app.get('/api/matches/:id/predictions', (req, res) => {
  res.json(predictions.filter(p => p.matchId === req.params.id));
});

// --- Chat ---
let chats = [];
app.post('/api/matches/:id/chat', (req, res) => {
  const { user, message } = req.body;
  if (!message) return res.status(400).json({ error: "empty" });
  const c = { id: Date.now().toString(), matchId: req.params.id, user: user || "Anonymous", message, time: new Date().toISOString() };
  chats.push(c);
  res.json(c);
});
app.get('/api/matches/:id/chat', (req, res) => {
  res.json(chats.filter(c => c.matchId === req.params.id).slice(-50));
});

// --- Leaderboard ---
app.get('/api/matches/:id/leaderboard', (req, res) => {
  const map = {};
  predictions.filter(p => p.matchId === req.params.id).forEach(p => {
    if (!map[p.user]) map[p.user] = { user: p.user, points: 0, predictions: 0 };
    map[p.user].predictions += 1;
    map[p.user].points += 10;
  });
  const board = Object.values(map).sort((a,b) => b.points - a.points);
  res.json(board);
});

// --- Admin ---
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "login required" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== "admin") return res.status(403).json({ error: "admin only" });
    next();
  } catch { return res.status(401).json({ error: "invalid token" }); }
}

app.post('/api/admin/reset/:id', requireAdmin, (req, res) => {
  balls.length = 0;
  predictions.length = 0;
  chats.length = 0;
  seqCounter = 0;
  score = { runs: 0, wickets: 0, legalBalls: 0, innings: 1 };
  batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
  striker = 0;
  res.json({ ok: true, message: "Match reset" });
});

app.get('/api/admin/stats', (req, res) => {
  res.json({
    totalUsers: users.length,
    totalPredictions: predictions.length,
    totalChats: chats.length,
    totalBalls: balls.length
  });
});

// --- Ball Simulator ---
let score = { runs: 0, wickets: 0, legalBalls: 0, innings: 1 };
let batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
let striker = 0;

function simulateBall() {
  if (score.wickets >= 10 || score.legalBalls >= 120) {
    console.log(`Innings ${score.innings} over! Final: ${score.runs}/${score.wickets}`);
    score = { runs: 0, wickets: 0, legalBalls: 0, innings: score.innings + 1 };
    batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
    striker = 0;
    if (score.innings > 2) { console.log("Match over!"); return; }
  }

  const outcomes = [0,0,0,1,1,1,1,2,4,4,6,0,1,2,4,"W"];
  const result = outcomes[Math.floor(Math.random() * outcomes.length)];
  let runs = 0, isWicket = false;

  if (result === "W") { isWicket = true; runs = 0; }
  else { runs = result; }

  score.runs += runs;
  if (isWicket) score.wickets += 1;
  score.legalBalls += 1;

  let batsman = batsmen[striker];
  batsman.runs += runs;
  batsman.balls += 1;
  if (isWicket) {
    batsman = { name: ["Gill","Iyer","Pant","Hardik"][Math.floor(Math.random()*4)], runs: 0, balls: 0 };
    batsmen[striker] = batsman;
  }
  if (runs % 2 === 1) striker = 1 - striker;
  if (score.legalBalls % 6 === 0) striker = 1 - striker;

  seqCounter += 1;
  const ball = {
    seq: seqCounter,
    matchId: "demo",
    innings: score.innings,
    over: Math.floor((score.legalBalls - 1) / 6),
    ballInOver: ((score.legalBalls - 1) % 6) + 1,
    batsman: batsman.name,
    runs: runs,
    isWicket: isWicket,
    totalRuns: score.runs,
    totalWickets: score.wickets,
    commentary: isWicket ? "WICKET! Big moment!" : `${batsman.name} scores ${runs} run(s)`,
    timestamp: new Date().toISOString()
  };
  balls.push(ball);
  console.log(`Ball ${ball.seq}: ${ball.commentary} | Score ${score.runs}/${score.wickets}`);
  return ball;
}
setInterval(simulateBall, 3000);
simulateBall();

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server running on ${PORT}`));