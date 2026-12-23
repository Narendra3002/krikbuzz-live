import { useEffect, useState } from "react";

export default function App() {
  const [balls, setBalls] = useState([]);
  const [lastSeq, setLastSeq] = useState(0);
  const [predictions, setPredictions] = useState([]);
  const [predText, setPredText] = useState("");
  const [chats, setChats] = useState([]);
  const [chatText, setChatText] = useState("");
  const [board, setBoard] = useState([]);
  const [stats, setStats] = useState(null);

  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user") || "null"));
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [authError, setAuthError] = useState("");

  const userName = user?.name || "Guest";

  const doAuth = async () => {
    const url = isSignup ? "https://krikbuzz-live-synb.onrender.com/api/auth/signup" : "https://krikbuzz-live-synb.onrender.com/api/auth/login";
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
    const res = await fetch(`https://krikbuzz-live-synb.onrender.com/api/admin/reset/demo`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Not allowed - admin only");
    alert("Match reset ✅");
    setBalls([]); setPredictions([]); setChats([]); setBoard([]);
    setLastSeq(0);
  };

  useEffect(() => {
    const fetchBalls = async () => {
      try {
        const res = await fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/balls?since=${lastSeq}`);
        const data = await res.json();
        if (data.balls?.length) {
          setBalls(prev => {
            const existing = new Set(prev.map(b => b.timestamp));
            const fresh = data.balls.filter(b => !existing.has(b.timestamp));
            return [...prev, ...fresh];
          });
          setLastSeq(data.balls[data.balls.length - 1].seq);
        }
      } catch (e) { console.log(e); }
    };
    fetchBalls();
    const id = setInterval(fetchBalls, 1000);
    return () => clearInterval(id);
  }, [lastSeq]);

  useEffect(() => {
    const fetchAll = async () => {
      const [pr, ch] = await Promise.all([
        fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/predictions`).then(r => r.json()),
        fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/chat`).then(r => r.json())
      ]);
      setPredictions(pr); setChats(ch);
      const lb = await fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/leaderboard`).then(r => r.json());
      setBoard(lb);
      const st = await fetch(`https://krikbuzz-live-synb.onrender.com/api/admin/stats`).then(r => r.json());
      setStats(st);
    };
    fetchAll();
    const id = setInterval(fetchAll, 2000);
    return () => clearInterval(id);
  }, []);

  const submitPred = async () => {
    if (!predText.trim()) return;
    await fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/predict`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: userName, prediction: predText })
    });
    setPredText("");
  };

  const sendChat = async () => {
    if (!chatText.trim()) return;
    await fetch(`https://krikbuzz-live-synb.onrender.com/api/matches/demo/chat`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: userName, message: chatText })
    });
    setChatText("");
  };

  const sorted = [...balls].sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));
  const latest = sorted[0];
  const score = latest ? `${latest.totalRuns}/${latest.totalWickets}` : "0/0";
  const overs = latest ? `${latest.over}.${latest.ballInOver}` : "0.0";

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
            <p className="text-gray-600">Overs: {overs} • LIVE 🔴</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-gray-500">Last Ball</p>
            <p className="text-xl font-semibold">{latest?.commentary || "Waiting..."}</p>
          </div>
        </div>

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
          {sorted.map(b => (
            <div key={b.timestamp} className={`p-3 rounded-lg ${b.isWicket ? 'bg-red-100' : b.runs === 6 ? 'bg-green-100' : b.runs === 4 ? 'bg-blue-100' : 'bg-gray-50'}`}>
              <p className="font-semibold">{b.over}.{b.ballInOver} - {b.commentary}</p>
              <p className="text-xs text-gray-500">Score: {b.totalRuns}/{b.totalWickets} • {b.batsman}</p>
            </div>
          ))}
        </div>

        <h2 className="font-bold mt-6 mb-2">🔮 Predict Next Ball</h2>
        <div className="flex gap-2">
          <input value={predText} onChange={e => setPredText(e.target.value)} className="border p-2 rounded flex-1" placeholder="e.g. Next ball 6!" />
          <button onClick={submitPred} className="bg-blue-600 text-white px-4 rounded">Predict</button>
        </div>
        <div className="mt-3 space-y-2">
          {predictions.map(p => (
            <div key={p.id} className="bg-yellow-50 p-2 rounded"><b>{p.user}:</b> {p.prediction}</div>
          ))}
        </div>

        <h2 className="font-bold mt-6 mb-2">💬 Live Chat</h2>
        <div className="h-48 overflow-y-auto space-y-2 border rounded p-2 bg-gray-50">
          {chats.map(c => (
            <div key={c.id}><b>{c.user}:</b> {c.message}</div>
          ))}
        </div>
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