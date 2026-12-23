const express = require('express');
const cors = require('cors');
const http = require('http');
const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const users = [];
const JWT_SECRET = process.env.JWT_SECRET || "krikbuzz-secret-123";
const ADMIN_EMAIL = "narendrasai3002@gmail.com";
const GROQ_KEY = process.env.GROQ_API_KEY || "";
const DATA_FILE = path.join(__dirname, 'data.json');

app.get('/api/health', (req, res) => res.json({ status: "ok", ai: GROQ_KEY ? "groq-enabled" : "fallback" }));

// ---------- GROQ AI ----------
async function groqChat(messages, maxTokens = 60) {
  if (!GROQ_KEY) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500); // never block >2.5s
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${GROQ_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "llama-3.1-8b-instant", messages, max_tokens: maxTokens, temperature: 0.3 }),
      signal: ctrl.signal
    });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch { return null; }
}
async function aiCommentary(ball) {
  const ai = await groqChat([
    { role: "system", content: "You are a cricket commentator. Write ONE short punchy line, max 12 words, from ONLY this ball data. Never invent names or stats." },
    { role: "user", content: `Batsman ${ball.batsman} scored ${ball.runs} runs. Wicket: ${ball.isWicket}. Score ${ball.totalRuns}/${ball.totalWickets}. Over ${ball.over}.${ball.ballInOver}.` }
  ], 40);
  return ai;
}
async function aiModeration(text) {
  // Blocklist first - fast
  const BANNED = ["fuck","shit","bitch","bastard","kill you","hate you","stupid","idiot","dumb","useless","fool","shut up","loser"];
  if (BANNED.some(w => text.toLowerCase().includes(w))) return true;
  // Groq check for other abuse - catches "you are stupid" etc.
  const ai = await groqChat([
    { role: "system", content: "You are a chat moderator. Reply ONLY BLOCK or ALLOW. BLOCK if abusive, hateful, harassing, insulting, mocking, calling someone stupid/dumb/idiot/useless, sexual, threatening. Even mild insults = BLOCK. Otherwise ALLOW." },
    { role: "user", content: text }
  ], 5);
  return ai && ai.toUpperCase().includes("BLOCK");
}

// ---------- PERSISTENCE (file) ----------
let balls = []; let seqCounter = 0; let predictions = []; let chats = [];
let score = { runs: 0, wickets: 0, legalBalls: 0, innings: 1 };
let batsmen = [{ name: "Rohit", runs: 0, balls: 0 }, { name: "Kohli", runs: 0, balls: 0 }];
let striker = 0; let batsmanTotals = {}; let overRuns = {};
function saveState() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify({ balls, seqCounter, predictions, chats, score, batsmen, striker, batsmanTotals, overRuns })); } catch {}
}
function loadState() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    balls = d.balls || []; seqCounter = d.seqCounter || 0; predictions = d.predictions || []; chats = d.chats || [];
    score = d.score || score; batsmen = d.batsmen || batsmen; striker = d.striker || 0; batsmanTotals = d.batsmanTotals || {}; overRuns = d.overRuns || {};
    console.log(`Restored ${balls.length} balls from disk`);
  } catch {}
}
loadState();

// ---------- AUTH ----------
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
function authOptional(req, res, next) { const token = (req.headers.authorization || "").replace("Bearer ", ""); if (token) { try { req.user = jwt.verify(token, JWT_SECRET); } catch {} } next(); }
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "login required" });
  try { const d = jwt.verify(token, JWT_SECRET); if (d.role !== "admin") return res.status(403).json({ error: "admin only" }); req.user = d; next(); } catch { return res.status(401).json({ error: "invalid token" }); }
}

// ---------- HELPERS ----------
function bucketFor(r) { if (r <= 5) return "0-5"; if (r <= 10) return "6-10"; return "11+"; }
function adj(a,b){ const o=["0-5","6-10","11+"]; return Math.abs(o.indexOf(a)-o.indexOf(b))===1; }
function currentOver(){ return Math.floor(score.legalBalls/6); }
function scoreOver(innings, over){
  const actual = overRuns[`${innings}-${over}`] || 0; const ab = bucketFor(actual);
  predictions.filter(p=>p.matchId==="demo"&&p.innings===innings&&p.over===over&&!p.scored).forEach(p=>{ p.points = p.bucket===ab ? 10 : adj(p.bucket,ab) ? 3 : 0; p.scored=true; });
  saveState();
}
const matches = [{ id: "demo", title: "India vs Australia - Demo", status: "live" }];
app.get('/api/matches', (req,res)=>res.json(matches));
app.get('/api/matches/:id/balls', (req,res)=>{ const since=parseInt(req.query.since||"0"); res.json({ balls: balls.filter(b=>b.matchId===req.params.id && b.seq>since) }); });

