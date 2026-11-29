// Vlinderwei: kleine Node.js-server (Express + WebSocket)
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "vlinder"; // wachtwoord voor "Alles wissen"
const FILE = path.join(__dirname, "butterflies.json");
const MAX = 80; // maximaal aantal vlinders

let list = [];
try { list = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) {}
let nextId = list.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;

let timer;
const save = () => {
  clearTimeout(timer);
  timer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(list), () => {}), 500);
};

const app = express();
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use(express.static(__dirname, {
  index: false,
  dotfiles: "deny"
}));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 600000 });

const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const all = (m) => wss.clients.forEach((c) => send(c, m));

function removeById(id) {
  const i = list.findIndex((b) => b.id === id);
  if (i < 0) return;
  list.splice(i, 1);
  all({ type: "remove", id });
  save();
}

wss.on("connection", (ws) => {
  send(ws, { type: "init", items: list });
  ws.on("message", (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.type === "add") {
      const img = m.img;
      if (typeof img !== "string" || !img.startsWith("data:image/png;base64,") || img.length > 400000) return;
      const item = { id: String(nextId++), img, ts: Date.now() };
      list.push(item);
      all({ type: "add", item });
      while (list.length > MAX) removeById(list[0].id);
      save();
    } else if (m.type === "delete") {
      if (m.key !== ADMIN_KEY) return;
      removeById(String(m.id));
    }
  });
});

server.listen(PORT, () => console.log("Vlinderwei draait op http://localhost:" + PORT));
