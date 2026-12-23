// server/index.js - Krikbuzz Live
import dotenv from "dotenv";
dotenv.config();
import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 10000;
const GROQ_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = "openai/gpt-oss-20b";
const DB_FILE = path.join(__dirname, "data.json");

// ---------- DB ----------
let db = { chats: [], predictions: [], balls: [] };
if (fs.existsSync(DB_FILE)) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch {}
}
function save() { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
if (!db.balls.length) {
  // Seed demo match: MI vs CSK style, 33/3 in 4.1 overs
  db.balls = [
    { seq: 1, over: 0, ball: 1, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Deepak Chahar", commentary: "Pushed to long-on for a single." },
    { seq: 2, over: 0, ball: 2, runs: 4, wicket: false, batter: "Rohit Sharma", bowler: "Deepak Chahar", commentary: "Beautiful cover drive, four!" },
    { seq: 3, over: 0, ball: 3, runs: 0, wicket: false, batter: "Rohit Sharma", bowler: "Deepak Chahar", commentary: "Beaten outside off." },
    { seq: 4, over: 0, ball: 4, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Deepak Chahar", commentary: "Worked to square leg." },
    { seq: 5, over: 0, ball: 5, runs: 0, wicket: true, batter: "Ishan Kishan", bowler: "Deepak Chahar", commentary: "Edged behind! Big wicket." },
    { seq: 6, over: 0, ball: 6, runs: 2, wicket: false, batter: "Suryakumar Yadav", bowler: "Deepak Chahar", commentary: "Clipped for two." },
    { seq: 7, over: 1, ball: 1, runs: 6, wicket: false, batter: "Suryakumar Yadav", bowler: "Trent Boult", commentary: "Picked up over fine leg, SIX!" },
    { seq: 8, over: 1, ball: 2, runs: 0, wicket: true, batter: "Suryakumar Yadav", bowler: "Trent Boult", commentary: "Bowled! Yorker crashes into stumps." },
    { seq: 9, over: 1, ball: 3, runs: 1, wicket: false, batter: "Tilak Varma", bowler: "Trent Boult", commentary: "Single to mid-on." },
    { seq: 10, over: 1, ball: 4, runs: 4, wicket: false, batter: "Rohit Sharma", bowler: "Trent Boult", commentary: "Short and punished, four!" },
    { seq: 11, over: 1, ball: 5, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Trent Boult", commentary: "Tucked to deep square." },
    { seq: 12, over: 1, ball: 6, runs: 0, wicket: false, batter: "Tilak Varma", bowler: "Trent Boult", commentary: "Dot, good length." },
    { seq: 13, over: 2, ball: 1, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Ravindra Jadeja", commentary: "Pushed to long-off." },
    { seq: 14, over: 2, ball: 2, runs: 2, wicket: false, batter: "Tilak Varma", bowler: "Ravindra Jadeja", commentary: "Driven, two runs." },
    { seq: 15, over: 2, ball: 3, runs: 0, wicket: true, batter: "Tilak Varma", bowler: "Ravindra Jadeja", commentary: "Stumped! Beaten in flight." },
    { seq: 16, over: 2, ball: 4, runs: 1, wicket: false, batter: "Hardik Pandya", bowler: "Ravindra Jadeja", commentary: "Single down the ground." },
    { seq: 17, over: 2, ball: 5, runs: 4, wicket: false, batter: "Rohit Sharma", bowler: "Ravindra Jadeja", commentary: "Swept away for four!" },
    { seq: 18, over: 2, ball: 6, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Ravindra Jadeja", commentary: "Worked to deep midwicket." },
    { seq: 19, over: 3, ball: 1, runs: 0, wicket: false, batter: "Hardik Pandya", bowler: "Matheesha Pathirana", commentary: "Slower ball, dot." },
    { seq: 20, over: 3, ball: 2, runs: 1, wicket: false, batter: "Hardik Pandya", bowler: "Matheesha Pathirana", commentary: "Single to third man." },
    { seq: 21, over: 3, ball: 3, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Matheesha Pathirana", commentary: "Flicked for one." },
    { seq: 22, over: 3, ball: 4, runs: 0, wicket: false, batter: "Hardik Pandya", bowler: "Matheesha Pathirana", commentary: "Beaten! Good yorker." },
    { seq: 23, over: 3, ball: 5, runs: 1, wicket: false, batter: "Hardik Pandya", bowler: "Matheesha Pathirana", commentary: "Pushed to long-on." },
    { seq: 24, over: 3, ball: 6, runs: 1, wicket: false, batter: "Rohit Sharma", bowler: "Matheesha Pathirana", commentary: "Single to keep strike." },
    { seq: 25, over: 4, ball: 1, runs: 1, wicket: false, batter: "Hardik Pandya", bowler: "Deepak Chahar", commentary: "Driven to long-off, one." },
  ];
  save();
}

// ---------- Helpers ----------
function score() {
  const runs = db.balls.reduce((s, b) => s + b.runs, 0);
  const wkts = db.balls.filter(b => b.wicket).length;
  const last = db.balls[db.balls.length - 1];
  const overs = last ? `${last.over}.${last.ball}` : "0.0";
  return { runs, wickets: wkts, overs };
}
function topScorer() {
  const map = {};
  for (const b of db.balls) map[b.batter] = (map[b.batter] || 0) + b.runs;
  let top = ["-", 0];
  for (const [k, v] of Object.entries(map)) if (v > top[1]) top = [k, v];
  return { name: top[0], runs: top[1], all: map };
}

// ---------- Groq ----------
async function groqChat(messages) {
  if (!GROQ_KEY) return null;
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${GROQ_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: GROQ_MODEL, messages, temperature: 0.3, max_tokens: 300 }),
    });
    const j = await r.json();
    if (j?.error) console.log("GROQ ERROR:", j.error.message);
    return j?.choices?.[0]?.message?.content?.trim() || null;
  } catch (e) { console.log("GROQ FETCH ERROR:", e.message); return null; }
}

// ---------- Routes ----------
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", ai: GROQ_KEY ? "groq-enabled" : "groq-missing", score: score() });
});

app.get("/api/matches/demo", (req, res) => {
  const s = score();
  res.json({
    id: "demo", matchId: "demo", team1: "MI", team2: "CSK",
    runs: s.runs, wickets: s.wickets, overs: s.overs,
    totalRuns: s.runs, totalWickets: s.wickets,
    score: s, // <-- frontend reads data.score.runs
    balls: db.balls,
    lastBall: db.balls[db.balls.length-1] || null
  });
});

app.get("/api/matches/demo/balls", (req, res) => {
  const since = parseInt(req.query.since || "0");
  res.json({ balls: db.balls.filter(b => b.seq > since), ...score() });
});

// ASK - GROQ FIRST, template only as fallback
app.post("/api/matches/demo/ask", async (req, res) => {
  const question = (req.body?.question || "").trim();
  if (!question) return res.status(400).json({ error: "question required" });
  const s = score();
  const top = topScorer();
  const ballsText = db.balls.slice(-30).map(b =>
    `Over ${b.over}.${b.ball}: ${b.batter} vs ${b.bowler} - ${b.runs} run(s) ${b.wicket ? "WICKET" : ""} - ${b.commentary}`
  ).join("\n");

  // 1. Try Groq for EVERY question
  const groqAns = await groqChat([
    { role: "system", content: `You are a cricket analyst for a LIVE match. Current score: ${s.runs}/${s.wickets} in ${s.overs} overs. Top scorer: ${top.name} ${top.runs} runs.\n\nBall-by-ball:\n${ballsText}\n\nRules: Answer ONLY from balls above. Do NOT invent players, scores, or future events. If question is about future (who will win, next ball, tomorrow) say exactly: "I don't have that data — I only answer from live balls so far." Keep answer under 60 words.` },
    { role: "user", content: question },
  ]);
  if (groqAns) return res.json({ answer: groqAns });

  // 2. Fallback if Groq fails / no key
  const q = question.toLowerCase();
  if (q.includes("top scorer")) return res.json({ answer: `${top.name} is top scorer with ${top.runs} runs.` });
  if (q.includes("score")) return res.json({ answer: `Current score is ${s.runs}/${s.wickets} in ${s.overs} overs.` });
  return res.json({ answer: `Current score is ${s.runs}/${s.wickets} in ${s.overs} overs. Top scorer is ${top.name} with ${top.runs} runs.` });
});

// CHAT - Groq moderation + blocklist
const BLOCK = ["stupid", "idiot", "fuck", "bitch", "bastard", "damn you", "kill yourself"];
app.post("/api/matches/demo/chat", async (req, res) => {
  const message = (req.body?.message || "").trim();
  const user = (req.body?.user || "Fan").trim().slice(0, 20);
  if (!message) return res.status(400).json({ error: "message required" });

  const low = message.toLowerCase();
  if (BLOCK.some(w => low.includes(w))) {
    return res.status(422).json({ error: "Message blocked: contains abusive language." });
  }
  // Groq moderation for insults not in list
  const mod = await groqChat([
    { role: "system", content: `You are a chat moderator. Reply ONLY with "ALLOW" or "BLOCK". BLOCK if message has insult, abuse, hate, harassment, sexual content, or personal attack. Otherwise ALLOW.` },
    { role: "user", content: message },
  ]);
  if (mod && mod.toUpperCase().includes("BLOCK")) {
    return res.status(422).json({ error: "Message blocked by AI moderator." });
  }

  const msg = { id: Date.now(), user, message, time: new Date().toISOString() };
  db.chats.push(msg);
  if (db.chats.length > 100) db.chats = db.chats.slice(-100);
  save();
  res.json({ ok: true, message: msg });
});

app.get("/api/matches/demo/chat", (req, res) => res.json({ messages: db.chats.slice(-50) }));

// PREDICT - Over 5
app.post("/api/matches/demo/predict", (req, res) => {
  const { user, prediction } = req.body || {};
  if (!user || prediction === undefined) return res.status(400).json({ error: "user and prediction required" });
  const p = { id: Date.now(), user: String(user).slice(0, 20), prediction: Number(prediction), time: new Date().toISOString() };
  db.predictions.push(p);
  save();
  res.json({ ok: true, prediction: p });
});
app.get("/api/matches/demo/predictions", (req, res) => res.json({ predictions: db.predictions.slice(-50) }));

// LEADERBOARD (from predictions + chat activity)
app.get("/api/matches/demo/leaderboard", (req, res) => {
  const points = {};
  for (const c of db.chats) points[c.user] = (points[c.user] || 0) + 5;
  for (const p of db.predictions) points[p.user] = (points[p.user] || 0) + 10;
  const board = Object.entries(points).map(([user, pts]) => ({ user, points: pts })).sort((a, b) => b.points - a.points).slice(0, 10);
  res.json({ leaderboard: board });
});

// SIMULATE next ball (for demo live feel) - adds a ball with Groq commentary if available
app.post("/api/matches/demo/next-ball", async (req, res) => {
  const last = db.balls[db.balls.length - 1];
  let over = last.over, ball = last.ball + 1;
  if (ball > 6) { over++; ball = 1; }
  const runsOptions = [0, 1, 1, 2, 4, 0, 1, 6];
  const runs = runsOptions[Math.floor(Math.random() * runsOptions.length)];
  const wicket = Math.random() < 0.12;
  const batters = ["Rohit Sharma", "Hardik Pandya", "Tilak Varma"];
  const batter = batters[Math.floor(Math.random() * batters.length)];
  let commentary = wicket ? "Bowled! Big moment!" : runs === 4 ? "Crashed away for four!" : runs === 6 ? "Launched over long-on, SIX!" : runs === 0 ? "Dot ball, good pressure." : `Worked away for ${runs} run(s).`;
  const groqC = await groqChat([
    { role: "system", content: "You are a cricket commentator. Write 1 short exciting commentary line (under 15 words) for this ball. No extra text." },
    { role: "user", content: `Over ${over}.${ball}: ${batter} scores ${runs} runs, wicket: ${wicket}` },
  ]);
  if (groqC) commentary = groqC;
  const nb = { seq: db.balls.length + 1, over, ball, runs, wicket, batter, bowler: "Deepak Chahar", commentary };
  db.balls.push(nb);
  save();
  res.json({ ball: nb, ...score() });
});
app.get("/api/admin/stats", (req,res)=>{
  const s = score();
  res.json({ totalBalls: db.balls.length, totalChats: db.chats.length, totalPredictions: db.predictions.length, score: s, runs: s.runs, wickets: s.wickets, overs: s.overs });
});
app.listen(PORT, () => console.log(`Server on ${PORT} | Groq: ${GROQ_KEY ? "enabled" : "MISSING"}`));