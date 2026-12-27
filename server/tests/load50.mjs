import WebSocket from "ws";
const url = "wss://krikbuzz-live-synb.onrender.com/ws?matchId=demo&since=999999999";
const times = [];
await Promise.all(Array.from({length:50}, () => new Promise((res) => {
  const ws = new WebSocket(url);
  ws.on("message", (d) => { const m = JSON.parse(d); if (m.type === "ball") { times.push(Date.now()); ws.close(); res(); } });
  ws.on("error", res);
  setTimeout(res, 20000);
})));
console.log("clients got ball:", times.length, "spread ms:", Math.max(...times) - Math.min(...times));
