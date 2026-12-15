'use strict';
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { WebSocketServer } = require('ws');
const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY;
const FILE = path.join(__dirname, 'insects.json');
const TIME_ZONE = process.env.MEADOW_TIME_ZONE || 'Europe/Brussels';
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
function dayKey(ts = Date.now()) {
    const parts = Object.fromEntries(dayFormatter.formatToParts(new Date(ts)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
}
function queuePrint(item) {
    const file = path.join(os.tmpdir(), `insectenwei-${process.pid}-${item.id}.png`);
    const data = Buffer.from(item.img.slice('data:image/png;base64,'.length), 'base64');
    fs.writeFile(file, data, err => {
        if (err) { console.error('Printbestand:', err); return }
        const args = [];
        if (process.env.PRINTER_NAME) args.push('-d', process.env.PRINTER_NAME);
        args.push(file);
        execFile('lp', args, { timeout: 15000 }, (error, stdout) => {
            fs.unlink(file, () => { });
            if (error) console.error('Afdrukken mislukt:', error.message);
            else console.log('Insect naar printer gestuurd:', item.code, stdout.trim());
        });
    });
}
let items = [];
try { const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (Array.isArray(parsed)) items = parsed } catch { }
let nextId = items.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
let timer;
function save() { clearTimeout(timer); timer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(items), err => { if (err) console.error(err) }), 200) }
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 700000 });
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)) };
const broadcast = msg => wss.clients.forEach(ws => send(ws, msg));
let activeDay = dayKey();
function resetForNewDay() {
    const today = dayKey();
    if (today !== activeDay) {
        activeDay = today;
        items = [];
        broadcast({ type: 'clear' });
        save();
        console.log('Nieuwe dag in ' + TIME_ZONE + ': insectenwei leeggemaakt (' + today + ')');
    }
}
// Also remove yesterday's insects when the server starts after midnight.
const currentDay = dayKey();
items = items.filter(x => Number.isFinite(x.ts) && dayKey(x.ts) === currentDay);
// Persist startup cleanup so old insects cannot return after a restart.
save();
// Check the local midnight rollover frequently, even with no visitors connected.
setInterval(resetForNewDay, 1000).unref();
app.get('/', (_, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/style.css', (_, res) => res.sendFile(path.join(__dirname, 'style.css')));
app.get('/print/:id', (req, res) => {
    resetForNewDay();
    const item = items.find(x => x.id === req.params.id);
    if (!item) return res.status(404).send('Insect niet gevonden');
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    res.type('html').send(`<!doctype html><html lang="nl"><meta charset="utf-8"><title>Insect ${esc(item.code)}</title><style>body{font-family:system-ui;text-align:center;background:#f8f5ed;color:#26334b;padding:30px}img{max-width:min(90vw,500px);width:100%}h1{font-size:32px}small{display:block;margin:18px}@media print{button{display:none}body{background:white}}</style><h1>${esc(item.name)}</h1><img src="${item.img}" alt="Zelfgemaakt insect"><small>Insectenwei · ${esc(item.code)}</small><button onclick="print()">Afdrukken</button></html>`);
});
wss.on('connection', ws => {
    resetForNewDay();
    send(ws, { type: 'init', items });
    ws.on('message', raw => {
        resetForNewDay();
        let m; try { m = JSON.parse(raw.toString()) } catch { return }
        if (m.type === 'add') {
            if (typeof m.img !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(m.img) || m.img.length > 450000) return;
            const id = String(nextId++);
            const name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) || 'Mijn fantasie-insect' : 'Mijn fantasie-insect';
            const item = { id, code: 'INS-' + id.padStart(5, '0'), name, img: m.img, ts: Date.now(), flying: !!m.flying };
            items.push(item); broadcast({ type: 'add', item });
            while (items.length > 80) { const old = items.shift(); broadcast({ type: 'remove', id: old.id }) }
            save(); send(ws, { type: 'saved', id, code: item.code });
            if (m.print === true) queuePrint(item);
        } else if (m.type === 'clear') {
            if (!ADMIN_KEY || m.key !== ADMIN_KEY) return;
            items = []; broadcast({ type: 'clear' }); save();
        }
    });
});
server.listen(PORT, () => console.log('Insectenwei: http://localhost:' + PORT + ' | daggrens: ' + TIME_ZONE));
