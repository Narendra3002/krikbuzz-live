import { useEffect, useState, useRef } from "react";
const API = "https://krikbuzz-live-production-83721787.up.railway.app";
const WS_URL = "wss://krikbuzz-live-production-83721787.up.railway.app";
const safeParse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from([...atob(base64)].map(c => c.charCodeAt(0)));
}
export default function App() {
  const [balls, setBalls] = useState(() => safeParse(localStorage.getItem("cachedBalls"), []));
  const [loading, setLoading] = useState(() => !localStorage.getItem("cachedBalls"));
  const [online, setOnline] = useState(navigator.onLine);
  const lastSeqRef = useRef(balls.length ? Math.max(...balls.map(b => b.seq || 0)) : 0);
  const [predictions, setPredictions] = useState([]);
  const [bucket, setBucket] = useState("6-10");
  const [predMsg, setPredMsg] = useState("");
  const [popup, setPopup] = useState(null);
  const [toast, setToast] = useState(null);
  const popupTimerRef = useRef(null), toastTimerRef = useRef(null), seenScoredRef = useRef(null);
  const [chats, setChats] = useState([]), [chatText, setChatText] = useState(""), [chatError, setChatError] = useState("");
  const [board, setBoard] = useState([]), [stats, setStats] = useState(null);
  const [askQ, setAskQ] = useState(""), [askA, setAskA] = useState(""), [askLoading, setAskLoading] = useState(false);
  const [wsStatus, setWsStatus] = useState("connecting..."), [summary, setSummary] = useState(null), [listening, setListening] = useState(false);
  const [user, setUser] = useState(() => safeParse(localStorage.getItem("user"), null));
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false), [authError, setAuthError] = useState("");
  const userName = user?.name || "Guest";
  const showPopup = p => { setPopup(p); clearTimeout(popupTimerRef.current); popupTimerRef.current = setTimeout(() => setPopup(null), 3500); };
  const showToast = t => { setToast(t); clearTimeout(toastTimerRef.current); toastTimerRef.current = setTimeout(() => setToast(null), 2200); };
  const showNotification = async (title, options) => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(rej, 1500))]);
      await reg.showNotification(title, options);
    } catch { try { new Notification(title, options); } catch {} }
  };
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  useEffect(() => { if (balls.length) localStorage.setItem("cachedBalls", JSON.stringify(balls.slice(-300))); }, [balls]);
  const doAuth = async () => {
    try {
      const res = await fetch(`${API}/api/auth/${isSignup ? "signup" : "login"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(isSignup ? { email, password, name } : { email, password }) });
      const data = await res.json();
      if (!res.ok) return setAuthError(data.error || "failed");
      localStorage.setItem("token", data.token); localStorage.setItem("user", JSON.stringify(data.user));
      setToken(data.token); setUser(data.user); setAuthError("");
    } catch { setAuthError("Server waking up, try again in 30 sec"); }
  };
  const logout = () => { localStorage.removeItem("token"); localStorage.removeItem("user"); setUser(null); setToken(""); };
  const resetMatch = async () => {
    if (!confirm("Reset match?")) return;
    const res = await fetch(`${API}/api/admin/reset/demo`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Not allowed. Logout and login again as admin.");
    setBalls([]); setPredictions([]); setChats([]); setBoard([]); setSummary(null);
    localStorage.removeItem("cachedBalls"); seenScoredRef.current = new Set();
    alert("Match reset ✅");
  };
  useEffect(() => {
    fetch(`${API}/api/matches/demo/balls?since=0`).then(r => r.json()).then(d => {
      if (d.balls?.length) {
        setBalls(prev => {
          const map = new Map(prev.map(b => [b.seq, b]));
          d.balls.forEach(b => map.set(b.seq, b));
          return [...map.values()].sort((a, b) => a.seq - b.seq).slice(-500);
        });
        lastSeqRef.current = Math.max(lastSeqRef.current, d.balls[d.balls.length - 1].seq);
      }
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    let ws, closed = false, retry;
    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${lastSeqRef.current}`);
      ws.onopen = () => setWsStatus("LIVE");
      ws.onmessage = e => {
        try {
          const m = JSON.parse(e.data);
          if (m.type === "reset") { setBalls([]); setPredictions([]); setBoard([]); setSummary(null); localStorage.removeItem("cachedBalls"); }
          if (m.type === "ball") {
            const isNew = m.seq > lastSeqRef.current;
            setBalls(p => p.some(b => b.seq === m.seq) ? p : [...p, m].slice(-500));
            if (isNew) {
              lastSeqRef.current = m.seq;
              if (m.isWicket) {
                showPopup({ emoji: "🔴🏏", title: "WICKET!", sub: `${m.batsman} out`, detail: `${m.bowler} strikes • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "from-red-500 via-rose-600 to-red-800" });
                showNotification("🏏 WICKET!", { body: `${m.batsman} out • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, tag: `wicket-${m.seq}` });
              } else if (m.runs === 6) showToast({ text: `🚀 SIX! ${m.batsman} • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "bg-green-500" });
              else if (m.runs === 4) showToast({ text: `🔥 FOUR! ${m.batsman} • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "bg-blue-600" });
            }
          }
          if (m.type === "commentary") setBalls(p => p.map(b => b.seq === m.seq ? { ...b, commentary: m.commentary } : b));
          if (m.type === "summary") setSummary(m.summary);
          if (m.type === "chat" && m.chat) setChats(p => p.some(c => c.id === m.chat.id) ? p : [...p, m.chat].slice(-100));
        } catch {}
      };
      ws.onclose = () => { if (!closed) { setWsStatus("Reconnecting..."); retry = setTimeout(connect, 2000); } };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };
    const start = setTimeout(connect, 800);
    return () => { closed = true; clearTimeout(start); clearTimeout(retry); if (ws) ws.close(); };
  }, []);
  useEffect(() => {
    const f = async () => {
      try {
        const [pr, ch, lb] = await Promise.all([
          fetch(`${API}/api/matches/demo/predictions`).then(r => r.json()),
          fetch(`${API}/api/matches/demo/chat`).then(r => r.json()),
          fetch(`${API}/api/matches/demo/leaderboard`).then(r => r.json())
        ]);
        setPredictions(Array.isArray(pr) ? pr : []); setChats(Array.isArray(ch) ? ch : []); setBoard(Array.isArray(lb) ? lb : []);
        if (user?.role === "admin" && token) {
          const st = await fetch(`${API}/api/admin/stats`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json());
          if (!st.error) setStats(st);
        }
      } catch {}
    };
    f(); const id = setInterval(f, 4000); return () => clearInterval(id);
  }, [token, user?.role]);
  const latestMatchNo = balls.length ? Math.max(...balls.map(b => b.matchNo || 1)) : 1;
  const matchBalls = balls.filter(b => (b.matchNo || 1) === latestMatchNo);
  const sorted = [...matchBalls].sort((a, b) => b.seq - a.seq);
  const latest = sorted[0];
  const innings = latest?.nextInnings ?? latest?.innings ?? 1;
  const nextOver = latest?.nextOver ?? (latest ? latest.over + 1 : 0);
  const battingTeam = latest?.battingTeam || "IND", bowlingTeam = latest?.bowlingTeam || "AUS";
  const score = latest ? `${latest.totalRuns}/${latest.totalWickets}` : "0/0";
  const overs = latest ? `${latest.over}.${latest.ballInOver}` : "0.0";
  const ballsBowled = latest ? latest.over * 6 + latest.ballInOver : 0;
  const runRate = latest?.runRate ?? (ballsBowled ? (latest.totalRuns / (ballsBowled / 6)).toFixed(2) : "0.00");
  const target = latest?.target, isChase = latest?.innings === 2 && target;
  const runsNeeded = isChase ? Math.max(target - latest.totalRuns, 0) : null;
  const ballsLeft = isChase ? 120 - ballsBowled : null;
  const reqRate = isChase && ballsLeft > 0 ? (runsNeeded / (ballsLeft / 6)).toFixed(2) : null;
  const firstInn = matchBalls.filter(b => b.innings === 1);
  const firstScore = firstInn.length ? `${firstInn[firstInn.length - 1].totalRuns}/${firstInn[firstInn.length - 1].totalWickets}` : null;
  const curBalls = matchBalls.filter(b => b.innings === (latest?.innings || 1));
  const batStats = {}, bowlStats = {};
  curBalls.forEach(b => {
    batStats[b.batsman] = batStats[b.batsman] || { name: b.batsman, runs: 0, balls: 0, out: false };
    batStats[b.batsman].runs += b.runs; batStats[b.batsman].balls++; if (b.isWicket) batStats[b.batsman].out = true;
    bowlStats[b.bowler] = bowlStats[b.bowler] || { name: b.bowler, balls: 0, runs: 0, wickets: 0 };
    bowlStats[b.bowler].balls++; bowlStats[b.bowler].runs += b.runs; if (b.isWicket) bowlStats[b.bowler].wickets++;
  });
  const strikerName = latest?.displayStriker || latest?.batsman;
  const nonStrikerName = latest?.displayNonStriker || latest?.nonStriker;
  const strikerStat = batStats[strikerName] || { runs: 0, balls: 0 };
  const nonStat = batStats[nonStrikerName] || { runs: 0, balls: 0 };
  const bowlerStat = latest ? bowlStats[latest.bowler] : null;
  const matchFinished = latest?.status === "finished";
  useEffect(() => { setPredMsg(""); }, [nextOver, innings, latestMatchNo]);
  useEffect(() => {
    const scored = predictions.filter(p => p.scored);
    if (seenScoredRef.current === null) { seenScoredRef.current = new Set(scored.map(p => p.id)); return; }
    const fresh = scored.find(p => !seenScoredRef.current.has(p.id) && p.user === userName);
    scored.forEach(p => seenScoredRef.current.add(p.id));
    if (fresh) showPopup(fresh.points === 10
      ? { emoji: "🎉🏆🎉", title: "Congratulations!", sub: "You have earned 10 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs`, cls: "from-yellow-400 via-pink-500 to-purple-600" }
      : fresh.points === 3
      ? { emoji: "😬👏", title: "So Close!", sub: "You earned 3 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs (${fresh.actualBucket})`, cls: "from-orange-400 via-amber-500 to-yellow-600" }
      : { emoji: "😢💔", title: "Prediction Lost", sub: "Better luck next over • 0 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs (${fresh.actualBucket})`, cls: "from-gray-600 via-slate-700 to-gray-900" });
  }, [predictions, userName]);
  const submitPred = async () => {
    if (!token) return alert("Login to predict");
    if (matchFinished) return setPredMsg("Match finished, next match starting soon");
    const res = await fetch(`${API}/api/matches/demo/predictions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ innings, over: nextOver, bucket }) });
    const d = await res.json();
    setPredMsg(res.ok ? `✅ Predicted ${nextOver + 1}th Over (${nextOver}.1-${nextOver}.6): ${bucket} runs` : d.error || "failed");
  };
  const sendChat = async () => {
    if (!chatText.trim()) return; setChatError("");
    const res = await fetch(`${API}/api/matches/demo/chat`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ user: userName, text: chatText }) });
    const d = await res.json();
    if (res.status === 422) return setChatError("⛔ Blocked by moderation");
    if (res.status === 429) return setChatError("⏳ Slow down: 5 messages per 10 seconds");
    if (!res.ok) return setChatError(d.error || "failed");
    setChatText("");
  };
  const askMatch = async () => {
    if (!askQ.trim()) return; setAskLoading(true);
    try {
      const d = await fetch(`${API}/api/matches/demo/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: askQ }) }).then(r => r.json());
      setAskA(d.answer || "No answer");
    } catch { setAskA("Server waking up, try again"); }
    setAskLoading(false);
  };
  const voiceAsk = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert("Voice not supported in this browser, use Chrome");
    const rec = new SR(); rec.lang = "en-IN"; setListening(true);
    rec.onresult = e => { setAskQ(e.results[0][0].transcript); setListening(false); };
    rec.onerror = rec.onend = () => setListening(false); rec.start();
  };
  const enableNotifications = async () => {
    if (!("Notification" in window)) return alert("Notifications not supported");
    if (await Notification.requestPermission() !== "granted") return alert("Notifications blocked. Allow in browser site settings.");
    try {
      const { key } = await fetch(`${API}/api/push/vapid-public-key`).then(r => r.json());
      if (key && "serviceWorker" in navigator && "PushManager" in window) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
        await fetch(`${API}/api/push/subscribe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub) });
      }
    } catch {}
    showNotification("🔔 Krikbuzz Live", { body: "Test notification working. You will get wicket alerts." });
    showToast({ text: "🔔 Notifications ON • Wicket popup enabled", cls: "bg-purple-600" });
  };
  return (
    <div className="min-h-screen bg-[#0f1226] text-white pb-10 font-sans">
      {!online && <div className="bg-yellow-400 text-black text-center text-xs font-black py-2 px-4">📴 Offline • Showing cached scorecard</div>}
      {toast && <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 w-full max-w-md" aria-live="polite"><div className={`${toast.cls} text-white font-black text-center px-5 py-3 rounded-full shadow-2xl animate-bounce text-sm`}>{toast.text}</div></div>}
      {popup && (
        <div onClick={() => setPopup(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label={popup.title}>
          <div className={`bg-gradient-to-br ${popup.cls} rounded-3xl p-8 text-center shadow-2xl animate-bounce max-w-sm w-full`}>
            <p className="text-6xl">{popup.emoji}</p><p className="text-3xl font-black mt-3">{popup.title}</p>
            <p className="text-lg font-bold mt-2">{popup.sub}</p><p className="text-sm opacity-90 mt-1">{popup.detail}</p>
            <p className="text-[11px] opacity-70 mt-4">Tap to close</p>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-20 bg-[#0f1226]/95 backdrop-blur border-b border-white/10 px-4 py-3">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-2"><span className="text-2xl">🏏</span>
            <div><p className="font-black text-lg leading-none">KRIKBUZZ <span className="text-yellow-400">LIVE</span></p>
            <p className="text-[11px] text-gray-400">India vs Australia • T20 • Demo Match</p></div>
          </div>
          {user ? <button onClick={logout} className="text-xs bg-white/10 px-3 py-1.5 rounded-full">Hi, {user.name.split(" ")[0]} • Logout</button>
                : <span className="text-xs bg-red-500 px-2 py-1 rounded-full animate-pulse">● {wsStatus}</span>}
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start pt-4">
        <div className="lg:col-span-2 space-y-4">
          <section aria-live="polite" className="rounded-3xl overflow-hidden bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 p-5 shadow-2xl">
            <div className="flex justify-between items-start">
              <div><p className="text-xs opacity-90 font-bold">IND vs AUS • T20 • {latest?.innings === 2 ? "2nd Innings" : "1st Innings"}</p>
              <p className="text-[11px] bg-black/30 inline-block px-2 py-0.5 rounded-full mt-1">● {matchFinished ? "MATCH FINISHED" : latest?.status === "innings_break" ? "INNINGS BREAK" : wsStatus} • WebSocket</p></div>
              <div className="bg-yellow-400 text-black text-xs font-black px-3 py-1 rounded-full">T20 • LIVE</div>
            </div>
            <div className="mt-4 space-y-1 text-sm font-bold">
              <p className={battingTeam === "IND" ? "" : "opacity-70"}>🇮🇳 IND {latest?.innings === 1 ? score : firstScore || "Yet to bat"} {battingTeam === "IND" ? "🏏 batting" : ""}</p>
              <p className={battingTeam === "AUS" ? "" : "opacity-70"}>🇦🇺 AUS {latest?.innings === 2 ? score : "Yet to bat"} {battingTeam === "AUS" ? "🏏 batting" : ""}</p>
            </div>
            <div className="flex items-end justify-between mt-3 gap-4">
              <div><p className="text-5xl sm:text-6xl font-black leading-none">{battingTeam} {score}</p>
              <p className="text-sm opacity-90 mt-1">Overs {overs} • CRR {runRate}{isChase ? ` • Target ${target} • Need ${runsNeeded} off ${ballsLeft} • RRR ${reqRate}` : ""}</p></div>
              <div className="text-right max-w-[45%]"><p className="text-[11px] uppercase tracking-widest opacity-70">Last Ball • AI Commentary</p>
              <p className="text-sm font-bold">{loading ? "Loading match..." : latest?.commentary || "Waiting for first ball..."}</p>
              <p className="text-[11px] opacity-70 mt-1">{latest ? `${latest.bowler} to ${latest.batsman} • ${latest.over}.${latest.ballInOver}` : ""}</p></div>
            </div>
            {latest?.result && <p className="bg-yellow-400 text-black font-black text-center rounded-xl py-2 mt-4">🏆 {latest.result} • Next match starting soon</p>}
            {latest?.status === "innings_break" && <p className="bg-black/40 font-bold text-center rounded-xl py-2 mt-4">Innings Break • AUS need {target} runs to win</p>}
            <div className="bg-black/30 rounded-2xl p-3 mt-4 text-sm space-y-1">
              <p>🏏 <b>{strikerName || "-"}*</b> {strikerStat.runs} ({strikerStat.balls}) • {nonStrikerName || "-"} {nonStat.runs} ({nonStat.balls})</p>
              <p>🎯 Bowling: <b>{latest?.bowler || "-"}</b> {bowlerStat ? `${Math.floor(bowlerStat.balls / 6)}.${bowlerStat.balls % 6}-${bowlerStat.runs}-${bowlerStat.wickets}` : ""} • {bowlingTeam} bowling</p>
            </div>
            <div className="flex gap-1.5 mt-4">{sorted.slice(0, 6).reverse().map(b => (
              <span key={b.seq} className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${b.isWicket ? "bg-red-500" : b.runs === 6 ? "bg-green-400 text-black" : b.runs === 4 ? "bg-yellow-300 text-black" : "bg-white/20"}`}>{b.isWicket ? "W" : b.runs}</span>))}
            </div>
            <button onClick={enableNotifications} className="text-xs bg-black/30 px-3 py-1.5 rounded-full mt-4">🔔 Wicket notifications</button>
          </section>
          {summary && <section className="bg-yellow-50 text-black rounded-2xl p-4"><p className="font-bold">✨ AI Innings Summary • {summary.team} {summary.score}</p><p className="text-sm whitespace-pre-line mt-1">{summary.summary}</p></section>}
          <section className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">📋 Scorecard • {battingTeam} Batting</p>
            <div className="mt-2 space-y-1 text-sm">
              {Object.values(batStats).map(p => <div key={p.name} className="flex justify-between border-b border-gray-100 py-1"><span>{p.name}{p.name === strikerName ? "*" : ""} {p.out ? "• out" : ""}</span><b>{p.runs} ({p.balls})</b></div>)}
              {!Object.keys(batStats).length && <p className="text-gray-500">{loading ? "Loading..." : "Waiting for first ball..."}</p>}
            </div>
            <p className="font-bold mt-4">🎯 {bowlingTeam} Bowling</p>
            <div className="mt-2 space-y-1 text-sm">{Object.values(bowlStats).map(p => (
              <div key={p.name} className="flex justify-between border-b border-gray-100 py-1"><span>{p.name}</span><b>{Math.floor(p.balls / 6)}.{p.balls % 6} overs • {p.runs} runs • {p.wickets} wkts</b></div>))}
            </div>
          </section>
          <section className="bg-white text-black rounded-2xl p-4 shadow">
            <p className="font-bold text-sm">🤖 Ask the Match</p>
            <div className="flex gap-2 mt-2">
              <input aria-label="Ask the match" value={askQ} onChange={e => setAskQ(e.target.value)} onKeyDown={e => e.key === "Enter" && askMatch()} className="border rounded-xl p-2.5 flex-1 text-sm min-w-0" placeholder="Who is the top scorer?" />
              <button onClick={voiceAsk} aria-label="Voice ask" className="bg-black text-white px-3 rounded-xl">{listening ? "🎙️..." : "🎤"}</button>
              <button onClick={askMatch} className="bg-purple-600 text-white px-4 rounded-xl font-bold text-sm">Ask</button>
            </div>
            {askLoading && <p className="text-xs text-gray-500 mt-2">Thinking...</p>}
            {askA && <p className="bg-purple-50 p-3 rounded-xl mt-2 text-sm" aria-live="polite"><b>Answer:</b> {askA}</p>}
          </section>
          <section className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">Ball-by-Ball Commentary</p>
            <div className="space-y-2 max-h-[500px] overflow-y-auto mt-3">
              {!sorted.length && <p className="text-sm text-gray-500">{loading ? "Loading commentary..." : "No balls yet"}</p>}
              {sorted.map(b => (
                <div key={b.seq} className={`flex gap-3 p-3 rounded-xl ${b.isWicket ? "bg-red-50" : b.runs === 6 ? "bg-green-50" : b.runs === 4 ? "bg-blue-50" : "bg-gray-50"}`}>
                  <span className={`w-10 h-10 shrink-0 rounded-full text-sm font-black flex items-center justify-center text-white ${b.isWicket ? "bg-red-500" : b.runs === 6 ? "bg-green-500" : b.runs === 4 ? "bg-blue-500" : "bg-black"}`}>{b.isWicket ? "W" : b.runs}</span>
                  <div><p className="font-bold text-sm">Inn{b.innings} {b.over}.{b.ballInOver} • {b.commentary}</p>
                  <p className="text-xs text-gray-500">{b.bowler} to {b.batsman} • {b.battingTeam} {b.totalRuns}/{b.totalWickets}</p></div>
                </div>))}
            </div>
          </section>
        </div>
        <div className="space-y-4">
          {!user ? (
            <section className="bg-white text-black rounded-2xl p-4 shadow">
              <p className="font-bold">{isSignup ? "Create account" : "Welcome back"}</p>
              {isSignup && <input aria-label="Name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 mt-3" placeholder="Your name" />}
              <input aria-label="Email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 mt-3" placeholder="Email" />
              <input aria-label="Password" autoComplete={isSignup ? "new-password" : "current-password"} type="password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && doAuth()} className="border rounded-xl p-2.5 w-full mb-2" placeholder="Password" />
              {authError && <p className="text-red-500 text-sm" role="alert">{authError}</p>}
              <div className="flex gap-2">
                <button onClick={doAuth} className="bg-black text-white flex-1 py-2.5 rounded-xl font-bold">{isSignup ? "Signup →" : "Login →"}</button>
                <button onClick={() => setIsSignup(!isSignup)} className="border flex-1 rounded-xl">{isSignup ? "Login" : "Signup"}</button>
              </div>
            </section>
          ) : (
            <section className="bg-white/10 border border-white/10 rounded-2xl px-4 py-3 flex justify-between gap-2">
              <p className="text-sm">Welcome, <b>{user.name}</b> {user.role === "admin" && <span className="bg-red-500 text-[10px] px-2 py-0.5 rounded-full">ADMIN</span>}</p>
              <p className="text-xs text-gray-400 truncate">{user.email}</p>
            </section>
          )}
          <section className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🔮 {matchFinished ? "Predictions closed" : `Predict ${nextOver + 1}th Over (${nextOver}.1-${nextOver}.6)`}</p>
            <p className="text-xs text-gray-500">Innings {innings} • 10 pts exact • 3 pts adjacent • Locked when over starts</p>
            <div className="grid grid-cols-3 gap-2 mt-3">{["0-5", "6-10", "11+"].map(b => (
              <button key={b} disabled={matchFinished} onClick={() => setBucket(b)} aria-pressed={bucket === b} className={`py-3 rounded-xl font-black border-2 disabled:opacity-40 ${bucket === b ? "bg-black text-white border-black" : "border-gray-200"}`}>{b}<span className="block text-[10px] opacity-70">runs</span></button>))}
            </div>
            <button disabled={matchFinished} onClick={submitPred} className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white py-3 rounded-xl font-bold mt-3 disabled:opacity-40">Predict {bucket} runs →</button>
            {predMsg && <p className="text-sm mt-2 text-center" aria-live="polite">{predMsg}</p>}
            {predictions.filter(p => p.scored && p.user === userName).slice(-1).map(p => (
              <div key={p.id} className="bg-green-50 border border-green-200 p-2.5 rounded-xl text-sm mt-3">✅ <b>{p.prediction}</b> • Actual {p.actualRuns} runs ({p.actualBucket}) • <b>+{p.points} pts</b></div>))}
            <div className="mt-3 space-y-2">{predictions.filter(p => !p.scored).slice(-5).reverse().map(p => (
              <div key={p.id} className="bg-yellow-50 p-2.5 rounded-xl text-sm"><b>{p.user}:</b> {p.prediction} • pending</div>))}
            </div>
          </section>
          <section className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🏆 Leaderboard</p>
            <div className="space-y-2 mt-3">
              {!board.length && <p className="text-sm text-gray-500">No predictions yet.</p>}
              {board.map((u, i) => <div key={u.user} className="flex justify-between p-3 rounded-xl bg-gray-50">
                <span className="font-bold text-sm">{i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`} {u.user}</span>
                <span className="text-sm font-black">{u.points} pts • {u.predictions} preds</span></div>)}
            </div>
          </section>
          <section className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">💬 Fan Chat</p>
            <div className="h-64 overflow-y-auto space-y-2 mt-3 bg-gray-50 rounded-xl p-3" aria-live="polite">
              {!chats.length && <p className="text-sm text-gray-400">No chats yet 👋</p>}
              {chats.map(c => <div key={c.id} className="bg-white p-2 rounded-lg text-sm"><b>{c.user}:</b> {c.message || c.text}</div>)}
            </div>
            {chatError && <p className="text-red-500 text-sm mt-2" role="alert">{chatError}</p>}
            <div className="flex gap-2 mt-2">
              <input aria-label="Chat message" value={chatText} onChange={e => setChatText(e.target.value)} onKeyDown={e => e.key === "Enter" && sendChat()} className="border rounded-xl p-2.5 flex-1 text-sm min-w-0" placeholder="Say something..." />
              <button onClick={sendChat} className="bg-green-600 text-white px-4 rounded-xl font-bold">Send</button>
            </div>
          </section>
          {user?.role === "admin" && (
            <section className="bg-white/10 border border-white/10 rounded-2xl p-4">
              <p className="font-bold text-sm">⚙️ Admin Panel</p>
              {stats && <p className="text-xs text-gray-300 mt-1">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}
              <button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-bold mt-2">Reset Match</button>
            </section>
          )}
        </div>
      </main>
      <p className="text-center text-[11px] text-gray-500 mt-6">Krikbuzz Live • IND vs AUS T20 • Real-time • PWA</p>
    </div>
  );
}