#!/usr/bin/env python3
"""Infinity Manager v3: server LAN con login, QR firmati e scontrini PDF."""
import base64, hashlib, hmac, json, os, re, secrets, socket, sqlite3, threading, time
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE)
PORT, ITER = 8080, 600_000
DB, STATE, KEY, OUT = "credenziali.db", "infinity_lan_state.json", "secret.key", "scontrini"
LOCK, SESSIONS, FAILS = threading.RLock(), {}, {}

def db(sql, args=()):
    c = sqlite3.connect(DB)
    with c:
        rows = c.execute(sql, args).fetchall()
    c.close()
    return rows

def set_pin(user, pin):
    salt = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, ITER)
    db("INSERT OR REPLACE INTO users VALUES (?,?,?)", (user.lower(), salt, h))

def check_pin(user, pin):
    r = db("SELECT salt, hash FROM users WHERE username=?", (user,))
    return bool(r) and hmac.compare_digest(r[0][1], hashlib.pbkdf2_hmac("sha256", pin.encode(), r[0][0], ITER))

DEFAULT_USERS = {"admin": ("OP1", "Admin"), "cassa1": ("OP2", "Cassiere"),
                 "sala1": ("OP3", "Cameriere"), "eventi": ("OP4", "Event Manager")}

def init():
    os.makedirs(OUT, exist_ok=True)
    db("CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, salt BLOB, hash BLOB)")
    if not db("SELECT 1 FROM users"):
        print("\n  PIN INIZIALI (annotali ora, non verranno più mostrati):")
        for u in DEFAULT_USERS:
            pin = f"{secrets.randbelow(10**6):06d}"
            set_pin(u, pin)
            print(f"    {u}: {pin}")
    if not os.path.exists(KEY):
        with open(KEY, "wb") as f:
            f.write(secrets.token_bytes(32))

def token(table_id):
    with open(KEY, "rb") as f:
        mac = hmac.new(f.read(), table_id.encode(), hashlib.sha256).digest()
    return table_id + "." + base64.urlsafe_b64encode(mac[:9]).decode()

def load():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"snapshot": None, "events": []}

def save(d):
    with open(STATE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(STATE + ".tmp", STATE)

def clean(s, n=60):
    return re.sub(r"[<>\"'`&\\\x00-\x1f]", "", str(s or "")).strip()[:n]

def table_of(d, k):
    tid = str(k).split(".")[0]
    if not hmac.compare_digest(str(k).encode(), token(tid).encode()):
        return None
    return next((t for t in (d["snapshot"] or {}).get("tables", []) if t["id"] == tid), None)

def add_event(d, kind, payload):
    d["events"] = (d["events"] + [{"id": "EVT-" + secrets.token_hex(8), "type": kind,
                    "payload": payload, "createdAt": int(time.time() * 1000)}])[-200:]
    save(d)

def make_pdf(path, lines):
    esc = lambda s: s.encode("cp1252", "replace").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
    height = 40 + 14 * len(lines)
    text = b"BT /F1 9 Tf 14 TL 14 %d Td " % (height - 26) + b"".join(b"(" + esc(l) + b") Tj T* " for l in lines) + b"ET"
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 260 %d]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>" % height,
            b"<</Length %d>>stream\n" % len(text) + text + b"\nendstream",
            b"<</Type/Font/Subtype/Type1/BaseFont/Courier/Encoding/WinAnsiEncoding>>"]
    out, pos = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        pos.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % p for p in pos)
    out += b"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % x
    with open(path, "wb") as f:
        f.write(out)

