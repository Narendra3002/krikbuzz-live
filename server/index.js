import dotenv from "dotenv"; dotenv.config();
import express from "express"; import cors from "cors"; import fs from "fs"; import path from "path"; import http from "http"; import crypto from "crypto";
import { WebSocketServer } from "ws"; import { fileURLToPath } from "url";
const __filename=fileURLToPath(import.meta.url); const __dirname=path.dirname(__filename);
const app=express(); app.use(cors()); app.use(express.json());
const PORT=process.env.PORT||10000; const GROQ_KEY=process.env.GROQ_API_KEY;
const GEMINI_KEY=process.env.GEMINI_API_KEY;
const CF_TOKEN=process.env.CLOUDFLARE_API_TOKEN;
const CF_ACCOUNT=process.env.CLOUDFLARE_ACCOUNT_ID;
const SECRET=process.env.AUTH_SECRET||"krikbuzz-secret-change-me";
const DB_FILE=path.join(__dirname,"data.json");
const TEAMS={
  IND:{name:"India",short:"IND",players:["Rohit Sharma","Shubman Gill","Virat Kohli","Suryakumar Yadav","Rishabh Pant","Hardik Pandya","Ravindra Jadeja","Axar Patel","Kuldeep Yadav","Jasprit Bumrah","Mohammed Siraj"],bowlers:["Jasprit Bumrah","Mohammed Siraj","Hardik Pandya","Ravindra Jadeja","Kuldeep Yadav","Axar Patel"]},
  AUS:{name:"Australia",short:"AUS",players:["Travis Head","Mitchell Marsh","Steve Smith","Marnus Labuschagne","Glenn Maxwell","Marcus Stoinis","Alex Carey","Pat Cummins","Mitchell Starc","Adam Zampa","Josh Hazlewood"],bowlers:["Mitchell Starc","Josh Hazlewood","Pat Cummins","Adam Zampa","Glenn Maxwell","Marcus Stoinis"]}
};
function freshState(matchNo=1,seqCounter=0){return{matchNo,seqCounter,innings:1,battingTeam:"IND",bowlingTeam:"AUS",strikerIdx:0,nonStrikerIdx:1,nextBatsmanIdx:2,target:null,firstInningsTotal:null,status:"live",result:"",breakTicks:0};}
function hashPw(pw){const salt=crypto.randomBytes(8).toString("hex");return salt+":"+crypto.createHash("sha256").update(salt+pw).digest("hex");}
function checkPw(pw,stored){if(!stored.includes(":"))return pw===stored;const[salt,h]=stored.split(":");return crypto.createHash("sha256").update(salt+pw).digest("hex")===h;}
let db={users:[],chats:[],predictions:[],balls:[],pushSubs:[],state:freshState()};
if(fs.existsSync(DB_FILE)){try{db=JSON.parse(fs.readFileSync(DB_FILE,"utf8"))||{};}catch{}}
db.users=db.users||[];db.chats=db.chats||[];db.predictions=db.predictions||[];db.balls=db.balls||[];db.pushSubs=db.pushSubs||[];
if(db.balls.length&&!db.balls[0].battingTeam){db.balls=[];db.predictions=[];db.chats=[];db.state=freshState();}
db.state=db.state||freshState();db.state.matchNo=db.state.matchNo||1;
db.state.seqCounter=db.state.seqCounter||(db.balls.length?Math.max(...db.balls.map(b=>b.seq||0)):0);
db.balls.forEach(b=>{b.matchNo=b.matchNo||db.state.matchNo;});
db.predictions.forEach(p=>{p.matchNo=p.matchNo||db.state.matchNo;});
db.users.forEach(u=>{if(u.role==="user")u.role="fan";if(u.password&&!u.password.includes(":"))u.password=hashPw(u.password);});
if(!db.users.find(u=>u.email==="admin@test.com"))db.users.push({id:1,name:"Admin",email:"admin@test.com",password:hashPw("admin123"),role:"admin"});
function save(){try{fs.writeFileSync(DB_FILE,JSON.stringify(db,null,2));}catch{}}
function curBalls(){return db.balls.filter(b=>b.matchNo===db.state.matchNo);}
function inningsBalls(inn){return curBalls().filter(b=>b.innings===inn);}
function inningsScore(inn){const bs=inningsBalls(inn);return{runs:bs.reduce((s,b)=>s+b.runs,0),wickets:bs.filter(b=>b.isWicket).length};}
function score(){const bs=curBalls();const l=bs[bs.length-1];const s=inningsScore(db.state.innings);return{runs:s.runs,wickets:s.wickets,totalRuns:s.runs,totalWickets:s.wickets,overs:l&&l.innings===db.state.innings?`${l.over}.${l.ballInOver}`:"0.0",innings:db.state.innings,battingTeam:db.state.battingTeam,bowlingTeam:db.state.bowlingTeam,target:db.state.target,status:db.state.status,result:db.state.result,matchNo:db.state.matchNo};}
function bucketOf(r){return r<=5?"0-5":r<=10?"6-10":"11+";}
function scorePredictions(){let changed=false;for(const p of db.predictions){if(p.scored||p.matchNo!==db.state.matchNo)continue;const ob=inningsBalls(p.innings).filter(b=>b.over===p.over);if(ob.length<6)continue;const overRuns=ob.reduce((s,b)=>s+b.runs,0);const actual=bucketOf(overRuns);const order=["0-5","6-10","11+"];const diff=Math.abs(order.indexOf(actual)-order.indexOf(p.bucket));p.points=diff===0?10:diff===1?3:0;p.actualRuns=overRuns;p.actualBucket=actual;p.scored=true;changed=true;}if(changed)save();}
scorePredictions();save();
const modelDisabledUntil={};
async function geminiChat(messages,maxTokens=500){
  if(!GEMINI_KEY)return null;
  try{
    const r=await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${GEMINI_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gemini-2.5-flash",messages,temperature:0.2,max_tokens:maxTokens})});
    const j=await r.json();
    if(j?.error){console.log("GEMINI ERROR:",j.error.message);return null;}
    return j?.choices?.[0]?.message?.content?.trim()||null;
  }catch(e){console.log("GEMINI FETCH ERROR:",e.message);return null;}
}
async function cloudflareChat(messages,maxTokens=500){
  if(!CF_TOKEN||!CF_ACCOUNT)return null;
  try{
    const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/run/@cf/meta/llama-3.1-8b-instruct-fast`,{method:"POST",headers:{"Authorization":`Bearer ${CF_TOKEN}`,"Content-Type":"application/json"},body:JSON.stringify({messages,max_tokens:maxTokens})});
    const j=await r.json();
    if(!j?.success){console.log("CF ERROR:",JSON.stringify(j?.errors||j));return null;}
    return j?.result?.response?.trim()||null;
  }catch(e){console.log("CF FETCH ERROR:",e.message);return null;}
}
async function groqChat(messages,model="qwen/qwen3.8-27b",maxTokens=500){
  if(GROQ_KEY&&Date.now()>=(modelDisabledUntil[model]||0)){
    try{
      const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${GROQ_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model,messages,temperature:0.2,max_tokens:maxTokens,reasoning_effort:"low"})});
      const j=await r.json();
      if(j?.error){console.log("GROQ ERROR:",model,j.error.message);if(String(j.error.message).toLowerCase().includes("rate limit"))modelDisabledUntil[model]=Date.now()+(String(j.error.message).includes("per day")?60*60*1000:65*1000);}
      else{const out=j?.choices?.[0]?.message?.content?.trim();if(out)return out;}
    }catch(e){console.log("GROQ FETCH ERROR:",e.message);}
  }
  return (await geminiChat(messages,maxTokens))||(await cloudflareChat(messages,maxTokens));
}
function templateCommentary(runs,isWicket){if(isWicket)return["Bowled! Big moment!","Edged and taken! Huge wicket.","Clean bowled! Stumps shattered."][Math.floor(Math.random()*3)];if(runs===6)return["Launched over long-on, SIX!","Picked up over fine leg, SIX!","Massive hit, into the stands!"][Math.floor(Math.random()*3)];if(runs===4)return["Crashed away for four!","Beautiful cover drive, four!","Short and punished, four!"][Math.floor(Math.random()*3)];if(runs===0)return["Dot ball, good pressure.","Beaten outside off.","Good length, no run."][Math.floor(Math.random()*3)];return[`Worked away for ${runs} run(s).`,`Pushed to long-on, ${runs} run(s).`,`Tucked away, ${runs} run(s).`][Math.floor(Math.random()*3)];}
async function aiCommentary(ball){
  if(clients.size===0)return;
  const models=["openai/gpt-oss-20b","openai/gpt-oss-120b","qwen/qwen3.8-27b"];
  const start=ball.seq%models.length;
  for(let i=0;i<models.length;i++){
    const model=models[(start+i)%models.length];
    const line=await groqChat([
      {role:"system",content:"Cricket commentator. One short line only, max 15 words. Use ONLY given ball data. Never invent score, player or shot not given."},
      {role:"user",content:`Innings ${ball.innings}, over ${ball.over}.${ball.ballInOver}, ${ball.bowler} to ${ball.batsman}, ${ball.isWicket?"WICKET":ball.runs+" run(s)"}, ${ball.battingTeam} ${ball.totalRuns}/${ball.totalWickets}`}
    ],model,200);
    if(line){ball.commentary=line.replace(/^"|"$/g,"");save();broadcast({type:"commentary",seq:ball.seq,commentary:ball.commentary});return;}
  }
}
let webpush=null;
if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY){
  import("web-push").then(m=>{webpush=m.default;webpush.setVapidDetails("mailto:admin@krikbuzz.live",process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);console.log("Web Push enabled");}).catch(e=>console.log("web-push not installed",e.message));
}
async function sendWicketPush(ball){
  if(!webpush||!db.pushSubs.length)return;
  const payload=JSON.stringify({title:"🏏 WICKET!",body:`${ball.batsman} out • ${ball.battingTeam} ${ball.totalRuns}/${ball.totalWickets}`});
  for(const sub of [...db.pushSubs]){
    try{await webpush.sendNotification(sub,payload);}
    catch{db.pushSubs=db.pushSubs.filter(s=>s.endpoint!==sub.endpoint);save();}
  }
}
let inningsSummary=null;
async function makeSummary(inn){
  const bs=inningsBalls(inn);if(!bs.length)return;
  const s=inningsScore(inn);const bat={};bs.forEach(b=>{bat[b.batsman]=(bat[b.batsman]||0)+b.runs;});
  const topScorer=Object.entries(bat).sort((a,b)=>b[1]-a[1])[0];
  const wkts=bs.filter(b=>b.isWicket).length;
  const fallback=`- ${bs[0].battingTeam} ${s.runs}/${s.wickets}\n- Top scorer ${topScorer[0]} ${topScorer[1]}\n- ${wkts} wickets fell`;
  const ai=await groqChat([
    {role:"system",content:"Write innings summary with exactly 3 highlights, bullet lines starting with -. Use ONLY given data, never invent numbers."},
    {role:"user",content:`Innings ${inn}, ${bs[0].battingTeam} ${s.runs}/${s.wickets}, top scorer ${topScorer[0]} ${topScorer[1]}, wickets ${wkts}`}
  ],"openai/gpt-oss-120b",500);
  inningsSummary={innings:inn,team:bs[0].battingTeam,score:`${s.runs}/${s.wickets}`,summary:ai||fallback};
  broadcast({type:"summary",summary:inningsSummary});
}
function makeToken(u){const payload=Buffer.from(JSON.stringify({id:u.id,email:u.email,role:u.role,exp:Date.now()+7*24*60*60*1000})).toString("base64url");const sig=crypto.createHmac("sha256",SECRET).update(payload).digest("base64url");return payload+"."+sig;}
function getUserFromToken(req){const t=(req.headers.authorization||"").replace("Bearer ","");if(!t||!t.includes("."))return null;const[payload,sig]=t.split(".");const expected=crypto.createHmac("sha256",SECRET).update(payload).digest("base64url");if(sig!==expected)return null;try{const data=JSON.parse(Buffer.from(payload,"base64url").toString());if(data.exp&&Date.now()>data.exp)return null;return db.users.find(u=>u.id===data.id&&u.email===data.email)||null;}catch{return null;}}
function requireAdmin(req,res){const u=getUserFromToken(req);if(!u||u.role!=="admin"){res.status(403).json({error:"admin only"});return null;}return u;}
app.post("/api/auth/signup",(req,res)=>{const{email,password,name}=req.body||{};if(!email||!password||!name)return res.status(400).json({error:"all fields required"});if(db.users.find(u=>u.email===email))return res.status(400).json({error:"user exists, login"});const user={id:Date.now(),name,email,password:hashPw(password),role:"fan"};db.users.push(user);save();res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});});
app.post("/api/auth/login",(req,res)=>{const{email,password}=req.body||{};const user=db.users.find(u=>u.email===email);if(!user||!checkPw(password||"",user.password))return res.status(401).json({error:"invalid email/password"});res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});});
app.get("/api/health",(req,res)=>res.json({status:"ok",ai:{groq:!!GROQ_KEY,gemini:!!GEMINI_KEY,cloudflare:!!(CF_TOKEN&&CF_ACCOUNT)},push:webpush?"enabled":"local-only",redis:process.env.REDIS_URL?"enabled":"single-instance",score:score()}));
app.get("/api/push/vapid-public-key",(req,res)=>res.json({key:process.env.VAPID_PUBLIC_KEY||null}));
app.post("/api/push/subscribe",(req,res)=>{const sub=req.body;if(!sub?.endpoint)return res.status(400).json({error:"subscription required"});if(!db.pushSubs.some(s=>s.endpoint===sub.endpoint)){db.pushSubs.push(sub);save();}res.json({ok:true});});
app.get("/api/matches",(req,res)=>res.json([{id:"demo",format:"T20",team1:"IND",team2:"AUS",teams:TEAMS,state:db.state,score:score()}]));
app.get("/api/matches/:id/summary",(req,res)=>res.json(inningsSummary||{summary:null}));
app.get("/api/matches/:id/balls",(req,res)=>{const since=parseInt(req.query.since||"0");res.json({balls:db.balls.filter(b=>b.seq>since),state:db.state,teams:TEAMS,...score(),score:score()});});
app.get("/api/matches/:id",(req,res)=>res.json({id:req.params.id,format:"T20",team1:"IND",team2:"AUS",teams:TEAMS,state:db.state,score:score(),balls:curBalls()}));
app.post("/api/matches/:id/ask",async(req,res)=>{
  const question=(req.body?.question||"").trim();if(!question)return res.status(400).json({error:"question required"});
  const s=score();const bat={},bowl={};
  curBalls().forEach(b=>{
    bat[b.batsman]=bat[b.batsman]||{runs:0,balls:0};bat[b.batsman].runs+=b.runs;bat[b.batsman].balls++;
    bowl[b.bowler]=bowl[b.bowler]||{runs:0,wickets:0};bowl[b.bowler].runs+=b.runs;if(b.isWicket)bowl[b.bowler].wickets++;
  });
  const topBat=Object.entries(bat).sort((a,b)=>b[1].runs-a[1].runs).slice(0,5).map(([n,v])=>`${n} ${v.runs}(${v.balls})`).join(", ");
  const topBowl=Object.entries(bowl).sort((a,b)=>b[1].wickets-a[1].wickets).slice(0,5).map(([n,v])=>`${n} ${v.wickets} wkts`).join(", ");
  const ballsText=curBalls().slice(-30).map(b=>`Inn${b.innings} ${b.battingTeam} Over ${b.over}.${b.ballInOver}: ${b.batsman} vs ${b.bowler} - ${b.runs} run(s) ${b.isWicket?"WICKET":""}`).join("\n");
  const a=await groqChat([
    {role:"system",content:`Answer about THIS IND vs AUS T20 match from data below. Valid questions include score, top scorer, best bowler, who is ahead/winning, target, last ball.\nCurrent: ${s.battingTeam} ${s.runs}/${s.wickets} innings ${s.innings} overs ${s.overs} target ${s.target||"none"} status ${s.status} ${s.result}\nTop scorers: ${topBat||"none yet"}\nTop bowlers: ${topBowl||"none yet"}\nRecent balls:\n${ballsText}\nNever invent numbers. If user only greets (hello, hi, how are you), reply friendly in one line and suggest asking score, top scorer, or who is ahead, and mention current score. ONLY for general knowledge, future/other matches reply exactly: "I can only answer from this match data so far. Ask me the score, top scorer, or who is ahead." Under 60 words.`},
    {role:"user",content:question}
  ]);
  res.json({answer:a||`Top scorer: ${topBat.split(",")[0]||"none yet"}. ${s.battingTeam} ${s.runs}/${s.wickets}.`});
});
const BLOCK=["stupid","idiot","fuck","bitch","bastard","kill yourself"];
const chatHits=new Map();
app.get("/api/matches/:id/chat",(req,res)=>res.json(db.chats.slice(-50)));
app.post("/api/matches/:id/chat",async(req,res)=>{
  const message=(req.body?.text||req.body?.message||"").trim();const user=(req.body?.user||"Fan").trim().slice(0,20);
  if(!message)return res.status(400).json({error:"message required"});
  const key=user+":"+(req.ip||"");const now=Date.now();
  const hits=(chatHits.get(key)||[]).filter(t=>now-t<10000);
  if(hits.length>=5)return res.status(429).json({error:"rate limit: 5 messages per 10 seconds"});
  hits.push(now);chatHits.set(key,hits);
  if(BLOCK.some(w=>message.toLowerCase().includes(w)))return res.status(422).json({error:"blocked"});
  const mod=await groqChat([{role:"system",content:"Moderator. Reply ONLY ALLOW or BLOCK. BLOCK if insult, abuse, hate, harassment, sexual, personal attack. Otherwise ALLOW."},{role:"user",content:message}],"openai/gpt-oss-safeguard-20b",200);
  if(mod&&mod.toUpperCase().includes("BLOCK"))return res.status(422).json({error:"blocked by AI moderator"});
  const msg={id:Date.now()+Math.random(),user,message,text:message,time:new Date().toISOString()};
  db.chats.push(msg);save();broadcast({type:"chat",chat:msg});res.json({ok:true,message:msg});
});
function expectedPrediction(){
  if(db.state.status==="finished")return null;
  if(db.state.status==="innings_break")return{innings:2,over:0};
  const bs=inningsBalls(db.state.innings);
  if(!bs.length)return{innings:db.state.innings,over:0};
  return{innings:db.state.innings,over:bs[bs.length-1].over+1};
}
app.get("/api/matches/:id/predictions",(req,res)=>{scorePredictions();res.json(db.predictions.filter(p=>p.matchNo===db.state.matchNo).slice(-50));});
app.get("/api/matches/:id/predict",(req,res)=>{scorePredictions();res.json(db.predictions.filter(p=>p.matchNo===db.state.matchNo).slice(-50));});
function addPrediction(req,res){
  const userObj=getUserFromToken(req);if(!userObj)return res.status(401).json({error:"login required"});
  const{innings,over,bucket,prediction}=req.body||{};
  if(bucket===undefined&&prediction===undefined)return res.status(400).json({error:"bucket required"});
  const exp=expectedPrediction();if(!exp)return res.status(400).json({error:"Match finished, next match starting soon"});
  const b=bucket||String(prediction);const o=Number(over);const inn=Number(innings||exp.innings);
  if(!["0-5","6-10","11+"].includes(b))return res.status(400).json({error:"bucket must be 0-5, 6-10 or 11+"});
  if(inn!==exp.innings||o!==exp.over)return res.status(400).json({error:`Predict Innings ${exp.innings} Over ${exp.over} (${exp.over}.1-${exp.over}.6) only`});
  if(db.predictions.some(p=>p.matchNo===db.state.matchNo&&p.user===userObj.name&&p.over===o&&p.innings===inn))return res.status(400).json({error:`Already predicted Over ${o}`});
  const p={id:Date.now()+Math.random(),matchNo:db.state.matchNo,user:userObj.name,innings:inn,over:o,bucket:b,prediction:`Inn ${inn} Over ${o}: ${b}`,scored:false,points:0,time:new Date().toISOString()};
  db.predictions.push(p);save();res.json({ok:true,prediction:p});
}
app.post("/api/matches/:id/predictions",addPrediction);
app.post("/api/matches/:id/predict",addPrediction);
app.get("/api/matches/:id/leaderboard",(req,res)=>{scorePredictions();const map={};for(const p of db.predictions.filter(p=>p.matchNo===db.state.matchNo)){map[p.user]=map[p.user]||{user:p.user,points:0,predictions:0};map[p.user].predictions+=1;if(p.scored)map[p.user].points+=p.points;}res.json(Object.values(map).sort((a,b)=>b.points-a.points).slice(0,10));});
app.get("/api/admin/stats",(req,res)=>res.json({totalUsers:db.users.length,totalPredictions:db.predictions.length,totalChats:db.chats.length,totalBalls:db.balls.length,...score()}));
app.post("/api/admin/reset/demo",(req,res)=>{if(!requireAdmin(req,res))return;const seq=db.state.seqCounter;db.balls=[];db.chats=[];db.predictions=[];db.state=freshState(1,seq);inningsSummary=null;save();broadcast({type:"reset"});res.json({ok:true});});
app.post("/api/matches/:id/simulate",(req,res)=>{if(!requireAdmin(req,res))return;const ball=simulateBall();res.json({ok:true,ball,score:score()});});
const server=http.createServer(app);const wss=new WebSocketServer({server});let clients=new Set();let redisPub=null;
function broadcast(obj){const s=JSON.stringify(obj);if(redisPub){redisPub.publish("krikbuzz",s);return;}for(const ws of clients){try{if(ws.readyState===1)ws.send(s);}catch{}}}
if(process.env.REDIS_URL){
  import("redis").then(async({createClient})=>{
    const sub=createClient({url:process.env.REDIS_URL});redisPub=createClient({url:process.env.REDIS_URL});
    await sub.connect();await redisPub.connect();
    await sub.subscribe("krikbuzz",msg=>{for(const ws of clients){try{if(ws.readyState===1)ws.send(msg);}catch{}}});
    console.log("Redis pub/sub enabled");
  }).catch(e=>console.log("Redis not available",e.message));
}
wss.on("connection",(ws,req)=>{
  clients.add(ws);
  const url=new URL(req.url,"http://localhost");
  const since=parseInt(url.searchParams.get("since")||"0");
  ws.send(JSON.stringify({type:"init",state:db.state,score:score()}));
  if(inningsSummary)ws.send(JSON.stringify({type:"summary",summary:inningsSummary}));
  for(const b of db.balls.filter(b=>b.seq>since))ws.send(JSON.stringify({type:"ball",...b}));
  ws.on("close",()=>clients.delete(ws));
});
function simulateBall(){
  const st=db.state;
  if(st.status==="finished"){
    st.breakTicks--;
    if(st.breakTicks<=0){const seq=st.seqCounter;db.state=freshState(st.matchNo+1,seq);inningsSummary=null;save();broadcast({type:"reset",matchNo:db.state.matchNo});}
    else{save();broadcast({type:"state",state:st});}
    return null;
  }
  if(st.status==="innings_break"){
    st.breakTicks--;
    if(st.breakTicks<=0){st.innings=2;st.battingTeam="AUS";st.bowlingTeam="IND";st.strikerIdx=0;st.nonStrikerIdx=1;st.nextBatsmanIdx=2;st.status="live";}
    save();broadcast({type:"state",state:st});return null;
  }
  const bs=inningsBalls(st.innings);const last=bs[bs.length-1];
  let over=last?last.over:0;let ballInOver=last?last.ballInOver+1:1;
  if(ballInOver>6){over++;ballInOver=1;}
  if(over>19)return null;
  const batting=TEAMS[st.battingTeam];const bowling=TEAMS[st.bowlingTeam];
  const striker=batting.players[st.strikerIdx];const nonStriker=batting.players[st.nonStrikerIdx];
  const bowler=bowling.bowlers[over%bowling.bowlers.length];
  const isWicket=Math.random()<0.045;
  const runs=isWicket?0:[0,1,1,1,2,4,0,1,6,1][Math.floor(Math.random()*10)];
  const before=inningsScore(st.innings);
  const totalRuns=before.runs+runs;const totalWickets=before.wickets+(isWicket?1:0);
  let displayStriker=striker,displayNonStriker=nonStriker;
  if(isWicket){
    if(totalWickets<10&&st.nextBatsmanIdx<11){st.strikerIdx=st.nextBatsmanIdx;st.nextBatsmanIdx++;displayStriker=batting.players[st.strikerIdx];}
  }else if(runs%2===1){
    [st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
    displayStriker=batting.players[st.strikerIdx];displayNonStriker=batting.players[st.nonStrikerIdx];
  }
  if(ballInOver===6&&totalWickets<10){
    [st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
    displayStriker=batting.players[st.strikerIdx];displayNonStriker=batting.players[st.nonStrikerIdx];
  }
  const inningsEnded=totalWickets>=10||(over===19&&ballInOver===6);
  let nextInnings=st.innings,nextOver=over+1,status="live",result="";
  if(st.innings===2&&st.target&&totalRuns>=st.target){
    status="finished";result=`Australia won by ${10-totalWickets} wickets`;st.breakTicks=5;
  }else if(inningsEnded&&st.innings===1){
    st.firstInningsTotal=totalRuns;st.target=totalRuns+1;status="innings_break";st.breakTicks=3;nextInnings=2;nextOver=0;
  }else if(inningsEnded&&st.innings===2){
    status="finished";st.breakTicks=5;
    result=totalRuns===st.firstInningsTotal?"Match tied":`India won by ${st.firstInningsTotal-totalRuns} runs`;
  }
  st.status=status;st.result=result;st.seqCounter++;
  const nb={seq:st.seqCounter,matchNo:st.matchNo,innings:st.innings,over,ballInOver,ball:ballInOver,runs,isWicket,wicket:isWicket,batsman:striker,batter:striker,nonStriker,displayStriker,displayNonStriker,bowler,battingTeam:st.battingTeam,bowlingTeam:st.bowlingTeam,commentary:templateCommentary(runs,isWicket),totalRuns,totalWickets,target:st.target,status,result,nextInnings,nextOver,format:"T20"};
  db.balls.push(nb);save();scorePredictions();
  broadcast({type:"ball",...nb});
  if(status==="innings_break")makeSummary(1);
  if(status==="finished")makeSummary(2);
  aiCommentary(nb);
  if(isWicket)sendWicketPush(nb);
  return nb;
}
setInterval(simulateBall,3000);
server.listen(PORT,()=>console.log(`Server on ${PORT} | Groq: ${GROQ_KEY?"enabled":"MISSING"} | Gemini: ${GEMINI_KEY?"enabled":"MISSING"} | Cloudflare: ${CF_TOKEN&&CF_ACCOUNT?"enabled":"MISSING"}`));