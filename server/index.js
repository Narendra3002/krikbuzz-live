import dotenv from "dotenv"; dotenv.config();
import express from "express"; import cors from "cors"; import fs from "fs"; import path from "path"; import http from "http";
import { WebSocketServer } from "ws"; import { fileURLToPath } from "url";
const __filename=fileURLToPath(import.meta.url); const __dirname=path.dirname(__filename);
const app=express(); app.use(cors()); app.use(express.json());
const PORT=process.env.PORT||10000; const GROQ_KEY=process.env.GROQ_API_KEY; const GROQ_MODEL="openai/gpt-oss-20b";
const DB_FILE=path.join(__dirname,"data.json"); let groqDisabledUntil=0;

const TEAMS={
  IND:{name:"India",short:"IND",players:["Rohit Sharma","Shubman Gill","Virat Kohli","Suryakumar Yadav","Rishabh Pant","Hardik Pandya","Ravindra Jadeja","Axar Patel","Kuldeep Yadav","Jasprit Bumrah","Mohammed Siraj"],bowlers:["Jasprit Bumrah","Mohammed Siraj","Hardik Pandya","Ravindra Jadeja","Kuldeep Yadav","Axar Patel"]},
  AUS:{name:"Australia",short:"AUS",players:["Travis Head","Mitchell Marsh","Steve Smith","Marnus Labuschagne","Glenn Maxwell","Marcus Stoinis","Alex Carey","Pat Cummins","Mitchell Starc","Adam Zampa","Josh Hazlewood"],bowlers:["Mitchell Starc","Josh Hazlewood","Pat Cummins","Adam Zampa","Glenn Maxwell","Marcus Stoinis"]}
};
function freshState(){return{innings:1,battingTeam:"IND",bowlingTeam:"AUS",strikerIdx:0,nonStrikerIdx:1,nextBatsmanIdx:2,target:null,firstInningsTotal:null,status:"live",result:"",breakTicks:0};}

let db={users:[],chats:[],predictions:[],balls:[],state:freshState()};
if(fs.existsSync(DB_FILE)){try{db=JSON.parse(fs.readFileSync(DB_FILE,"utf8"))||{};}catch{}}
db.users=db.users||[];db.chats=db.chats||[];db.predictions=db.predictions||[];db.balls=db.balls||[];
// auto-clear old-format balls (no team fields) so no sync mistakes
if(db.balls.length && !db.balls[0].battingTeam){db.balls=[];db.predictions=[];db.chats=[];db.state=freshState();}
db.state=db.state||freshState();
if(!db.users.find(u=>u.email==="admin@test.com"))db.users.push({id:1,name:"Admin",email:"admin@test.com",password:"admin123",role:"admin"});
function save(){try{fs.writeFileSync(DB_FILE,JSON.stringify(db,null,2));}catch{}}
function inningsBalls(inn){return db.balls.filter(b=>b.innings===inn);}
function inningsScore(inn){const bs=inningsBalls(inn);return{runs:bs.reduce((s,b)=>s+b.runs,0),wickets:bs.filter(b=>b.isWicket).length,balls:bs.length};}
function score(){const l=db.balls[db.balls.length-1];const s=inningsScore(db.state.innings);return{runs:s.runs,wickets:s.wickets,totalRuns:s.runs,totalWickets:s.wickets,overs:l?`${l.over}.${l.ballInOver}`:"0.0",innings:db.state.innings,battingTeam:db.state.battingTeam,bowlingTeam:db.state.bowlingTeam,target:db.state.target,status:db.state.status,result:db.state.result};}
function bucketOf(r){return r<=5?"0-5":r<=10?"6-10":"11+";}
function scorePredictions(){let changed=false;for(const p of db.predictions){if(p.scored)continue;const ob=db.balls.filter(b=>b.innings===p.innings&&b.over===p.over);if(ob.length<6)continue;const overRuns=ob.reduce((s,b)=>s+b.runs,0);const actual=bucketOf(overRuns);const order=["0-5","6-10","11+"];const diff=Math.abs(order.indexOf(actual)-order.indexOf(p.bucket));p.points=diff===0?10:diff===1?3:0;p.actualRuns=overRuns;p.actualBucket=actual;p.scored=true;changed=true;}if(changed)save();}
scorePredictions(); save();

