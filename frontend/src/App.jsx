import { useEffect, useState, useRef } from "react";
const API = "https://krikbuzz-live-synb.onrender.com";
const WS_URL = "wss://krikbuzz-live-synb.onrender.com";

export default function App() {
  const [balls, setBalls] = useState([]); const lastSeqRef = useRef(0);
  const [predictions, setPredictions] = useState([]); const [bucket, setBucket] = useState("6-10"); const [predMsg, setPredMsg] = useState("");
  const [chats, setChats] = useState([]); const [chatText, setChatText] = useState(""); const [chatError, setChatError] = useState("");
  const [board, setBoard] = useState([]); const [stats, setStats] = useState(null);
  const [askQ, setAskQ] = useState(""); const [askA, setAskA] = useState(""); const [askLoading, setAskLoading] = useState(false);
  const [wsStatus, setWsStatus] = useState("Connecting..."); const [tab, setTab] = useState("live");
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
    alert("Match reset ✅"); setBalls([]); setPredictions([]); setChats([]); setBoard([]); lastSeqRef.current = 0;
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
  const score=latest?`${latest.totalRuns}/${latest.totalWickets}`:"0/0"; const overs=latest?`${latest.over}.${latest.ballInOver}`:"0.0";
  const nextOver=latest?latest.over+1:0; const innings=latest?latest.innings:1;
  const ballsBowled=latest?latest.over*6+latest.ballInOver:0; const runRate=ballsBowled? (latest.totalRuns/(ballsBowled/6)).toFixed(2):"0.00";
  const last6=sorted.slice(0,6).reverse();
  const submitPred=async()=>{ if(!token) return alert("Login to predict"); setPredMsg(""); const res=await fetch(`${API}/api/matches/demo/predictions`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({innings,over:nextOver,bucket})}); const d=await res.json(); if(!res.ok){setPredMsg(d.error||"failed");return;} setPredMsg(`✅ Locked! Over ${nextOver}: ${bucket} runs`); };
  const sendChat=async()=>{ if(!chatText.trim()) return; setChatError(""); const res=await fetch(`${API}/api/matches/demo/chat`,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({user:userName,message:chatText,text:chatText})}); const d=await res.json(); if(res.status===422){setChatError("⛔ Blocked by AI moderation");return;} if(res.status===429){setChatError("⏳ Slow down: 5 msgs / 10 sec");return;} if(!res.ok){setChatError(d.error||"failed");return;} setChatText(""); };
  const askMatch=async()=>{ if(!askQ.trim()) return; setAskLoading(true); const res=await fetch(`${API}/api/matches/demo/ask`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:askQ})}); const d=await res.json(); setAskA(d.answer||"No answer"); setAskLoading(false); };

  return (
    <div className="min-h-screen bg-[#070A1A] text-white font-sans">
      {/* TOP TICKER */}
      <div className="bg-yellow-400 text-black text-[11px] font-bold px-3 py-1.5 flex justify-between overflow-hidden whitespace-nowrap"><span>🏆 KRIKBUZZ LIVE • DEMO MATCH • EVERY BALL IN &lt;1s</span><span className="hidden sm:block">WINNER TAKES ALL • TOP 1</span></div>

      {/* HEADER */}
      <div className="max-w-2xl mx-auto px-3 pt-3 flex justify-between items-center">
        <div className="flex items-center gap-2"><div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-yellow-400 to-orange-500 flex items-center justify-center text-2xl shadow-lg shadow-orange-500/30">🏏</div><div><p className="font-black text-xl tracking-tight leading-none">KRIKBUZZ <span className="text-yellow-400">LIVE</span></p><p className="text-[11px] text-slate-400">India 🇮🇳 vs Australia 🇦🇺 • Demo</p></div></div>
        {user ? <button onClick={logout} className="bg-white/10 border border-white/10 text-xs px-3 py-2 rounded-full">👋 {user.name.split(" ")[0]} • Logout</button> : <div className="flex items-center gap-1.5 bg-red-500/15 border border-red-500/30 px-3 py-1.5 rounded-full"><span className="w-2 h-2 bg-red-500 rounded-full animate-ping"></span><span className="text-xs font-bold text-red-400">{wsStatus}</span></div>}
      </div>

      <div className="max-w-2xl mx-auto px-3 pb-10">
        {/* HERO SCORE - TV STYLE */}
        <div className="mt-4 rounded-[28px] p-[1px] bg-gradient-to-r from-yellow-400 via-pink-500 to-indigo-500 shadow-2xl shadow-pink-500/20">
          <div className="rounded-[27px] bg-gradient-to-br from-[#1A1F4A] via-[#241B4D] to-[#0F1030] p-5">
            <div className="flex justify-between"><span className="text-[11px] bg-white/10 px-2.5 py-1 rounded-full">1st Innings • {wsStatus} • WS</span><span className="text-[11px] bg-yellow-400 text-black font-black px-3 py-1 rounded-full">● LIVE</span></div>
            <div className="flex items-end justify-between mt-4">
              <div><p className="text-[11px] tracking-[0.2em] text-slate-400">INDIA</p><p className="text-7xl font-black tracking-tighter leading-none">{score}<span className="text-2xl text-slate-400 font-bold"> / {overs} ov</span></p><p className="text-sm text-slate-300 mt-1">Run Rate <b className="text-yellow-300">{runRate}</b> • Need to keep momentum 🔥</p></div>
              <div className="text-right"><p className="text-[10px] tracking-widest text-slate-400">LAST BALL</p><p className="text-sm font-bold leading-tight max-w-[160px]">{latest?.commentary || "Match starting..."}</p></div>
            </div>
            <div className="flex gap-1.5 mt-4">{last6.length===0 && <span className="text-xs text-slate-400">Waiting for first ball...</span>}{last6.map(b=>(<span key={b.seq} className={`w-8 h-8 rounded-full text-xs font-black flex items-center justify-center ${b.isWicket?'bg-red-500 shadow-lg shadow-red-500/40':b.runs===6?'bg-green-400 text-black':b.runs===4?'bg-yellow-300 text-black':'bg-white/15'}`}>{b.isWicket?'W':b.runs}</span>))}<span className="text-[11px] text-slate-400 self-center ml-1">This Over</span></div>
          </div>
        </div>

        {/* AUTH */}
        {!user && <div className="mt-4 bg-white text-slate-900 rounded-3xl p-4 shadow-xl"><p className="font-black text-lg">Join the match centre 👇</p><p className="text-xs text-slate-500 mb-3">Predict • Chat • Climb to #1 on Leaderboard</p>{isSignup && <input value={name} onChange={e=>setName(e.target.value)} className="border-2 border-slate-100 rounded-2xl p-3 w-full mb-2 outline-none focus:border-purple-500" placeholder="Your name" />}<input value={email} onChange={e=>setEmail(e.target.value)} className="border-2 border-slate-100 rounded-2xl p-3 w-full mb-2 outline-none focus:border-purple-500" placeholder="Email" /><input type="password" value={password} onChange={e=>setPassword(e.target.value)} className="border-2 border-slate-100 rounded-2xl p-3 w-full mb-2 outline-none focus:border-purple-500" placeholder="Password" />{authError && <p className="text-red-500 text-sm">{authError}</p>}<div className="flex gap-2"><button onClick={doAuth} className="flex-1 bg-black text-white py-3 rounded-2xl font-bold">{isSignup?"Create Account →":"Login →"}</button><button onClick={()=>setIsSignup(!isSignup)} className="flex-1 border-2 rounded-2xl font-bold">{isSignup?"Login":"Signup"}</button></div></div>}
        {user && <div className="mt-4 bg-white/5 border border-white/10 rounded-2xl px-4 py-3 flex justify-between"><p className="text-sm">Welcome back, <b>{user.name}</b> {user.role==="admin" && <span className="bg-red-500 text-[10px] px-2 py-0.5 rounded-full ml-1">ADMIN</span>}</p><p className="text-xs text-slate-400">{user.email}</p></div>}

        {/* TABS */}
        <div className="flex gap-1 mt-4 bg-white/5 border border-white/10 p-1 rounded-full">{[["live","🏏 Live"],["predict","🔮 Predict"],["chat","💬 Chat"],["board","🏆 Board"]].map(([k,l])=>(<button key={k} onClick={()=>setTab(k)} className={`flex-1 py-2.5 rounded-full text-xs font-black ${tab===k?'bg-yellow-400 text-black shadow-lg':'text-slate-300'}`}>{l}</button>))}</div>

        {/* ASK */}
        <div className="mt-4 rounded-3xl bg-white text-slate-900 p-4 shadow-xl"><div className="flex justify-between"><p className="font-black">🤖 Ask the Match</p><span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-1 rounded-full font-bold">AI • 100% Grounded • Never Hallucinates</span></div><div className="flex gap-2 mt-3"><input value={askQ} onChange={e=>setAskQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&askMatch()} className="border-2 border-slate-100 rounded-2xl p-3 flex-1 text-sm outline-none focus:border-purple-500" placeholder="Who is the top scorer?" /><button onClick={askMatch} className="bg-purple-600 text-white px-5 rounded-2xl font-bold text-sm">Ask</button></div>{askLoading && <p className="text-xs text-slate-500 mt-2 animate-pulse">AI is checking match data...</p>}{askA && <p className="bg-purple-50 border border-purple-100 p-3 rounded-2xl mt-3 text-sm leading-relaxed"><b>Answer:</b> {askA}</p>}<p className="text-[11px] text-slate-400 mt-2">Try: "what is score?" • "who will win tomorrow?" → AI will refuse, not invent</p></div>

        {tab==="live" && <div className="mt-4 bg-white text-slate-900 rounded-3xl p-4"><p className="font-black">Ball-by-Ball • Live Feed</p><p className="text-xs text-slate-500 mb-3">Every ball arrives in &lt;1s • Reconnect never misses a ball</p><div className="space-y-2 max-h-[440px] overflow-y-auto">{sorted.length===0 && <p className="text-sm text-slate-500">Loading...</p>}{sorted.map((b,i)=>(<div key={b.seq} className={`flex gap-3 p-3 rounded-2xl ${i===0?'bg-yellow-50 border-2 border-yellow-300':b.isWicket?'bg-red-50':b.runs===6?'bg-green-50':b.runs===4?'bg-blue-50':'bg-slate-50'}`}><span className={`w-11 h-11 shrink-0 rounded-2xl text-sm font-black flex items-center justify-center ${b.isWicket?'bg-red-500 text-white':b.runs===6?'bg-green-500 text-white':b.runs===4?'bg-blue-500 text-white':'bg-slate-900 text-white'}`}>{b.isWicket?'W':b.runs}</span><div><p className="font-bold text-sm">{b.over}.{b.ballInOver} • {b.commentary} {i===0 && <span className="text-[10px] bg-yellow-400 px-1.5 py-0.5 rounded-full">LATEST</span>}</p><p className="text-xs text-slate-500">{b.batsman} • {b.totalRuns}/{b.totalWickets} • Seq #{b.seq}</p></div></div>))}</div></div>}

        {tab==="predict" && <div className="mt-4 bg-white text-slate-900 rounded-3xl p-4"><p className="font-black text-lg">🔮 Predict Over {nextOver}</p><p className="text-xs text-slate-500">Innings {innings} • 10 pts if exact bucket • 3 pts if adjacent • Locks when over starts</p><div className="grid grid-cols-3 gap-2 mt-4">{["0-5","6-10","11+"].map(b=>(<button key={b} onClick={()=>setBucket(b)} className={`py-4 rounded-2xl font-black border-2 transition ${bucket===b?'bg-slate-900 text-white border-slate-900 scale-105 shadow-xl':'border-slate-100 bg-slate-50'}`}><span className="text-xl">{b}</span><span className="block text-[10px] font-medium opacity-70">RUNS</span></button>))}</div><button onClick={submitPred} className="w-full bg-gradient-to-r from-amber-400 to-orange-500 text-black py-3.5 rounded-2xl font-black mt-3 shadow-lg">🔒 Lock Prediction: {bucket} runs →</button>{predMsg && <p className="text-sm mt-2 text-center font-bold">{predMsg}</p>}<div className="mt-4 space-y-2">{predictions.slice(-5).reverse().map(p=>(<div key={p.id} className="bg-amber-50 p-3 rounded-2xl text-sm"><b>{p.user}:</b> {p.prediction || `Over ${p.over}: ${p.bucket}`} {p.scored?`• 🏅 ${p.points} pts`:'• ⏳ pending'}</div>))}</div></div>}

        {tab==="chat" && <div className="mt-4 bg-white text-slate-900 rounded-3xl p-4"><p className="font-black">💬 Fan Chat <span className="text-[10px] bg-green-100 text-green-700 px-2 py-1 rounded-full">AI Moderated • 5 / 10s</span></p><div className="h-72 overflow-y-auto space-y-2 mt-3 bg-slate-50 rounded-2xl p-3">{chats.length===0 && <p className="text-sm text-slate-400">No chats yet. Be the first fan! 👋</p>}{chats.map(c=>(<div key={c.id} className="bg-white p-2.5 rounded-xl shadow-sm text-sm"><b>{c.user}:</b> {c.message||c.text}</div>))}</div>{chatError && <p className="text-red-500 text-sm mt-2 font-bold">{chatError}</p>}<div className="flex gap-2 mt-3"><input value={chatText} onChange={e=>setChatText(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendChat()} className="border-2 border-slate-100 rounded-2xl p-3 flex-1 text-sm outline-none focus:border-green-500" placeholder="Cheer for your team..." /><button onClick={sendChat} className="bg-green-600 text-white px-5 rounded-2xl font-bold">Send</button></div></div>}

        {tab==="board" && <div className="mt-4 bg-white text-slate-900 rounded-3xl p-4"><p className="font-black text-lg">🏆 Leaderboard</p><p className="text-xs text-slate-500 mb-3">Live scoring • Can you reach #1?</p><div className="space-y-2">{board.length===0 && <p className="text-sm text-slate-500">No predictions yet. Be first!</p>}{board.map((u,i)=>(<div key={u.user} className={`flex justify-between items-center p-3.5 rounded-2xl ${i===0?'bg-gradient-to-r from-yellow-300 to-amber-400 text-black shadow-lg':i===1?'bg-slate-100':i===2?'bg-orange-50':'bg-slate-50'}`}><span className="font-black text-sm">{i===0?'👑 #1':i===1?'🥈 #2':i===2?'🥉 #3':`#${i+1}`} {u.user}</span><span className="font-black">{u.points} pts <span className="font-normal text-xs opacity-70">• {u.predictions} preds</span></span></div>))}</div></div>}

        {user?.role==="admin" && <div className="mt-4 bg-white/5 border border-white/10 rounded-3xl p-4"><p className="font-bold text-sm">⚙️ Admin Panel</p>{stats && <p className="text-xs text-slate-400 mt-1">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}<button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold mt-2">Reset Match</button></div>}
        <p className="text-center text-[11px] text-slate-500 mt-6">KRIKBUZZ LIVE • Real-Time WebSocket • Grounded AI • Built to Win 🥇</p>
      </div>
    </div>
  );
}