
  let syncEngine = null;
  let appState = getDefaultState();
  let activeTableId = "";
  let selectedCategory = "Tutti";
  let vegOnly = false;
  let cart = [];
  let modalItem = null;
  let modalQty = 1;
  let billSplitMode = "Unico";
  let billPeople = 2;

  function showToast(htmlText) {
    const box = document.getElementById("toastBox");
    document.getElementById("toastMsg").innerHTML = htmlText;
    box.classList.remove("hidden");
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => box.classList.add("hidden"), 3000);
  }

  function getActiveTable() {
    return appState.tables.find(t => t.id === activeTableId) || appState.tables[0];
  }

  function renderHeader() {
    const tbl = getActiveTable();
    activeTableId = tbl.id;
    document.getElementById("activeTableLabel").textContent = `${tbl.name} (${tbl.id})`;
    document.getElementById("areaSubtitle").textContent = `Area: ${tbl.area} • Posti: ${tbl.seats}`;

    const tableOrders = appState.qrOrders.filter(o => o.tableId === tbl.id && o.status !== "paid");
    document.getElementById("sentCountBadge").textContent = `${tableOrders.length} ordin${tableOrders.length === 1 ? "e" : "i"}`;
  }

  function renderCategories() {
    const cats = ["Tutti", ...new Set(appState.catalog.map(i => i.category))];
    if (!cats.includes(selectedCategory)) selectedCategory = "Tutti";
    const container = document.getElementById("categoryTabs");
    container.innerHTML = cats.map(c => {
      const active = c === selectedCategory;
      return `<button onclick="selectCategory('${c}')" class="flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
        active ? "bg-indigo-600 text-white shadow-md shadow-indigo-950" : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-white"
      }">${c}</button>`;
    }).join("");
  }

  function selectCategory(cat) {
    selectedCategory = cat;
    renderCategories();
    renderMenu();
  }

  function toggleVeg() {
    vegOnly = !vegOnly;
    const btn = document.getElementById("vegToggleBtn");
    btn.className = vegOnly
      ? "px-3 py-2 rounded-xl border border-emerald-500 bg-emerald-500/20 text-xs font-bold text-emerald-300 flex items-center gap-1 transition"
      : "px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 text-xs font-semibold text-slate-300 flex items-center gap-1 transition";
    renderMenu();
  }

  function getItemMaxQty(itemId) {
    const item = appState.catalog.find(i => i.id === itemId);
    const serverMax = Number(item && item.maxQty);
    const max = item && item.maxQty === null ? Number.MAX_SAFE_INTEGER : (Number.isFinite(serverMax) ? Math.max(0, Math.floor(serverMax)) : Number.MAX_SAFE_INTEGER);
    const alreadyInCart = cart.filter(c => c.id === itemId).reduce((s, c) => s + c.qty, 0);
    return Math.max(0, max - alreadyInCart);
  }

  function renderMenu() {
    const query = document.getElementById("searchInput").value.trim().toLowerCase();
    const filtered = appState.catalog.filter(item => {
      if (selectedCategory !== "Tutti" && item.category !== selectedCategory) return false;
      if (vegOnly && !item.veg) return false;
      if (query && !item.name.toLowerCase().includes(query) && !item.desc.toLowerCase().includes(query)) return false;
      return true;
    });

    const list = document.getElementById("menuList");
    if (filtered.length === 0) {
      list.innerHTML = `<div class="text-center py-12 text-slate-500 text-sm">Nessun prodotto trovato con questi filtri.</div>`;
      return;
    }

    list.innerHTML = filtered.map(item => {
      const hasQuantityLimit = item.maxQty !== null && Number.isFinite(Number(item.maxQty));
      const maxQty = hasQuantityLimit ? Math.max(0, Math.floor(Number(item.maxQty))) : Number.MAX_SAFE_INTEGER;
      const isAvail = item.available !== false && maxQty > 0;
      const inCartQty = cart.filter(c => c.id === item.id).reduce((s, c) => s + c.qty, 0);
      return `
        <div onclick="${isAvail ? `openItemModal('${item.id}')` : `showToast('⚠️ Questo piatto è momentaneamente esaurito')`}"
             class="bg-slate-900/90 ${isAvail ? 'hover:bg-slate-800/90 active:scale-[0.99] cursor-pointer' : 'opacity-55 cursor-not-allowed'} transition border border-slate-800 rounded-2xl p-3.5 flex items-center gap-3.5">
          <div class="w-14 h-14 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center text-3xl flex-shrink-0">
            ${item.emoji}
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="text-[10px] font-semibold uppercase tracking-wider text-indigo-400">${item.category}</span>
              ${item.veg ? '<span class="text-[10px] bg-emerald-500/15 text-emerald-400 px-1.5 py-0.5 rounded font-semibold">🌱 Veg</span>' : ''}
              ${!isAvail ? '<span class="text-[10px] bg-rose-500/20 text-rose-300 px-1.5 py-0.5 rounded font-bold">Non disponibile</span>' : hasQuantityLimit ? `<span class="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded font-bold">Max ${maxQty}</span>` : ''}
            </div>
            <h3 class="font-bold text-sm text-white truncate mt-0.5">${item.name}</h3>
            <p class="text-xs text-slate-400 line-clamp-2 mt-0.5 leading-snug">${item.desc}</p>
            <div class="flex items-center justify-between mt-2">
              <span class="font-extrabold text-sm text-white">€ ${item.price.toFixed(2)}</span>
              ${isAvail ? `
                <span class="px-3 py-1 rounded-xl text-xs font-bold ${
                  inCartQty > 0 ? "bg-emerald-600 text-white" : "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30"
                }">
                  ${inCartQty > 0 ? `Nel carrello (${inCartQty})` : "+ Aggiungi"}
                </span>
              ` : `<span class="px-3 py-1 rounded-xl text-xs font-bold bg-slate-800 text-slate-500">Non disponibile</span>`}
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  function openItemModal(itemId) {
    modalItem = appState.catalog.find(i => i.id === itemId);
    if (!modalItem || modalItem.available === false || getItemMaxQty(itemId) <= 0) {
      showToast("⚠️ Quantità non disponibile per questo piatto");
      return;
    }
    modalQty = 1;
    document.getElementById("modalEmoji").textContent = modalItem.emoji;
    document.getElementById("modalTitle").textContent = modalItem.name;
    document.getElementById("modalPrice").textContent = `€ ${modalItem.price.toFixed(2)}`;
    document.getElementById("modalDesc").textContent = modalItem.desc;
    document.getElementById("modalNoteInput").value = "";
    document.getElementById("modalQtyVal").textContent = "1";
    const m = document.getElementById("itemModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
  }

  function closeItemModal() {
    const m = document.getElementById("itemModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  function changeModalQty(delta) {
    const maxQty = getItemMaxQty(modalItem ? modalItem.id : "");
    modalQty = Math.max(1, Math.min(maxQty, modalQty + delta));
    document.getElementById("modalQtyVal").textContent = modalQty;
  }

  function confirmAddToCart() {
    if (!modalItem) return;
    const maxQty = getItemMaxQty(modalItem.id);
    if (modalQty > maxQty) return showToast(`⚠️ Puoi aggiungere ancora massimo ${maxQty} unità di questo piatto`);
    const note = document.getElementById("modalNoteInput").value.trim();
    const existing = cart.find(c => c.id === modalItem.id && c.note === note);
    if (existing) {
      existing.qty += modalQty;
    } else {
      cart.push({
        id: modalItem.id,
        name: modalItem.name,
        price: modalItem.price,
        emoji: modalItem.emoji,
        qty: modalQty,
        note
      });
    }
    closeItemModal();
    updateCartBar();
    renderMenu();
    showToast(`✅ Aggiunto: <b>${modalQty}x ${modalItem.name}</b>`);
  }

  function updateCartBar() {
    const totalQty = cart.reduce((s, c) => s + c.qty, 0);
    const totalPrice = cart.reduce((s, c) => s + c.qty * c.price, 0);
    document.getElementById("cartQtyBadge").textContent = totalQty;
    document.getElementById("cartTotalLabel").textContent = `€ ${totalPrice.toFixed(2)}`;
  }

  function openCartDrawer(tab = "cart") {
    const d = document.getElementById("cartDrawer");
    d.classList.remove("hidden");
    d.classList.add("flex");
    switchDrawerTab(tab);
  }

  function closeCartDrawer() {
    const d = document.getElementById("cartDrawer");
    d.classList.add("hidden");
    d.classList.remove("flex");
  }

  function switchDrawerTab(tab) {
    const isCart = tab === "cart";
    document.getElementById("tabCartBtn").className = isCart
      ? "px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white"
      : "px-3.5 py-1.5 rounded-lg text-xs font-bold text-slate-400";
    document.getElementById("tabHistoryBtn").className = !isCart
      ? "px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white"
      : "px-3.5 py-1.5 rounded-lg text-xs font-bold text-slate-400";

    document.getElementById("drawerCartPane").classList.toggle("hidden", !isCart);
    document.getElementById("drawerHistoryPane").classList.toggle("hidden", isCart);
    if (isCart) renderCartPane();
    else renderHistoryPane();
  }

  function renderCartPane() {
    const pane = document.getElementById("drawerCartPane");
    if (cart.length === 0) {
      pane.innerHTML = `<div class="text-center py-12 text-slate-500 text-sm">Il carrello della nuova comanda è vuoto.<br>Seleziona piatti, drink o sessioni VR dal menù.</div>`;
      return;
    }

    const total = cart.reduce((s, c) => s + c.qty * c.price, 0);
    const tbl = getActiveTable();

    pane.innerHTML = `
      <div class="bg-indigo-500/10 border border-indigo-500/30 rounded-2xl p-3 flex items-center justify-between text-xs">
        <span class="text-slate-300">Destinazione comanda:</span>
        <span class="font-bold text-indigo-300">${tbl.name} (${tbl.area})</span>
      </div>
      <div class="space-y-2.5">
        ${cart.map((item, idx) => `
          <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm text-white truncate">${item.emoji} ${item.name}</div>
              ${item.note ? `<div class="text-[11px] text-amber-400 mt-0.5">📝 ${item.note}</div>` : ""}
              <div class="text-xs text-slate-400 mt-0.5">€ ${(item.price * item.qty).toFixed(2)}</div>
            </div>
            <div class="flex items-center gap-2">
              <button onclick="updateCartItemQty(${idx}, -1)" class="w-7 h-7 rounded-lg bg-slate-800 font-bold text-white">-</button>
              <span class="font-bold text-sm w-5 text-center">${item.qty}</span>
              <button onclick="updateCartItemQty(${idx}, 1)" class="w-7 h-7 rounded-lg bg-indigo-600 font-bold text-white">+</button>
            </div>
          </div>
        `).join("")}
      </div>
      <div class="pt-3 border-t border-slate-800">
        <div class="flex items-center justify-between mb-3">
          <span class="text-sm text-slate-400 font-semibold">Totale Comanda</span>
          <span class="text-xl font-extrabold text-white">€ ${total.toFixed(2)}</span>
        </div>
        <button onclick="sendOrderToCashier()" class="w-full bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-extrabold text-sm py-3.5 rounded-2xl shadow-lg transition">
          🚀 Invia Comanda alla Cassa & Cucina
        </button>
      </div>
    `;
  }

  function updateCartItemQty(idx, delta) {
    if (delta > 0 && getItemMaxQty(cart[idx].id) <= 0) return showToast("⚠️ Hai raggiunto la quantità massima disponibile");
    cart[idx].qty += delta;
    if (cart[idx].qty <= 0) cart.splice(idx, 1);
    updateCartBar();
    renderCartPane();
    renderMenu();
  }

  async function sendOrderToCashier() {
    if (cart.length === 0) return;
    const tbl = getActiveTable();
    const customer = (prompt("Nominativo per l'ordine:") || "").trim();
    if (!customer) return showToast("⚠️ Inserisci un nominativo per ordinare.");
    const total = Number(cart.reduce((s, c) => s + c.qty * c.price, 0).toFixed(2));
    const order = {
      customer,
      id: "ORD-" + Math.floor(100 + Math.random() * 900),
      tableId: tbl.id,
      tableName: tbl.name,
      area: tbl.area,
      items: cart.map(c => ({ id: c.id, name: c.name, qty: c.qty, price: c.price, note: c.note })),
      total,
      status: "pending",
      timestamp: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
      source: "QR_TAVOLO"
    };

    await syncEngine.dispatchEvent("NEW_QR_ORDER", { order }, `${tbl.name}: € ${total.toFixed(2)}`);
    cart = [];
    updateCartBar();
    renderMenu();
    switchDrawerTab("history");
    showToast(`🚀 Comanda <b>${order.id}</b> inviata alla cassa!`);
  }

  function renderHistoryPane() {
    const pane = document.getElementById("drawerHistoryPane");
    const tbl = getActiveTable();
    const orders = appState.qrOrders.filter(o => o.tableId === tbl.id && o.status !== "paid");
    const grandTotal = orders.reduce((s, o) => s + o.total, 0);

    if (orders.length === 0) {
      pane.innerHTML = `<div class="text-center py-12 text-slate-500 text-sm">Nessun conto aperto per ${tbl.name}.</div>`;
      return;
    }

    const statusBadge = (st) => {
      if (st === "pending") return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">⏳ Ricevuto in Cassa</span>`;
      if (st === "accepted") return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300">👨‍🍳 In Preparazione</span>`;
      return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300">✅ Servito</span>`;
    };

    pane.innerHTML = `
      <div class="space-y-3">
        ${orders.map(o => `
          <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between mb-2">
              <span class="font-bold text-xs text-slate-300">${o.id} • Ore ${o.timestamp}</span>
              ${statusBadge(o.status)}
            </div>
            <ul class="space-y-1 text-xs text-slate-300">
              ${o.items.map(i => `<li class="flex justify-between"><span>${i.qty}x ${i.name}</span><span>€ ${(i.qty * i.price).toFixed(2)}</span></li>`).join("")}
            </ul>
            <div class="mt-2 pt-2 border-t border-slate-800 flex justify-between text-xs font-bold">
              <span>Subtotale comanda</span>
              <span class="text-indigo-400">€ ${o.total.toFixed(2)}</span>
            </div>
          </div>
        `).join("")}
      </div>
      <div class="bg-slate-950 border border-emerald-500/30 rounded-2xl p-4 mt-2 flex items-center justify-between">
        <div>
          <div class="text-xs text-slate-400">Totale Conto Tavolo</div>
          <div class="text-xl font-extrabold text-emerald-400">€ ${grandTotal.toFixed(2)}</div>
        </div>
        <button onclick="closeCartDrawer(); openBillModal();" class="bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl">
          Chiedi il Conto
        </button>
      </div>
    `;
  }

  async function callWaiter() {
    const tbl = getActiveTable();
    const alert = {
      id: "ALT-" + Date.now(),
      tableId: tbl.id,
      tableName: tbl.name,
      type: "waiter",
      details: "Assistenza richiesta al tavolo",
      timestamp: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
      resolved: false
    };
    await syncEngine.dispatchEvent("SERVICE_ALERT", { alert }, `Chiamata cameriere da ${tbl.name}`);
    showToast(`🔔 Cameriere avvisato per <b>${tbl.name}</b>!`);
  }

  function openBillModal() {
    const tbl = getActiveTable();
    const orders = appState.qrOrders.filter(o => o.tableId === tbl.id && o.status !== "paid");
    const total = orders.reduce((s, o) => s + o.total, 0) || tbl.total || 0;
    document.getElementById("billModalTotal").textContent = `€ ${total.toFixed(2)}`;
    const m = document.getElementById("billModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
  }

  function closeBillModal() {
    const m = document.getElementById("billModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  function setBillSplit(mode) {
    billSplitMode = mode;
    const isRoman = mode === "Alla Romana";
    document.getElementById("romanPeopleBox").classList.toggle("hidden", !isRoman);
    document.getElementById("splitSingleBtn").className = !isRoman
      ? "py-2 px-3 rounded-xl border border-indigo-500 bg-indigo-500/20 text-xs font-bold text-white"
      : "py-2 px-3 rounded-xl border border-slate-800 bg-slate-950 text-xs font-bold text-slate-400";
    document.getElementById("splitRomanBtn").className = isRoman
      ? "py-2 px-3 rounded-xl border border-indigo-500 bg-indigo-500/20 text-xs font-bold text-white"
      : "py-2 px-3 rounded-xl border border-slate-800 bg-slate-950 text-xs font-bold text-slate-400";
  }

  function changeBillPeople(d) {
    billPeople = Math.max(2, Math.min(20, billPeople + d));
    document.getElementById("billPeopleCount").textContent = billPeople;
  }

  async function submitBillRequest() {
    const tbl = getActiveTable();
    const where = document.getElementById("billPayWhere").value;
    const splitInfo = billSplitMode === "Alla Romana" ? `Alla Romana (${billPeople} quote)` : "Conto Unico";
    const alert = {
      id: "ALT-" + Date.now(),
      tableId: tbl.id,
      tableName: tbl.name,
      type: "bill",
      details: `${splitInfo} • ${where}`,
      timestamp: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
      resolved: false
    };
    await syncEngine.dispatchEvent("SERVICE_ALERT", { alert }, `Richiesta conto ${tbl.name}`);
    closeBillModal();
    showToast(`💳 Richiesta conto inviata alla cassa!`);
  }

  function openTableModal() {
    const grid = document.getElementById("tableGridModal");
    grid.innerHTML = appState.tables.map(t => {
      const active = t.id === activeTableId;
      return `
        <button onclick="selectTable('${t.id}')" class="p-3 rounded-2xl border text-left transition ${
          active ? "border-indigo-500 bg-indigo-500/20" : "border-slate-800 bg-slate-950 hover:border-slate-700"
        }">
          <div class="font-bold text-xs text-white">${t.name}</div>
          <div class="text-[10px] text-slate-400">${t.area} • ${t.seats} posti</div>
        </button>
      `;
    }).join("");
    const m = document.getElementById("tableModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
  }

  function closeTableModal() {
    const m = document.getElementById("tableModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  function selectTable(id) {
    activeTableId = id;
    const url = new URL(window.location);
    url.searchParams.set("tavolo", id);
    window.history.replaceState({}, "", url);
    closeTableModal();
    renderHeader();
    showToast(`📍 Postazione attiva: <b>${getActiveTable().name}</b>`);
  }

  // BOOTSTRAP: il tavolo è deciso dal server in base al QR firmato
const qrKey = new URLSearchParams(location.search).get("k") || "";
openTableModal = () => {};

async function api(url, body) {
  const res = await fetch(url, body ? { method: "POST", body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

async function refresh() {
  const d = await api("/api/table?k=" + encodeURIComponent(qrKey));
  appState = { tables: [d.table], catalog: d.catalog, qrOrders: d.orders, serviceAlerts: [] };
  activeTableId = d.table.id;
  renderHeader(); renderCategories(); renderMenu();
  if (!document.getElementById("drawerHistoryPane").classList.contains("hidden")) renderHistoryPane();
}

window.addEventListener("DOMContentLoaded", async () => {
  syncEngine = {
    async dispatchEvent(type, p) {
      try {
        if (type === "NEW_QR_ORDER") {
          const r = await api("/api/order", { k: qrKey, name: p.order.customer, items: p.order.items });
          p.order.id = r.order.id;
        } else {
          await api("/api/alert", { k: qrKey, type: p.alert.type, details: p.alert.details });
        }
        await refresh();
      } catch (e) { showToast("⛔ " + e.message); throw e; }
    }
  };
  try {
    await refresh();
    updateCartBar();
    setInterval(() => refresh().catch(() => {}), 4000);
  } catch (e) {
    document.body.innerHTML = '<p class="p-8 text-center">Scansiona il QR del tuo tavolo. Se l’errore resta, chiedi al personale.</p>';
  }
});