async function groqChat(messages){if(!GROQ_KEY||Date.now()<groqDisabledUntil)return null;try{const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${GROQ_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model:GROQ_MODEL,messages,temperature:0.3,max_tokens:300})});const j=await r.json();if(j?.error){console.log("GROQ ERROR:",j.error.message);if(String(j.error.message).toLowerCase().includes("rate limit"))groqDisabledUntil=Date.now()+15*60*1000;return null;}return j?.choices?.[0]?.message?.content?.trim()||null;}catch(e){console.log("GROQ FETCH ERROR:",e.message);return null;}}
function templateCommentary(runs,isWicket){if(isWicket)return["Bowled! Big moment!","Edged and taken! Huge wicket.","Clean bowled! Stumps shattered."][Math.floor(Math.random()*3)];if(runs===6)return["Launched over long-on, SIX!","Picked up over fine leg, SIX!","Massive hit, into the stands!"][Math.floor(Math.random()*3)];if(runs===4)return["Crashed away for four!","Beautiful cover drive, four!","Short and punished, four!"][Math.floor(Math.random()*3)];if(runs===0)return["Dot ball, good pressure.","Beaten outside off.","Good length, no run."][Math.floor(Math.random()*3)];return[`Worked away for ${runs} run(s).`,`Pushed to long-on, ${runs} run(s).`,`Tucked away, ${runs} run(s).`][Math.floor(Math.random()*3)];}

function makeToken(u){return Buffer.from(`${u.id}:${u.email}`).toString("base64");}
function getUserFromToken(req){const t=(req.headers.authorization||"").replace("Bearer ","");if(!t)return null;try{const[id,email]=Buffer.from(t,"base64").toString().split(":");return db.users.find(u=>String(u.id)===id&&u.email===email)||null;}catch{return null;}}
app.post("/api/auth/signup",(req,res)=>{const{email,password,name}=req.body||{};if(!email||!password||!name)return res.status(400).json({error:"all fields required"});if(db.users.find(u=>u.email===email))return res.status(400).json({error:"user exists, login"});const user={id:Date.now(),name,email,password,role:"user"};db.users.push(user);save();res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});});
app.post("/api/auth/login",(req,res)=>{const{email,password}=req.body||{};const user=db.users.find(u=>u.email===email&&u.password===password);if(!user)return res.status(401).json({error:"invalid email/password"});res.json({token:makeToken(user),user:{name:user.name,email:user.email,role:user.role}});});

app.get("/api/health",(req,res)=>res.json({status:"ok",ai:GROQ_KEY?"groq-enabled":"groq-missing",score:score(),state:db.state,teams:TEAMS}));
app.get("/api/matches/demo",(req,res)=>res.json({id:"demo",format:"T20",team1:"IND",team2:"AUS",teams:TEAMS,state:db.state,score:score(),balls:db.balls}));
app.get("/api/matches/demo/balls",(req,res)=>{const since=parseInt(req.query.since||"0");res.json({balls:db.balls.filter(b=>b.seq>since),state:db.state,teams:TEAMS,...score(),score:score()});});
app.post("/api/matches/demo/ask",async(req,res)=>{const question=(req.body?.question||"").trim();if(!question)return res.status(400).json({error:"question required"});const s=score();const ballsText=db.balls.slice(-40).map(b=>`Inn${b.innings} ${b.battingTeam} Over ${b.over}.${b.ballInOver}: ${b.batsman} vs ${b.bowler} - ${b.runs} run(s) ${b.isWicket?"WICKET":""} - ${b.commentary}`).join("\n");const a=await groqChat([{role:"system",content:`Cricket analyst. IND vs AUS T20. Current: ${s.battingTeam} ${s.runs}/${s.wickets} innings ${s.innings} target ${s.target||"none"} status ${s.status} ${s.result}\nBalls:\n${ballsText}\nAnswer ONLY from balls. Never invent. If future/tomorrow, say exactly: "I don't have that data — I only answer from live balls so far." Under 60 words.`},{role:"user",content:question}]);res.json({answer:a||`${s.battingTeam} are ${s.runs}/${s.wickets} in innings ${s.innings}.`});});

