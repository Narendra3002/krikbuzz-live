// server/index.js - MATCHES FRONTEND CONTRACT
import dotenv from "dotenv";
dotenv.config();
import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import http from "http";
import { WebSocketServer } from "ws";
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
let db = { users: [], chats: [], predictions: [], balls: [] };
if (fs.existsSync(DB_FILE)) { try { db = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) || {}; } catch {} }
db.users = db.users || [];
db.chats = db.chats || [];
db.predictions = db.predictions || [];
db.balls = db.balls || [];

db.balls = db.balls.map((b, i) => {
  const ballInOver = b.ballInOver ?? b.ball ?? ((i % 6) + 1);
  return {
    ...b,
    seq: b.seq ?? (i + 1),
    over: b.over ?? Math.floor(i / 6),
    ballInOver,
    ball: ballInOver,
    batsman: b.batsman || b.batter || "Batsman",
    batter: b.batter || b.batsman || "Batsman",
    isWicket: b.isWicket ?? b.wicket ?? false,
    wicket: b.wicket ?? b.isWicket ?? false,
    innings: b.innings || 1,
    runs: b.runs || 0,
  };
});

if (!db.users.find(u=>u.email==="admin@test.com")) db.users.push({ id:1, name:"Admin", email:"admin@test.com", password:"admin123", role:"admin" });
function save(){ try{ fs.writeFileSync(DB_FILE, JSON.stringify(db,null,2)); }catch{} }

// ---------- Balls ----------
function rebuildTotals(){
  let tr=0, tw=0;
  for(const b of db.balls){
    tr+=b.runs; if(b.isWicket) tw++;
    b.totalRuns=tr; b.totalWickets=tw;
    b.innings=b.innings||1;
  }
}
if(!db.balls.length){
  const seed=[
    [0,1,1,false,"Rohit Sharma","Pushed to long-on for a single."],
    [0,2,4,false,"Rohit Sharma","Beautiful cover drive, four!"],
    [0,3,0,false,"Rohit Sharma","Beaten outside off."],
    [0,4,1,false,"Rohit Sharma","Worked to square leg."],
    [0,5,0,true,"Ishan Kishan","Edged behind! Big wicket."],
    [0,6,2,false,"Suryakumar Yadav","Clipped for two."],
    [1,1,6,false,"Suryakumar Yadav","Picked up over fine leg, SIX!"],
    [1,2,0,true,"Suryakumar Yadav","Bowled! Yorker crashes into stumps."],
    [1,3,1,false,"Tilak Varma","Single to mid-on."],
    [1,4,4,false,"Rohit Sharma","Short and punished, four!"],
    [1,5,1,false,"Rohit Sharma","Tucked to deep square."],
    [1,6,0,false,"Tilak Varma","Dot, good length."],
    [2,1,1,false,"Rohit Sharma","Pushed to long-off."],
    [2,2,2,false,"Tilak Varma","Driven, two runs."],
    [2,3,0,true,"Tilak Varma","Stumped! Beaten in flight."],
    [2,4,1,false,"Hardik Pandya","Single down the ground."],
    [2,5,4,false,"Rohit Sharma","Swept away for four!"],
    [2,6,1,false,"Rohit Sharma","Worked to deep midwicket."],
    [3,1,0,false,"Hardik Pandya","Slower ball, dot."],
    [3,2,1,false,"Hardik Pandya","Single to third man."],
    [3,3,1,false,"Rohit Sharma","Flicked for one."],
    [3,4,0,false,"Hardik Pandya","Beaten! Good yorker."],
    [3,5,1,false,"Hardik Pandya","Pushed to long-on."],
    [3,6,1,false,"Rohit Sharma","Single to keep strike."],
    [4,1,1,false,"Hardik Pandya","Driven to long-off, one."],
  ];
  db.balls = seed.map(([over,ballInOver,runs,isWicket,batsman,commentary],i)=>({
    seq:i+1, innings:1, over, ballInOver, runs, isWicket,
    batsman, batter:batsman, bowler:"Deepak Chahar", commentary,
    wicket:isWicket, ball:ballInOver, totalRuns:0, totalWickets:0
  }));
  rebuildTotals(); save();
} else { rebuildTotals(); save(); }

function score(){ const l=db.balls[db.balls.length-1]; return { runs:l?l.totalRuns:0, wickets:l?l.totalWickets:0, overs:l?`${l.over}.${l.ballInOver}`:"0.0", totalRuns:l?l.totalRuns:0, totalWickets:l?l.totalWickets:0 }; }