// Predictions
app.post('/api/matches/:id/predictions', authOptional, (req,res)=>{
  const { innings, over, bucket } = req.body; const inn=parseInt(innings ?? score.innings); const ov=parseInt(over ?? currentOver());
  if (!["0-5","6-10","11+"].includes(bucket)) return res.status(400).json({ error: "bucket must be 0-5, 6-10 or 11+" });
  if (inn < score.innings) return res.status(400).json({ error: "over already finished - locked" });
  if (inn===score.innings && ov < currentOver()) return res.status(400).json({ error: "over already finished - locked" });
  if (inn===score.innings && ov===currentOver() && score.legalBalls%6!==0) return res.status(400).json({ error: "over already started - locked" });
  const userId=req.user?.id||req.body.user||"Anonymous"; const userName=req.user?.name||req.body.user||"Anonymous";
  if (predictions.find(p=>p.matchId===req.params.id && p.userId===userId && p.innings===inn && p.over===ov)) return res.status(400).json({ error: "already predicted this over" });
  const p={ id:Date.now().toString(), matchId:req.params.id, userId, user:userName, innings:inn, over:ov, bucket, prediction:`Over ${ov}: ${bucket} runs`, points:0, scored:false, time:new Date().toISOString() };
  predictions.push(p); saveState(); res.json(p);
});
app.get('/api/matches/:id/predictions', (req,res)=>res.json(predictions.filter(p=>p.matchId===req.params.id)));
app.post('/api/matches/:id/predict', (req,res)=>{ const {user,prediction}=req.body; if(!prediction) return res.status(400).json({error:"missing prediction"}); const p={id:Date.now().toString(),matchId:req.params.id,userId:user||"Anonymous",user:user||"Anonymous",prediction,points:0,scored:false,time:new Date().toISOString()}; predictions.push(p); saveState(); res.json(p); });
app.get('/api/matches/:id/leaderboard', (req,res)=>{ const map={}; predictions.filter(p=>p.matchId===req.params.id).forEach(p=>{ if(!map[p.user]) map[p.user]={user:p.user,points:0,predictions:0}; map[p.user].predictions+=1; map[p.user].points+=(p.points||0); }); res.json(Object.values(map).sort((a,b)=>b.points-a.points)); });

// Chat - AI moderation
const chatTimes={};
app.post('/api/matches/:id/chat', authOptional, async (req,res)=>{
  const text=req.body.text ?? req.body.message; const userName=req.user?.name||req.body.user||"Anonymous";
  if (!text||!text.trim()) return res.status(400).json({ error:"empty" });
  if (await aiModeration(text)) return res.status(422).json({ error:"message blocked by AI moderation" });
  const key=req.user?.id||req.ip; const now=Date.now(); chatTimes[key]=(chatTimes[key]||[]).filter(t=>now-t<10000);
  if (chatTimes[key].length>=5) return res.status(429).json({ error:"rate limit: 5 messages per 10 seconds" });
  chatTimes[key].push(now);
  const c={ id:Date.now().toString(), matchId:req.params.id, user:userName, message:text, text, time:new Date().toISOString() };
  chats.push(c); saveState(); broadcastToMatch(req.params.id,{type:"chat",chat:c}); res.json(c);
});
app.get('/api/matches/:id/chat', (req,res)=>res.json(chats.filter(c=>c.matchId===req.params.id).slice(-50)));

// Ask - GROUNDED via Groq
app.post('/api/matches/:id/ask', async (req,res)=>{
  const question=(req.body.question||"").toLowerCase();
  if (!question.trim()) return res.status(400).json({ error:"missing question" });
  if (/will|tomorrow|next match|who will win|weather/.test(question)) return res.json({ answer:"I don't have that data. I can only answer from this live match's stored balls." });
  const top=Object.entries(batsmanTotals).sort((a,b)=>b[1]-a[1])[0];
  const runRate=score.legalBalls ? (score.runs/(score.legalBalls/6)).toFixed(2) : "0.00";
  const statsText=`Score ${score.runs}/${score.wickets}, Overs ${(score.legalBalls/6).toFixed(1)}, Run Rate ${runRate}, Top scorer ${top?`${top[0]} ${top[1]} runs`:'none'}, Last ball ${balls[balls.length-1]?.commentary||'none'}, Total balls ${balls.length}`;
  const ai=await groqChat([
    { role:"system", content:`You answer ONLY from this match data: ${statsText}. If answer is not in data, say exactly "I don't have that data." Never invent numbers.` },
    { role:"user", content:req.body.question }
  ], 80);
  if (ai) return res.json({ answer: ai });
  // Fallback if Groq down
  if (/top scorer|most runs/.test(question)) return res.json({ answer: top?`Top scorer is ${top[0]} with ${top[1]} runs. Score ${score.runs}/${score.wickets}.`:"No runs yet." });
  if (/score/.test(question)) return res.json({ answer:`Current score is ${score.runs}/${score.wickets} in ${(score.legalBalls/6).toFixed(1)} overs. Run rate ${runRate}.` });
  return res.json({ answer:"I don't have that data from this match. Ask about score, top scorer, wickets, run rate, or last ball." });
});