const BLOCK=["stupid","idiot","fuck","bitch","bastard","kill yourself"];
app.get("/api/matches/demo/chat",(req,res)=>res.json(db.chats.slice(-50)));
app.post("/api/matches/demo/chat",async(req,res)=>{const message=(req.body?.message||req.body?.text||"").trim();const user=(req.body?.user||"Fan").trim().slice(0,20);if(!message)return res.status(400).json({error:"message required"});if(BLOCK.some(w=>message.toLowerCase().includes(w)))return res.status(422).json({error:"blocked"});const mod=await groqChat([{role:"system",content:"Moderator. Reply ONLY ALLOW or BLOCK. BLOCK if insult, abuse, hate, harassment, sexual, personal attack. Otherwise ALLOW."},{role:"user",content:message}]);if(mod&&mod.toUpperCase().includes("BLOCK"))return res.status(422).json({error:"blocked by AI moderator"});const msg={id:Date.now(),user,message,text:message,time:new Date().toISOString()};db.chats.push(msg);save();broadcast({type:"chat",chat:msg});res.json({ok:true,message:msg});});

function expectedPrediction(){
  if(db.state.status==="finished")return null;
  if(db.state.status==="innings_break")return{innings:2,over:0};
  const bs=inningsBalls(db.state.innings);
  if(!bs.length)return{innings:db.state.innings,over:0};
  const last=bs[bs.length-1];
  return{innings:db.state.innings,over:last.over+1};
}
app.get("/api/matches/demo/predictions",(req,res)=>{scorePredictions();res.json(db.predictions.slice(-50));});
app.get("/api/matches/demo/predict",(req,res)=>{scorePredictions();res.json(db.predictions.slice(-50));});
function addPrediction(req,res){
  const userObj=getUserFromToken(req);const userName=userObj?userObj.name:(req.body?.user||"Guest");
  const{innings,over,bucket,prediction}=req.body||{};
  if(bucket===undefined&&prediction===undefined)return res.status(400).json({error:"bucket required"});
  const exp=expectedPrediction();
  if(!exp)return res.status(400).json({error:"Match finished"});
  const b=bucket||String(prediction);const o=Number(over);const inn=Number(innings||exp.innings);
  if(inn!==exp.innings||o!==exp.over)return res.status(400).json({error:`Predict Innings ${exp.innings} Over ${exp.over} (${exp.over}.1-${exp.over}.6) only`});
  if(db.predictions.some(p=>p.user===userName&&p.over===o&&p.innings===inn))return res.status(400).json({error:`Already predicted Over ${o}`});
  const p={id:Date.now(),user:userName,innings:inn,over:o,bucket:b,prediction:`Inn ${inn} Over ${o}: ${b}`,scored:false,points:0,time:new Date().toISOString()};
  db.predictions.push(p);save();scorePredictions();res.json({ok:true,prediction:p});
}
app.post("/api/matches/demo/predictions",addPrediction);
app.post("/api/matches/demo/predict",addPrediction);
app.get("/api/matches/demo/leaderboard",(req,res)=>{scorePredictions();const map={};for(const p of db.predictions){map[p.user]=map[p.user]||{user:p.user,points:0,predictions:0};map[p.user].predictions+=1;if(p.scored)map[p.user].points+=p.points;}res.json(Object.values(map).sort((a,b)=>b.points-a.points).slice(0,10));});
app.get("/api/admin/stats",(req,res)=>res.json({totalUsers:db.users.length,totalPredictions:db.predictions.length,totalChats:db.chats.length,totalBalls:db.balls.length,...score()}));
app.post("/api/admin/reset/demo",(req,res)=>{const u=getUserFromToken(req);if(!u||u.role!=="admin")return res.status(403).json({error:"admin only"});db.balls=[];db.chats=[];db.predictions=[];db.state=freshState();save();broadcast({type:"reset"});res.json({ok:true});});

