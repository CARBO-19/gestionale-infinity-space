#!/usr/bin/env python3
"""Infinity Manager v3: server LAN con login, QR firmati e scontrini PDF."""
import base64, hashlib, hmac, json, os, re, secrets, socket, sqlite3, threading, time, shutil, msvcrt, ssl
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE)
PORT, ITER = int(os.environ.get("INFINITY_PORT", "8081")), 600_000
TLS_CERT = os.environ.get("INFINITY_TLS_CERT", "")
TLS_KEY = os.environ.get("INFINITY_TLS_KEY", "")
REQUIRE_TLS = os.environ.get("INFINITY_REQUIRE_HTTPS", "0") == "1"
DB, STATE, KEY, OUT, BACKUPS = "credenziali.db", "infinity_lan_state.json", "secret.key", "scontrini", "backup"
LOCK, SESSIONS, FAILS = threading.RLock(), {}, {}
INSTANCE_LOCK = None
REQUEST_LIMITS = {}

def acquire_instance_lock():
    """Impedisce l'avvio di più server Infinity Manager sulla stessa macchina."""
    global INSTANCE_LOCK
    path = os.path.join(BASE, ".infinity_server.lock")
    INSTANCE_LOCK = open(path, "a+")
    INSTANCE_LOCK.seek(0)
    INSTANCE_LOCK.write("1")
    INSTANCE_LOCK.flush()
    INSTANCE_LOCK.seek(0)
    try:
        msvcrt.locking(INSTANCE_LOCK.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        print(f"Server già attivo: chiudi la vecchia istanza prima di usare la porta {PORT}.")
        raise SystemExit(1)

def allow_request(key, limit=120, window=60):
    now = time.time()
    recent = [t for t in REQUEST_LIMITS.get(key, []) if now - t < window]
    if len(recent) >= limit:
        REQUEST_LIMITS[key] = recent
        return False
    recent.append(now)
    REQUEST_LIMITS[key] = recent
    return True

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
    db("CREATE TABLE IF NOT EXISTS account_invites (token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, full_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, role TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)")
    if not db("SELECT 1 FROM users"):
        print("\n  PIN INIZIALI (annotali ora, non verranno più mostrati):")
        for u in DEFAULT_USERS:
            pin = f"{secrets.randbelow(10**6):06d}"
            set_pin(u, pin)
            print(f"    {u}: {pin}")
    if not os.path.exists(KEY):
        with open(KEY, "wb") as f:
            f.write(secrets.token_bytes(32))
    import_anagrafica_products()

def invite_hash(token_value):
    return hashlib.sha256(str(token_value).encode()).hexdigest()

def public_base_url():
    scheme = "https" if TLS_CERT and TLS_KEY else "http"
    return os.environ.get("INFINITY_PUBLIC_URL", f"{scheme}://{local_ip()}:{PORT}").rstrip("/")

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
    os.makedirs(BACKUPS, exist_ok=True)
    if os.path.exists(STATE):
        shutil.copy2(STATE, os.path.join(BACKUPS, f"infinity_lan_state_{int(time.time())}.json"))
        old = sorted((os.path.join(BACKUPS, f) for f in os.listdir(BACKUPS) if f.startswith("infinity_lan_state_") and f.endswith(".json")), key=os.path.getmtime)
        for path in old[:-30]:
            try: os.remove(path)
            except OSError: pass
    with open(STATE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(STATE + ".tmp", STATE)

def imported_category(name):
    value = name.upper()
    if any(x in value for x in ("CAFFE", "TE'", "TISANA", "CAPPUCC", "CORNET", "BRIOCHE", "MUFFIN", "DOLCE", "GELATO", "CROSTAT", "PASTICCIOT", "MARITOZZO")):
        return "Caffetteria & Colazione"
    if any(x in value for x in ("BIRRA", "PROSECCO", "VINO", "SPRITZ", "GIN", "COCKTAIL", "AMARO", "CAMPARI", "SODA", "COLA", "FANTA", "TONIC", "RED BULL", "MONSTER", "ACQUA")):
        return "Drink & Bar"
    if any(x in value for x in ("MENU GAME", "FLOOR", "VR", "GAMING")):
        return "Gaming & VR"
    return "Food & Extra"

def imported_emoji(name):
    value = name.upper()
    if any(x in value for x in ("CAFFE", "CAPPUCC", "ESPRESS", "GINSENG", "ORZO", "TE'", "TISANA", "CAMOMILLA", "INFUSO")): return "☕"
    if any(x in value for x in ("CORNET", "BRIOCHE", "MUFFIN", "CIAMBELLA", "CROSTAT", "PASTICCIOT", "MARITOZZO", "KRAPFEN", "DONUT", "BROWNIES", "SOUFFLE", "STRUDEL")): return "🥐"
    if any(x in value for x in ("BIRRA", "BECK", "MENABREA", "ICHNUSA", "CORONA", "HEINEKEN", "TUBORG", "RAFFO", "BJORN", "TENNENT", "PERONI", "NASTRO")): return "🍺"
    if any(x in value for x in ("VINO", "PROSECCO", "SPUMANTE")): return "🍷"
    if any(x in value for x in ("SPRITZ", "GIN ", "COCKTAIL", "NEGRONI", "RUM ", "CICCHETTO", "BITTER", "CAMPARI", "AMARO", "GRAPPA")): return "🍸"
    if any(x in value for x in ("COCA", "FANTA", "SODA", "CRODINO", "CEDRATA", "CHINOTTO", "TONIC", "RED BULL", "MONSTER", "SUCCO", "SPREMUTA", "ACQUA")): return "🥤"
    if any(x in value for x in ("PATATIN", "CROSTINI", "BRUSCHETT", "RUSTICI", "ROSTICC", "POPIZZE", "OLIVE", "SNACK", "NACHOS")): return "🍟"
    if any(x in value for x in ("PANINO", "PANINETTO", "TOAST", "PIADINA", "TRAMEZZ", "FLOOR")): return "🥪"
    if any(x in value for x in ("TAGLIERE", "APERITIVO", "PRIMO", "SECONDO", "MENU'", "MENU ", "INSALAT", "MACEDONIA", "PATATE")): return "🍽️"
    if any(x in value for x in ("GELATO", "MAGNUM", "LIUK", "CUCCIOLONE", "GHIACCIOLO", "FIOR DI FRAGOLA")): return "🍨"
    if any(x in value for x in ("KINDER", "MILKA", "TWIX", "MARS", "GOLEADOR", "VIVIDENT", "MENTOS", "FRISK", "BIG BABOL", "CHUPA", "CARAMEL")): return "🍫"
    if any(x in value for x in ("GAME", "GAMING", "VR")): return "🎮"
    if "TOO GOOD TO GO" in value: return "🎁"
    if "ACCENDINO" in value or "PERONCINO" in value: return "🔥"
    if "PENNA" in value or "PORTACHIAVI" in value: return "🎁"
    return "🍽️"

def import_anagrafica_products():
    """Importa una sola volta i prodotti dell'anagrafica nel catalogo condiviso."""
    path = os.path.join(BASE, "anagrafica.txt")
    if not os.path.exists(path):
        return
    d = load()
    snapshot = d.get("snapshot") or {}
    catalog = snapshot.get("catalog")
    if not isinstance(catalog, list):
        return
    existing_codes = {str(item.get("externalCode")) for item in catalog if item.get("externalCode")}
    existing_names = {str(item.get("name", "")).strip().casefold() for item in catalog}
    imported = 0
    with open(path, encoding="utf-8-sig") as source:
        for raw in source:
            fields = [part.strip() for part in raw.strip().split(";")]
            if len(fields) < 4:
                continue
            name, price_raw, vat_raw, code = fields[:4]
            if not name or not code:
                continue
            try:
                price = float(price_raw.replace(",", ".")) if price_raw else 0.0
                vat = float(vat_raw.replace("%", "").replace(",", ".")) if vat_raw else 0.0
            except ValueError:
                continue
            if code in existing_codes or name.casefold() in existing_names:
                continue
            catalog.append({"id": "ANA-" + code, "externalCode": code, "name": name, "category": imported_category(name), "price": round(price, 2), "cost": 0.0, "vatRate": vat, "emoji": imported_emoji(name), "veg": False, "available": price > 0, "desc": "Prodotto importato dall'anagrafica."})
            existing_codes.add(code); existing_names.add(name.casefold()); imported += 1
    financial_changed = False
    default_quantities = {"GS1": 2, "GS2": 2, "GS3": 4}
    for station in snapshot.get("gameStations", []) or []:
        if not isinstance(station.get("quantity"), (int, float)) or station.get("quantity", 0) < 1:
            station["quantity"] = default_quantities.get(station.get("id"), 1)
            financial_changed = True
    for transaction in snapshot.get("transactions", []) or []:
        if "cost" not in transaction:
            transaction["cost"] = 0.0
            financial_changed = True
    for item in catalog:
        if item.get("externalCode") and item.get("emoji") in (None, "🍽️"):
            item["emoji"] = imported_emoji(item.get("name", ""))
            financial_changed = True
        if "margin" not in transaction:
            transaction["margin"] = round(float(transaction.get("total", 0) or 0) - float(transaction.get("cost", 0) or 0), 2)
            financial_changed = True
    if imported or financial_changed:
        snapshot["catalog"] = catalog
        snapshot["lastUpdated"] = int(time.time() * 1000)
        d["snapshot"] = snapshot
        save(d)
        print(f"Importati {imported} prodotti da anagrafica.txt.")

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

def close_business_day(d):
    snapshot = d.get("snapshot") or {}
    open_qr_orders = [o for o in snapshot.get("qrOrders", []) if o.get("status") != "paid"]
    open_tables = [t for t in snapshot.get("tables", []) if (float(t.get("total", 0) or 0) > 0)]
    if open_qr_orders or open_tables:
        raise ValueError(f"Impossibile chiudere: ci sono {len(open_qr_orders)} comande o conti ancora aperti")
    day_number = max(1, int(d.get("dayNumber", 1) or 1))
    day_dir = os.path.join(OUT, str(day_number))
    os.makedirs(day_dir, exist_ok=True)
    transactions = snapshot.get("transactions", []) or []
    total = sum(float(t.get("total", 0) or 0) for t in transactions)
    cash = sum(float(t.get("total", 0) or 0) for t in transactions if t.get("method") == "Contanti")
    card = sum(float(t.get("total", 0) or 0) for t in transactions if t.get("method") == "POS Carta")
    costs = sum(float(t.get("cost", 0) or 0) for t in transactions)
    lines = ["INFINITY MANAGER", f"RESOCONTO GIORNATA {day_number}", datetime.now().strftime("Chiusura: %d/%m/%Y %H:%M"), "", f"Operazioni chiuse: {len(transactions)}", f"Totale incassato EUR: {total:.2f}", f"Contanti EUR: {cash:.2f}", f"POS Carta EUR: {card:.2f}", f"Costi registrati EUR: {costs:.2f}", f"Margine stimato EUR: {total - costs:.2f}", "", "DETTAGLIO OPERAZIONI", "-" * 54]
    for tx in transactions:
        lines.append(f"{tx.get('timestamp','--:--')} | {tx.get('tableName','Banco')[:22]:22} | {tx.get('method','--'):10} | EUR {float(tx.get('total',0) or 0):8.2f}")
    report_path = os.path.join(day_dir, f"resoconto_giornata_{day_number}.pdf")
    make_pdf(report_path, lines)
    for table in snapshot.get("tables", []) or []:
        table["total"] = 0
        table["occupiedSeats"] = 0
        if table.get("available", True) is not False:
            table["status"] = "free"
    snapshot["transactions"] = []
    snapshot["qrOrders"] = []
    snapshot["serviceAlerts"] = []
    snapshot["processedEventIds"] = []
    snapshot["auditLogs"] = [{"id": "LOG-" + secrets.token_hex(4), "time": datetime.now().strftime("%H:%M:%S"), "role": "Sistema", "module": "Chiusura giornata", "action": f"Giornata {day_number} chiusa e resoconto archiviato"}]
    snapshot["lastUpdated"] = int(time.time() * 1000)
    d["snapshot"] = snapshot
    d["events"] = []
    d["dayNumber"] = day_number + 1
    save(d)
    return report_path, snapshot, day_number

def open_orders(d):
    """Ordini non ancora pagati, compresi quelli ricevuti ma non ancora sincronizzati nel snapshot."""
    snapshot = d.get("snapshot") or {}
    orders = list(snapshot.get("qrOrders", []) or [])
    processed = set(snapshot.get("processedEventIds", []) or [])
    known = {o.get("id") for o in orders}
    for event in d.get("events", []) or []:
        if event.get("type") != "NEW_QR_ORDER" or event.get("id") in processed:
            continue
        order = (event.get("payload") or {}).get("order") or {}
        if order.get("id") not in known:
            orders.append(order)
            known.add(order.get("id"))
    return [o for o in orders if o.get("status") != "paid"]

def max_quantity_for_item(item, snapshot, reserved_orders=None):
    """Calcola quante porzioni restano ordinabili in base alle ricette associate."""
    links = item.get("ingredients", []) or []
    if not links:
        return None
    inventory = {str(i.get("id")): float(i.get("stock", 0) or 0) for i in snapshot.get("inventory", [])}
    reserved = {str(i.get("id")): 0.0 for i in snapshot.get("inventory", [])}
    catalog = {str(c.get("id")): c for c in snapshot.get("catalog", [])}
    for order in reserved_orders or []:
        for line in order.get("items", []) or []:
            recipe = catalog.get(str(line.get("id")), {})
            for link in recipe.get("ingredients", []) or []:
                inv_id = str(link.get("inventoryId", ""))
                try:
                    reserved[inv_id] += max(0, int(line.get("qty", 0) or 0)) * max(0, float(link.get("qty", 0) or 0))
                except (TypeError, ValueError):
                    continue
    limits = []
    for link in links:
        try:
            inv_id = str(link.get("inventoryId", ""))
            required = float(link.get("qty", 0) or 0)
            if inv_id not in inventory or required <= 0:
                return 0
            limits.append(int(max(0, (inventory[inv_id] - reserved.get(inv_id, 0)) // required)))
        except (TypeError, ValueError):
            return 0
    return max(0, min(limits) if limits else 0)

def new_order(d, t, body):
    if t.get("available", True) is False:
        raise ValueError("Questa postazione non è disponibile")
    name = clean(body.get("name"), 30)
    snapshot = d["snapshot"]
    catalog = {c["id"]: c for c in catalog_for_customer(snapshot, open_orders(d)) if c.get("available", True)}
    items = []
    for i in body.get("items", [])[:40]:
        c, q = catalog.get(i.get("id")), i.get("qty")
        if not c or type(q) is not int or q <= 0:
            raise ValueError("Articolo non disponibile")
        if c.get("maxQty") is not None and q > int(c.get("maxQty", 0)):
            raise ValueError(f"Quantità massima disponibile per {c.get('name', 'questo piatto')}: {int(c.get('maxQty', 0))}")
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

def catalog_for_customer(snapshot, reserved_orders=None):
    inventory = snapshot.get("inventory", [])
    def has_stock(link):
        try:
            required = max(0, float(link.get("qty", 0) or 0))
            stock = next((float(i.get("stock", 0) or 0) for i in inventory if i.get("id") == link.get("inventoryId")), None)
            return stock is not None and stock >= required
        except (TypeError, ValueError):
            return False
    result = []
    for item in snapshot.get("catalog", []):
        copy = dict(item)
        links = item.get("ingredients", [])
        copy["maxQty"] = max_quantity_for_item(item, snapshot, reserved_orders)
        if copy.get("available", True) and links:
            copy["available"] = copy["maxQty"] > 0 and all(has_stock(link) for link in links)
        result.append(copy)
    return result

class Handler(SimpleHTTPRequestHandler):
    server_version = "InfinityManager"
    sys_version = ""

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        if getattr(self.server, "is_tls", False):
            self.send_header("Strict-Transport-Security", "max-age=31536000")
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
        u = urlparse(self.path)
        if u.path == "/":
            self.path = "/index.html"
        elif not re.fullmatch(r"/(css/|js/)?[\w-]+\.(html|css|js)|/img/[\w.-]+\.(png|jpg|jpeg|jfif|svg|webp)", u.path, re.IGNORECASE):
            return self.send_error(404)
        return super().do_HEAD()

    def do_GET(self):
        u = urlparse(self.path)
        if not allow_request(f"GET:{self.client_address[0]}"):
            return self.reply({"error": "Troppe richieste, riprova tra poco"}, 429)
        if u.path == "/api/ping":
            return self.reply({"ok": True, "ip": local_ip(), "port": PORT})
        if u.path == "/api/time":
            return self.reply({"now": int(time.time() * 1000), "iso": datetime.now().isoformat(timespec="seconds")})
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
                return self.reply({"table": t, "catalog": catalog_for_customer(s, open_orders(d)),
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
        elif not re.fullmatch(r"/(css/|js/)?[\w-]+\.(html|css|js)|/img/[\w.-]+\.(png|jpg|jpeg|jfif|svg|webp)", u.path, re.IGNORECASE):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        try:
            if not allow_request(f"POST:{self.client_address[0]}", 60):
                return self.reply({"error": "Troppe richieste, riprova tra poco"}, 429)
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
        if path == "/api/activate-account":
            token_value = str(body.get("token", ""))
            username = clean(body.get("username"), 40).lower()
            pin = str(body.get("pin", "")).strip()
            if not token_value or len(pin) < 6 or not re.fullmatch(r"[A-Za-z0-9._-]{3,40}", username):
                return self.reply({"error": "Dati di attivazione non validi"}, 400)
            invite = db("SELECT username, full_name, role, expires_at, used_at FROM account_invites WHERE token_hash=?", (invite_hash(token_value),))
            if not invite or invite[0][4] or invite[0][3] < int(time.time()):
                return self.reply({"error": "Link scaduto, già usato o non valido"}, 400)
            if invite[0][0] != username:
                return self.reply({"error": "Username non corrispondente all’invito"}, 400)
            set_pin(username, pin)
            snapshot = d.get("snapshot") or {}
            for op in snapshot.get("operators", []):
                if op.get("username", "").lower() == username:
                    op["active"] = True
                    op["status"] = "active"
                    op["credentialsSetAt"] = int(time.time() * 1000)
            d["snapshot"] = snapshot
            save(d)
            db("UPDATE account_invites SET used_at=? WHERE token_hash=?", (int(time.time()), invite_hash(token_value)))
            return self.reply({"ok": True, "username": username})
        if path == "/api/verify-email":
            email = str(body.get("email", "")).strip().lower()
            if not valid_email(email):
                return self.reply({"valid": False, "error": "Formato email non valido"}, 400)
            domain = email.rsplit("@", 1)[1]
            try:
                socket.gethostbyname(domain)
            except OSError:
                return self.reply({"valid": False, "error": "Dominio email non raggiungibile"}, 400)
            return self.reply({"valid": True, "domain": domain})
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
            if t.get("available", True) is False:
                return self.reply({"error": "Questa postazione non è disponibile"}, 409)
            if path == "/api/order":
                return self.reply({"order": new_order(d, t, body)})
            add_event(d, "SERVICE_ALERT", {"alert": {"id": "ALT-" + secrets.token_hex(4), "tableId": t["id"],
                      "tableName": t["name"], "type": "bill" if body.get("type") == "bill" else "waiter",
                      "details": clean(body.get("details")), "timestamp": time.strftime("%H:%M"), "resolved": False}})
            return self.reply({"ok": True})
        s = self.session()
        if not s:
            return self.reply({"error": "Non autorizzato"}, 401)
        if path == "/api/operator-invite":
            if s["role"] != "Admin":
                return self.reply({"error": "Solo Admin"}, 403)
            username = clean(body.get("username"), 40).lower()
            full_name = clean(body.get("fullName"), 100)
            email = str(body.get("email", "")).strip().lower()
            phone = clean(body.get("phone"), 30)
            role = clean(body.get("role"), 40)
            if not username or not full_name or not valid_email(email) or not role:
                return self.reply({"error": "Dati account incompleti"}, 400)
            if db("SELECT 1 FROM users WHERE username=?", (username,)) or db("SELECT 1 FROM account_invites WHERE username=? AND used_at IS NULL AND expires_at>?", (username, int(time.time()))):
                return self.reply({"error": "Esiste già un account o un invito attivo per questo username"}, 409)
            raw_token = secrets.token_urlsafe(32)
            db("INSERT INTO account_invites VALUES (?,?,?,?,?,?,?,NULL)", (invite_hash(raw_token), username, full_name, email, phone, role, int(time.time()) + 86400))
            invite_url = public_base_url() + "/attiva_account.html?token=" + raw_token + "&username=" + username
            return self.reply({"ok": True, "inviteUrl": invite_url, "email": email, "mailto": "mailto:" + email + "?subject=Attiva%20account%20Infinity%20Manager&body=" + invite_url})
        if path == "/api/regenerate-tokens":
            if s["role"] != "Admin":
                return self.reply({"error": "Solo Admin"}, 403)
            # I QR sono stampati sui tavoli: questa API aggiorna solo la vista
            # e non modifica mai la chiave o i token già stampati.
            return self.reply({"ok": True, "static": True})
        if path == "/api/close-day":
            if s["role"] != "Admin":
                return self.reply({"error": "Solo Admin"}, 403)
            try:
                report_path, snapshot, day_number = close_business_day(d)
            except ValueError as exc:
                return self.reply({"error": str(exc)}, 409)
            return self.reply({"ok": True, "dayNumber": day_number, "report": os.path.relpath(report_path, BASE).replace(os.sep, "/"), "snapshot": snapshot})
        if path == "/api/event":
            event = body.get("event") or {}
            event_type = event.get("type")
            if event_type == "CATALOG_UPDATE" and s["role"] != "Admin":
                return self.reply({"error": "Solo Admin può modificare il catalogo"}, 403)
            if event_type == "POS_CHECKOUT" and s["role"] not in ("Admin", "Cassiere"):
                return self.reply({"error": "Operatore non autorizzato all'incasso"}, 403)
            if event_type not in {"ALERT_RESOLVED", "ORDER_STATUS_UPDATE", "TABLE_UPDATE", "POS_CHECKOUT", "CATALOG_UPDATE", "NEW_QR_ORDER", "SERVICE_ALERT"}:
                return self.reply({"error": "Evento non autorizzato"}, 400)
            d["events"] = (d["events"] + [event])[-200:]
            save(d)
        elif path == "/api/operator-delete":
            if s["role"] != "Admin":
                return self.reply({"error": "Solo Admin"}, 403)
            username = str(body.get("username", "")).strip().lower()
            if not username or username == "admin":
                return self.reply({"error": "Account non eliminabile"}, 400)
            db("DELETE FROM users WHERE username=?", (username,))
            db("DELETE FROM account_invites WHERE username=?", (username,))
            snapshot = d.get("snapshot") or {}
            operators = snapshot.get("operators", []) or []
            removed = [op for op in operators if str(op.get("username", "")).strip().lower() == username]
            snapshot["operators"] = [op for op in operators if str(op.get("username", "")).strip().lower() != username]
            if removed:
                snapshot.setdefault("auditLogs", []).insert(0, {
                    "id": "LOG-" + secrets.token_hex(4),
                    "time": datetime.now().strftime("%H:%M:%S"),
                    "role": "Sistema",
                    "module": "Sicurezza",
                    "action": f"Account operatore '{username}' eliminato dall'Amministratore"
                })
                snapshot["lastUpdated"] = int(time.time() * 1000)
                d["snapshot"] = snapshot
                save(d)
            SESSIONS_copy = [k for k, v in SESSIONS.items() if v.get("user") == username]
            for key in SESSIONS_copy:
                SESSIONS.pop(key, None)
            return self.reply({"ok": True, "removed": bool(removed)})
        elif path == "/api/snapshot":
            snap = body["snapshot"]
            for o in snap.get("operators", []):
                pin = o.pop("pin", None)
                if pin and s["role"] == "Admin" and not db("SELECT 1 FROM users WHERE username=?", (o["username"].lower(),)):
                    set_pin(o["username"], str(pin))
            if s["role"] != "Admin" and d["snapshot"]:
                # Gli operatori sincronizzano gli eventi, ma non possono sostituire
                # il database condiviso con uno snapshot modificato dal browser.
                snap = d["snapshot"]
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

def valid_email(value):
    value = str(value or "").strip().lower()
    return bool(re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+", value))

if __name__ == "__main__":
    acquire_instance_lock()
    init()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    scheme = "http"
    if TLS_CERT and TLS_KEY:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(TLS_CERT, TLS_KEY)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        server.is_tls = True
        scheme = "https"
    elif REQUIRE_TLS:
        print("HTTPS obbligatorio ma certificato o chiave mancanti. Server non avviato.")
        raise SystemExit(1)
    print(f"\n  Cassa:  {scheme}://localhost:{PORT}/index.html\n  Rete:   {scheme}://{local_ip()}:{PORT}/\n  I QR dei tavoli si aprono dal Backoffice.\n")
    server.serve_forever()