// ---------- Prediction scoring ----------
function bucketOf(runs){ return runs<=5 ? "0-5" : runs<=10 ? "6-10" : "11+"; }
function scorePredictions(){
  let changed=false;
  for(const p of db.predictions){
    if(p.scored) continue;
    const overBalls = db.balls.filter(b=>(b.innings||1)===(p.innings||1) && b.over===p.over);
    if(overBalls.length < 6) continue;
    const overRuns = overBalls.reduce((s,b)=>s+b.runs,0);
    const actual = bucketOf(overRuns);
    const order = ["0-5","6-10","11+"];
    const diff = Math.abs(order.indexOf(actual) - order.indexOf(p.bucket));
    p.points = diff===0 ? 10 : diff===1 ? 3 : 0;
    p.actualRuns = overRuns;
    p.actualBucket = actual;
    p.scored = true;
    changed=true;
  }
  if(changed) save();
}
scorePredictions();

// ---------- Groq ----------
async function groqChat(messages){
  if(!GROQ_KEY) return null;
  try{
    const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${GROQ_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model:GROQ_MODEL,messages,temperature:0.3,max_tokens:300})});
    const j=await r.json();
    if(j?.error) console.log("GROQ ERROR:",j.error.message);
    return j?.choices?.[0]?.message?.content?.trim()||null;
  }catch(e){ console.log("GROQ FETCH ERROR:",e.message); return null; }
}

// ---------- Auth ----------
function makeToken(user){ return Buffer.from(`${user.id}:${user.email}`).toString("base64"); }
function getUserFromToken(req){
  const h=req.headers.authorization||""; const t=h.replace("Bearer ","");
  if(!t) return null;
  try{ const [id,email]=Buffer.from(t,"base64").toString().split(":"); return db.users.find(u=>String(u.id)===id && u.email===email)||null; }catch{ return null; }
}
app.post("/api/auth/signup", (req,res)=>{
  const {email,password,name}=req.body||{};
  if(!email||!password||!name) return res.status(400).json({error:"all fields required"});
  if(db.users.find(u=>u.email===email)) return res.status(400).json({error:"user exists, login"});
  const user={id:Date.now(),name,email,password,role:"user"}; db.users.push(user); save();
  res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});
});
app.post("/api/auth/login", (req,res)=>{
  const {email,password}=req.body||{};
  const user=db.users.find(u=>u.email===email && u.password===password);
  if(!user) return res.status(401).json({error:"invalid email/password"});
  res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});
});

// ---------- Health / Match ----------
app.get("/api/health",(req,res)=>res.json({status:"ok",ai:GROQ_KEY?"groq-enabled":"groq-missing",score:score()}));
app.get("/api/matches/demo",(req,res)=>{ const s=score(); res.json({id:"demo",team1:"IND",team2:"AUS",...s,score:s,balls:db.balls}); });
app.get("/api/matches/demo/balls",(req,res)=>{ const since=parseInt(req.query.since||"0"); res.json({balls:db.balls.filter(b=>b.seq>since),...score(),score:score()}); });

// ---------- Ask ----------
app.post("/api/matches/demo/ask", async (req,res)=>{
  const question=(req.body?.question||"").trim();
  if(!question) return res.status(400).json({error:"question required"});
  const s=score();
  const ballsText=db.balls.slice(-30).map(b=>`Over ${b.over}.${b.ballInOver}: ${b.batsman} - ${b.runs} run(s) ${b.isWicket?"WICKET":""} - ${b.commentary}`).join("\n");
  const groqAns=await groqChat([
    {role:"system",content:`You are cricket analyst. Score: ${s.runs}/${s.wickets} in ${s.overs}.\nBalls:\n${ballsText}\nAnswer ONLY from balls. Never invent. If future/tomorrow/winner, say exactly: "I don't have that data — I only answer from live balls so far." Under 60 words.`},
    {role:"user",content:question}
  ]);
  if(groqAns) return res.json({answer:groqAns});
  return res.json({answer:`Current score is ${s.runs}/${s.wickets} in ${s.overs} overs.`});
});

// ---------- Chat ----------
const BLOCK=["stupid","idiot","fuck","bitch","bastard","kill yourself"];
app.get("/api/matches/demo/chat",(req,res)=>res.json(db.chats.slice(-50)));
app.post("/api/matches/demo/chat", async (req,res)=>{
  const message=(req.body?.message||req.body?.text||"").trim();
  const user=(req.body?.user||"Fan").trim().slice(0,20);
  if(!message) return res.status(400).json({error:"message required"});
  if(BLOCK.some(w=>message.toLowerCase().includes(w))) return res.status(422).json({error:"blocked"});
  const mod=await groqChat([{role:"system",content:`Moderator. Reply ONLY ALLOW or BLOCK. BLOCK if insult, abuse, hate, harassment, sexual, personal attack. Otherwise ALLOW.`},{role:"user",content:message}]);
  if(mod && mod.toUpperCase().includes("BLOCK")) return res.status(422).json({error:"blocked by AI moderator"});
  const msg={id:Date.now(),user,message,text:message,time:new Date().toISOString()};
  db.chats.push(msg); save();
  broadcast({type:"chat",chat:msg});
  res.json({ok:true,message:msg});
});

