const API = process.env.API || "https://krikbuzz-live-synb.onrender.com";
let failures = 0;
const check = (name, ok) => { console.log(ok ? "PASS" : "FAIL", name); if (!ok) failures++; };
const json = async (path, options) => {
  const r = await fetch(`${API}${path}`, options);
  let body = null; try { body = await r.json(); } catch {}
  return { r, body };
};
const post = (path, body, token) => json(path, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body || {})
});

let { body: j } = await json("/api/health");
check("health", j?.status === "ok");
check("health score shape", typeof j?.score?.runRate === "number");

({ body: j } = await json("/api/matches"));
check("matches", Array.isArray(j) && j[0]?.id === "demo" && !!j[0]?.teams?.IND);

({ body: j } = await json("/api/matches/demo/balls?since=0"));
check("balls since", Array.isArray(j?.balls) && !!j?.score);

const email = `test${Date.now()}@test.com`;
({ body: j } = await post("/api/auth/signup", { email, password: "123456", name: "Tester" }));
check("signup fan token", !!j?.token && j?.user?.role === "fan");
const token = j?.token;

let out = await post("/api/matches/demo/simulate", {}, token);
check("simulate fan blocked 403", out.r.status === 403);

out = await post("/api/admin/reset/demo", {}, token);
check("reset fan blocked 403", out.r.status === 403);

out = await json("/api/admin/stats", { headers: { Authorization: `Bearer ${token}` } });
check("stats fan blocked 403", out.r.status === 403);

out = await post("/api/matches/demo/chat", { text: "stupid idiot" });
check("chat moderation 422", out.r.status === 422);

out = await post("/api/matches/demo/ask", { question: "what is the score?" });
check("ask answer", !!out.body?.answer);

out = await json("/api/matches/demo/leaderboard");
check("leaderboard", Array.isArray(out.body));

out = await post("/api/matches/demo/predictions", { innings: 1, over: 99, bucket: "6-10" }, token);
check("prediction invalid over blocked", out.r.status === 400);

console.log(failures ? `\n${failures} FAILURES` : "\nALL PASS");
process.exit(failures ? 1 : 0);