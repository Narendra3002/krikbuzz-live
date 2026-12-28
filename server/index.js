import dotenv from "dotenv"; dotenv.config();
import express from "express"; import cors from "cors"; import fs from "fs"; import path from "path"; import http from "http";
import { WebSocketServer } from "ws"; import { fileURLToPath } from "url";
import bcrypt from "bcryptjs"; import jwt from "jsonwebtoken"; import pg from "pg";
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const app=express(); app.use(cors()); app.use(express.json());
const PORT=process.env.PORT||10000;
const GROQ_KEY=process.env.GROQ_API_KEY, GEMINI_KEY=process.env.GEMINI_API_KEY;
const CF_TOKEN=process.env.CLOUDFLARE_API_TOKEN, CF_ACCOUNT=process.env.CLOUDFLARE_ACCOUNT_ID;
const SECRET=process.env.AUTH_SECRET; if(!SECRET) throw new Error("AUTH_SECRET missing");
const DB_FILE=path.join(__dirname,"data.json");
const pool=process.env.DATABASE_URL?new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}}):null;
const TEAMS={
 IND:{name:"India",short:"IND",players:["Rohit Sharma","Shubman Gill","Virat Kohli","Suryakumar Yadav","Rishabh Pant","Hardik Pandya","Ravindra Jadeja","Axar Patel","Kuldeep Yadav","Jasprit Bumrah","Mohammed Siraj"],bowlers:["Jasprit Bumrah","Mohammed Siraj","Hardik Pandya","Ravindra Jadeja","Kuldeep Yadav","Axar Patel"]},
 AUS:{name:"Australia",short:"AUS",players:["Travis Head","Mitchell Marsh","Steve Smith","Marnus Labuschagne","Glenn Maxwell","Marcus Stoinis","Alex Carey","Pat Cummins","Mitchell Starc","Adam Zampa","Josh Hazlewood"],bowlers:["Mitchell Starc","Josh Hazlewood","Pat Cummins","Adam Zampa","Glenn Maxwell","Marcus Stoinis"]}
};
const freshState=(matchNo=1,seqCounter=0)=>({matchNo,seqCounter,innings:1,battingTeam:"IND",bowlingTeam:"AUS",strikerIdx:0,nonStrikerIdx:1,nextBatsmanIdx:2,target:null,firstInningsTotal:null,status:"live",result:"",breakTicks:0});
let db={users:[],chats:[],predictions:[],balls:[],pushSubs:[],state:freshState()};
let saveTimer=null,lastSave=0;
function save(force=false){
 const now=Date.now();
 if(!force&&now-lastSave<30000)return;
 lastSave=now;
 clearTimeout(saveTimer);
 saveTimer=setTimeout(async()=>{
  try{
   const slim={...db,balls:[],chats:db.chats.slice(-50)};
   if(pool) await pool.query("INSERT INTO app_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1",[JSON.stringify(slim)]);
   else fs.writeFileSync(DB_FILE,JSON.stringify(slim,null,2));
  }catch(e){console.log("SAVE ERROR:",e.message);}
 },300);
}
async function loadDb(){
 if(pool){
  await pool.query("CREATE TABLE IF NOT EXISTS app_state(id INT PRIMARY KEY,data JSONB NOT NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS balls(seq BIGINT PRIMARY KEY,match_no INT NOT NULL,data JSONB NOT NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS users(id BIGINT PRIMARY KEY,email TEXT UNIQUE NOT NULL,data JSONB NOT NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS predictions(id TEXT PRIMARY KEY,match_no INT NOT NULL,data JSONB NOT NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,data JSONB NOT NULL)");
  const r=await pool.query("SELECT data FROM app_state WHERE id=1");
  if(r.rows[0]) db=r.rows[0].data;
 }else if(fs.existsSync(DB_FILE)){try{db=JSON.parse(fs.readFileSync(DB_FILE,"utf8"));}catch{}}
 db.users=db.users||[];db.chats=db.chats||[];db.predictions=db.predictions||[];db.balls=db.balls||[];db.pushSubs=db.pushSubs||[];db.state=db.state||freshState();
 if(pool){
  const br=await pool.query("SELECT data FROM balls ORDER BY seq DESC LIMIT 240");
  if(br.rows.length) db.balls=br.rows.map(r=>r.data).reverse();
 }
 db.balls=db.balls.slice(-2000); db.chats=db.chats.slice(-500);
 if(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD){
  const email=process.env.ADMIN_EMAIL.toLowerCase();
  let admin=db.users.find(u=>u.email===email);
  const hash=await bcrypt.hash(process.env.ADMIN_PASSWORD,10);
  if(admin){admin.password=hash;admin.role="admin";admin.name=admin.name||"Admin";}
  else db.users.push({id:1,name:"Admin",email,password:hash,role:"admin"});
 }
 scorePredictions(); save(true);
 console.log(pool?"Neon Postgres persistence enabled":"File persistence (DATABASE_URL missing)");
}
const curBalls=()=>db.balls.filter(b=>b.matchNo===db.state.matchNo);
const inningsBalls=inn=>curBalls().filter(b=>b.innings===inn);
const inningsScore=inn=>{const bs=inningsBalls(inn);return{runs:bs.reduce((s,b)=>s+b.runs,0),wickets:bs.filter(b=>b.isWicket).length};};
function score(){
 const bs=curBalls(),l=bs[bs.length-1],s=inningsScore(db.state.innings);
 const legal=l&&l.innings===db.state.innings?l.over*6+l.ballInOver:0;
 const ballsLeft=db.state.innings===2?Math.max(120-legal,0):null;
 return{runs:s.runs,wickets:s.wickets,totalRuns:s.runs,totalWickets:s.wickets,overs:`${Math.floor(legal/6)}.${legal%6}`,legalBalls:legal,runRate:legal?+(s.runs/(legal/6)).toFixed(2):0,requiredRunRate:db.state.target&&ballsLeft?+((db.state.target-s.runs)/(ballsLeft/6)).toFixed(2):null,innings:db.state.innings,battingTeam:db.state.battingTeam,bowlingTeam:db.state.bowlingTeam,target:db.state.target,status:db.state.status,result:db.state.result,matchNo:db.state.matchNo,seq:db.state.seqCounter};
}
const bucketOf=r=>r<=5?"0-5":r<=10?"6-10":"11+";
function scorePredictions(){
 let changed=false;
 for(const p of db.predictions){
  if(p.scored||p.matchNo!==db.state.matchNo)continue;
  const ob=inningsBalls(p.innings).filter(b=>b.over===p.over);const endedInn=p.innings<db.state.innings||db.state.status==="finished"||db.state.status==="innings_break";if(ob.length<6&&!endedInn)continue;if(!ob.length){p.points=0;p.scored=true;changed=true;continue;}
  const runs=ob.reduce((s,b)=>s+b.runs,0),actual=bucketOf(runs),order=["0-5","6-10","11+"];
  const diff=Math.abs(order.indexOf(actual)-order.indexOf(p.bucket));
  p.points=diff===0?10:diff===1?3:0;p.actualRuns=runs;p.actualBucket=actual;p.scored=true;changed=true;
 }
 if(changed)save();
}
const disabledUntil={};
async function geminiChat(messages,maxTokens){
 if(!GEMINI_KEY)return null;
 try{const r=await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${GEMINI_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gemini-2.5-flash",messages,temperature:0.2,max_tokens:maxTokens})});
 const j=await r.json(); if(j?.error){console.log("GEMINI ERROR:",j.error.message);return null;}
 return j?.choices?.[0]?.message?.content?.trim()||null;}catch(e){console.log("GEMINI ERROR:",e.message);return null;}
}
async function cloudflareChat(messages,maxTokens){
 if(!CF_TOKEN||!CF_ACCOUNT)return null;
 try{const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/run/@cf/meta/llama-3.1-8b-instruct-fast`,{method:"POST",headers:{Authorization:`Bearer ${CF_TOKEN}`,"Content-Type":"application/json"},body:JSON.stringify({messages,max_tokens:maxTokens})});
 const j=await r.json(); if(!j?.success){console.log("CF ERROR:",JSON.stringify(j?.errors||j));return null;}
 return j?.result?.response?.trim()||null;}catch(e){console.log("CF ERROR:",e.message);return null;}
}
async function aiChat(messages,model="qwen/qwen3.8-27b",maxTokens=500){
 if(GROQ_KEY&&Date.now()>=(disabledUntil[model]||0)){
  try{const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${GROQ_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model,messages,temperature:0.2,max_tokens:maxTokens,reasoning_effort:"low"})});
  const j=await r.json();
  if(j?.error){console.log("GROQ ERROR:",model,j.error.message);if(/rate limit/i.test(j.error.message))disabledUntil[model]=Date.now()+(j.error.message.includes("per day")?3600000:65000);}
  else{const out=j?.choices?.[0]?.message?.content?.trim();if(out)return out;}
  }catch(e){console.log("GROQ ERROR:",e.message);}
 }
 return await geminiChat(messages,maxTokens)||await cloudflareChat(messages,maxTokens);
}
const template=(runs,w)=>w?"Wicket! Big moment in the match.":runs===6?"Launched away, SIX!":runs===4?"Crashed away for four!":runs===0?"Dot ball, good pressure.":`Worked away for ${runs} run(s).`;
async function aiCommentary(ball){
 if(clients.size===0)return;
 const models=["openai/gpt-oss-20b","openai/gpt-oss-120b","qwen/qwen3.8-27b"];
 const line=await aiChat([
  {role:"system",content:"Cricket commentator. One short line only, max 15 words. Use ONLY given ball data. Never invent score, player or shot not given."},
  {role:"user",content:`Innings ${ball.innings}, over ${ball.over}.${ball.ballInOver}, ${ball.bowler} to ${ball.batsman}, ${ball.isWicket?"WICKET":ball.runs+" run(s)"}, ${ball.battingTeam} ${ball.totalRuns}/${ball.totalWickets}`}
 ],models[ball.seq%models.length],200);
 if(line){ball.commentary=line.replace(/^"|"$/g,"");save();broadcast({type:"commentary",seq:ball.seq,commentary:ball.commentary});}
}
let webpush=null;
if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY){
 import("web-push").then(m=>{webpush=m.default;webpush.setVapidDetails("mailto:admin@krikbuzz.live",process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);console.log("Web Push enabled");}).catch(e=>console.log("web-push error",e.message));
}
async function sendWicketPush(ball){
 if(!webpush)return;
 const payload=JSON.stringify({title:"🏏 WICKET!",body:`${ball.batsman} out • ${ball.battingTeam} ${ball.totalRuns}/${ball.totalWickets}`});
 for(const sub of [...db.pushSubs]){try{await webpush.sendNotification(sub,payload);}catch{db.pushSubs=db.pushSubs.filter(s=>s.endpoint!==sub.endpoint);save();}}
}
let inningsSummary=null;
async function makeSummary(inn){
 const bs=inningsBalls(inn);if(!bs.length)return;
 const s=inningsScore(inn),bat={};bs.forEach(b=>bat[b.batsman]=(bat[b.batsman]||0)+b.runs);
 const top=Object.entries(bat).sort((a,b)=>b[1]-a[1])[0];
 const fallback=`- ${bs[0].battingTeam} ${s.runs}/${s.wickets}\n- Top scorer ${top[0]} ${top[1]}\n- ${s.wickets} wickets fell`;
 const ai=await aiChat([
  {role:"system",content:"Write innings summary with exactly 3 highlights, bullet lines starting with -. Use ONLY given data, never invent numbers."},
  {role:"user",content:`Innings ${inn}, ${bs[0].battingTeam} ${s.runs}/${s.wickets}, top scorer ${top[0]} ${top[1]}, wickets ${s.wickets}`}
 ],"openai/gpt-oss-120b",500);
 inningsSummary={innings:inn,team:bs[0].battingTeam,score:`${s.runs}/${s.wickets}`,summary:ai||fallback};
 broadcast({type:"summary",summary:inningsSummary});
}
const makeToken=u=>jwt.sign({id:u.id,email:u.email,role:u.role},SECRET,{expiresIn:"7d"});
function authUser(req){
 const t=(req.headers.authorization||"").replace("Bearer ","");if(!t)return null;
 try{const d=jwt.verify(t,SECRET);return db.users.find(u=>u.id===d.id&&u.email===d.email)||null;}catch{return null;}
}
function requireAdmin(req,res){const u=authUser(req);if(!u||u.role!=="admin"){res.status(403).json({error:"admin only"});return null;}return u;}
app.post("/api/auth/signup",async(req,res)=>{
 const{name,password}=req.body||{};const email=(req.body?.email||"").trim().toLowerCase();
 if(!email||!password||!name)return res.status(400).json({error:"all fields required"});
 if(db.users.some(u=>u.email===email))return res.status(400).json({error:"user exists, login"});
 const user={id:Date.now(),name:String(name).slice(0,40),email,password:await bcrypt.hash(password,10),role:"fan"};
 db.users.push(user);save(true);res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});
});
app.post("/api/auth/login",async(req,res)=>{
 const email=(req.body?.email||"").trim().toLowerCase(),password=req.body?.password||"";
 const user=db.users.find(u=>u.email===email);
 if(!user||!(await bcrypt.compare(password,user.password).catch(()=>false)))return res.status(401).json({error:"invalid email/password"});
 res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});
});
app.get("/api/health",(req,res)=>res.json({status:"ok",ai:{groq:!!GROQ_KEY,gemini:!!GEMINI_KEY,cloudflare:!!(CF_TOKEN&&CF_ACCOUNT)},db:pool?"neon":"file",push:webpush?"enabled":"local-only",redis:process.env.REDIS_URL?"enabled":"single-instance",leader:isLeader,score:score()}));
app.get("/api/push/vapid-public-key",(req,res)=>res.json({key:process.env.VAPID_PUBLIC_KEY||null}));
app.post("/api/push/subscribe",(req,res)=>{const sub=req.body;if(!sub?.endpoint)return res.status(400).json({error:"subscription required"});if(!db.pushSubs.some(s=>s.endpoint===sub.endpoint)){db.pushSubs.push(sub);save(true);}res.json({ok:true});});
app.get("/api/matches",(req,res)=>res.json([{id:"demo",format:"T20",team1:"IND",team2:"AUS",teams:TEAMS,state:db.state,score:score()}]));
app.get("/api/matches/:id/summary",(req,res)=>res.json(inningsSummary||{summary:null}));
app.get("/api/matches/:id/balls",(req,res)=>{const since=parseInt(req.query.since||"0")||0;res.json({balls:db.balls.filter(b=>b.seq>since),state:db.state,teams:TEAMS,score:score()});});
app.get("/api/matches/:id",(req,res)=>res.json({id:req.params.id,format:"T20",team1:"IND",team2:"AUS",teams:TEAMS,state:db.state,score:score(),balls:curBalls()}));
app.post("/api/matches/:id/ask",async(req,res)=>{
 const question=(req.body?.question||"").trim();if(!question)return res.status(400).json({error:"question required"});
 const s=score(),bat={},bowl={};
 curBalls().forEach(b=>{bat[b.batsman]=bat[b.batsman]||{runs:0,balls:0};bat[b.batsman].runs+=b.runs;bat[b.batsman].balls++;bowl[b.bowler]=bowl[b.bowler]||{runs:0,wickets:0};bowl[b.bowler].runs+=b.runs;if(b.isWicket)bowl[b.bowler].wickets++;});
 const topBat=Object.entries(bat).sort((a,b)=>b[1].runs-a[1].runs).slice(0,5).map(([n,v])=>`${n} ${v.runs}(${v.balls})`).join(", ");
 const topBowl=Object.entries(bowl).sort((a,b)=>b[1].wickets-a[1].wickets||a[1].runs-b[1].runs).slice(0,5).map(([n,v])=>`${n} ${v.wickets} wkts ${v.runs} runs`).join(", ");
 const recent=curBalls().slice(-30).map(b=>`Inn${b.innings} ${b.battingTeam} ${b.over}.${b.ballInOver}: ${b.batsman} vs ${b.bowler} ${b.runs}${b.isWicket?" WICKET":""}`).join("\n");
 const answer=await aiChat([
  {role:"system",content:`Answer about THIS IND vs AUS T20 match ONLY from data below. Never invent numbers.\nCurrent: ${s.battingTeam} ${s.runs}/${s.wickets}, innings ${s.innings}, overs ${s.overs}, run rate ${s.runRate}, target ${s.target||"none"}, status ${s.status} ${s.result}\nTop scorers: ${topBat||"none yet"}\nTop bowlers: ${topBowl||"none yet"}\nRecent balls:\n${recent}\nIf greeting, reply friendly in one line with current score and suggest score, top scorer, or who is ahead. If data cannot answer, reply exactly: "I can only answer from this match data so far. Ask me the score, top scorer, or who is ahead." Under 60 words.`},
  {role:"user",content:question}
 ]);
 res.json({answer:answer||`${s.battingTeam} ${s.runs}/${s.wickets} in ${s.overs} overs. Top scorer: ${topBat.split(",")[0]||"none yet"}.`});
});
const BLOCK=["stupid","idiot","fuck","bitch","bastard","kill yourself"];
const chatHits=new Map();
app.get("/api/matches/:id/chat",(req,res)=>res.json(db.chats.slice(-50)));
app.post("/api/matches/:id/chat",async(req,res)=>{
 const message=(req.body?.text||req.body?.message||"").trim().slice(0,300);
 const logged=authUser(req);const user=(logged?.name||"Guest").slice(0,20);
 if(!message)return res.status(400).json({error:"message required"});
 const key=(req.ip||"")+":"+user,now=Date.now();
 const hits=(chatHits.get(key)||[]).filter(t=>now-t<10000);
 if(hits.length>=5)return res.status(429).json({error:"rate limit: 5 messages per 10 seconds"});
 hits.push(now);chatHits.set(key,hits);
 if(BLOCK.some(w=>message.toLowerCase().includes(w)))return res.status(422).json({error:"blocked"});
 const mod=await aiChat([{role:"system",content:"Moderator. Reply ONLY ALLOW or BLOCK. BLOCK if insult, abuse, hate, harassment, sexual, personal attack. Otherwise ALLOW."},{role:"user",content:message}],"openai/gpt-oss-safeguard-20b",200);
 if(mod&&/\bBLOCK\b/i.test(mod))return res.status(422).json({error:"blocked by AI moderator"});
 const msg={id:String(Date.now()+Math.random()),user,message,text:message,time:new Date().toISOString()};
 db.chats.push(msg);db.chats=db.chats.slice(-500);save(true);broadcast({type:"chat",chat:msg});res.json({ok:true,message:msg});
});
function expectedPrediction(){
 const st=db.state;
 if(st.status==="finished")return null;
 if(st.status==="innings_break")return{innings:2,over:0};
 const bs=inningsBalls(st.innings);
 return{innings:st.innings,over:bs.length?bs[bs.length-1].over+1:0};
}
app.get("/api/matches/:id/predictions",(req,res)=>{scorePredictions();res.json(db.predictions.filter(p=>p.matchNo===db.state.matchNo).slice(-100));});
app.get("/api/matches/:id/predict",(req,res)=>{scorePredictions();res.json(db.predictions.filter(p=>p.matchNo===db.state.matchNo).slice(-100));});
function addPrediction(req,res){
 const user=authUser(req);if(!user)return res.status(401).json({error:"login required"});
 const exp=expectedPrediction();if(!exp)return res.status(400).json({error:"Match finished, next match starting soon"});
 const bucket=req.body?.bucket||String(req.body?.prediction||""),over=Number(req.body?.over),innings=Number(req.body?.innings||exp.innings);
 if(!["0-5","6-10","11+"].includes(bucket))return res.status(400).json({error:"bucket must be 0-5, 6-10 or 11+"});
 if(innings!==exp.innings||over!==exp.over)return res.status(400).json({error:`Predict Innings ${exp.innings} Over ${exp.over} (${exp.over}.1-${exp.over}.6) only. Locked when over starts.`});
 if(db.predictions.some(p=>p.matchNo===db.state.matchNo&&p.userId===user.id&&p.innings===innings&&p.over===over))return res.status(400).json({error:`Already predicted Over ${over}`});
 const p={id:String(Date.now()+Math.random()),matchNo:db.state.matchNo,userId:user.id,user:user.name,innings,over,bucket,prediction:`Inn ${innings} Over ${over}: ${bucket}`,scored:false,points:0,time:new Date().toISOString()};
 db.predictions.push(p);save(true);res.json({ok:true,prediction:p});
}
app.post("/api/matches/:id/predictions",addPrediction);
app.post("/api/matches/:id/predict",addPrediction);
app.get("/api/matches/:id/leaderboard",(req,res)=>{
 scorePredictions();const map={};
 for(const p of db.predictions.filter(p=>p.matchNo===db.state.matchNo)){map[p.user]=map[p.user]||{user:p.user,points:0,predictions:0};map[p.user].predictions++;if(p.scored)map[p.user].points+=p.points;}
 res.json(Object.values(map).sort((a,b)=>b.points-a.points).slice(0,10));
});
app.get("/api/admin/stats",(req,res)=>{if(!requireAdmin(req,res))return;res.json({totalUsers:db.users.length,totalPredictions:db.predictions.length,totalChats:db.chats.length,totalBalls:db.balls.length,...score()});});
app.post("/api/admin/reset/demo",(req,res)=>{if(!requireAdmin(req,res))return;const seq=db.state.seqCounter;db.balls=[];db.chats=[];db.predictions=[];db.state=freshState(1,seq);inningsSummary=null;save(true);broadcast({type:"reset",matchNo:1});res.json({ok:true});});
app.post("/api/matches/:id/simulate",(req,res)=>{if(!requireAdmin(req,res))return;const ball=simulateBall();res.json({ok:true,ball,score:score()});});
const server=http.createServer(app);
const wss=new WebSocketServer({server,path:"/ws"});
let clients=new Set(),redisPub=null;
let isLeader=!process.env.REDIS_URL;
const instanceId=Math.random().toString(36).slice(2)+Date.now();
async function leaderTick(){
 if(!redisPub)return;
 try{
  if(isLeader){
   const owner=await redisPub.get("simulator:leader");
   if(owner===instanceId){await redisPub.expire("simulator:leader",10);return;}
   isLeader=false;
  }
  const res=await redisPub.set("simulator:leader",instanceId,{EX:10,NX:true});
  isLeader=res==="OK";
  if(isLeader)console.log("Simulator leader:",instanceId);
 }catch(e){console.log("Leader lock error",e.message);}
}
function broadcast(obj){
 const s=JSON.stringify(obj);
 if(redisPub){redisPub.publish("krikbuzz",s).catch(()=>{});return;}
 for(const ws of clients)try{if(ws.readyState===1)ws.send(s);}catch{}
}
if(process.env.REDIS_URL){
 import("redis").then(async({createClient})=>{
  const sub=createClient({url:process.env.REDIS_URL});redisPub=createClient({url:process.env.REDIS_URL});
  sub.on("error",e=>console.log("Redis sub error",e.message));redisPub.on("error",e=>console.log("Redis pub error",e.message));
  await sub.connect();await redisPub.connect();
  await sub.subscribe("krikbuzz",msg=>{
   try{
    const o=JSON.parse(msg);
    if(o.type==="ball"&&!db.balls.some(b=>b.seq===o.seq)){
     const{type,...ball}=o;db.balls.push(ball);db.balls=db.balls.slice(-2000);
     db.state.seqCounter=Math.max(db.state.seqCounter,o.seq);
     db.state.matchNo=o.matchNo;db.state.status=o.status;db.state.result=o.result;db.state.target=o.target;
     db.state.innings=o.innings;db.state.battingTeam=o.battingTeam;db.state.bowlingTeam=o.bowlingTeam;
     scorePredictions();
    }
    if(o.type==="commentary"){const b=db.balls.find(b=>b.seq===o.seq);if(b)b.commentary=o.commentary;}
    if(o.type==="chat"&&!db.chats.some(c=>c.id===o.chat.id))db.chats.push(o.chat);
    if(o.type==="summary")inningsSummary=o.summary;
    if(o.type==="state"){db.state=o.state;}
    if(o.type==="reset"&&o.matchNo!==db.state.matchNo){const seq=db.state.seqCounter;db.balls=db.balls.filter(b=>b.matchNo===o.matchNo);db.predictions=[];db.state=freshState(o.matchNo,seq);inningsSummary=null;}
   }catch{}
   for(const ws of clients)try{if(ws.readyState===1)ws.send(msg);}catch{}
  });
  console.log("Redis pub/sub enabled");
  await leaderTick();setInterval(leaderTick,4000);
 }).catch(e=>{isLeader=true;console.log("Redis not available, single-instance leader",e.message);});
}
wss.on("connection",(ws,req)=>{
 clients.add(ws);
 const url=new URL(req.url,"http://localhost");
 const since=parseInt(url.searchParams.get("since")||"0")||0;
 ws.send(JSON.stringify({type:"init",matchId:url.searchParams.get("matchId")||"demo",state:db.state,score:score()}));
 if(inningsSummary)ws.send(JSON.stringify({type:"summary",summary:inningsSummary}));
 for(const b of db.balls.filter(b=>b.seq>since))ws.send(JSON.stringify({type:"ball",...b}));
 ws.on("close",()=>clients.delete(ws));ws.on("error",()=>clients.delete(ws));
});
function simulateBall(){
 const st=db.state;
 if(st.status==="finished"){
  if(--st.breakTicks<=0){const seq=st.seqCounter;db.state=freshState(st.matchNo+1,seq);inningsSummary=null;broadcast({type:"reset",matchNo:db.state.matchNo});}
  save();return null;
 }
 if(st.status==="innings_break"){
  if(--st.breakTicks<=0){st.innings=2;st.battingTeam="AUS";st.bowlingTeam="IND";st.strikerIdx=0;st.nonStrikerIdx=1;st.nextBatsmanIdx=2;st.status="live";}
  save();broadcast({type:"state",state:st,score:score()});return null;
 }
 const bs=inningsBalls(st.innings),last=bs[bs.length-1];
 let over=last?last.over:0,ballInOver=last?last.ballInOver+1:1;
 if(ballInOver>6){over++;ballInOver=1;}
 if(over>19)return null;
 const batting=TEAMS[st.battingTeam],bowling=TEAMS[st.bowlingTeam];
 const striker=batting.players[st.strikerIdx],nonStriker=batting.players[st.nonStrikerIdx];
 const bowler=bowling.bowlers[over%bowling.bowlers.length];
 const isWicket=Math.random()<0.045;
 const runs=isWicket?0:[0,1,1,1,2,4,0,1,6,1][Math.floor(Math.random()*10)];
 const before=inningsScore(st.innings),totalRuns=before.runs+runs,totalWickets=before.wickets+(isWicket?1:0);
 if(isWicket){if(totalWickets<10&&st.nextBatsmanIdx<11){st.strikerIdx=st.nextBatsmanIdx++;}}
 else if(runs%2===1)[st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
 if(ballInOver===6&&totalWickets<10)[st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
 const ended=totalWickets>=10||(over===19&&ballInOver===6);
 let nextInnings=st.innings,nextOver=over+1,status="live",result="";
 if(st.innings===2&&st.target&&totalRuns>=st.target){status="finished";result=`Australia won by ${10-totalWickets} wickets`;st.breakTicks=5;nextOver=over;}
 else if(ended&&st.innings===1){st.firstInningsTotal=totalRuns;st.target=totalRuns+1;status="innings_break";st.breakTicks=3;nextInnings=2;nextOver=0;}
 else if(ended&&st.innings===2){status="finished";st.breakTicks=5;nextOver=over;result=totalRuns===st.firstInningsTotal?"Match tied":`India won by ${st.firstInningsTotal-totalRuns} runs`;}
 st.status=status;st.result=result;st.seqCounter++;
 const legal=over*6+ballInOver;
 const nb={seq:st.seqCounter,matchNo:st.matchNo,innings:st.innings,over,ballInOver,ball:ballInOver,runs,isWicket,wicket:isWicket,batsman:striker,batter:striker,nonStriker,displayStriker:batting.players[st.strikerIdx],displayNonStriker:batting.players[st.nonStrikerIdx],bowler,battingTeam:st.battingTeam,bowlingTeam:st.bowlingTeam,commentary:template(runs,isWicket),totalRuns,totalWickets,runRate:+(totalRuns/(legal/6)).toFixed(2),target:st.target,status,result,nextInnings,nextOver,format:"T20"};
 db.balls.push(nb);db.balls=db.balls.slice(-2000);save();scorePredictions();
 if(pool)pool.query("INSERT INTO balls(seq,match_no,data) VALUES($1,$2,$3) ON CONFLICT(seq) DO UPDATE SET data=$3",[nb.seq,nb.matchNo,JSON.stringify(nb)]).catch(e=>console.log("BALL SAVE ERROR:",e.message));
 broadcast({type:"ball",...nb});
 if(status==="innings_break")makeSummary(1);
 if(status==="finished")makeSummary(2);
 aiCommentary(nb);
 if(isWicket)sendWicketPush(nb);
 return nb;
}
await loadDb();
setInterval(()=>{if(isLeader)simulateBall();},2500);
server.listen(PORT,()=>console.log(`Server on ${PORT} | Groq: ${GROQ_KEY?"enabled":"MISSING"} | Gemini: ${GEMINI_KEY?"enabled":"MISSING"} | Cloudflare: ${CF_TOKEN&&CF_ACCOUNT?"enabled":"MISSING"}`));