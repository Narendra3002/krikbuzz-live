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
    localStorage.setItem("token", data.token);
    localStorage.setItem("user", JSON.stringify(data.user));
    setToken(data.token); setUser(data.user); setAuthError("");
  };

  const logout = () => { localStorage.clear(); setUser(null); setToken(""); };

  const resetMatch = async () => {
    if (!confirm("Reset match? All balls, predictions, chat will clear.")) return;
    if (!token) return alert("Login as admin first");
    const res = await fetch(`${API}/api/admin/reset/demo`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Not allowed - admin only");
    alert("Match reset ✅");
    setBalls([]); setPredictions([]); setChats([]); setBoard([]);
    setLastSeq(0); lastSeqRef.current = 0;
  };

  // --- Initial load ---
  useEffect(() => {
    fetch(`${API}/api/matches/demo/balls?since=0`).then(r => r.json()).then(data => {
      if (data.balls?.length) {
        setBalls(data.balls);
        const s = data.balls[data.balls.length - 1].seq;
        setLastSeq(s); lastSeqRef.current = s;
      }
    }).catch(()=>{});
  }, []);

  // --- WebSocket LIVE - with reconnect replay ---
  useEffect(() => {
    let ws; let closed = false; let retry = null;
    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${lastSeqRef.current}`);
      ws.onopen = () => setWsStatus("LIVE 🟢 via WebSocket");
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "ball") {
            setBalls(prev => {
              if (prev.some(b => b.seq === msg.seq)) return prev;
              return [...prev, msg];
            });
            if (msg.seq > lastSeqRef.current) { lastSeqRef.current = msg.seq; setLastSeq(msg.seq); }
          }
          if (msg.type === "chat" && msg.chat) {
            setChats(prev => prev.some(c => c.id === msg.chat.id) ? prev : [...prev, msg.chat]);
          }
        } catch {}
      };
      ws.onclose = () => {
        if (closed) return;
        setWsStatus("reconnecting...");
        retry = setTimeout(connect, 2000); // reconnect with last seq -> gets missed balls
      };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); if (ws) ws.close(); };
  }, []);

  // --- Predictions / Chat / Leaderboard polling (light) ---
  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [pr, ch] = await Promise.all([
          fetch(`${API}/api/matches/demo/predictions`).then(r => r.json()),
          fetch(`${API}/api/matches/demo/chat`).then(r => r.json())
        ]);
        setPredictions(Array.isArray(pr) ? pr : []); setChats(Array.isArray(ch) ? ch : []);
        const lb = await fetch(`${API}/api/matches/demo/leaderboard`).then(r => r.json());
        setBoard(Array.isArray(lb) ? lb : []);
        const st = await fetch(`${API}/api/admin/stats`).then(r => r.json());
        setStats(st);
      } catch {}
    };
    fetchAll();
    const id = setInterval(fetchAll, 4000);
    return () => clearInterval(id);
  }, []);

  const sorted = [...balls].sort((a,b) => b.seq - a.seq);
  const latest = sorted[0];
  const score = latest ? `${latest.totalRuns}/${latest.totalWickets}` : "0/0";
  const overs = latest ? `${latest.over}.${latest.ballInOver}` : "0.0";
  const nextOver = latest ? latest.over + 1 : 0;
  const innings = latest ? latest.innings : 1;

  const submitPred = async () => {
    if (!token) return alert("Login to predict");
    setPredMsg("");
    const res = await fetch(`${API}/api/matches/demo/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ innings, over: nextOver, bucket })
    });
    const data = await res.json();
    if (!res.ok) { setPredMsg(data.error || "failed"); return; }
    setPredMsg(`✅ Predicted Over ${nextOver}: ${bucket} runs`);
  };

  const sendChat = async () => {
    if (!chatText.trim()) return;
    setChatError("");
    const res = await fetch(`${API}/api/matches/demo/chat`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ user: userName, message: chatText, text: chatText })
    });
    const data = await res.json();
    if (res.status === 422) { setChatError("⛔ Blocked by moderation"); return; }
    if (res.status === 429) { setChatError("⏳ Slow down: 5 msgs per 10 sec"); return; }
    if (!res.ok) { setChatError(data.error || "failed"); return; }
    setChatText("");
  };

  const askMatch = async () => {
    if (!askQ.trim()) return;
    setAskLoading(true);
    const res = await fetch(`${API}/api/matches/demo/ask`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: askQ })
    });
    const data = await res.json();
    setAskA(data.answer || "No answer");
    setAskLoading(false);
  };

  return (
    <div className="min-h-screen bg-gray-100 p-4">
      <h1 className="text-3xl font-bold text-center mb-4">🏏 KrikBuzz Live</h1>

      <div className="max-w-2xl mx-auto bg-white rounded-xl shadow p-4 mb-4">
        {!user ? (
          <div>
            <p className="font-bold mb-2">{isSignup ? "Signup" : "Login"} to chat & predict</p>
            {isSignup && <input value={name} onChange={e => setName(e.target.value)} className="border p-2 rounded w-full mb-2" placeholder="Name" />}
            <input value={email} onChange={e => setEmail(e.target.value)} className="border p-2 rounded w-full mb-2" placeholder="Email" />
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} className="border p-2 rounded w-full mb-2" placeholder="Password" />
            {authError && <p className="text-red-500 text-sm">{authError}</p>}
            <div className="flex gap-2">
              <button onClick={doAuth} className="bg-black text-white px-4 py-2 rounded flex-1">{isSignup ? "Signup" : "Login"}</button>
              <button onClick={() => setIsSignup(!isSignup)} className="border px-4 py-2 rounded flex-1">{isSignup ? "Have account? Login" : "New? Signup"}</button>
            </div>
          </div>
        ) : (
          <div className="flex justify-between items-center">
            <p>Welcome, <b>{user.name}</b> ({user.email}) {user.role === "admin" && <span className="bg-red-100 text-red-700 text-xs px-2 py-1 rounded">ADMIN</span>}</p>
            <button onClick={logout} className="border px-3 py-1 rounded">Logout</button>
          </div>
        )}
      </div>

      <div className="max-w-2xl mx-auto bg-white rounded-xl shadow p-6">
        <div className="flex justify-between items-center">
          <div>
            <p className="text-sm text-gray-500">India vs Australia - Demo</p>
            <p className="text-4xl font-bold">{score}</p>
            <p className="text-gray-600">Overs: {overs} • {wsStatus}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-gray-500">Last Ball</p>
            <p className="text-xl font-semibold">{latest?.commentary || "Waiting..."}</p>
          </div>
        </div>

        <h2 className="font-bold mt-6 mb-2">🤖 Ask the Match</h2>
        <div className="flex gap-2">
          <input value={askQ} onChange={e => setAskQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && askMatch()} className="border p-2 rounded flex-1" placeholder="Who is the top scorer?" />
          <button onClick={askMatch} className="bg-purple-600 text-white px-4 rounded">Ask</button>
        </div>
        {askLoading && <p className="text-sm text-gray-500 mt-1">Thinking...</p>}
        {askA && <p className="bg-purple-50 p-3 rounded mt-2 text-sm"><b>Answer:</b> {askA}</p>}
        <p className="text-xs text-gray-400 mt-1">Try: "who is top scorer?" • "what is score?" • "who will win tomorrow?"</p>

        <h2 className="font-bold mt-6 mb-2">🏆 Leaderboard</h2>
        <div className="space-y-1">
          {board.length === 0 && <p className="text-gray-500 text-sm">No predictions yet. Be first!</p>}
          {board.map((u, i) => (
            <div key={u.user} className="flex justify-between bg-purple-50 p-2 rounded">
              <span>#{i+1} {u.user}</span><span>{u.points} pts • {u.predictions} predictions</span>
            </div>
          ))}
        </div>

        <h2 className="font-bold mt-6 mb-2">Ball-by-Ball Commentary</h2>
        <div className="h-96 overflow-y-auto space-y-2">
          {balls.length === 0 && <p className="text-gray-500 text-sm">Loading live balls...</p>}
          {sorted.map(b => (
            <div key={b.seq} className={`p-3 rounded-lg ${b.isWicket ? 'bg-red-100' : b.runs === 6 ? 'bg-green-100' : b.runs === 4 ? 'bg-blue-100' : 'bg-gray-50'}`}>
              <p className="font-semibold">{b.over}.{b.ballInOver} - {b.commentary}</p>
              <p className="text-xs text-gray-500">Score: {b.totalRuns}/{b.totalWickets} • {b.batsman}</p>
            </div>
          ))}
        </div>

        <h2 className="font-bold mt-6 mb-2">🔮 Predict Next Over {nextOver} (Innings {innings})</h2>
        <p className="text-sm text-gray-500 mb-2">Predict runs in next over. 10 pts if correct, 3 pts if next bucket. Locks when over starts.</p>
        <div className="flex gap-2">
          {["0-5","6-10","11+"].map(b => (
            <button key={b} onClick={() => setBucket(b)} className={`flex-1 py-2 rounded font-bold border ${bucket===b ? 'bg-blue-600 text-white' : 'bg-white'}`}>{b} runs</button>
          ))}
          <button onClick={submitPred} className="bg-blue-600 text-white px-4 rounded">Predict</button>
        </div>
        {predMsg && <p className="text-sm mt-2">{predMsg}</p>}
        <div className="mt-3 space-y-2">
          {predictions.slice(-5).reverse().map(p => (
            <div key={p.id} className="bg-yellow-50 p-2 rounded text-sm"><b>{p.user}:</b> {p.prediction || `Over ${p.over}: ${p.bucket}`} {p.scored ? `• ${p.points} pts` : '• pending'}</div>
          ))}
        </div>

        <h2 className="font-bold mt-6 mb-2">💬 Live Chat</h2>
        <div className="h-48 overflow-y-auto space-y-2 border rounded p-2 bg-gray-50">
          {chats.map(c => (
            <div key={c.id}><b>{c.user}:</b> {c.message || c.text}</div>
          ))}
        </div>
        {chatError && <p className="text-red-500 text-sm mt-1">{chatError}</p>}
        <div className="flex gap-2 mt-2">
          <input value={chatText} onChange={e => setChatText(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendChat()} className="border p-2 rounded flex-1" placeholder="Say something..." />
          <button onClick={sendChat} className="bg-green-600 text-white px-4 rounded">Send</button>
        </div>

        {user?.role === "admin" && (
          <>
            <h2 className="font-bold mt-6 mb-2">⚙️ Admin Panel</h2>
            <div className="bg-gray-50 p-3 rounded">
              {stats && <p className="text-sm mb-2">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}
              <button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2 rounded">Reset Match</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}