// Admin
app.post('/api/admin/reset/:id', requireAdmin, (req,res)=>{ balls.length=0; predictions.length=0; chats.length=0; seqCounter=0; batsmanTotals={}; overRuns={}; score={runs:0,wickets:0,legalBalls:0,innings:1}; batsmen=[{name:"Rohit",runs:0,balls:0},{name:"Kohli",runs:0,balls:0}]; striker=0; saveState(); res.json({ok:true,message:"Match reset"}); });
app.get('/api/admin/stats', (req,res)=>res.json({ totalUsers:users.length, totalPredictions:predictions.length, totalChats:chats.length, totalBalls:balls.length }));
app.post('/api/matches/:id/simulate', requireAdmin, (req,res)=>{ const ball=simulateBall(); res.json({ok:true,ball}); });

// WS
const server=http.createServer(app); const wss=new WebSocket.Server({server}); const clients=new Set();
function broadcastToMatch(matchId,msg){ const d=JSON.stringify(msg); clients.forEach(ws=>{ if(ws.readyState===1 && ws.matchId===matchId) ws.send(d); }); }
wss.on('connection',(ws,req)=>{
  const url=new URL(req.url,'http://localhost'); if(!url.pathname.startsWith('/ws')){ ws.close(); return; }
  const matchId=url.searchParams.get('matchId')||'demo'; const since=parseInt(url.searchParams.get('since')||'0');
  ws.matchId=matchId; clients.add(ws);
  balls.filter(b=>b.matchId===matchId && b.seq>since).sort((a,b)=>a.seq-b.seq).forEach(b=>ws.send(JSON.stringify({type:'ball',...b})));
  ws.on('close',()=>clients.delete(ws));
});

// Simulator
function simulateBall(){
  if (score.wickets>=10 || score.legalBalls>=120){
    score={runs:0,wickets:0,legalBalls:0,innings:score.innings+1}; batsmen=[{name:"Rohit",runs:0,balls:0},{name:"Kohli",runs:0,balls:0}]; striker=0; overRuns={}; if(score.innings>2) return null;
  }
  const outcomes=[0,0,0,1,1,1,1,2,4,4,6,0,1,2,4,"W"]; const result=outcomes[Math.floor(Math.random()*outcomes.length)];
  let runs=0,isWicket=false; if(result==="W") isWicket=true; else runs=result;
  score.runs+=runs; if(isWicket) score.wickets+=1; score.legalBalls+=1;
  const key=`${score.innings}-${Math.floor((score.legalBalls-1)/6)}`; overRuns[key]=(overRuns[key]||0)+runs;
  let batsman=batsmen[striker]; batsman.runs+=runs; batsman.balls+=1; batsmanTotals[batsman.name]=(batsmanTotals[batsman.name]||0)+runs;
  if(isWicket){ batsman={name:["Gill","Iyer","Pant","Hardik"][Math.floor(Math.random()*4)],runs:0,balls:0}; batsmen[striker]=batsman; }
  if(runs%2===1) striker=1-striker; if(score.legalBalls%6===0) striker=1-striker;
  seqCounter+=1;
  const ball={ seq:seqCounter, matchId:"demo", innings:score.innings, over:Math.floor((score.legalBalls-1)/6), ballInOver:((score.legalBalls-1)%6)+1, batsman:batsman.name, runs, isWicket, totalRuns:score.runs, totalWickets:score.wickets, commentary:isWicket?"WICKET! Big moment!": runs===0?`${batsman.name} defends, dot ball`:`${batsman.name} scores ${runs} run${runs===1?'':'s'}`, timestamp:new Date().toISOString() };
  balls.push(ball);
  if(score.legalBalls%6===0) scoreOver(score.innings, Math.floor((score.legalBalls-1)/6));
  broadcastToMatch("demo",{type:"ball",...ball}); saveState();
  // AI commentary - NEVER blocks live feed, updates after
  aiCommentary(ball).then(ai=>{ if(ai && ai.length>3){ ball.commentary=ai; saveState(); broadcastToMatch("demo",{type:"ball_update",seq:ball.seq,commentary:ai}); } }).catch(()=>{});
  console.log(`Ball ${ball.seq}: ${ball.commentary} | ${score.runs}/${score.wickets} | AI:${GROQ_KEY?'on':'off'}`);
  return ball;
}
setInterval(simulateBall,3000);
if (balls.length===0) simulateBall();
const PORT=process.env.PORT||4000;
server.listen(PORT,()=>console.log(`Server running on ${PORT} | Groq: ${GROQ_KEY?'ENABLED':'MISSING - set GROQ_API_KEY'}`));