def new_order(d, t, body):
    name = clean(body.get("name"), 30)
    catalog = {c["id"]: c for c in d["snapshot"]["catalog"] if c.get("available", True)}
    items = []
    for i in body.get("items", [])[:40]:
        c, q = catalog.get(i.get("id")), i.get("qty")
        if not c or type(q) is not int or not 0 < q <= 50:
            raise ValueError("Articolo non disponibile")
        items.append({"id": c["id"], "name": c["name"], "qty": q, "price": c["price"], "note": clean(i.get("note"))})
    if not name or not items:
        raise ValueError("Nominativo o articoli mancanti")
    now = datetime.now()
    order = {"id": "ORD-" + secrets.token_hex(3).upper(), "tableId": t["id"], "tableName": f"{t['name']} - {name}",
             "customer": name, "area": t["area"], "items": items,
             "total": round(sum(i["qty"] * i["price"] for i in items), 2),
             "status": "pending", "timestamp": now.strftime("%H:%M"), "source": "QR_TAVOLO"}
    lines = ["INFINITY MANAGER", "Riepilogo ordine (non fiscale)", now.strftime("%d/%m/%Y %H:%M"),
             f"Ordine {order['id']}", f"{t['name']} - {name}", "-" * 42]
    for i in items:
        lines.append(f"{i['qty']:>2} x {i['name'][:26]:<26} {i['qty'] * i['price']:>8.2f}")
        if i["note"]:
            lines.append("     " + i["note"][:37])
    lines += ["-" * 42, f"{'TOTALE EUR':<32}{order['total']:>8.2f}"]
    make_pdf(os.path.join(OUT, f"{now:%Y%m%d_%H%M%S}_{order['id']}.pdf"), lines)
    add_event(d, "NEW_QR_ORDER", {"order": order})
    return order

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, data, code=200):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def session(self):
        s = SESSIONS.get(self.headers.get("X-Token", ""))
        if not s or s["exp"] < time.time():
            return None
        ops = (load()["snapshot"] or {}).get("operators", [])
        off = any(o["username"].lower() == s["user"] and o.get("active") is False for o in ops)
        return None if off else s

    def do_HEAD(self):
        self.send_error(404)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/ping":
            return self.reply({"ok": True, "ip": local_ip(), "port": PORT})
        if u.path == "/api/table":
            with LOCK:
                d = load()
                t = table_of(d, parse_qs(u.query).get("k", [""])[0])
                if not t:
                    return self.reply({"error": "QR non valido o cassa non ancora avviata"}, 403)
                s = d["snapshot"]
                done = set(s.get("processedEventIds", []))
                orders = s.get("qrOrders", []) + [e["payload"]["order"] for e in d["events"]
                         if e["type"] == "NEW_QR_ORDER" and e["id"] not in done]
                return self.reply({"table": t, "catalog": s["catalog"],
                                   "orders": [o for o in orders if o["tableId"] == t["id"] and o["status"] != "paid"]})
        if u.path in ("/api/sync", "/api/tokens"):
            if not self.session():
                return self.reply({"error": "Non autorizzato"}, 401)
            d = load()
            if u.path == "/api/sync":
                return self.reply(d)
            return self.reply({t["id"]: token(t["id"]) for t in (d["snapshot"] or {}).get("tables", [])})
        # Solo file web: database, chiave, stato e scontrini non sono scaricabili
        if u.path == "/":
            self.path = "/index.html"
        elif not re.fullmatch(r"/(css/|js/)?[\w-]+\.(html|css|js)", u.path):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            if not 0 < n <= 2_000_000:
                raise ValueError("Richiesta non valida")
            body = json.loads(self.rfile.read(n))
            with LOCK:
                self.route(urlparse(self.path).path, body)
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            self.reply({"error": str(e)}, 400)

    def route(self, path, body):
        d = load()
        if path == "/api/login":
            user, ip = str(body["username"]).strip().lower(), self.client_address[0]
            count, until = FAILS.get(ip, (0, 0))
            if until > time.time():
                return self.reply({"error": "Troppi tentativi, attendi 5 minuti"}, 429)
            ops = (d["snapshot"] or {}).get("operators", [])
            op = next((o for o in ops if o["username"].lower() == user), None)
            if not check_pin(user, str(body["pin"])) or (op and op.get("active") is False):
                FAILS[ip] = (count + 1, time.time() + 300 if count >= 4 else 0)
                return self.reply({"error": "Nome operatore o PIN non validi"}, 401)
            FAILS.pop(ip, None)
            opid, role = (op["id"], op["role"]) if op else DEFAULT_USERS[user]
            tk = secrets.token_urlsafe(32)
            SESSIONS[tk] = {"user": user, "role": role, "exp": time.time() + 12 * 3600}
            return self.reply({"token": tk, "opId": opid})
        if path in ("/api/order", "/api/alert"):
            t = table_of(d, body.get("k", ""))
            if not t:
                return self.reply({"error": "QR non valido per questo tavolo"}, 403)
            if path == "/api/order":
                return self.reply({"order": new_order(d, t, body)})
            add_event(d, "SERVICE_ALERT", {"alert": {"id": "ALT-" + secrets.token_hex(4), "tableId": t["id"],
                      "tableName": t["name"], "type": "bill" if body.get("type") == "bill" else "waiter",
                      "details": clean(body.get("details")), "timestamp": time.strftime("%H:%M"), "resolved": False}})
            return self.reply({"ok": True})
        s = self.session()
        if not s:
            return self.reply({"error": "Non autorizzato"}, 401)
        if path == "/api/event":
            d["events"] = (d["events"] + [body["event"]])[-200:]
            save(d)
        elif path == "/api/snapshot":
            snap = body["snapshot"]
            for o in snap.get("operators", []):
                pin = o.pop("pin", None)
                if pin and s["role"] == "Admin" and not db("SELECT 1 FROM users WHERE username=?", (o["username"].lower(),)):
                    set_pin(o["username"], str(pin))
            if s["role"] != "Admin" and d["snapshot"]:
                snap["operators"] = d["snapshot"]["operators"]
            d["snapshot"] = snap
            save(d)
        else:
            return self.reply({"error": "Non trovato"}, 404)
        self.reply({"ok": True})

def local_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"

if __name__ == "__main__":
    init()
    print(f"\n  Cassa:  http://localhost:{PORT}/index.html\n  Rete:   http://{local_ip()}:{PORT}/\n  I QR dei tavoli si aprono dal Backoffice.\n")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
