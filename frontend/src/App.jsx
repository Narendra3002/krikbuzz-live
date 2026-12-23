import { useEffect, useState, useRef } from "react";

const API = "https://krikbuzz-live-synb.onrender.com";
const WS_URL = "wss://krikbuzz-live-synb.onrender.com";

export default function App() {
  const [balls, setBalls] = useState([]);
  const [lastSeq, setLastSeq] = useState(0);
  const lastSeqRef = useRef(0);
  const [predictions, setPredictions] = useState([]);
  const [bucket, setBucket] = useState("6-10");
  const [predMsg, setPredMsg] = useState("");
  const [chats, setChats] = useState([]);
  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState("");
  const [board, setBoard] = useState([]);
  const [stats, setStats] = useState(null);
  const [askQ, setAskQ] = useState("");
  const [askA, setAskA] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [wsStatus, setWsStatus] = useState("connecting...");
  const [tab, setTab] = useState("live");

  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user") || "null"));
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [authError, setAuthError] = useState("");
  const userName = user?.name || "Guest";

  const doAuth = async () => {
    const url = isSignup ? `${API}/api/auth/signup` : `${API}/api/auth/login`;
    const body = isSignup ? { email, password, name } : { email, password };
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) { setAuthError(data.error || "failed"); return; }
    localStorage.setItem("token", data.token); localStorage.setItem("user", JSON.stringify(data.user));
    setToken(data.token); setUser(data.user); setAuthError("");
  };
  const logout = () => { localStorage.clear(); setUser(null); setToken(""); };
  const resetMatch = async () => {
    if (!confirm("Reset match?")) return; if (!token) return alert("Login as admin first");
    const res = await fetch(`${API}/api/admin/reset/demo`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json(); if (!res.ok) return alert(data.error || "Not allowed");
    alert("Match reset ✅"); setBalls([]); setPredictions([]); setChats([]); setBoard([]); setLastSeq(0); lastSeqRef.current = 0;
  };

  useEffect(() => {
    fetch(`${API}/api/matches/demo/balls?since=0`).then(r => r.json()).then(data => {
      if (data.balls?.length) { setBalls(data.balls); const s = data.balls[data.balls.length-1].seq; setLastSeq(s); lastSeqRef.current = s; }
    }).catch(()=>{});
  }, []);

  useEffect(() => {
    let ws; let closed = false; let retry = null;
    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${lastSeqRef.current}`);
      ws.onopen = () => setWsStatus("LIVE");
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "ball") {
            setBalls(prev => prev.some(b => b.seq === msg.seq) ? prev : [...prev, msg]);
            if (msg.seq > lastSeqRef.current) { lastSeqRef.current = msg.seq; setLastSeq(msg.seq); }
          }
          if (msg.type === "chat" && msg.chat) setChats(prev => prev.some(c => c.id === msg.chat.id) ? prev : [...prev, msg.chat]);
        } catch {}
      };
      ws.onclose = () => { if (closed) return; setWsStatus("Reconnecting..."); retry = setTimeout(connect, 2000); };
    };
    connect(); return () => { closed = true; clearTimeout(retry); if (ws) ws.close(); };
  }, []);

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [pr, ch] = await Promise.all([fetch(`${API}/api/matches/demo/predictions`).then(r=>r.json()), fetch(`${API}/api/matches/demo/chat`).then(r=>r.json())]);
        setPredictions(Array.isArray(pr)?pr:[]); setChats(Array.isArray(ch)?ch:[]);
        const lb = await fetch(`${API}/api/matches/demo/leaderboard`).then(r=>r.json()); setBoard(Array.isArray(lb)?lb:[]);
        const st = await fetch(`${API}/api/admin/stats`).then(r=>r.json()); setStats(st);
      } catch {}
    };
    fetchAll(); const id = setInterval(fetchAll, 4000); return () => clearInterval(id);
  }, []);

  const sorted = [...balls].sort((a,b)=>b.seq-a.seq);
  const latest = sorted[0];
  const score = latest ? `${latest.totalRuns}/${latest.totalWickets}` : "0/0";
  const overs = latest ? `${latest.over}.${latest.ballInOver}` : "0.0";
  const nextOver = latest ? latest.over + 1 : 0;
  const innings = latest ? latest.innings : 1;
  const runRate = latest && latest.over*6+latest.ballInOver>0 ? (latest.totalRuns / ((latest.over*6+latest.ballInOver)/6)).toFixed(2) : "0.00";

  const submitPred = async () => {
    if (!token) return alert("Login to predict"); setPredMsg("");
    const res = await fetch(`${API}/api/matches/demo/predictions`, { method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${token}` }, body: JSON.stringify({ innings, over: nextOver, bucket }) });
    const data = await res.json(); if (!res.ok) { setPredMsg(data.error||"failed"); return; }
    setPredMsg(`✅ Predicted Over ${nextOver}: ${bucket} runs`);
  };
  const sendChat = async () => {
    if (!chatText.trim()) return; setChatError("");
    const res = await fetch(`${API}/api/matches/demo/chat`, { method:"POST", headers:{ "Content-Type":"application/json", ...(token?{Authorization:`Bearer ${token}`}:{}) }, body: JSON.stringify({ user:userName, message:chatText, text:chatText }) });
    const data = await res.json();
    if (res.status===422) { setChatError("⛔ Blocked by moderation"); return; }
    if (res.status===429) { setChatError("⏳ Slow down: 5 msgs / 10 sec"); return; }
    if (!res.ok) { setChatError(data.error||"failed"); return; }
    setChatText("");
  };
  const askMatch = async () => {
    if (!askQ.trim()) return; setAskLoading(true);
    const res = await fetch(`${API}/api/matches/demo/ask`, { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ question: askQ }) });
    const data = await res.json(); setAskA(data.answer||"No answer"); setAskLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#0f1226] text-white pb-10 font-sans">
      {/* HEADER */}
      <div className="sticky top-0 z-20 bg-[#0f1226]/95 backdrop-blur border-b border-white/10 px-4 py-3 flex justify-between items-center">
        <div className="flex items-center gap-2"><span className="text-2xl">🏏</span><div><p className="font-black text-lg leading-none tracking-tight">KRIKBUZZ <span className="text-yellow-400">LIVE</span></p><p className="text-[11px] text-gray-400">India vs Australia • Demo Match</p></div></div>
        {user ? <button onClick={logout} className="text-xs bg-white/10 px-3 py-1.5 rounded-full">Hi, {user.name.split(" ")[0]} • Logout</button> : <span className="text-xs bg-red-500 px-2 py-1 rounded-full animate-pulse">● {wsStatus}</span>}
      </div>

      <div className="max-w-2xl mx-auto px-3">
        {/* SCORE CARD - Gradient like IPL */}
        <div className="mt-4 rounded-3xl overflow-hidden bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 p-5 shadow-2xl shadow-purple-900/50">
          <div className="flex justify-between items-start">
            <div><p className="text-xs opacity-80">IND • 1st Innings</p><p className="text-[11px] bg-black/30 inline-block px-2 py-0.5 rounded-full mt-1">● {wsStatus} • WebSocket</p></div>
            <div className="bg-yellow-400 text-black text-xs font-black px-3 py-1 rounded-full">DEMO • LIVE</div>
          </div>
          <div className="flex items-end justify-between mt-5">
            <div><p className="text-6xl font-black tracking-tighter leading-none">{score}</p><p className="text-sm opacity-90 mt-1">Overs {overs} • RR {runRate}</p></div>
            <div className="text-right max-w-[45%]"><p className="text-[11px] uppercase tracking-widest opacity-70">Last Ball</p><p className="text-sm font-bold leading-tight">{latest?.commentary || "Waiting for first ball..."}</p><p className="text-[11px] opacity-70 mt-1">{latest ? `${latest.batsman} • ${latest.over}.${latest.ballInOver}` : ""}</p></div>
          </div>
          {/* Mini over dots */}
          <div className="flex gap-1.5 mt-4">
            {sorted.slice(0,6).reverse().map(b=>(
              <span key={b.seq} className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${b.isWicket?'bg-red-500':b.runs===6?'bg-green-400 text-black':b.runs===4?'bg-yellow-300 text-black':'bg-white/20'}`}>{b.isWicket?'W':b.runs}</span>
            ))}
            {sorted.length===0 && <span className="text-xs opacity-70">Waiting...</span>}
          </div>
        </div>

        {/* AUTH */}
        {!user && (
          <div className="mt-4 bg-white text-black rounded-2xl p-4 shadow">
            <p className="font-bold">{isSignup?"Create account":"Welcome back"}</p><p className="text-xs text-gray-500 mb-3">Login to predict, chat & climb leaderboard</p>
            {isSignup && <input value={name} onChange={e=>setName(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 outline-none focus:ring-2 ring-purple-500" placeholder="Your name" />}
            <input value={email} onChange={e=>setEmail(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 outline-none focus:ring-2 ring-purple-500" placeholder="Email" />
            <input type="password" value={password} onChange={e=>setPassword(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 outline-none focus:ring-2 ring-purple-500" placeholder="Password" />
            {authError && <p className="text-red-500 text-sm">{authError}</p>}
            <div className="flex gap-2 mt-1"><button onClick={doAuth} className="bg-black text-white flex-1 py-2.5 rounded-xl font-bold">{isSignup?"Signup →":"Login →"}</button><button onClick={()=>setIsSignup(!isSignup)} className="border flex-1 rounded-xl font-medium">{isSignup?"Login":"Signup"}</button></div>
          </div>
        )}
        {user && <div className="mt-4 bg-white/10 border border-white/10 rounded-2xl px-4 py-3 flex justify-between items-center"><p className="text-sm">Welcome, <b>{user.name}</b> {user.role==="admin" && <span className="bg-red-500 text-[10px] px-2 py-0.5 rounded-full ml-1">ADMIN</span>}</p><p className="text-xs text-gray-400">{user.email}</p></div>}

        {/* TABS */}
        <div className="flex gap-2 mt-4 bg-white/10 p-1 rounded-full">
          {[["live","🏏 Live"],["predict","🔮 Predict"],["chat","💬 Chat"],["board","🏆 Board"]].map(([k,label])=>(
            <button key={k} onClick={()=>setTab(k)} className={`flex-1 py-2 rounded-full text-xs font-bold ${tab===k?'bg-white text-black':'text-gray-300'}`}>{label}</button>
          ))}
        </div>

        {/* ASK - Always visible */}
        <div className="mt-4 bg-white text-black rounded-2xl p-4 shadow">
          <p className="font-bold text-sm">🤖 Ask the Match <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full ml-1">AI • Grounded</span></p>
          <div className="flex gap-2 mt-2"><input value={askQ} onChange={e=>setAskQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&askMatch()} className="border rounded-xl p-2.5 flex-1 outline-none text-sm" placeholder="Who is the top scorer?" /><button onClick={askMatch} className="bg-purple-600 text-white px-4 rounded-xl font-bold text-sm">Ask</button></div>
          {askLoading && <p className="text-xs text-gray-500 mt-2">Thinking...</p>}
          {askA && <p className="bg-purple-50 p-3 rounded-xl mt-2 text-sm"><b>Answer:</b> {askA}</p>}
          <p className="text-[11px] text-gray-400 mt-1">Try: "what is score?" • "who will win tomorrow?" → refuses</p>
        </div>

        {tab==="live" && (
          <div className="mt-4 bg-white text-black rounded-2xl p-4">
            <p className="font-bold">Ball-by-Ball</p><p className="text-xs text-gray-500 mb-3">Live • Updates in &lt;1s via WebSocket</p>
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {sorted.length===0 && <p className="text-sm text-gray-500">Loading live balls...</p>}
              {sorted.map(b=>(
                <div key={b.seq} className={`flex gap-3 p-3 rounded-xl ${b.isWicket?'bg-red-50 border border-red-200':b.runs===6?'bg-green-50':b.runs===4?'bg-blue-50':'bg-gray-50'}`}>
                  <span className={`w-10 h-10 shrink-0 rounded-full text-sm font-black flex items-center justify-center ${b.isWicket?'bg-red-500 text-white':b.runs===6?'bg-green-500 text-white':b.runs===4?'bg-blue-500 text-white':'bg-black text-white'}`}>{b.isWicket?'W':b.runs}</span>
                  <div><p className="font-bold text-sm">{b.over}.{b.ballInOver} • {b.commentary}</p><p className="text-xs text-gray-500">{b.batsman} • Score {b.totalRuns}/{b.totalWickets}</p></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab==="predict" && (
          <div className="mt-4 bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🔮 Predict Over {nextOver}</p><p className="text-xs text-gray-500">Innings {innings} • 10 pts exact • 3 pts adjacent • Locks when over starts</p>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {["0-5","6-10","11+"].map(b=>(
                <button key={b} onClick={()=>setBucket(b)} className={`py-3 rounded-xl font-black border-2 ${bucket===b?'bg-black text-white border-black':'border-gray-200'}`}>{b}<span className="block text-[10px] font-medium opacity-70">runs</span></button>
              ))}
            </div>
            <button onClick={submitPred} className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white py-3 rounded-xl font-bold mt-3">Predict {bucket} runs →</button>
            {predMsg && <p className="text-sm mt-2 text-center">{predMsg}</p>}
            <div className="mt-4 space-y-2">{predictions.slice(-5).reverse().map(p=>(<div key={p.id} className="bg-yellow-50 p-2.5 rounded-xl text-sm"><b>{p.user}:</b> {p.prediction || `Over ${p.over}: ${p.bucket}`} {p.scored?`• ${p.points} pts`:'• pending'}</div>))}</div>
          </div>
        )}

        {tab==="chat" && (
          <div className="mt-4 bg-white text-black rounded-2xl p-4">
            <p className="font-bold">💬 Fan Chat <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full">5 msgs / 10s • AI Moderated</span></p>
            <div className="h-64 overflow-y-auto space-y-2 mt-3 bg-gray-50 rounded-xl p-3">
              {chats.length===0 && <p className="text-sm text-gray-400">No chats yet. Say hi! 👋</p>}
              {chats.map(c=>(<div key={c.id} className="bg-white p-2 rounded-lg shadow-sm text-sm"><b>{c.user}:</b> {c.message||c.text}</div>))}
            </div>
            {chatError && <p className="text-red-500 text-sm mt-2">{chatError}</p>}
            <div className="flex gap-2 mt-2"><input value={chatText} onChange={e=>setChatText(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendChat()} className="border rounded-xl p-2.5 flex-1 text-sm outline-none" placeholder="Say something..." /><button onClick={sendChat} className="bg-green-600 text-white px-4 rounded-xl font-bold">Send</button></div>
          </div>
        )}

        {tab==="board" && (
          <div className="mt-4 bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🏆 Leaderboard</p><p className="text-xs text-gray-500 mb-3">Live scoring • Top predictor wins</p>
            <div className="space-y-2">{board.length===0 && <p className="text-sm text-gray-500">No predictions yet. Be first!</p>}
            {board.map((u,i)=>(
              <div key={u.user} className={`flex justify-between items-center p-3 rounded-xl ${i===0?'bg-yellow-100 border border-yellow-300':i===1?'bg-gray-100':i===2?'bg-orange-50':'bg-gray-50'}`}>
                <span className="font-bold text-sm">{i===0?'🥇':i===1?'🥈':i===2?'🥉':`#${i+1}`} {u.user}</span><span className="text-sm font-black">{u.points} pts <span className="font-normal text-gray-500">• {u.predictions} preds</span></span>
              </div>
            ))}</div>
          </div>
        )}

        {user?.role==="admin" && (
          <div className="mt-4 bg-white/10 border border-white/10 rounded-2xl p-4">
            <p className="font-bold text-sm">⚙️ Admin Panel</p>
            {stats && <p className="text-xs text-gray-300 mt-1">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}
            <button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-bold mt-2">Reset Match</button>
          </div>
        )}
        <p className="text-center text-[11px] text-gray-500 mt-6">Krikbuzz Live • Real-time • AI Grounded • Built for fans</p>
      </div>
    </div>
  );
}