const server=http.createServer(app);const wss=new WebSocketServer({server});let clients=new Set();
function broadcast(obj){const s=JSON.stringify(obj);for(const ws of clients){try{if(ws.readyState===1)ws.send(s);}catch{}}}
wss.on("connection",(ws)=>{clients.add(ws);ws.send(JSON.stringify({type:"init",balls:db.balls,state:db.state,score:score()}));const last=db.balls[db.balls.length-1];if(last)ws.send(JSON.stringify({type:"ball",...last}));ws.on("close",()=>clients.delete(ws));});

setInterval(()=>{
  const st=db.state;
  if(st.status==="finished")return;
  if(st.status==="innings_break"){
    st.breakTicks--;
    if(st.breakTicks<=0){st.innings=2;st.battingTeam="AUS";st.bowlingTeam="IND";st.strikerIdx=0;st.nonStrikerIdx=1;st.nextBatsmanIdx=2;st.status="live";}
    save();broadcast({type:"state",state:st});return;
  }
  const bs=inningsBalls(st.innings);const last=bs[bs.length-1];
  let over=last?last.over:0;let ballInOver=last?last.ballInOver+1:1;
  if(ballInOver>6){over++;ballInOver=1;}
  if(over>19)return;
  const batting=TEAMS[st.battingTeam];const bowling=TEAMS[st.bowlingTeam];
  const striker=batting.players[st.strikerIdx];const nonStriker=batting.players[st.nonStrikerIdx];
  const bowler=bowling.bowlers[over%bowling.bowlers.length];
  const isWicket=Math.random()<0.045;
  const runs=isWicket?0:[0,1,1,1,2,4,0,1,6,1][Math.floor(Math.random()*10)];
  const commentary=templateCommentary(runs,isWicket);
  const before=inningsScore(st.innings);
  const totalRuns=before.runs+runs;const totalWickets=before.wickets+(isWicket?1:0);
  // update striker / next batsman
  let displayStriker=striker,displayNonStriker=nonStriker;
  if(isWicket){
    if(totalWickets<10 && st.nextBatsmanIdx<11){st.strikerIdx=st.nextBatsmanIdx;st.nextBatsmanIdx++;displayStriker=batting.players[st.strikerIdx];}
  }else if(runs%2===1){
    [st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
    displayStriker=batting.players[st.strikerIdx];displayNonStriker=batting.players[st.nonStrikerIdx];
  }
  if(ballInOver===6 && totalWickets<10){
    [st.strikerIdx,st.nonStrikerIdx]=[st.nonStrikerIdx,st.strikerIdx];
    displayStriker=batting.players[st.strikerIdx];displayNonStriker=batting.players[st.nonStrikerIdx];
  }
  const inningsEnded=totalWickets>=10||(over===19&&ballInOver===6);
  let nextInnings=st.innings,nextOver=over+1,status="live",result="";
  if(st.innings===2 && st.target && totalRuns>=st.target){
    status="finished";result=`Australia won by ${10-totalWickets} wickets`;
  }else if(inningsEnded && st.innings===1){
    st.firstInningsTotal=totalRuns;st.target=totalRuns+1;status="innings_break";st.breakTicks=2;nextInnings=2;nextOver=0;
  }else if(inningsEnded && st.innings===2){
    status="finished";
    result=totalRuns===st.firstInningsTotal?"Match tied":`India won by ${st.firstInningsTotal-totalRuns} runs`;
  }
  st.status=status;st.result=result;
  const nb={seq:db.balls.length?Math.max(...db.balls.map(b=>b.seq||0))+1:1,innings:st.innings,over,ballInOver,ball:ballInOver,runs,isWicket,wicket:isWicket,batsman:striker,batter:striker,nonStriker,displayStriker,displayNonStriker,bowler,battingTeam:st.battingTeam,bowlingTeam:st.bowlingTeam,commentary,totalRuns,totalWickets,target:st.target,status,result,nextInnings,nextOver,format:"T20"};
  db.balls.push(nb);save();scorePredictions();broadcast({type:"ball",...nb});
},8000);
server.listen(PORT,()=>console.log(`Server on ${PORT} | Groq: ${GROQ_KEY?"enabled":"MISSING"}`));