// ---------- Predictions ----------
app.get("/api/matches/demo/predictions",(req,res)=>{ scorePredictions(); res.json(db.predictions.slice(-50)); });
app.get("/api/matches/demo/predict",(req,res)=>{ scorePredictions(); res.json(db.predictions.slice(-50)); });
function addPrediction(req,res){
  const userObj=getUserFromToken(req);
  const userName=userObj?userObj.name:(req.body?.user||"Guest");
  const {innings,over,bucket,prediction}=req.body||{};
  if(bucket===undefined && prediction===undefined) return res.status(400).json({error:"bucket required"});
  const p={id:Date.now(),user:userName,innings:innings||1,over:over??5,bucket:bucket||String(prediction),prediction:bucket||String(prediction),scored:false,points:0,time:new Date().toISOString()};
  db.predictions.push(p); save(); scorePredictions();
  res.json({ok:true,prediction:p});
}
app.post("/api/matches/demo/predictions", addPrediction);
app.post("/api/matches/demo/predict", addPrediction);

// ---------- Leaderboard - only scored points ----------
app.get("/api/matches/demo/leaderboard",(req,res)=>{
  scorePredictions();
  const map={};
  for(const p of db.predictions){
    map[p.user]=map[p.user]||{user:p.user,points:0,predictions:0};
    map[p.user].predictions+=1;
    if(p.scored) map[p.user].points += p.points;
  }
  res.json(Object.values(map).sort((a,b)=>b.points-a.points).slice(0,10));
});

// ---------- Admin ----------
app.get("/api/admin/stats",(req,res)=>{
  res.json({totalUsers:db.users.length,totalPredictions:db.predictions.length,totalChats:db.chats.length,totalBalls:db.balls.length,...score()});
});
app.post("/api/admin/reset/demo",(req,res)=>{
  const u=getUserFromToken(req);
  if(!u||u.role!=="admin") return res.status(403).json({error:"admin only"});
  db.balls=[]; db.chats=[]; db.predictions=[]; save();
  res.json({ok:true});
});

// ---------- Server + WS ----------
const server=http.createServer(app);
const wss=new WebSocketServer({server});
let clients=new Set();
function broadcast(obj){ const s=JSON.stringify(obj); for(const ws of clients){ try{ if(ws.readyState===1) ws.send(s); }catch{} } }
wss.on("connection",(ws,req)=>{
  clients.add(ws);
  ws.send(JSON.stringify({type:"init",balls:db.balls,score:score()}));
  const last=db.balls[db.balls.length-1];
  if(last) ws.send(JSON.stringify({type:"ball",...last}));
  ws.on("close",()=>clients.delete(ws));
});

// 8 seconds per ball
setInterval(async ()=>{
  const last=db.balls[db.balls.length-1];
  let over=last?(last.over||0):0;
  let ballInOver=last?((last.ballInOver||0)+1):1;
  if(!ballInOver || isNaN(ballInOver)) ballInOver=1;
  if(ballInOver>6){ over++; ballInOver=1; }
  const runsOptions=[0,1,1,2,4,0,1,6]; const runs=runsOptions[Math.floor(Math.random()*runsOptions.length)];
  const isWicket=Math.random()<0.12;
  const batters=["Rohit Sharma","Hardik Pandya","Tilak Varma"]; const batsman=batters[Math.floor(Math.random()*batters.length)];
  let commentary=isWicket?"Bowled! Big moment!":runs===4?"Crashed away for four!":runs===6?"Launched over long-on, SIX!":runs===0?"Dot ball, good pressure.":`Worked away for ${runs} run(s).`;
  const groqC=await groqChat([{role:"system",content:"Cricket commentator. 1 short line under 15 words."},{role:"user",content:`Over ${over}.${ballInOver}: ${batsman} ${runs} runs wicket:${isWicket}`}]);
  if(groqC) commentary=groqC;
  const prev=db.balls[db.balls.length-1];
  const nextSeq=db.balls.length ? Math.max(...db.balls.map(b=>b.seq||0))+1 : 1;
  const nb={seq:nextSeq,innings:1,over,ballInOver,runs,isWicket,batsman,batter:batsman,bowler:"Deepak Chahar",commentary,wicket:isWicket,ball:ballInOver,totalRuns:(prev?prev.totalRuns:0)+runs,totalWickets:(prev?prev.totalWickets:0)+(isWicket?1:0)};
  db.balls.push(nb); save();
  scorePredictions();
  broadcast({type:"ball",...nb});
},8000);

server.listen(PORT,()=>console.log(`Server on ${PORT} | Groq: ${GROQ_KEY?"enabled":"MISSING"}`));