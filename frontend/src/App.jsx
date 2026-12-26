import { useEffect, useState, useRef } from "react";
const API = "https://krikbuzz-live-synb.onrender.com";
const WS_URL = "wss://krikbuzz-live-synb.onrender.com";
export default function App() {
  const [balls, setBalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const lastSeqRef = useRef(0);
  const [predictions, setPredictions] = useState([]);
  const [bucket, setBucket] = useState("6-10");
  const [predMsg, setPredMsg] = useState("");
  const [popup, setPopup] = useState(null);
  const [toast, setToast] = useState(null);
  const popupTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const seenScoredRef = useRef(null);
  const [chats, setChats] = useState([]);
  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState("");
  const [board, setBoard] = useState([]);
  const [stats, setStats] = useState(null);
  const [askQ, setAskQ] = useState("");
  const [askA, setAskA] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [wsStatus, setWsStatus] = useState("connecting...");
  const [summary, setSummary] = useState(null);
  const [listening, setListening] = useState(false);
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user") || "null"));
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [authError, setAuthError] = useState("");
  const userName = user?.name || "Guest";
  const showPopup = (p) => {
    setPopup(p);
    clearTimeout(popupTimerRef.current);
    popupTimerRef.current = setTimeout(() => setPopup(null), 3500);
  };
  const showToast = (t) => {
    setToast(t);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  };
  const showNotification = async (title, options) => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      if ("serviceWorker" in navigator) {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error("no sw")), 1500))
        ]);
        await reg.showNotification(title, options);
        return;
      }
      throw new Error("no sw");
    } catch {
      try { new Notification(title, options); } catch {}
    }
  };
  const doAuth = async () => {
    const url = isSignup ? `${API}/api/auth/signup` : `${API}/api/auth/login`;
    const body = isSignup ? { email, password, name } : { email, password };
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) { setAuthError(data.error || "failed"); return; }
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      setToken(data.token); setUser(data.user); setAuthError("");
    } catch { setAuthError("Server waking up, try again in 30 sec"); }
  };
  const logout = () => { localStorage.removeItem("token"); localStorage.removeItem("user"); setUser(null); setToken(""); };
  const resetMatch = async () => {
    if (!confirm("Reset match?")) return;
    if (!token) return alert("Login as admin first");
    const res = await fetch(`${API}/api/admin/reset/demo`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Not allowed. Logout and login again as admin.");
    alert("Match reset ✅ Refresh page");
    setBalls([]); setPredictions([]); setChats([]); setBoard([]); setSummary(null);
    lastSeqRef.current = 0; seenScoredRef.current = new Set();
  };
  useEffect(() => {
    fetch(`${API}/api/matches/demo/balls?since=0`)
      .then(r => r.json())
      .then(d => { if (d.balls?.length) { setBalls(d.balls); lastSeqRef.current = Math.max(lastSeqRef.current, d.balls[d.balls.length - 1].seq); localStorage.setItem("cachedBalls", JSON.stringify(d.balls)); } })
      .catch(() => { const c = JSON.parse(localStorage.getItem("cachedBalls") || "[]"); if (c.length) setBalls(c); })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    let ws, closed = false, retry = null;
    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${lastSeqRef.current}`);
      ws.onopen = () => setWsStatus("LIVE");
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data);
          if (m.type === "reset") { setBalls([]); setPredictions([]); setBoard([]); setSummary(null); }
          if (m.type === "ball") {
            const isNew = m.seq > lastSeqRef.current;
            setBalls(p => p.some(b => b.seq === m.seq) ? p : [...p, m]);
            if (isNew) lastSeqRef.current = m.seq;
            if (isNew && m.isWicket) {
              showPopup({ emoji: "🔴🏏", title: "WICKET!", sub: `${m.batsman} out`, detail: `${m.bowler} strikes • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "from-red-500 via-rose-600 to-red-800" });
              showNotification("🏏 WICKET!", { body: `${m.batsman} out • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, tag: `wicket-${m.seq}` });
            } else if (isNew && m.runs === 6) {
              showToast({ text: `🚀 SIX! ${m.batsman} • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "bg-green-500" });
            } else if (isNew && m.runs === 4) {
              showToast({ text: `🔥 FOUR! ${m.batsman} • ${m.battingTeam} ${m.totalRuns}/${m.totalWickets}`, cls: "bg-blue-600" });
            }
          }
          if (m.type === "commentary") setBalls(p => p.map(b => b.seq === m.seq ? { ...b, commentary: m.commentary } : b));
          if (m.type === "summary") setSummary(m.summary);
          if (m.type === "chat" && m.chat) setChats(p => p.some(c => c.id === m.chat.id) ? p : [...p, m.chat]);
        } catch {}
      };
      ws.onclose = () => { if (closed) return; setWsStatus("Reconnecting..."); retry = setTimeout(connect, 2000); };
    };
    const startTimer = setTimeout(connect, 1500);
    return () => { closed = true; clearTimeout(startTimer); clearTimeout(retry); if (ws) ws.close(); };
  }, []);
  useEffect(() => {
    const f = async () => {
      try {
        const [pr, ch] = await Promise.all([
          fetch(`${API}/api/matches/demo/predictions`).then(r => r.json()),
          fetch(`${API}/api/matches/demo/chat`).then(r => r.json())
        ]);
        setPredictions(Array.isArray(pr) ? pr : []);
        setChats(Array.isArray(ch) ? ch : []);
        const lb = await fetch(`${API}/api/matches/demo/leaderboard`).then(r => r.json());
        setBoard(Array.isArray(lb) ? lb : []);
        const st = await fetch(`${API}/api/admin/stats`).then(r => r.json());
        setStats(st);
      } catch {}
    };
    f(); const id = setInterval(f, 4000); return () => clearInterval(id);
  }, []);
  const latestMatchNo = balls.length ? Math.max(...balls.map(b => b.matchNo || 1)) : 1;
  const matchBalls = balls.filter(b => (b.matchNo || 1) === latestMatchNo);
  const sorted = [...matchBalls].sort((a, b) => b.seq - a.seq);
  const latest = sorted[0];
  const innings = latest?.nextInnings ?? latest?.innings ?? 1;
  const nextOver = latest?.nextOver ?? (latest ? latest.over + 1 : 0);
  const battingTeam = latest?.battingTeam || "IND";
  const bowlingTeam = latest?.bowlingTeam || "AUS";
  const score = latest ? `${latest.totalRuns}/${latest.totalWickets}` : "0/0";
  const overs = latest ? `${latest.over}.${latest.ballInOver}` : "0.0";
  const ballsBowled = latest ? latest.over * 6 + latest.ballInOver : 0;
  const runRate = ballsBowled > 0 ? (latest.totalRuns / (ballsBowled / 6)).toFixed(2) : "0.00";
  const target = latest?.target;
  const isChase = latest?.innings === 2 && target;
  const runsNeeded = isChase ? Math.max(target - latest.totalRuns, 0) : null;
  const ballsLeft = isChase ? 120 - ballsBowled : null;
  const reqRate = isChase && ballsLeft > 0 ? (runsNeeded / (ballsLeft / 6)).toFixed(2) : null;
  const firstInn = matchBalls.filter(b => b.innings === 1);
  const firstScore = firstInn.length ? `${firstInn[firstInn.length - 1].totalRuns}/${firstInn[firstInn.length - 1].totalWickets}` : null;
  const curBalls = matchBalls.filter(b => b.innings === (latest?.innings || 1));
  const batStats = {};
  curBalls.forEach(b => {
    batStats[b.batsman] = batStats[b.batsman] || { name: b.batsman, runs: 0, balls: 0, out: false };
    batStats[b.batsman].runs += b.runs; batStats[b.batsman].balls += 1;
    if (b.isWicket) batStats[b.batsman].out = true;
  });
  const bowlStats = {};
  curBalls.forEach(b => {
    bowlStats[b.bowler] = bowlStats[b.bowler] || { name: b.bowler, balls: 0, runs: 0, wickets: 0 };
    bowlStats[b.bowler].balls += 1; bowlStats[b.bowler].runs += b.runs;
    if (b.isWicket) bowlStats[b.bowler].wickets += 1;
  });
  const strikerName = latest?.displayStriker || latest?.batsman;
  const nonStrikerName = latest?.displayNonStriker || latest?.nonStriker;
  const strikerStat = batStats[strikerName] || { runs: 0, balls: 0 };
  const nonStat = batStats[nonStrikerName] || { runs: 0, balls: 0 };
  const bowlerStat = latest ? bowlStats[latest.bowler] : null;
  useEffect(() => { setPredMsg(""); }, [nextOver, innings, latestMatchNo]);
  useEffect(() => {
    const scored = predictions.filter(p => p.scored);
    if (seenScoredRef.current === null) { seenScoredRef.current = new Set(scored.map(p => p.id)); return; }
    const fresh = scored.find(p => !seenScoredRef.current.has(p.id) && p.user === userName);
    scored.forEach(p => seenScoredRef.current.add(p.id));
    if (fresh) {
      if (fresh.points === 10) showPopup({ emoji: "🎉🏆🎉", title: "Congratulations!", sub: "You have earned 10 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs`, cls: "from-yellow-400 via-pink-500 to-purple-600" });
      else if (fresh.points === 3) showPopup({ emoji: "😬👏", title: "So Close!", sub: "You earned 3 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs (${fresh.actualBucket})`, cls: "from-orange-400 via-amber-500 to-yellow-600" });
      else showPopup({ emoji: "😢💔", title: "Prediction Lost", sub: "Better luck next over • 0 points", detail: `${fresh.prediction} • Actual ${fresh.actualRuns} runs (${fresh.actualBucket})`, cls: "from-gray-600 via-slate-700 to-gray-900" });
    }
  }, [predictions, userName]);
  const submitPred = async () => {
    if (!token) return alert("Login to predict");
    setPredMsg("");
    const res = await fetch(`${API}/api/matches/demo/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ innings, over: nextOver, bucket })
    });
    const d = await res.json();
    if (!res.ok) { setPredMsg(d.error || "failed"); return; }
    setPredMsg(`✅ Predicted ${nextOver + 1}th Over (${nextOver}.1-${nextOver}.6): ${bucket} runs`);
  };
  const sendChat = async () => {
    if (!chatText.trim()) return;
    setChatError("");
    const res = await fetch(`${API}/api/matches/demo/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ user: userName, message: chatText, text: chatText })
    });
    const d = await res.json();
    if (res.status === 422) { setChatError("⛔ Blocked by moderation"); return; }
    if (res.status === 429) { setChatError("⏳ Slow down: 5 messages per 10 seconds"); return; }
    if (!res.ok) { setChatError(d.error || "failed"); return; }
    setChatText("");
  };
  const askMatch = async () => {
    if (!askQ.trim()) return;
    setAskLoading(true);
    try {
      const res = await fetch(`${API}/api/matches/demo/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: askQ }) });
      const d = await res.json();
      setAskA(d.answer || "No answer");
    } catch { setAskA("Server waking up, try again"); }
    setAskLoading(false);
  };
  const voiceAsk = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert("Voice not supported in this browser, use Chrome");
    const rec = new SR(); rec.lang = "en-IN"; setListening(true);
    rec.onresult = e => { setAskQ(e.results[0][0].transcript); setListening(false); };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };
  const enableNotifications = async () => {
    if (!("Notification" in window)) return alert("Notifications not supported");
    const p = await Notification.requestPermission();
    if (p !== "granted") return alert("Notifications blocked. Allow in browser site settings.");
    alert("Wicket notifications ON ✅");
    showNotification("🔔 Krikbuzz Live", { body: "Test notification working. You will get wicket alerts." });
    showToast({ text: "🔔 Notifications ON • Wicket popup enabled", cls: "bg-purple-600" });
  };
  return (
    <div className="min-h-screen bg-[#0f1226] text-white pb-10 font-sans">
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 w-full max-w-md">
          <div className={`${toast.cls} text-white font-black text-center px-5 py-3 rounded-full shadow-2xl animate-bounce text-sm`}>
            {toast.text}
          </div>
        </div>
      )}
      {popup && (
        <div onClick={() => setPopup(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label={popup.title}>
          <div className={`bg-gradient-to-br ${popup.cls} rounded-3xl p-8 text-center shadow-2xl animate-bounce max-w-sm w-full`}>
            <p className="text-6xl">{popup.emoji}</p>
            <p className="text-3xl font-black mt-3">{popup.title}</p>
            <p className="text-lg font-bold mt-2">{popup.sub}</p>
            <p className="text-sm opacity-90 mt-1">{popup.detail}</p>
            <p className="text-[11px] opacity-70 mt-4">Tap to close</p>
          </div>
        </div>
      )}
      <div className="sticky top-0 z-20 bg-[#0f1226]/95 backdrop-blur border-b border-white/10 px-4 py-3">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-2">
            <span className="text-2xl">🏏</span>
            <div>
              <p className="font-black text-lg leading-none">KRIKBUZZ <span className="text-yellow-400">LIVE</span></p>
              <p className="text-[11px] text-gray-400">India vs Australia • T20 • Demo Match</p>
            </div>
          </div>
          {user
            ? <button onClick={logout} className="text-xs bg-white/10 px-3 py-1.5 rounded-full">Hi, {user.name.split(" ")[0]} • Logout</button>
            : <span className="text-xs bg-red-500 px-2 py-1 rounded-full animate-pulse">● {wsStatus}</span>}
        </div>
      </div>
      <div className="max-w-6xl mx-auto px-4 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start pt-4">
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-3xl overflow-hidden bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 p-5 shadow-2xl">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs opacity-90 font-bold">IND vs AUS • T20 • {latest?.innings === 2 ? "2nd Innings" : "1st Innings"}</p>
                <p className="text-[11px] bg-black/30 inline-block px-2 py-0.5 rounded-full mt-1">● {latest?.status === "finished" ? "MATCH FINISHED" : latest?.status === "innings_break" ? "INNINGS BREAK" : wsStatus} • WebSocket</p>
              </div>
              <div className="bg-yellow-400 text-black text-xs font-black px-3 py-1 rounded-full">T20 • LIVE</div>
            </div>
            <div className="mt-4 space-y-1 text-sm font-bold">
              <p className={battingTeam === "IND" ? "text-white" : "opacity-70"}>🇮🇳 IND {latest?.innings === 1 ? score : (firstScore || "Yet to bat")} {battingTeam === "IND" ? "🏏 batting" : ""}</p>
              <p className={battingTeam === "AUS" ? "text-white" : "opacity-70"}>🇦🇺 AUS {latest?.innings === 2 ? score : "Yet to bat"} {battingTeam === "AUS" ? "🏏 batting" : ""}</p>
            </div>
            <div className="flex items-end justify-between mt-3 gap-4">
              <div>
                <p className="text-6xl font-black leading-none">{battingTeam} {score}</p>
                <p className="text-sm opacity-90 mt-1">Overs {overs} • CRR {runRate}{isChase ? ` • Target ${target} • Need ${runsNeeded} off ${ballsLeft} • RRR ${reqRate}` : ""}</p>
              </div>
              <div className="text-right max-w-[45%]">
                <p className="text-[11px] uppercase tracking-widest opacity-70">Last Ball • AI Commentary</p>
                <p className="text-sm font-bold">{loading ? "Loading match..." : latest?.commentary || "Waiting for first ball..."}</p>
                <p className="text-[11px] opacity-70 mt-1">{latest ? `${latest.bowler} to ${latest.batsman} • ${latest.over}.${latest.ballInOver}` : ""}</p>
              </div>
            </div>
            {latest?.result && <p className="bg-yellow-400 text-black font-black text-center rounded-xl py-2 mt-4">🏆 {latest.result} • Next match starting soon</p>}
            {latest?.status === "innings_break" && <p className="bg-black/40 font-bold text-center rounded-xl py-2 mt-4">Innings Break • AUS need {target} runs to win</p>}
            <div className="bg-black/30 rounded-2xl p-3 mt-4 text-sm space-y-1">
              <p>🏏 <b>{strikerName || "-"}*</b> {strikerStat.runs} ({strikerStat.balls}) &nbsp;•&nbsp; {nonStrikerName || "-"} {nonStat.runs} ({nonStat.balls})</p>
              <p>🎯 Bowling: <b>{latest?.bowler || "-"}</b> {bowlerStat ? `${Math.floor(bowlerStat.balls / 6)}.${bowlerStat.balls % 6}-${bowlerStat.runs}-${bowlerStat.wickets}` : ""} • {bowlingTeam} bowling</p>
            </div>
            <div className="flex gap-1.5 mt-4">
              {sorted.slice(0, 6).reverse().map(b => (
                <span key={b.seq} className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${b.isWicket ? "bg-red-500" : b.runs === 6 ? "bg-green-400 text-black" : b.runs === 4 ? "bg-yellow-300 text-black" : "bg-white/20"}`}>{b.isWicket ? "W" : b.runs}</span>
              ))}
            </div>
            <button onClick={enableNotifications} className="text-xs bg-black/30 px-3 py-1.5 rounded-full mt-4">🔔 Wicket notifications</button>
          </div>
          {summary && (
            <div className="bg-yellow-50 text-black rounded-2xl p-4">
              <p className="font-bold">✨ AI Innings Summary • {summary.team} {summary.score}</p>
              <p className="text-sm whitespace-pre-line mt-1">{summary.summary}</p>
            </div>
          )}
          <div className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">📋 Scorecard • {battingTeam} Batting</p>
            <div className="mt-2 space-y-1 text-sm">
              {Object.values(batStats).map(p => (
                <div key={p.name} className="flex justify-between border-b border-gray-100 py-1">
                  <span>{p.name}{p.name === strikerName ? "*" : ""} {p.out ? "• out" : ""}</span><b>{p.runs} ({p.balls})</b>
                </div>
              ))}
              {Object.keys(batStats).length === 0 && <p className="text-gray-500">{loading ? "Loading..." : "Waiting for first ball..."}</p>}
            </div>
            <p className="font-bold mt-4">🎯 {bowlingTeam} Bowling</p>
            <div className="mt-2 space-y-1 text-sm">
              {Object.values(bowlStats).map(p => (
                <div key={p.name} className="flex justify-between border-b border-gray-100 py-1">
                  <span>{p.name}</span><b>{Math.floor(p.balls / 6)}.{p.balls % 6} overs • {p.runs} runs • {p.wickets} wkts</b>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white text-black rounded-2xl p-4 shadow">
            <p className="font-bold text-sm">🤖 Ask the Match</p>
            <div className="flex gap-2 mt-2">
              <input aria-label="Ask the match" value={askQ} onChange={e => setAskQ(e.target.value)} onKeyDown={e => e.key === "Enter" && askMatch()} className="border rounded-xl p-2.5 flex-1 text-sm" placeholder="Who is the top scorer?" />
              <button onClick={voiceAsk} aria-label="Voice ask" className="bg-black text-white px-3 rounded-xl">{listening ? "🎙️..." : "🎤"}</button>
              <button onClick={askMatch} className="bg-purple-600 text-white px-4 rounded-xl font-bold text-sm">Ask</button>
            </div>
            {askLoading && <p className="text-xs text-gray-500 mt-2">Thinking...</p>}
            {askA && <p className="bg-purple-50 p-3 rounded-xl mt-2 text-sm"><b>Answer:</b> {askA}</p>}
          </div>
          <div className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">Ball-by-Ball Commentary</p>
            <div className="space-y-2 max-h-[500px] overflow-y-auto mt-3">
              {sorted.length === 0 && <p className="text-sm text-gray-500">{loading ? "Loading commentary..." : "No balls yet"}</p>}
              {sorted.map(b => (
                <div key={b.seq} className={`flex gap-3 p-3 rounded-xl ${b.isWicket ? "bg-red-50" : b.runs === 6 ? "bg-green-50" : b.runs === 4 ? "bg-blue-50" : "bg-gray-50"}`}>
                  <span className={`w-10 h-10 shrink-0 rounded-full text-sm font-black flex items-center justify-center text-white ${b.isWicket ? "bg-red-500" : b.runs === 6 ? "bg-green-500" : b.runs === 4 ? "bg-blue-500" : "bg-black"}`}>{b.isWicket ? "W" : b.runs}</span>
                  <div>
                    <p className="font-bold text-sm">Inn{b.innings} {b.over}.{b.ballInOver} • {b.commentary}</p>
                    <p className="text-xs text-gray-500">{b.bowler} to {b.batsman} • {b.battingTeam} {b.totalRuns}/{b.totalWickets}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-4">
          {!user ? (
            <div className="bg-white text-black rounded-2xl p-4 shadow">
              <p className="font-bold">{isSignup ? "Create account" : "Welcome back"}</p>
              {isSignup && <input aria-label="Name" value={name} onChange={e => setName(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 mt-3" placeholder="Your name" />}
              <input aria-label="Email" value={email} onChange={e => setEmail(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2 mt-3" placeholder="Email" />
              <input aria-label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)} className="border rounded-xl p-2.5 w-full mb-2" placeholder="Password" />
              {authError && <p className="text-red-500 text-sm">{authError}</p>}
              <div className="flex gap-2">
                <button onClick={doAuth} className="bg-black text-white flex-1 py-2.5 rounded-xl font-bold">{isSignup ? "Signup →" : "Login →"}</button>
                <button onClick={() => setIsSignup(!isSignup)} className="border flex-1 rounded-xl">{isSignup ? "Login" : "Signup"}</button>
              </div>
            </div>
          ) : (
            <div className="bg-white/10 border border-white/10 rounded-2xl px-4 py-3 flex justify-between">
              <p className="text-sm">Welcome, <b>{user.name}</b> {user.role === "admin" && <span className="bg-red-500 text-[10px] px-2 py-0.5 rounded-full">ADMIN</span>}</p>
              <p className="text-xs text-gray-400">{user.email}</p>
            </div>
          )}
          <div className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🔮 Predict {nextOver + 1}th Over ({nextOver}.1-{nextOver}.6)</p>
            <p className="text-xs text-gray-500">Innings {innings} • 10 pts exact • 3 pts adjacent • Locked when over starts</p>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {["0-5", "6-10", "11+"].map(b => (
                <button key={b} onClick={() => setBucket(b)} className={`py-3 rounded-xl font-black border-2 ${bucket === b ? "bg-black text-white border-black" : "border-gray-200"}`}>{b}<span className="block text-[10px] opacity-70">runs</span></button>
              ))}
            </div>
            <button onClick={submitPred} className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white py-3 rounded-xl font-bold mt-3">Predict {bucket} runs →</button>
            {predMsg && <p className="text-sm mt-2 text-center">{predMsg}</p>}
            {predictions.filter(p => p.scored && p.user === userName).slice(-1).map(p => (
              <div key={p.id} className="bg-green-50 border border-green-200 p-2.5 rounded-xl text-sm mt-3">✅ <b>{p.prediction}</b> • Actual {p.actualRuns} runs ({p.actualBucket}) • <b>+{p.points} pts</b></div>
            ))}
            <div className="mt-3 space-y-2">
              {predictions.filter(p => !p.scored).slice(-5).reverse().map(p => (
                <div key={p.id} className="bg-yellow-50 p-2.5 rounded-xl text-sm"><b>{p.user}:</b> {p.prediction} • pending</div>
              ))}
            </div>
          </div>
          <div className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">🏆 Leaderboard</p>
            <div className="space-y-2 mt-3">
              {board.length === 0 && <p className="text-sm text-gray-500">No predictions yet.</p>}
              {board.map((u, i) => (
                <div key={u.user} className="flex justify-between p-3 rounded-xl bg-gray-50">
                  <span className="font-bold text-sm">{i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`} {u.user}</span>
                  <span className="text-sm font-black">{u.points} pts • {u.predictions} preds</span>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white text-black rounded-2xl p-4">
            <p className="font-bold">💬 Fan Chat</p>
            <div className="h-64 overflow-y-auto space-y-2 mt-3 bg-gray-50 rounded-xl p-3">
              {chats.length === 0 && <p className="text-sm text-gray-400">No chats yet 👋</p>}
              {chats.map(c => (
                <div key={c.id} className="bg-white p-2 rounded-lg text-sm"><b>{c.user}:</b> {c.message || c.text}</div>
              ))}
            </div>
            {chatError && <p className="text-red-500 text-sm mt-2">{chatError}</p>}
            <div className="flex gap-2 mt-2">
              <input aria-label="Chat message" value={chatText} onChange={e => setChatText(e.target.value)} onKeyDown={e => e.key === "Enter" && sendChat()} className="border rounded-xl p-2.5 flex-1 text-sm" placeholder="Say something..." />
              <button onClick={sendChat} className="bg-green-600 text-white px-4 rounded-xl font-bold">Send</button>
            </div>
          </div>
          {user?.role === "admin" && (
            <div className="bg-white/10 border border-white/10 rounded-2xl p-4">
              <p className="font-bold text-sm">⚙️ Admin Panel</p>
              {stats && <p className="text-xs text-gray-300 mt-1">Users: {stats.totalUsers} • Predictions: {stats.totalPredictions} • Chats: {stats.totalChats} • Balls: {stats.totalBalls}</p>}
              <button onClick={resetMatch} className="bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-bold mt-2">Reset Match</button>
            </div>
          )}
        </div>
      </div>
      <p className="text-center text-[11px] text-gray-500 mt-6">Krikbuzz Live • IND vs AUS T20 • Real-time • PWA</p>
    </div>
  );
}