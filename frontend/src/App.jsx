import { useEffect, useState, useRef } from "react";
const API = "https://krikbuzz-live-synb.onrender.com";
const WS_URL = "wss://krikbuzz-live-synb.onrender.com";

export default function App() {
  const [balls, setBalls] = useState([]); const lastSeqRef = useRef(0);
  const [predictions, setPredictions] = useState([]); const [bucket, setBucket] = useState("6-10"); const [predMsg, setPredMsg] = useState("");
  const [chats, setChats] = useState([]); const [chatText, setChatText] = useState(""); const [chatError, setChatError] = useState("");
  const [board, setBoard] = useState([]); const [stats, setStats] = useState(null);
  const [askQ, setAskQ] = useState(""); const [askA, setAskA] = useState(""); const [askLoading, setAskLoading] = useState(false);
  const [wsStatus, setWsStatus] = useState("Connecting...");
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user") || "null"));
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false); const [authError, setAuthError] = useState("");
  const userName = user?.name || "Guest";

  const doAuth = async () => {
    const url = isSignup ? `${API}/api/auth/signup` : `${API}/api/auth/login`;
    const body = isSignup ? { email, password, name } : { email, password };
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json(); if (!res.ok) { setAuthError(data.error || "failed"); return; }
    localStorage.setItem("token", data.token); localStorage.setItem("user", JSON.stringify(data.user)); setToken(data.token); setUser(data.user); setAuthError("");
  };
  const logout = () => { localStorage.clear(); setUser(null); setToken(""); };
  const resetMatch = async () => {
    if (!confirm("Reset match?")) return; if (!token) return alert("Login as admin first");
    const res = await fetch(`${API}/api/admin/reset/demo`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json(); if (!res.ok) return alert(data.error || "Not allowed");
    alert("Match reset"); setBalls([]); setPredictions([]); setChats([]); setBoard([]); lastSeqRef.current = 0;
  };
  useEffect(() => { fetch(`${API}/api/matches/demo/balls?since=0`).then(r => r.json()).then(d => { if (d.balls?.length) { setBalls(d.balls); lastSeqRef.current = d.balls[d.balls.length-1].seq; } }).catch(()=>{}); }, []);
  useEffect(() => {
    let ws, closed=false, retry=null;
    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${lastSeqRef.current}`);
      ws.onopen = () => setWsStatus("LIVE");
      ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.type==="ball") { setBalls(p=>p.some(b=>b.seq===m.seq)?p:[...p,m]); if(m.seq>lastSeqRef.current) lastSeqRef.current=m.seq; } if(m.type==="chat"&&m.chat) setChats(p=>p.some(c=>c.id===m.chat.id)?p:[...p,m.chat]); } catch{} };
      ws.onclose = () => { if(closed) return; setWsStatus("Reconnecting..."); retry=setTimeout(connect,2000); };
    }; connect(); return ()=>{closed=true; clearTimeout(retry); if(ws) ws.close();};
  }, []);
  useEffect(() => {
    const f = async () => { try { const [pr,ch]=await Promise.all([fetch(`${API}/api/matches/demo/predictions`).then(r=>r.json()), fetch(`${API}/api/matches/demo/chat`).then(r=>r.json())]); setPredictions(Array.isArray(pr)?pr:[]); setChats(Array.isArray(ch)?ch:[]); const lb=await fetch(`${API}/api/matches/demo/leaderboard`).then(r=>r.json()); setBoard(Array.isArray(lb)?lb:[]); const st=await fetch(`${API}/api/admin/stats`).then(r=>r.json()); setStats(st);} catch{} }; f(); const id=setInterval(f,4000); return ()=>clearInterval(id);
  }, []);
  const sorted=[...balls].sort((a,b)=>b.seq-a.seq); const latest=sorted[0];
  const score=latest?`${latest.totalRuns}/${latest.totalWickets}`:"0/0";
  const oversText=latest?`${latest.over}.${latest.ballInOver} Overs`:"0.0 Overs";
  const nextOver=latest?latest.over+1:0; const innings=latest?latest.innings:1;
  const ballsBowled=latest?latest.over*6+latest.ballInOver:0; const runRate=ballsBowled? (latest.totalRuns/(ballsBowled/6)).toFixed(2):"0.00";
  const last6=sorted.slice(0,6).reverse();
  const submitPred=async()=>{ if(!token) return alert("Login to predict"); setPredMsg(""); const res=await fetch(`${API}/api/matches/demo/predictions`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({innings,over:nextOver,bucket})}); const d=await res.json(); if(!res.ok){setPredMsg(d.error||"failed");return;} setPredMsg(`Locked! Over ${nextOver}: ${bucket} runs`); };
  const sendChat=async()=>{ if(!chatText.trim()) return; setChatError(""); const res=await fetch(`${API}/api/matches/demo/chat`,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({user:userName,message:chatText,text:chatText})}); const d=await res.json(); if(res.status===422){setChatError("Blocked by AI moderation");return;} if(res.status===429){setChatError("Slow down: 5 msgs / 10 sec");return;} if(!res.ok){setChatError(d.error||"failed");return;} setChatText(""); };
  const askMatch=async()=>{ if(!askQ.trim()) return; setAskLoading(true); const res=await fetch(`${API}/api/matches/demo/ask`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:askQ})}); const d=await res.json(); setAskA(d.answer||"No answer"); setAskLoading(false); };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 font-sans">
      {/* TOP BAR */}
      <div className="bg-slate-900 text-white">
        <div className="max-w-6xl mx-auto px-4 py-3 flex justify-between items-center">
          <div className="flex items-center gap-3"><div className="w-9 h-9 rounded-lg bg-yellow-400 flex items-center justify-center font-black text-black text-lg">K</div><div><p className="font-black tracking-tight leading-none">KRIKBUZZ LIVE</p><p className="text-[11px] text-slate-400">India vs Australia • Demo Match</p></div></div>
          <div className="flex items-center gap-2"><span className="flex items-center gap-1.5 bg-red-600 px-3 py-1 rounded-full text-xs font-bold"><span className="w-2 h-2 bg-white rounded-full animate-pulse"></span>{wsStatus}</span>{user ? <button onClick={logout} className="bg-white/10 text-xs px-3 py-2 rounded-full">Hi, {user.name.split(" ")[0]} • Logout</button> : null}</div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* LEFT - 2 cols on desktop */}
        <div className="lg:col-span-2 space-y-4">
          {/* SCORE */}
          <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-lg">
            <div className="flex justify-between text-xs text-slate-400"><span>1st Innings • WebSocket Live</span><span className="bg-yellow-400 text-black font-bold px-2 py-0.5 rounded-full">LIVE</span></div>
            <div className="flex flex-wrap justify-between items-end gap-4 mt-4">
              <div><p className="text-xs tracking-widest text-slate-400">INDIA</p><p className="text-6xl font-black leading-none mt-1">{score}</p><p className="text-sm text-slate-300 mt-2">{oversText} • Run Rate {runRate}</p></div>
              <div className="text-right"><p className="text-[11px] tracking-widest text-slate-400">LAST BALL</p><p className="font-bold mt-1 max-w-[220px]">{latest?.commentary || "Match starting..."}</p><p className="text-xs text-slate-400 mt-1">{latest ? `${latest.batsman} • Over ${latest.over}.${latest.ballInOver}` : ""}</p></div>
            </div>
            <div className="flex gap-2 mt-4 items-center">{last6.map(b=>(<span key={b.seq} className={`w-8 h-8 rounded-full text-xs font-bold flex items-center justify-center ${b.isWicket?'bg-red-500':b.runs===6?'bg-green-400 text-black':b.runs===4?'bg-yellow-300 text-black':'bg-white/20'}`}>{b.isWicket?'W':b.runs}</span>))}<span className="text-xs text-slate-400 ml-1">This Over</span></div>
          </div>

          {/* ASK */}
          <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Ask the Match <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full ml-1">AI • Grounded</span></p><div className="flex gap-2 mt-3"><input value={askQ} onChange={e=>setAskQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&askMatch()} className="border rounded-xl p-3 flex-1 text-sm outline-none focus:border-purple-500" placeholder="Who is the top scorer?" /><button onClick={askMatch} className="bg-purple-600 text-white px-5 rounded-xl font-bold text-sm">Ask</button></div>{askLoading && <p className="text-xs text-slate-500 mt-2">Checking match data...</p>}{askA && <p className="bg-purple-50 p-3 rounded-xl mt-3 text-sm"><b>Answer:</b> {askA}</p>}</div>

          {/* LIVE FEED */}
          <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Ball-by-Ball Commentary</p><p className="text-xs text-slate-500 mb-3">Every ball in under 1s • Reconnect never misses a ball</p><div className="space-y-2 max-h-[500px] overflow-y-auto">{sorted.length===0 && <p className="text-sm text-slate-500">Loading...</p>}{sorted.map((b,i)=>(<div key={b.seq} className={`flex gap-3 p-3 rounded-xl ${i===0?'bg-yellow-50 border border-yellow-300':b.isWicket?'bg-red-50':b.runs===6?'bg-green-50':b.runs===4?'bg-blue-50':'bg-slate-50'}`}><span className={`w-10 h-10 shrink-0 rounded-xl text-sm font-black flex items-center justify-center ${b.isWicket?'bg-red-500 text-white':b.runs===6?'bg-green-500 text-white':b.runs===4?'bg-blue-500 text-white':'bg-slate-900 text-white'}`}>{b.isWicket?'W':b.runs}</span><div><p className="font-bold text-sm">{b.over}.{b.ballInOver} • {b.commentary} {i===0 && <span className="text-[10px] bg-yellow-400 px-1.5 py-0.5 rounded-full">LATEST</span>}</p><p className="text-xs text-slate-500">{b.batsman} • Score {b.totalRuns}/{b.totalWickets} • Seq #{b.seq}</p></div></div>))}</div></div>
        </div>

        {/* RIGHT - Sidebar on desktop */}
        <div className="space-y-4">
          {!user ? <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Join Match Centre</p><p className="text-xs text-slate-500 mb-3">Predict • Chat • Climb to #1</p>{isSignup && <input value={name} onChange={e=>setName(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 text-sm outline-none" placeholder="Your name" />}<input value={email} onChange={e=>setEmail(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 text-sm outline-none" placeholder="Email" /><input type="password" value={password} onChange={e=>setPassword(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 text-sm outline-none" placeholder="Password" />{authError && <p className="text-red-500 text-sm">{authError}</p>}<div className="flex gap-2"><button onClick={doAuth} className="flex-1 bg-slate-900 text-white py-2.5 rounded-xl font-bold text-sm">{isSignup?"Signup":"Login"}</button><button onClick={()=>setIsSignup(!isSignup)} className="flex-1 border rounded-xl font-bold text-sm">{isSignup?"Login":"Signup"}</button></div></div> : <div className="bg-white rounded-2xl p-4 shadow flex justify-between"><p className="text-sm">Welcome, <b>{user.name}</b> {user.role==="admin" && <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full ml-1">ADMIN</span>}</p><p className="text-xs text-slate-400">{user.email}</p></div>}

          <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Predict Over {nextOver}</p><p className="text-xs text-slate-500">Innings {innings} • 10 pts exact • 3 pts adjacent</p><div className="grid grid-cols-3 gap-2 mt-3">{["0-5","6-10","11+"].map(b=>(<button key={b} onClick={()=>setBucket(b)} className={`py-3 rounded-xl font-black border-2 ${bucket===b?'bg-slate-900 text-white border-slate-900':'border-slate-100 bg-slate-50'}`}><span>{b}</span><span className="block text-[10px] font-medium opacity-70">RUNS</span></button>))}</div><button onClick={submitPred} className="w-full bg-yellow-400 text-black py-3 rounded-xl font-black mt-3">Lock Prediction: {bucket} runs</button>{predMsg && <p className="text-sm mt-2 text-center font-bold">{predMsg}</p>}<div className="mt-3 space-y-2">{predictions.slice(-4).reverse().map(p=>(<div key={p.id} className="bg-amber-50 p-2.5 rounded-xl text-sm"><b>{p.user}:</b> {p.prediction || `Over ${p.over}: ${p.bucket}`} {p.scored?`• ${p.points} pts`:'• pending'}</div>))}</div></div>

          <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Leaderboard</p><p className="text-xs text-slate-500 mb-3">Live scoring</p><div className="space-y-2">{board.length===0 && <p className="text-sm text-slate-500">No predictions yet. Be first!</p>}{board.map((u,i)=>(<div key={u.user} className={`flex justify-between p-3 rounded-xl ${i===0?'bg-yellow-100 border border-yellow-300':i===1?'bg-slate-100':i===2?'bg-orange-50':'bg-slate-50'}`}><span className="font-bold text-sm">{i===0?'#1':i===1?'#2':i===2?'#3':`#${i+1}`} {u.user} {i===0?'👑':''}</span><span className="font-black text-sm">{u.points} pts <span className="font-normal text-slate-500 text-xs">• {u.predictions}</span></span></div>))}</div></div>

          <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold">Fan Chat <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full">AI Moderated</span></p><div className="h-56 overflow-y-auto space-y-2 mt-3 bg-slate-50 rounded-xl p-3">{chats.length===0 && <p className="text-sm text-slate-400">No chats yet. Say hi!</p>}{chats.map(c=>(<div key={c.id} className="bg-white p-2 rounded-lg shadow-sm text-sm"><b>{c.user}:</b> {c.message||c.text}</div>))}</div>{chatError && <p className="text-red-500 text-sm mt-2 font-bold">{chatError}</p>}<div className="flex gap-2 mt-2"><input value={chatText} onChange={e=>setChatText(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendChat()} className="border rounded-xl p-2.5 flex-1 text-sm outline-none" placeholder="Cheer for your team..." /><button onClick={sendChat} className="bg-green-600 text-white px-4 rounded-xl font-bold text-sm">Send</button></div></div>

          {user?.role==="admin" && <div className="bg-white rounded-2xl p-4 shadow"><p className="font-bold text-sm">Admin Panel</p>{stats && <p className="text-xs text-slate-500 mt-1">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}<button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-bold mt-2">Reset Match</button></div>}
        </div>
      </div>
      <p className="text-center text-xs text-slate-400 pb-6">KRIKBUZZ LIVE • Real-Time WebSocket • Grounded AI • Built to Win</p>
    </div>
  );
}