
  let syncEngine = null;
  let state = getDefaultState();
  let currentOperator = null;
  let currentModule = "m07";

  // POS Register State (for custom edits / split bills)
  let posCart = [];
  let posTableId = "";
  let posDiscountPct = 0;
  let posSplitPeople = 1;
  let posCatFilter = "Tutti";
  let menuManageSearch = "";
  let selectedNewEmoji = "🍣";
  let selectedTableIdForDrawer = "T1";
  let serverTimeOffset = 0;
  const appNow = () => new Date(Date.now() + (window.infinityServerTimeOffset || serverTimeOffset));
  let calendarDate = appNow().toISOString().slice(0, 10);
  const safeAttr = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));

  // =========================================================================
  // 1. SICUREZZA & GESTIONE ACCESSI OPERATORE
  // =========================================================================
  const ROLE_PERMISSIONS = {
    "Admin":         ["m07", "m08", "m_menu", "m06", "m09", "m10", "m11", "m12"],
    "Cassiere":      ["m07", "m08", "m10", "m06"],
    "Cameriere":     ["m07", "m08"],
    "Event Manager": ["m06", "m10", "m11", "m12"]
  };
  const permissionsForRole = (role) => {
    const key = String(role || "").toLowerCase();
    if (key === "eventi" || key.includes("event manager")) return ROLE_PERMISSIONS["Event Manager"];
    if (key.includes("admin")) return ROLE_PERMISSIONS.Admin;
    if (key.includes("cass")) return ROLE_PERMISSIONS.Cassiere;
    if (key.includes("camer")) return ROLE_PERMISSIONS.Cameriere;
    return ROLE_PERMISSIONS[role] || ["m07"];
  };

  function fillDemoLogin(user, pin) {
    document.getElementById("loginUsername").value = user;
    document.getElementById("loginPin").value = pin;
  }

  function handleOperatorLogin(e) {
    e.preventDefault();
    const u = document.getElementById("loginUsername").value.trim().toLowerCase();
    const p = document.getElementById("loginPin").value.trim();
    const errBox = document.getElementById("loginErrorBox");

    const op = (state.operators || []).find(o => o.username.toLowerCase() === u && o.pin === p);
    if (!op) {
      errBox.textContent = "❌ Nome operatore o PIN non validi. Riprova.";
      errBox.classList.remove("hidden");
      return;
    }
    if (op.active === false) {
      errBox.textContent = "⛔ Account operatore disabilitato dall'Amministratore.";
      errBox.classList.remove("hidden");
      return;
    }

    errBox.classList.add("hidden");
    currentOperator = op;
    sessionStorage.setItem("infinity_logged_operator_id", op.id);

    const allowed = permissionsForRole(op.role);
    if (!allowed.includes(currentModule)) {
      currentModule = op.role && String(op.role).toLowerCase().includes("event") ? "m11" : allowed[0];
    }

    syncEngine.state.auditLogs.unshift({
      id: "LOG-" + Date.now(),
      time: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      role: `${op.fullName} [${op.role}]`,
      module: "Sicurezza",
      action: `Login effettuato da operatore "${op.username}"`
    });
    syncEngine.pushFullSnapshot(false);

    applySessionUI();
  }

  function logoutOperator() {
    if (currentOperator) {
      syncEngine.state.auditLogs.unshift({
        id: "LOG-" + Date.now(),
        time: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        role: `${currentOperator.fullName} [${currentOperator.role}]`,
        module: "Sicurezza",
        action: `Logout / Blocco postazione`
      });
      syncEngine.pushFullSnapshot(false);
    }
    currentOperator = null;
    sessionStorage.removeItem("infinity_logged_operator_id");
    document.getElementById("loginUsername").value = "";
    document.getElementById("loginPin").value = "";
    document.getElementById("loginGate").classList.remove("hidden");
    document.getElementById("appShell").classList.add("hidden");
  }

  function applySessionUI() {
    if (!currentOperator) {
      document.getElementById("loginGate").classList.remove("hidden");
      document.getElementById("appShell").classList.add("hidden");
      return;
    }
    document.getElementById("loginGate").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    document.getElementById("loggedOperatorName").textContent = currentOperator.fullName;
    document.getElementById("loggedOperatorRole").textContent = currentOperator.role;
    if (!canAccess(currentModule)) currentModule = String(currentOperator.role || "").toLowerCase().includes("event") ? "m11" : permissionsForRole(currentOperator.role)[0];
    renderAll();
  }

  function canAccess(modId) {
    if (!currentOperator) return false;
    return permissionsForRole(currentOperator.role).includes(modId);
  }

  function canCashout() {
    return currentOperator && (currentOperator.role === "Admin" || currentOperator.role === "Cassiere");
  }

  // =========================================================================
  // 2. NAVIGAZIONE SEMPLIFICATA E FOOLPROOF
  // =========================================================================
  const MODULES_META = [
    { id: "m07",    group: "OPERATIVITÀ QUOTIDIANA", icon: "💳", label: "Cassa & Comande QR",      sub: "Ricevi ordini dai tavoli e incassa con un clic" },
    { id: "m08",    group: "OPERATIVITÀ QUOTIDIANA", icon: "🪑", label: "Mappa Tavoli & VR",       sub: "Stato tavoli in tempo reale, sposta tavolo o libera" },
    { id: "m_menu", group: "OPERATIVITÀ QUOTIDIANA", icon: "🍽️", label: "Gestione Menù & Piatti",  sub: "Aggiungi nuovi piatti, segna esaurito o rimuovi" },
    { id: "m06",    group: "CONTROLLO & GESTIONE",   icon: "📊", label: "Riepilogo Incassi",        sub: "Totali incassati in cassa, tavoli aperti e chiusura" },
    { id: "m09",    group: "CONTROLLO & GESTIONE",   icon: "📦", label: "Magazzino & Costi",       sub: "Scorte materie prime e margine piatti / postazioni" },
    { id: "m10",    group: "CONTROLLO & GESTIONE",   icon: "📅", label: "Calendario & Sale",       sub: "Prenotazioni sala feste, VR e simulatori" },
    { id: "m11",    group: "CONTROLLO & GESTIONE",   icon: "🧾", label: "Preventivi Eventi",       sub: "Calcola preventivi compleanni e feste" },
    { id: "m12",    group: "CONTROLLO & GESTIONE",   icon: "👥", label: "Clienti & Operatori",     sub: "Rubrica clienti, account operatori e registro attività" }
  ];

  function notifyAdmin(html) {
    const box = document.getElementById("adminToast");
    document.getElementById("adminToastText").innerHTML = html;
    box.classList.remove("hidden");
    clearTimeout(window._admToast);
    window._admToast = setTimeout(() => box.classList.add("hidden"), 3500);
  }

  function toggleMobileNav() {
    document.getElementById("sidebarNav").classList.toggle("hidden");
  }

  function switchModule(mod) {
    if (!canAccess(mod)) {
      notifyAdmin("⛔ Il tuo profilo operatore non ha accesso a questa sezione.");
      return;
    }
    currentModule = mod;
    document.getElementById("sidebarNav").classList.add("hidden");
    renderAll();
  }

  function renderSidebar() {
    const nav = document.getElementById("sidebarNav");
    const pendingOrders = state.qrOrders.filter(o => o.status !== "paid").length;
    const activeAlerts = state.serviceAlerts.filter(a => !a.resolved).length;
    const badgeCount = pendingOrders + activeAlerts;

    const visibleModules = MODULES_META.filter(m => canAccess(m.id));
    let lastGroup = "";
    let html = "";

    for (const m of visibleModules) {
      if (m.group !== lastGroup) {
        lastGroup = m.group;
        html += `<div class="pt-3 pb-1 px-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">${m.group}</div>`;
      }
      const active = m.id === currentModule;
      const badge = (m.id === "m07" && badgeCount > 0)
        ? `<span class="ml-auto px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-500 text-slate-950">${badgeCount}</span>`
        : "";
      html += `
        <button onclick="switchModule('${m.id}')" class="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition text-left ${
          active
            ? "bg-indigo-600 text-white shadow-md shadow-indigo-950/60"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        }">
          <span class="text-lg">${m.icon}</span>
          <span class="truncate">${m.label}</span>
          ${badge}
        </button>
      `;
    }
    nav.innerHTML = html;

    const meta = MODULES_META.find(x => x.id === currentModule) || MODULES_META[0];
    document.getElementById("pageTitle").textContent = `${meta.icon} ${meta.label}`;
    document.getElementById("pageSubtitle").textContent = meta.sub;
    document.getElementById("topAlertBadge").textContent = badgeCount;
  }

  function renderLiveAlertBanner() {
    const unresolved = state.serviceAlerts.filter(a => !a.resolved);
    const banner = document.getElementById("liveAlertBanner");
    if (unresolved.length === 0) {
      banner.classList.add("hidden");
      return;
    }
    banner.classList.remove("hidden");
    const latest = unresolved[0];
    document.getElementById("liveAlertContent").innerHTML = `
      <div class="flex items-center gap-2.5 text-sm">
        <span class="text-xl">${latest.type === "bill" ? "💳" : "🔔"}</span>
        <div>
          <span class="font-extrabold text-amber-300">${latest.tableName}:</span>
          <span class="text-white font-semibold">${latest.type === "bill" ? "CHIEDE IL CONTO" : "CHIAMA CAMERIERE"}</span>
          <span class="text-slate-300 text-xs ml-1">(${latest.details} • ore ${latest.timestamp})</span>
        </div>
      </div>
      <div class="flex items-center gap-2">
        ${latest.type === "bill" && canCashout() ? `<button onclick="quickCashoutTable('${latest.tableId}', 'POS Carta')" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs px-3.5 py-2 rounded-xl">💳 Incassa Subito</button>` : ""}
        <button onclick="resolveAlert('${latest.id}')" class="bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl border border-slate-700">✓ Fatto</button>
      </div>
    `;
  }

  async function resolveAlert(alertId) {
    await syncEngine.dispatchEvent("ALERT_RESOLVED", { alertId });
  }

  // =========================================================================
  // 3. MODULO 07: CASSA & COMANDE QR (SEMPLIFICATO E INCASSO 1-CLICK)
  // =========================================================================
  function renderM07() {
    const openOrders = state.qrOrders.filter(o => o.status !== "paid");
    const cats = ["Tutti", ...new Set(state.catalog.map(c => c.category))];
    if (!cats.includes(posCatFilter)) posCatFilter = "Tutti";
    const filteredCatalog = state.catalog.filter(c => posCatFilter === "Tutti" || c.category === posCatFilter);

    const subtotal = posCart.reduce((s, i) => s + i.qty * i.price, 0);
    const discountAmt = subtotal * (posDiscountPct / 100);
    const grandTotal = Math.max(0, subtotal - discountAmt);
    const perPerson = posSplitPeople > 1 ? grandTotal / posSplitPeople : grandTotal;

    // Raggruppa per mostrare il totale complessivo del tavolo su ogni scheda comanda
    const getOrderTotal = (order) => {
      const stored = Number(order && order.total);
      if (order && order.total !== undefined && order.total !== null && order.total !== "" && Number.isFinite(stored) && stored >= 0) return stored;
      return (order && Array.isArray(order.items) ? order.items : []).reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
    };
    const getTableOpenTotal = (tableId) => {
      return state.qrOrders
        .filter(o => o.tableId === tableId && o.status !== "paid")
        .reduce((s, o) => s + getOrderTotal(o), 0);
    };

    return `
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6">

        <!-- COLONNA SINISTRA (7 col): COMANDE DAI TAVOLI QR + AGGIUNTA PRODOTTI -->
        <div class="xl:col-span-7 space-y-6">

          <!-- SEZIONE 1: COMANDE ATTIVE DAI TAVOLI -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 class="font-extrabold text-base text-white">📲 Comande dei Tavoli da Gestire (${openOrders.length})</h2>
                <p class="text-xs text-slate-400">Quando clicchi "Incassa Subito", il tavolo viene chiuso e l'incasso va subito nel totale di giornata.</p>
              </div>
              ${canAccess("m_menu") ? `<button onclick="switchModule('m_menu')" class="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold px-3 py-2 rounded-xl text-indigo-300">🍽️ Modifica Piatti Menù</button>` : ""}
            </div>

            ${openOrders.length === 0 ? `
              <div class="bg-slate-950 border border-slate-800 rounded-2xl p-8 text-center">
                <div class="text-3xl mb-2">✅</div>
                <div class="font-bold text-sm text-white">Nessuna comanda in sospeso!</div>
                <div class="text-xs text-slate-400 mt-1">Tutte le comande sono state incassate. Quando un cliente ordina dal QR, apparirà qui istantaneamente.</div>
              </div>
            ` : `
              <div class="space-y-3">
                ${openOrders.map(ord => {
                  const orderTotal = getOrderTotal(ord);
                  const tableGrandTotal = getTableOpenTotal(ord.tableId);
                  const tableOrderCount = openOrders.filter(o => o.tableId === ord.tableId).length;
                  return `
                  <div class="bg-slate-950 border-2 ${ord.status === 'pending' ? 'border-amber-500/60' : 'border-slate-800'} rounded-2xl p-4">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div class="flex items-center gap-2">
                        <span class="px-3 py-1 rounded-xl text-sm font-extrabold bg-indigo-600 text-white">${ord.tableName}</span>
                        <span class="text-xs text-slate-400 font-semibold">${ord.area} • Ore ${ord.timestamp}</span>
                      </div>
                      <span class="px-2.5 py-1 rounded-full text-xs font-extrabold ${
                        ord.status === 'pending' ? 'bg-amber-500/20 text-amber-300' :
                        ord.status === 'accepted' ? 'bg-blue-500/20 text-blue-300' :
                        'bg-emerald-500/20 text-emerald-300'
                      }">
                        ${ord.status === 'pending' ? '🟡 NUOVA DA PREPARARE' : ord.status === 'accepted' ? '🔵 IN PREPARAZIONE' : '🟢 SERVITA AL TAVOLO'}
                      </span>
                    </div>

                    <div class="bg-slate-900/90 rounded-xl p-3 space-y-1.5 text-sm mb-3">
                      ${ord.items.map(i => `
                        <div class="flex items-center justify-between">
                          <span class="text-slate-100 font-medium"><b>${i.qty}x</b> ${i.name} ${i.note ? `<span class="text-amber-400 text-xs">(${i.note})</span>` : ""}</span>
                          <span class="text-slate-300 font-semibold">€ ${(i.qty * i.price).toFixed(2)}</span>
                        </div>
                      `).join("")}
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                      <div>
                        <div class="text-[11px] text-slate-400">Totale di questa comanda:</div>
                        <div class="font-extrabold text-xl text-emerald-400">€ ${orderTotal.toFixed(2)}</div>
                        ${tableOrderCount > 1 ? `<div class="text-[11px] text-cyan-300 mt-1">Totale aperto del tavolo: <b>€ ${tableGrandTotal.toFixed(2)}</b> (${tableOrderCount} comande)</div>` : ""}
                      </div>

                      <div class="flex flex-wrap items-center gap-2">
                        ${ord.status === 'pending' ? `
                          <button onclick="updateOrderStatus('${ord.id}', 'accepted')" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs px-4 py-2.5 rounded-xl transition">
                            👨‍🍳 Prepara
                          </button>` : ""}
                        ${ord.status === 'accepted' ? `
                          <button onclick="updateOrderStatus('${ord.id}', 'served')" class="bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs px-4 py-2.5 rounded-xl transition">
                            🍽️ Segna Servito
                          </button>` : ""}

                        ${canCashout() ? `<button onclick="loadTableOrdersToPos('${ord.tableId}')" class="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs px-3 py-2.5 rounded-xl transition" title="Carica questa comanda nella schermata Cassa per modificare o incassare">✏️ Apri in Cassa</button>` : ""}
                      </div>
                    </div>
                  </div>
                `;
                }).join("")}
              </div>
            `}
          </div>

          <!-- SEZIONE 2: AGGIUNGI PRODOTTI AL BANCO / TAVOLO -->
          ${canCashout() ? `
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5">
              <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 class="font-extrabold text-sm text-white">➕ Aggiungi Ordine Manuale al Banco</h2>
                <div class="flex gap-1.5 flex-wrap">
                  ${cats.map(c => `
                    <button onclick="posCatFilter='${c}'; renderAll();" class="px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      posCatFilter === c ? 'bg-indigo-600 text-white' : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
                    }">${c}</button>
                  `).join("")}
                </div>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                ${filteredCatalog.filter(item => item.available !== false).map(item => `
                  <button onclick="addToPosCart('${item.id}')" class="bg-slate-950 hover:bg-slate-800 active:scale-[0.98] border border-slate-800 rounded-2xl p-3 text-left transition flex flex-col justify-between">
                    <div>
                      <div class="text-2xl mb-1">${item.emoji}</div>
                      <div class="font-bold text-xs text-white line-clamp-2">${item.name}</div>
                    </div>
                    <div class="font-extrabold text-sm text-indigo-400 mt-2">€ ${item.price.toFixed(2)}</div>
                  </button>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>

        <!-- COLONNA DESTRA (5 col): REGISTRATORE DI CASSA & DIVISIONE CONTO -->
        <div class="xl:col-span-5">
          ${canCashout() ? `
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 sticky top-20 space-y-4">
              <div class="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h2 class="font-extrabold text-base text-white">🧾 Cassa Rapida / Conto</h2>
                  <p class="text-xs text-slate-400">Per vendite al banco, sconti o conti divisi alla romana</p>
                </div>
                <button onclick="clearPosCart()" class="text-xs font-bold text-rose-400 hover:underline">Svuota</button>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-300 mb-1">Tavolo o Vendita al Banco</label>
                <select onchange="selectPosTable(this.value)" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white outline-none">
                  <option value="" ${posTableId === "" ? "selected" : ""}>Vendita Rapida al Banco (Senza Tavolo)</option>
                  ${state.tables.filter(t => t.available !== false).map(t => `<option value="${t.id}" ${posTableId === t.id ? "selected" : ""}>${t.name} (${t.area})</option>`).join("")}
                </select>
              </div>

              <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
                ${posCart.length === 0 ? `
                  <div class="text-center py-8 text-slate-500 text-xs bg-slate-950 rounded-xl border border-slate-800">
                    Clicca su un prodotto a sinistra oppure premi <b>"✏️ Modifica / Dividi"</b> su una comanda.
                  </div>
                ` : posCart.map((item, i) => `
                  <div class="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
                    <div class="min-w-0 flex-1">
                      <div class="font-bold text-white truncate">${item.name}</div>
                      <div class="text-slate-400">€ ${item.price.toFixed(2)} cad.</div>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <button onclick="changePosQty(${i}, -1)" class="w-7 h-7 rounded-lg bg-slate-800 font-bold text-sm">-</button>
                      <span class="w-6 text-center font-extrabold text-sm">${item.qty}</span>
                      <button onclick="changePosQty(${i}, 1)" class="w-7 h-7 rounded-lg bg-indigo-600 font-bold text-sm">+</button>
                    </div>
                    <div class="font-extrabold text-white w-16 text-right">€ ${(item.qty * item.price).toFixed(2)}</div>
                  </div>
                `).join("")}
              </div>

              <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-800 text-xs">
                <div>
                  <label class="block text-slate-400 font-semibold mb-1">Sconto (%)</label>
                  <input type="number" min="0" max="100" value="${posDiscountPct}" onchange="posDiscountPct=Math.max(0,Math.min(100,Number(this.value)||0)); renderAll();"
                         class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-bold" />
                </div>
                <div>
                  <label class="block text-slate-400 font-semibold mb-1">Dividi in (Persone)</label>
                  <input type="number" min="1" max="30" value="${posSplitPeople}" onchange="posSplitPeople=Math.max(1,Number(this.value)||1); renderAll();"
                         class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-bold" />
                </div>
              </div>

              <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-1">
                <div class="flex justify-between text-xs text-slate-400"><span>Subtotale</span><span>€ ${subtotal.toFixed(2)}</span></div>
                ${posDiscountPct > 0 ? `<div class="flex justify-between text-xs text-amber-400"><span>Sconto (${posDiscountPct}%)</span><span>- € ${discountAmt.toFixed(2)}</span></div>` : ""}
                <div class="flex justify-between text-lg font-extrabold text-white pt-1.5 border-t border-slate-800">
                  <span>TOTALE DA INCASSARE</span>
                  <span class="text-emerald-400">€ ${grandTotal.toFixed(2)}</span>
                </div>
                ${posSplitPeople > 1 ? `
                  <div class="flex justify-between text-xs font-bold text-cyan-400 pt-1">
                    <span>Quota a testa (${posSplitPeople} persone)</span>
                    <span>€ ${perPerson.toFixed(2)} / pers.</span>
                  </div>
                ` : ""}
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <button onclick="checkoutPos('POS Carta')" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm py-3.5 rounded-2xl shadow transition">
                  💳 Incassa Carta
                </button>
                <button onclick="checkoutPos('Contanti')" class="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-sm py-3.5 rounded-2xl shadow transition">
                  💵 Incassa Contanti
                </button>
              </div>
            </div>
          ` : `
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-2">
              <div class="text-3xl">🔒</div>
              <div class="font-bold text-base text-white">Modalità Solo Servizio Sala</div>
              <p class="text-xs text-slate-400">Sei connesso come <b>${currentOperator.role}</b>. Puoi accettare e servire le comande dei tavoli; per incassare è richiesto un operatore Cassa o Admin.</p>
            </div>
          `}
        </div>
      </div>
    `;
  }

  async function updateOrderStatus(orderId, status) {
    await syncEngine.dispatchEvent("ORDER_STATUS_UPDATE", {
      orderId,
      status,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`
    });
    notifyAdmin(`✅ Stato ordine ${orderId} aggiornato!`);
  }

  // INCASSO IMMEDIATO 1-CLICK DEL TAVOLO (RISOLVE COMPLETAMENTE IL BUG 2!)
  async function quickCashoutTable(tableId, method) {
    if (!canCashout()) return;
    const tbl = state.tables.find(t => t.id === tableId);
    const tableOrders = state.qrOrders.filter(o => o.tableId === tableId && o.status !== "paid");

    let totalAmount = 0;
    let itemsCount = 0;
    if (tableOrders.length > 0) {
      for (const ord of tableOrders) {
        totalAmount += getOrderTotal(ord);
        itemsCount += ord.items.reduce((s, i) => s + i.qty, 0);
      }
    } else if (tbl && tbl.total > 0) {
      totalAmount = tbl.total;
      itemsCount = 1;
    }

    if (totalAmount <= 0) {
      notifyAdmin("⚠️ Nessun importo aperto su questo tavolo.");
      return;
    }

    totalAmount = Number(totalAmount.toFixed(2));
    const tx = {
      id: "TX-" + Math.floor(1000 + Math.random() * 9000),
      tableId: tableId,
      tableName: tbl ? tbl.name : tableId,
      itemsCount,
      subtotal: totalAmount,
      discount: 0,
      total: totalAmount,
      method,
      operator: currentOperator.fullName,
      timestamp: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
    };

    // Se il tavolo era caricato nel carrello POS laterale, svuotalo
    if (posTableId === tableId) {
      posCart = [];
      posTableId = "";
      posDiscountPct = 0;
      posSplitPeople = 1;
    }

    await syncEngine.dispatchEvent("POS_CHECKOUT", {
      tx,
      tableId,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`
    });

    notifyAdmin(`✅ <b>${tx.tableName}</b> incassato (€ ${totalAmount.toFixed(2)} - ${method})! Tavolo liberato e totale aggiornato.`);
  }

  let posOrderIds = [];
  function selectPosTable(tableId) {
    const banco = posTableId === "" ? posCart : [];
    if (!tableId) { clearPosCart(); return; }
    loadTableOrdersToPos(tableId, banco);
  }

  function loadTableOrdersToPos(tableId, extra = []) {
    posTableId = tableId;
    posCart = [];
    posDiscountPct = 0;
    posSplitPeople = 1;
    const tableOrders = state.qrOrders.filter(o => o.tableId === tableId && o.status !== "paid");
    for (const ord of tableOrders) {
      for (const it of ord.items) {
        const existing = posCart.find(c => c.id === it.id);
        if (existing) existing.qty += it.qty;
        else posCart.push({ id: it.id, name: it.name, price: it.price, qty: it.qty });
      }
    }
    const tbl = state.tables.find(t => t.id === tableId);
    if (posCart.length === 0 && tbl && tbl.total > 0) {
      posCart.push({ id: "CUSTOM", name: `Conto ${tbl.name}`, price: tbl.total, qty: 1 });
    }
    posOrderIds = tableOrders.map(o => o.id);
    for (const x of extra) {
      const same = posCart.find(c => c.id === x.id);
      if (same) same.qty += x.qty; else posCart.push(x);
    }
    renderAll();
    notifyAdmin(`📥 Conto di <b>${tbl ? tbl.name : tableId}</b> caricato in cassa a destra.`);
  }

  function addToPosCart(itemId) {
    const item = state.catalog.find(c => c.id === itemId);
    if (!item) return;
    const ex = posCart.find(c => c.id === item.id);
    if (ex) ex.qty += 1;
    else posCart.push({ id: item.id, name: item.name, price: item.price, qty: 1 });
    renderAll();
  }

  function changePosQty(idx, d) {
    posCart[idx].qty += d;
    if (posCart[idx].qty <= 0) posCart.splice(idx, 1);
    renderAll();
  }

  function clearPosCart() {
    posCart = [];
    posTableId = "";
    posDiscountPct = 0;
    posSplitPeople = 1;
    renderAll();
  }

  async function checkoutPos(method) {
    if (posCart.length === 0) {
      notifyAdmin("⚠️ Aggiungi prima almeno un articolo o carica un tavolo.");
      return;
    }
    if (posTableId && state.qrOrders.some(o => o.tableId === posTableId && o.status !== "paid" && !posOrderIds.includes(o.id))) {
      loadTableOrdersToPos(posTableId);
      notifyAdmin("⚠️ Il tavolo ha nuovi ordini: conto ricaricato, ricontrolla prima di incassare.");
      return;
    }
    const subtotal = posCart.reduce((s, i) => s + i.qty * i.price, 0);
    const discount = subtotal * (posDiscountPct / 100);
    const total = Number(Math.max(0, subtotal - discount).toFixed(2));
    const tbl = state.tables.find(t => t.id === posTableId);

    const tx = {
      id: "TX-" + Math.floor(1000 + Math.random() * 9000),
      tableId: posTableId || null,
      tableName: tbl ? tbl.name : "Banco Rapido",
      itemsCount: posCart.reduce((s, i) => s + i.qty, 0),
      subtotal: Number(subtotal.toFixed(2)),
      discount: Number(discount.toFixed(2)),
      total,
      method,
      operator: currentOperator.fullName,
      timestamp: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
    };

    const closedTable = posTableId || null;
    clearPosCart();
    await syncEngine.dispatchEvent("POS_CHECKOUT", {
      tx,
      tableId: closedTable,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`
    });
    notifyAdmin(`✅ Incasso registrato: <b>€ ${total.toFixed(2)}</b> (${method})`);
  }

  // =========================================================================
  // 4. MODULO 08: MAPPA TAVOLI & POSTAZIONI
  // =========================================================================
  function renderM08() {
    const sel = state.tables.find(t => t.id === selectedTableIdForDrawer) || state.tables[0];
    selectedTableIdForDrawer = sel.id;
    const areas = ["Bistrot", "Arena VR", "Simulatori"];

    const statusBadge = (st) => {
      if (st === "free")     return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300">🟢 Libero</span>`;
      if (st === "occupied") return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300">🔴 Occupato</span>`;
      if (st === "reserved") return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300">🟡 Prenotato</span>`;
      return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/20 text-cyan-300">🧹 Da Riordinare</span>`;
    };

    const tableOrders = state.qrOrders.filter(o => o.tableId === sel.id && o.status !== "paid");
    const openTotal = tableOrders.reduce((s, o) => s + o.total, 0) || sel.total || 0;

    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-8 space-y-5">
          ${areas.map(area => {
            const areaTables = state.tables.filter(t => t.area === area);
            return `
              <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5">
                <h2 class="font-extrabold text-sm text-white mb-3">${area}</h2>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  ${areaTables.map(t => {
                    const isSel = t.id === sel.id;
                    const tOrdTotal = state.qrOrders.filter(o => o.tableId === t.id && o.status !== "paid").reduce((s, o) => s + o.total, 0) || t.total;
                    return `
                      <button onclick="selectedTableIdForDrawer='${t.id}'; renderAll();"
                              class="p-4 rounded-2xl border-2 text-left transition ${
                                isSel ? "border-indigo-500 bg-indigo-500/15" : "border-slate-800 bg-slate-950 hover:border-slate-700"
                              }">
                        <div class="flex items-center justify-between gap-1 mb-2">
                          <span class="font-extrabold text-sm text-white">${t.name}</span>
                          ${t.available === false ? '<span class="text-[10px] font-bold text-rose-300">FUORI SERVIZIO</span>' : ''}
                        </div>
                        <div class="mb-2">${statusBadge(t.status)}</div>
                        <div class="text-xs text-slate-400">Posti: ${t.occupiedSeats}/${t.seats}</div>
                        <div class="font-extrabold text-base ${tOrdTotal > 0 ? 'text-emerald-400' : 'text-slate-600'} mt-1">€ ${tOrdTotal.toFixed(2)}</div>
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>
            `;
          }).join("")}
        </div>

        <div class="lg:col-span-4">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 sticky top-20 space-y-4">
            <div class="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 class="font-extrabold text-base text-white">${sel.name}</h3>
                <p class="text-xs text-slate-400">Area: ${sel.area} • Capienza: ${sel.seats} posti</p>
              </div>
              ${statusBadge(sel.status)}
            </div>
            <button onclick="toggleResourceAvailability('${sel.id}')" class="w-full py-2.5 rounded-xl font-bold text-xs ${sel.available === false ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'}">${sel.available === false ? '✅ Rendi disponibile' : '⛔ Rendi non disponibile'}</button>

            <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between">
              <span class="text-xs text-slate-400 font-semibold">Conto Attuale Tavolo:</span>
              <span class="text-xl font-extrabold text-emerald-400">€ ${openTotal.toFixed(2)}</span>
            </div>

            ${openTotal > 0 && canCashout() ? `
              <div class="grid grid-cols-2 gap-2">
                <button onclick="quickCashoutTable('${sel.id}', 'POS Carta')" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs py-3 rounded-xl">
                  💳 Incassa Carta
                </button>
                <button onclick="quickCashoutTable('${sel.id}', 'Contanti')" class="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs py-3 rounded-xl">
                  💵 Incassa Contanti
                </button>
              </div>
            ` : ""}

            <div>
              <label class="block text-xs font-bold text-slate-300 mb-1.5">Cambia Stato Tavolo</label>
              <div class="grid grid-cols-2 gap-2 text-xs">
                <button onclick="updateTableState('${sel.id}', {status:'free', occupiedSeats:0, total:0})" class="py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-bold border border-emerald-500/30">🟢 Libera</button>
                <button onclick="updateTableState('${sel.id}', {status:'occupied', occupiedSeats:${sel.seats}})" class="py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-bold border border-rose-500/30">🔴 Occupa</button>
                <button onclick="updateTableState('${sel.id}', {status:'reserved', occupiedSeats:0})" class="py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-bold border border-amber-500/30">🟡 Prenotato</button>
                <button onclick="updateTableState('${sel.id}', {status:'cleaning', occupiedSeats:0})" class="py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 font-bold border border-cyan-500/30">🧹 Riordino</button>
              </div>
            </div>

            <div class="pt-2 border-t border-slate-800">
              <label class="block text-xs font-bold text-slate-300 mb-1">Sposta Clienti su Altro Tavolo</label>
              <div class="flex gap-2">
                <select id="transferTargetSelect" class="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white">
                  ${state.tables.filter(t => t.id !== sel.id && t.status === "free" && t.available !== false).map(t => `<option value="${t.id}">${t.name} (${t.area})</option>`).join("")}
                </select>
                <button onclick="transferTable('${sel.id}')" class="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs px-3.5 py-2 rounded-xl">Sposta</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  async function updateTableState(tableId, updates) {
    await syncEngine.dispatchEvent("TABLE_UPDATE", {
      tableId,
      updates,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`,
      logMsg: `Tavolo ${tableId} -> ${updates.status}`
    });
    notifyAdmin(`✅ Stato tavolo aggiornato.`);
  }
  async function toggleResourceAvailability(tableId) {
    const resource = state.tables.find(t => t.id === tableId);
    if (!resource) return;
    const next = resource.available === false;
    if (!next && resource.status === 'occupied') return notifyAdmin('⚠️ Libera prima la risorsa occupata.');
    await syncEngine.dispatchEvent('TABLE_UPDATE', { tableId, updates: { available: next }, operator: `${currentOperator.fullName} [${currentOperator.role}]`, logMsg: `${resource.name} -> ${next ? 'disponibile' : 'non disponibile'}` });
    notifyAdmin(next ? `✅ ${resource.name} nuovamente disponibile.` : `⛔ ${resource.name} rimosso dalle disponibilità.`);
  }

  async function transferTable(fromId) {
    const selEl = document.getElementById("transferTargetSelect");
    if (!selEl || !selEl.value) return;
    const toId = selEl.value;
    const src = state.tables.find(t => t.id === fromId);
    await syncEngine.dispatchEvent("TABLE_UPDATE", {
      tableId: toId,
      transferFromId: fromId,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`,
      updates: { status: "occupied", occupiedSeats: src ? src.occupiedSeats : 2, total: src ? src.total : 0 },
      logMsg: `Spostato conto da ${fromId} a ${toId}`
    });
    selectedTableIdForDrawer = toId;
    notifyAdmin(`🔄 Tavolo spostato su ${toId}!`);
  }

  // =========================================================================
  // 5. NUOVO MODULO: GESTIONE MENÙ (AGGIUNGI / ESAURITO / RIMUOVI PIATTI)
  // =========================================================================
  function renderMenuManager() {
    const emojis = ["🍣", "🍱", "🍙", "🍜", "🥑", "🍔", "🍟", "🌮", "🥗", "🍹", "🍵", "🍺", "🍰", "🥽", "🏎️", "🖥️"];
    const categories = ["Sushi & Roll", "Bistrot & Burger", "Drink & Bar", "Gaming & VR", "Dolci & Extra"];
    const q = menuManageSearch.trim().toLowerCase();
    const list = state.catalog.filter(i => !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q));

    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">

        <!-- FORM AGGIUNGI NUOVO PIATTO -->
        <div class="lg:col-span-5">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 sticky top-20 space-y-4">
            <div>
              <h2 class="font-extrabold text-base text-white">➕ Aggiungi Piatto o Servizio al Menù</h2>
              <p class="text-xs text-slate-400">Appare subito sia in Cassa che sugli smartphone dei clienti (Ambiente 2).</p>
            </div>

            <form onsubmit="addNewMenuItem(event)" class="space-y-3 text-xs">
              <div>
                <label class="block font-bold text-slate-300 mb-1">Nome del Piatto / Prodotto *</label>
                <input id="newDishName" type="text" required placeholder="Es. Uramaki Tartare Salmone (8 pz)"
                       class="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none" />
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block font-bold text-slate-300 mb-1">Categoria *</label>
                  <select id="newDishCategory" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none">
                    ${categories.map(c => `<option value="${c}">${c}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-300 mb-1">Prezzo al Pubblico (€) *</label>
                  <input id="newDishPrice" type="number" step="0.10" min="0.50" required placeholder="12.50"
                         class="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-xl px-3 py-2.5 text-sm text-white font-bold outline-none" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2.5 items-end">
                <div>
                  <label class="block font-bold text-slate-300 mb-1">Costo Materie Prime (€)</label>
                  <input id="newDishCost" type="number" step="0.10" min="0" value="3.00"
                         class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none" />
                </div>
                <label class="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 cursor-pointer">
                  <input id="newDishVeg" type="checkbox" class="w-4 h-4 accent-emerald-500" />
                  <span class="font-bold text-emerald-400">🌱 Opzione Veg</span>
                </label>
              </div>

              <div>
                <label class="block font-bold text-slate-300 mb-1.5">Scegli Icona</label>
                <div class="flex flex-wrap gap-1.5">
                  ${emojis.map(em => `
                    <button type="button" onclick="selectedNewEmoji='${em}'; renderAll();"
                            class="w-9 h-9 rounded-xl text-lg flex items-center justify-center border transition ${
                              selectedNewEmoji === em ? 'bg-indigo-600 border-indigo-400 scale-105' : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                            }">${em}</button>
                  `).join("")}
                </div>
              </div>

              <div>
                <label class="block font-bold text-slate-300 mb-1">Descrizione Ingredienti (facoltativa)</label>
                <textarea id="newDishDesc" rows="2" placeholder="Ingredienti principali o allergeni..."
                          class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"></textarea>
              </div>

              <button type="submit" class="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm py-3.5 rounded-2xl shadow transition">
                ✅ Pubblica nel Menù
              </button>
            </form>
          </div>
        </div>

        <!-- LISTA PIATTI ATTUALI (CON TOGGLE ESAURITO & ELIMINA) -->
        <div class="lg:col-span-7">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="font-extrabold text-base text-white">📋 Piatti & Prodotti nel Menù (${state.catalog.length})</h2>
                <p class="text-xs text-slate-400">Puoi segnare un piatto come "Esaurito oggi" oppure eliminarlo definitivamente.</p>
              </div>
              <input type="text" value="${menuManageSearch}" oninput="menuManageSearch=this.value; renderAll();" placeholder="Cerca piatto..."
                     class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none" />
            </div>

            <div class="space-y-2.5">
              ${list.map(item => {
                const isAvail = productIsAvailable(item, state.inventory);
                return `
                  <div class="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0 flex-1">
                      <div class="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-2xl shrink-0">
                        ${item.emoji}
                      </div>
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <span class="text-[10px] font-bold uppercase text-indigo-400">${item.category}</span>
                          ${item.veg ? '<span class="text-[10px] text-emerald-400 font-bold">🌱 Veg</span>' : ''}
                          ${!isAvail ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-rose-500/20 text-rose-300">ESAURITO</span>' : ''}
                        </div>
                        <div class="font-bold text-sm text-white truncate">${item.name}</div>
                        <div class="text-xs text-slate-400">Vendita: <b class="text-white">€ ${item.price.toFixed(2)}</b> • Costo: € ${(item.cost || 0).toFixed(2)}</div>
                      </div>
                    </div>

                    <div class="flex items-center gap-2">
                      <button onclick="toggleMenuItemAvailability('${item.id}')"
                              class="px-3 py-2 rounded-xl text-xs font-extrabold border transition ${
                                isAvail
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                              }">
                        ${isAvail ? '🟢 Disponibile' : '🔴 Esaurito'}
                      </button>
                      <button onclick="editMenuItem('${item.id}')" class="px-3 py-2 rounded-xl text-xs font-extrabold bg-indigo-600/20 border border-indigo-500/30 text-indigo-300">⚙️ Prezzo & ingredienti</button>
                      <button onclick="removeMenuItem('${item.id}', '${item.name.replace(/'/g, "\\'")}')"
                              class="px-3 py-2 rounded-xl text-xs font-extrabold bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 transition">
                        🗑️ Rimuovi
                      </button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  async function addNewMenuItem(e) {
    e.preventDefault();
    const name = document.getElementById("newDishName").value.trim();
    const category = document.getElementById("newDishCategory").value;
    const price = Number(document.getElementById("newDishPrice").value);
    const cost = Number(document.getElementById("newDishCost").value) || 0;
    const veg = document.getElementById("newDishVeg").checked;
    const desc = document.getElementById("newDishDesc").value.trim() || "Specialità preparata al momento.";

    if (!name || price <= 0) return;

    const newItem = {
      id: "P-" + Date.now().toString().slice(-5),
      name,
      category,
      price: Number(price.toFixed(2)),
      cost: Number(cost.toFixed(2)),
      emoji: selectedNewEmoji,
      veg,
      available: true,
      desc
    };

    await syncEngine.dispatchEvent("CATALOG_UPDATE", {
      action: "add",
      item: newItem,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`,
      logMsg: `Aggiunto piatto al menù: "${name}" (€ ${newItem.price.toFixed(2)})`
    });

    notifyAdmin(`✅ Piatto <b>"${name}"</b> aggiunto al menù!`);
    renderAll();
  }

  async function toggleMenuItemAvailability(itemId) {
    const it = state.catalog.find(i => i.id === itemId);
    if (!it) return;
    await syncEngine.dispatchEvent("CATALOG_UPDATE", {
      action: "toggle",
      itemId,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`,
      logMsg: `Stato piatto "${it.name}" -> ${it.available === false ? "Disponibile" : "Esaurito"}`
    });
    notifyAdmin(`🔄 Disponibilità aggiornata per <b>${it.name}</b>.`);
  }

  function editMenuItem(itemId) {
    const item = state.catalog.find(i => i.id === itemId);
    if (!item) return;
    const links = Array.isArray(item.ingredients) ? item.ingredients : [];
    const rows = (state.inventory || []).map(inv => { const link = links.find(x => x.inventoryId === inv.id); return `<label class="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs"><input type="checkbox" data-inv-id="${inv.id}" ${link ? 'checked' : ''} class="w-4 h-4 accent-indigo-500" /><span class="flex-1 text-slate-200">${inv.name} <span class="text-slate-500">(${inv.stock} ${inv.unit})</span></span><input id="menuQty_${inv.id}" type="number" min="0.01" step="0.01" value="${link ? link.qty : 1}" class="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white" /></label>`; }).join('');
    document.body.insertAdjacentHTML('beforeend', `<div id="menuEditForm" class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"><form onsubmit="saveMenuItemEdit(event, '${item.id}')" class="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"><div><h3 class="font-extrabold text-white">⚙️ Personalizza ${safeAttr(item.name)}</h3><p class="text-xs text-slate-400">Modifica il prezzo e associa gli ingredienti. Se la giacenza scende sotto il necessario, il prodotto sarà automaticamente non disponibile.</p></div><div class="grid grid-cols-2 gap-3"><label class="text-xs font-bold text-slate-300">Prezzo vendita (€)<input id="menuEditPrice" type="number" min="0.01" step="0.01" required value="${item.price}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="text-xs font-bold text-slate-300">Costo (€)<input id="menuEditCost" type="number" min="0" step="0.01" required value="${item.cost || 0}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div><div><div class="text-xs font-bold text-slate-300 mb-2">Ingredienti necessari per 1 porzione</div><div class="space-y-2">${rows || '<div class="text-xs text-slate-500">Nessun ingrediente presente in magazzino.</div>'}</div></div><div class="flex justify-end gap-2"><button type="button" onclick="document.getElementById('menuEditForm').remove()" class="px-3 py-2 rounded-xl bg-slate-700 text-white">Annulla</button><button class="px-3 py-2 rounded-xl bg-indigo-600 text-white font-bold">Salva modifiche</button></div></form></div>`);
  }

  async function saveMenuItemEdit(e, itemId) {
    e.preventDefault();
    const item = state.catalog.find(i => i.id === itemId);
    const price = Number(document.getElementById('menuEditPrice').value), cost = Number(document.getElementById('menuEditCost').value);
    if (!item || !Number.isFinite(price) || price <= 0 || !Number.isFinite(cost) || cost < 0) return notifyAdmin('⚠️ Inserisci prezzi validi.');
    const ingredients = [...document.querySelectorAll('#menuEditForm input[data-inv-id]:checked')].map(box => ({ inventoryId: box.dataset.invId, qty: Number(document.getElementById(`menuQty_${box.dataset.invId}`).value) || 0 })).filter(x => x.qty > 0);
    await syncEngine.dispatchEvent('CATALOG_UPDATE', { action: 'edit', item: { ...item, price: Number(price.toFixed(2)), cost: Number(cost.toFixed(2)), ingredients }, operator: `${currentOperator.fullName} [${currentOperator.role}]`, logMsg: `Aggiornati prezzo e ingredienti di "${item.name}"` });
    document.getElementById('menuEditForm').remove();
    notifyAdmin(`✅ Prezzo e ingredienti di <b>${item.name}</b> aggiornati.`);
  }

  async function removeMenuItem(itemId, itemName) {
    if (!confirm(`Vuoi rimuovere definitivamente "${itemName}" dal menù?`)) return;
    await syncEngine.dispatchEvent("CATALOG_UPDATE", {
      action: "remove",
      itemId,
      operator: `${currentOperator.fullName} [${currentOperator.role}]`,
      logMsg: `Rimosso piatto dal menù: "${itemName}"`
    });
    notifyAdmin(`🗑️ Piatto <b>"${itemName}"</b> rimosso dal menù.`);
  }

  // =========================================================================
  // 6. MODULO 06: RIEPILOGO INCASSI (DASHBOARD CON TOTALE REALE AGGIORNATO)
  // =========================================================================
  function renderM06() {
    const closedRev = state.transactions.reduce((s, t) => s + t.total, 0);
    const openTablesRev = state.tables.reduce((s, t) => {
      const tOrders = state.qrOrders.filter(o => o.tableId === t.id && o.status !== "paid").reduce((x, o) => x + o.total, 0);
      return s + (tOrders > 0 ? tOrders : t.total);
    }, 0);
    const occupiedTables = state.tables.filter(t => t.status === "occupied").length;
    const pendingQr = state.qrOrders.filter(o => o.status !== "paid").length;

    const cartaTot = state.transactions.filter(t => t.method === "POS Carta").reduce((s, t) => s + t.total, 0);
    const contantiTot = state.transactions.filter(t => t.method === "Contanti").reduce((s, t) => s + t.total, 0);

    return `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="print-card bg-slate-900 border-2 border-emerald-500/40 rounded-2xl p-4">
          <div class="text-xs text-emerald-300 font-bold uppercase tracking-wider">💰 Incassato in Cassa (Chiuso)</div>
          <div class="text-3xl font-extrabold text-emerald-400 mt-1">€ ${closedRev.toFixed(2)}</div>
          <div class="text-[11px] text-slate-400 mt-1">Carta: € ${cartaTot.toFixed(2)} • Contanti: € ${contantiTot.toFixed(2)}</div>
        </div>

        <div class="print-card bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div class="text-xs text-slate-400 font-bold uppercase tracking-wider">⏳ Conti Tavoli Aperti</div>
          <div class="text-3xl font-extrabold text-amber-400 mt-1">€ ${openTablesRev.toFixed(2)}</div>
          <div class="text-[11px] text-slate-400 mt-1">In attesa di incasso al tavolo</div>
        </div>

        <div class="print-card bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div class="text-xs text-slate-400 font-bold uppercase tracking-wider">🪑 Tavoli & Postazioni Occupate</div>
          <div class="text-3xl font-extrabold text-indigo-400 mt-1">${occupiedTables} / ${state.tables.length}</div>
          <div class="text-[11px] text-slate-400 mt-1">Capienza totale: ${state.tables.reduce((s,t)=>s+t.seats,0)} posti</div>
        </div>

        <div class="print-card bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div class="text-xs text-slate-400 font-bold uppercase tracking-wider">📲 Comande QR Attive</div>
          <div class="text-3xl font-extrabold text-cyan-400 mt-1">${pendingQr}</div>
          <div class="text-[11px] text-slate-400 mt-1">${state.transactions.length} scontrini interni chiusi</div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 print-card bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div class="flex items-center justify-between mb-4">
            <h2 class="font-extrabold text-base text-white">🧾 Storico Incassi Chiusi Oggi</h2>
            <button onclick="window.print()" class="no-print bg-slate-800 hover:bg-slate-700 text-xs font-bold px-3.5 py-2 rounded-xl border border-slate-700">🖨️ Stampa Riepilogo</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-slate-400 border-b border-slate-800">
                <tr>
                  <th class="pb-2.5">Ora</th>
                  <th class="pb-2.5">Tavolo</th>
                  <th class="pb-2.5">Metodo</th>
                  <th class="pb-2.5">Operatore</th>
                  <th class="pb-2.5 text-right">Importo</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/70">
                ${state.transactions.map(tx => `
                  <tr>
                    <td class="py-2.5 text-slate-400">${tx.timestamp}</td>
                    <td class="py-2.5 font-bold text-white">${tx.tableName}</td>
                    <td class="py-2.5"><span class="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-semibold">${tx.method}</span></td>
                    <td class="py-2.5 text-slate-400">${tx.operator || "—"}</td>
                    <td class="py-2.5 text-right font-extrabold text-emerald-400">€ ${tx.total.toFixed(2)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="lg:col-span-5 no-print bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 class="font-extrabold text-base text-white">🛡️ Backup & Ripristino Dati</h2>
          <p class="text-xs text-slate-400 leading-relaxed">Esporta una copia di sicurezza JSON del gestionale oppure ripristina i dati iniziali di test.</p>
          <div class="flex flex-wrap gap-2">
            <button onclick="exportStateJson()" class="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl">⬇️ Scarica Backup JSON</button>
            <button onclick="exportTransactionsCsv()" class="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-bold text-xs px-4 py-2.5 rounded-xl">📊 Esporta Incassi CSV</button>
            <button onclick="resetDemoData()" class="bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-bold text-xs px-4 py-2.5 rounded-xl">🔄 Reset Dati Demo</button>
          </div>
        </div>
      </div>
    `;
  }

  function exportStateJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `infinity_backup_${new Date().toISOString().slice(0,10)}.json`;
    a.click();
  }
  function exportTransactionsCsv() {
    const esc = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = [['ID','Ora','Tavolo','Metodo','Operatore','Totale'], ...(state.transactions || []).map(tx => [tx.id, tx.timestamp, tx.tableName, tx.method, tx.operator, Number(tx.total || 0).toFixed(2)])];
    const blob = new Blob([rows.map(row => row.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `infinity_incassi_${new Date().toISOString().slice(0,10)}.csv`; a.click();
  }

  async function resetDemoData() {
    if (!confirm("Vuoi ripristinare tutti i dati dimostrativi iniziali?")) return;
    localStorage.removeItem(STORAGE_KEY);
    syncEngine.state = getDefaultState();
    state = syncEngine.state;
    await syncEngine.pushFullSnapshot(true);
    renderAll();
    notifyAdmin("🔄 Dati demo ripristinati!");
  }

  // =========================================================================
  // 7. MODULO 09: MAGAZZINO & COSTI
  // =========================================================================
  function renderM09() {
    const q = (document.getElementById("inventorySearch")?.value || "").toLowerCase();
    const items = state.inventory.filter(i => !q || `${i.name} ${i.category} ${i.supplier}`.toLowerCase().includes(q));
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 class="font-extrabold text-base text-white">📦 Ingredienti & Scorte</h2><button onclick="openInventoryForm()" class="bg-indigo-600 hover:bg-indigo-500 px-3 py-2 rounded-xl text-xs font-bold">＋ Nuovo ingrediente</button></div>
          <input id="inventorySearch" onchange="renderAll()" value="${safeAttr(q)}" placeholder="Cerca ingrediente, categoria o fornitore…" class="w-full mb-3 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white" />
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-slate-400 border-b border-slate-800">
                <tr>
                  <th class="pb-2">Articolo</th>
                  <th class="pb-2">Giacenza</th>
                  <th class="pb-2">Minimo</th>
                  <th class="pb-2 text-right">Rifornisci</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800">
                ${items.map((inv) => { const idx = state.inventory.indexOf(inv);
                  const low = inv.stock <= inv.minStock;
                  return `
                    <tr>
                      <td class="py-2.5 font-bold text-white">${inv.name} ${low ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">SOTTOSCORTA</span>' : ''}<div class="text-[10px] text-slate-500">${inv.category || 'Food'} · ${inv.supplier || 'Fornitore non indicato'}</div></td>
                      <td class="py-2.5 font-extrabold ${low ? 'text-rose-400' : 'text-emerald-400'}">${inv.stock} ${inv.unit}</td>
                      <td class="py-2.5 text-slate-400">${inv.minStock} ${inv.unit}</td>
                      <td class="py-2.5 text-right">
                        <div class="flex justify-end gap-1"><button onclick="adjustStock(${idx}, -1)" class="px-2 py-1 rounded-lg bg-rose-600/20 text-rose-300 font-bold">−</button><button onclick="adjustStock(${idx}, 1)" class="px-2 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 font-bold">＋</button><button onclick="editInventoryItem(${idx})" class="px-2 py-1 rounded-lg bg-slate-700 text-slate-200 font-bold">Modifica</button><button onclick="removeInventoryItem(${idx})" class="px-2 py-1 rounded-lg bg-rose-600/20 text-rose-300 font-bold">×</button></div>
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 class="font-extrabold text-base text-white">🎮 Margini Postazioni Gaming & VR</h2>
          ${state.gameStations.map(gs => {
            const hourlyCost = (gs.kwhHour * gs.energyCostKwh) + gs.licenseHour + gs.maintenanceHour + gs.depreciationHour;
            const netMargin = gs.sellPriceHour - hourlyCost;
            return `
              <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs space-y-1">
                <div class="flex justify-between font-bold text-white"><span>${gs.name}</span><span class="text-indigo-400">€ ${gs.sellPriceHour.toFixed(2)}/ora</span></div>
                <div class="flex justify-between text-slate-400"><span>Costi orari (energia+licenze+usura):</span><span>€ ${hourlyCost.toFixed(2)}/ora</span></div>
                <div class="flex justify-between font-extrabold text-emerald-400"><span>Utile Orario Netto:</span><span>+ € ${netMargin.toFixed(2)}/ora</span></div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  async function adjustStock(idx, delta) {
    const raw = prompt(`Quantità da ${delta > 0 ? 'caricare' : 'scaricare'} (${state.inventory[idx].unit})`, String(Math.abs(delta)));
    const amount = Number(String(raw || '').replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) return;
    state.inventory[idx].stock = Number(Math.max(0, state.inventory[idx].stock + (delta > 0 ? amount : -amount)).toFixed(2));
    await syncEngine.pushFullSnapshot(false);
    renderAll();
  }

  function inventoryFormHtml(item = {}, idx = -1) {
    return `<div id="inventoryForm" class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"><form onsubmit="saveInventoryItem(event, ${idx})" class="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"><div><h3 class="font-extrabold text-white">${idx < 0 ? 'Nuovo ingrediente' : 'Modifica ingrediente'}</h3><p class="text-xs text-slate-400 mt-1">Compila i campi obbligatori e poi premi “Salva ingrediente”.</p></div><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-xs font-bold text-slate-300">Nome ingrediente *<input id="invName" required maxlength="80" value="${safeAttr(item.name)}" placeholder="Es. Pomodori" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="text-xs font-bold text-slate-300">Categoria<input id="invCategory" maxlength="40" value="${safeAttr(item.category || 'Food')}" placeholder="Es. Food, Drink…" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-xs font-bold text-slate-300">Fornitore<input id="invSupplier" maxlength="80" value="${safeAttr(item.supplier)}" placeholder="Es. Ortofrutta Rossi" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="text-xs font-bold text-slate-300">Unità di misura *<input id="invUnit" required maxlength="10" value="${safeAttr(item.unit || 'pz')}" placeholder="kg, g, l, pz…" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div><div class="grid grid-cols-1 sm:grid-cols-3 gap-3"><label class="text-xs font-bold text-slate-300">Giacenza attuale *<input id="invStock" type="number" step="0.01" min="0" required value="${item.stock ?? 0}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="text-xs font-bold text-slate-300">Scorta minima *<input id="invMin" type="number" step="0.01" min="0" required value="${item.minStock ?? 0}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="text-xs font-bold text-slate-300">Costo per unità (€) *<input id="invCost" type="number" step="0.01" min="0" required value="${item.unitCost ?? 0}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div><div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2"><button type="button" onclick="document.getElementById('inventoryForm').remove()" class="px-3 py-2 rounded-xl bg-slate-700 text-white">Annulla</button><button class="px-3 py-2 rounded-xl bg-indigo-600 text-white font-bold">Salva ingrediente</button></div></form></div>`;
  }
  function openInventoryForm() { document.body.insertAdjacentHTML('beforeend', inventoryFormHtml()); }
  function editInventoryItem(idx) { document.body.insertAdjacentHTML('beforeend', inventoryFormHtml(state.inventory[idx], idx)); }
  async function removeInventoryItem(idx) { if (!confirm(`Eliminare ${state.inventory[idx].name}?`)) return; state.inventory.splice(idx, 1); await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin('🗑️ Ingrediente rimosso.'); }
  async function saveInventoryItem(e, idx) { e.preventDefault(); const v=id=>document.getElementById(id).value.trim(); const stock=Number(v('invStock')), minStock=Number(v('invMin')), unitCost=Number(v('invCost')), name=v('invName'), unit=v('invUnit'); if(!name || !unit || ![stock,minStock,unitCost].every(Number.isFinite) || stock<0 || minStock<0 || unitCost<0) return notifyAdmin('⚠️ Controlla i valori: nome e unità sono obbligatori e i numeri non possono essere negativi.'); const item={id:idx<0?'INV-'+Date.now():state.inventory[idx].id,name,category:v('invCategory')||'Food',supplier:v('invSupplier'),unit,stock,minStock,unitCost}; if(idx<0) state.inventory.unshift(item); else state.inventory[idx]=item; document.getElementById('inventoryForm').remove(); await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin('✅ Ingrediente salvato.'); }

  // =========================================================================
  // 8. MODULO 10: CALENDARIO & SALE
  // =========================================================================
  function bookingStartAt(b) {
    const value = new Date(`${b.date}T${b.start || "00:00"}:00`);
    return Number.isNaN(value.getTime()) ? null : value;
  }
  function bookingPaymentDue(b) {
    const start = bookingStartAt(b);
    return start && appNow().getTime() >= start.getTime() - (30 * 60 * 1000);
  }
  function bookingAmount(b) { return Number(b.totalAmount ?? 0) || 0; }
  function renderM10() {
    const dayBookings = state.bookings.filter(b => b.date === calendarDate);
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 class="font-extrabold text-base text-white mb-3">➕ Nuova Prenotazione Sala / VR</h2>
          <form onsubmit="addBooking(event)" class="space-y-3 text-xs">
            <label class="block text-slate-300">Titolo prenotazione *<input id="bkTitle" type="text" required placeholder="Es. Compleanno Luca" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" /></label>
            <div class="grid grid-cols-2 gap-2"><label class="block text-slate-300">Telefono cliente<input id="bkPhone" type="tel" placeholder="Es. 333 1234567" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="block text-slate-300">Email cliente<input id="bkEmail" type="email" placeholder="nome@email.it" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div>
            <label class="block text-slate-300">Sala o postazione<select id="bkResource" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white">
              <option>Sala Feste VIP</option>
              <option>Pod VR 01</option>
              <option>Pod VR 02</option>
              <option>Simulatore F1 #1</option>
              ${state.tables.filter(t => t.available !== false).map(t => `<option>${t.name}</option>`).join("")}
            </select></label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block text-slate-300">Ora inizio *<input id="bkStart" type="time" value="18:00" required class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
              <label class="block text-slate-300">Ora fine *<input id="bkEnd" type="time" value="20:00" required class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
            </div>
            <label class="block text-slate-300">Numero ospiti *<input id="bkGuests" type="number" min="1" max="50" value="8" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
            <label class="block text-slate-300">Totale da saldare (€)<input id="bkTotal" type="number" min="0" step="0.01" value="0" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
            <label class="block text-slate-300">Stato caparra<select id="bkDeposit" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"><option value="pending">Caparra da verificare</option><option value="paid">Caparra pagata</option></select></label><label class="block text-slate-300">Note operative<textarea id="bkNotes" rows="2" placeholder="Allergie, richieste…" class="mt-1 mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"></textarea></label>
            <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-3 rounded-xl">Salva Prenotazione</button>
          </form>
        </div>

        <div class="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-extrabold text-base text-white">📅 Prenotazioni del Giorno</h2>
            <button onclick="cleanupClosedBookings()" class="px-2.5 py-1.5 rounded-lg bg-rose-600/20 text-rose-300 text-[11px] font-bold">🗑️ Cancella chiuse/annullate</button>
            <label class="text-xs font-bold text-slate-300">Giorno <input aria-label="Giorno calendario" type="date" value="${calendarDate}" onchange="calendarDate=this.value; renderAll();" class="ml-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white" /></label>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center text-xs mb-3"><div class="bg-slate-950 rounded-xl p-2"><b class="block text-white">${dayBookings.length}</b><span class="text-slate-500">prenotazioni</span></div><div class="bg-slate-950 rounded-xl p-2"><b class="block text-white">${dayBookings.reduce((n,b)=>n+Number(b.guests||0),0)}</b><span class="text-slate-500">ospiti</span></div><div class="bg-slate-950 rounded-xl p-2"><b class="block text-white">${new Set(dayBookings.map(b=>b.resource)).size}</b><span class="text-slate-500">sale/postazioni</span></div></div>
          ${dayBookings.length === 0 ? `<div class="text-center py-8 text-xs text-slate-500">Nessuna prenotazione in questa data.</div>` : dayBookings.sort((a,b)=>a.start.localeCompare(b.start)).map(b => `
            <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 ${b.status === 'cancelled' ? 'opacity-60' : ''}">
              <div>
                <div class="text-xs font-extrabold text-indigo-400">${b.start} – ${b.end} • ${b.resource}</div>
                <div class="font-bold text-sm text-white">${b.title} (${b.guests} ospiti) <span class="text-[10px] text-slate-500">· ${b.status === 'closed' ? 'CHIUSA' : b.status === 'cancelled' ? 'ANNULLATA' : 'APERTA'}</span></div><div class="text-[11px] text-slate-500">${b.phone || ''}${b.email ? ' · '+b.email : ''}${b.notes ? ' · '+b.notes : ''}</div>
              </div>
              <div class="flex flex-wrap items-center gap-2"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${b.paymentStatus === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : bookingPaymentDue(b) ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-700 text-slate-300'}">${b.paymentStatus === 'paid' ? '✅ Saldato' : bookingPaymentDue(b) ? '💳 Saldo disponibile' : '⏳ Saldo non ancora disponibile'}</span>${b.status !== 'closed' && b.status !== 'cancelled' ? `<button onclick="closeBooking('${b.id}')" class="px-2 py-1 rounded-lg bg-slate-700 text-slate-200 text-[11px] font-bold">Chiudi</button><button onclick="cancelBooking('${b.id}')" class="px-2 py-1 rounded-lg bg-rose-600/20 text-rose-300 text-[11px] font-bold">Annulla</button>` : ''}${b.status !== 'closed' && b.status !== 'cancelled' && b.paymentStatus !== 'paid' && bookingPaymentDue(b) && bookingAmount(b) > 0 ? `<button onclick="settleBooking('${b.id}', 'POS Carta')" class="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">💳 Carta € ${bookingAmount(b).toFixed(2)}</button><button onclick="settleBooking('${b.id}', 'Contanti')" class="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold">💵 Contanti</button>` : ''}</div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  async function addBooking(e) {
    e.preventDefault();
    const v = id => document.getElementById(id).value;
    const start = v("bkStart"), end = v("bkEnd"), resource = v("bkResource");
    if (end <= start) return notifyAdmin("⚠️ L'ora di fine deve essere dopo l'inizio.");
    if (calendarDate < appNow().toLocaleDateString("sv")) return notifyAdmin("⚠️ Data già passata.");
    const busy = state.bookings.find(b => b.date === calendarDate && b.resource === resource && start < b.end && end > b.start);
    if (busy) return notifyAdmin(`⛔ ${resource} già occupata dalle ${busy.start} alle ${busy.end}.`);
    state.bookings.unshift({
      id: "BK-" + Math.floor(100 + Math.random() * 900),
      date: calendarDate,
      start: document.getElementById("bkStart").value,
      end: document.getElementById("bkEnd").value,
      resource: document.getElementById("bkResource").value,
      title: document.getElementById("bkTitle").value.trim(),
      guests: Number(document.getElementById("bkGuests").value) || 4,
      phone: document.getElementById("bkPhone").value.trim(), email: document.getElementById("bkEmail").value.trim(),
      deposit: document.getElementById("bkDeposit").value,
      totalAmount: Number(document.getElementById("bkTotal").value) || 0,
      paymentStatus: "unpaid",
      depositAmount: 50,
      notes: document.getElementById("bkNotes").value.trim(), status: "open"
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin("📅 Prenotazione salvata!");
  }
  async function settleBooking(id, method) {
    const booking = state.bookings.find(b => b.id === id);
    if (!booking || booking.paymentStatus === "paid") return notifyAdmin("ℹ️ Questa prenotazione risulta già saldata.");
    if (!bookingPaymentDue(booking)) return notifyAdmin("⏳ Il saldo sarà disponibile 30 minuti prima dell’inizio.");
    const amount = bookingAmount(booking);
    if (amount <= 0) return notifyAdmin("⚠️ Inserisci prima il totale da saldare nella prenotazione.");
    if (!confirm(`Confermi il saldo di € ${amount.toFixed(2)} con ${method}?`)) return;
    booking.paymentStatus = "paid";
    booking.paymentMethod = method;
    booking.paidAt = appNow().toISOString();
    state.auditLogs.unshift({ id: "LOG-" + Date.now(), time: appNow().toLocaleTimeString("it-IT"), role: currentOperator.fullName, module: "Prenotazioni", action: `Saldo prenotazione ${booking.id}: € ${amount.toFixed(2)} (${method})` });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`✅ Prenotazione ${booking.id} saldata: € ${amount.toFixed(2)}.`);
  }
  async function removeBooking(id) { if (!confirm('Rimuovere questa prenotazione?')) return; state.bookings = state.bookings.filter(b=>b.id!==id); await syncEngine.pushFullSnapshot(false); renderAll(); }
  async function setBookingStatus(id, status) { const b = state.bookings.find(x => x.id === id); if (!b) return; b.status = status; await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin(status === 'closed' ? '✅ Prenotazione chiusa.' : '↩️ Prenotazione annullata.'); }
  async function closeBooking(id) { await setBookingStatus(id, 'closed'); }
  async function cancelBooking(id) { if (confirm('Annullare questa prenotazione?')) await setBookingStatus(id, 'cancelled'); }
  async function cleanupClosedBookings() { const n = state.bookings.filter(b => b.status === 'closed' || b.status === 'cancelled').length; if (!n) return notifyAdmin('ℹ️ Non ci sono prenotazioni chiuse o annullate.'); if (!confirm(`Cancellare ${n} prenotazioni chiuse o annullate?`)) return; state.bookings = state.bookings.filter(b => b.status !== 'closed' && b.status !== 'cancelled'); await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin(`🗑️ ${n} prenotazioni eliminate.`); }

  // =========================================================================
  // 9. MODULO 11: PREVENTIVI EVENTI
  // =========================================================================
  let quoteSearch = "";
  const quoteStatus = { draft: ["Bozza", "bg-slate-700 text-slate-200"], sent: ["Inviato", "bg-blue-500/20 text-blue-300"], confirmed: ["Confermato", "bg-emerald-500/20 text-emerald-300"], closed: ["Chiuso", "bg-cyan-500/20 text-cyan-300"], cancelled: ["Annullato", "bg-rose-500/20 text-rose-300"] };
  function renderM11() {
    const search = quoteSearch.trim().toLowerCase();
    const quotes = (state.quotes || []).filter(q => !search || `${q.clientName || ""} ${q.eventType || ""} ${q.id || ""}`.toLowerCase().includes(search));
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 class="font-extrabold text-base text-white mb-1">🧾 Nuovo preventivo evento</h2><p class="text-xs text-slate-400 mb-4">Inserisci i dati, controlla il totale e salva il preventivo come bozza.</p>
          <form onsubmit="createQuote(event)" class="space-y-3 text-xs">
            <label class="block font-bold text-slate-300">Nome cliente *<input id="qtClient" type="text" required maxlength="100" placeholder="Es. Giulia Ferretti" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" /></label>
            <label class="block font-bold text-slate-300">Tipo evento *<input id="qtEventType" type="text" required maxlength="80" placeholder="Es. Compleanno, laurea, torneo…" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" /></label>
            <div class="grid grid-cols-2 gap-2"><label class="block font-bold text-slate-300">Data evento *<input id="qtDate" type="date" required value="${appNow().toISOString().slice(0,10)}" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="block font-bold text-slate-300">Ora inizio *<input id="qtStart" type="time" required value="18:00" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div>
            <label class="block font-bold text-slate-300">Sala / postazione<input id="qtRoom" type="text" maxlength="80" placeholder="Es. Sala Feste VIP" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
            <div class="grid grid-cols-2 gap-2"><label class="block font-bold text-slate-300">Numero ospiti *<input id="qtGuests" type="number" min="1" max="500" required value="15" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label><label class="block font-bold text-slate-300">Ore VR/Gaming *<input id="qtHours" type="number" min="0" max="24" step="0.5" required value="2" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label></div>
            <label class="block font-bold text-slate-300">Sconto (%)<input id="qtDiscount" type="number" min="0" max="100" step="1" value="0" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" /></label>
            <label class="block font-bold text-slate-300">Note operative<textarea id="qtNotes" rows="3" maxlength="500" placeholder="Allergie, torta, orari, richieste speciali…" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white"></textarea></label>
            <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-3 rounded-xl">💾 Calcola e salva bozza</button>
          </form>
        </div>
        <div class="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2"><div><h2 class="font-extrabold text-base text-white">📄 Preventivi ed eventi</h2><p class="text-xs text-slate-400">Cerca, conferma, chiudi o annulla ogni proposta.</p></div><div class="flex flex-wrap items-center gap-2"><span class="text-xs text-indigo-300 font-bold">${quotes.length} risultati</span><button onclick="cleanupClosedQuotes()" class="px-2.5 py-1.5 rounded-lg bg-rose-600/20 text-rose-300 text-[11px] font-bold">🗑️ Cancella chiusi/annullati</button><button onclick="cleanupAllQuotes()" class="px-2.5 py-1.5 rounded-lg bg-red-700 text-white text-[11px] font-bold">⚠️ Cancella tutti</button></div></div>
          <label class="block text-xs font-bold text-slate-300">Cerca per cliente, evento o codice<input id="quoteSearch" value="${safeAttr(quoteSearch)}" onchange="quoteSearch=this.value; renderAll()" placeholder="Scrivi almeno una parte del nome e premi Invio…" class="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" /></label>
          ${quotes.length === 0 ? `<div class="text-center py-10 text-sm text-slate-500">Nessun preventivo trovato. Prova a cambiare la ricerca.</div>` : quotes.map(q => { const meta = quoteStatus[q.status || "draft"] || quoteStatus.draft; const total = Number(q.total) || 0; return `<div class="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3"><div class="flex flex-wrap items-start justify-between gap-2"><div><div class="font-extrabold text-sm text-white">${q.clientName || "Cliente senza nome"}</div><div class="text-xs text-slate-400">${q.id} · ${q.eventType || "Evento"} · ${q.guests || 0} ospiti</div><div class="text-xs text-slate-500 mt-1">${q.eventDate ? `📅 ${q.eventDate} ${q.eventStart || ""}` : "Data da definire"}${q.room ? ` · 📍 ${q.room}` : ""}</div></div><div class="text-right"><span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold ${meta[1]}">${meta[0]}</span><div class="font-extrabold text-lg text-emerald-400 mt-1">€ ${total.toFixed(2)}</div></div></div><div class="text-xs text-slate-300 bg-slate-900 rounded-xl p-2.5">${q.notes || "Nessuna nota operativa"}</div><div class="flex flex-wrap gap-2">${(q.status || "draft") !== "confirmed" && (q.status || "draft") !== "cancelled" && q.status !== "closed" ? `<button onclick="confirmQuote('${q.id}')" class="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">✅ Conferma</button><button onclick="cancelQuote('${q.id}')" class="px-3 py-2 rounded-xl bg-rose-600/20 text-rose-300 text-xs font-bold">✕ Annulla</button>` : ""}${q.status === "confirmed" ? `<button onclick="closeQuote('${q.id}')" class="px-3 py-2 rounded-xl bg-cyan-600/20 text-cyan-300 text-xs font-bold">✅ Chiudi evento</button>` : ""}${q.status === "cancelled" ? `<button onclick="reopenQuote('${q.id}')" class="px-3 py-2 rounded-xl bg-slate-700 text-white text-xs font-bold">↩ Riapri</button>` : ""}</div></div>`; }).join("")}
        </div>
      </div>`;
  }

  async function createQuote(e) {
    e.preventDefault();
    const clientName = document.getElementById("qtClient").value.trim();
    const guests = Number(document.getElementById("qtGuests").value);
    const hours = Number(document.getElementById("qtHours").value);
    const discountPct = Math.max(0, Math.min(100, Number(document.getElementById("qtDiscount").value) || 0));
    if (!clientName || !Number.isFinite(guests) || guests < 1 || !Number.isFinite(hours) || hours < 0) return notifyAdmin("⚠️ Controlla nome, ospiti e ore dell’evento.");
    const total = Number((((guests * 16) + (hours * 75)) * (1 - discountPct / 100)).toFixed(2));
    state.quotes.unshift({
      id: "QT-" + Date.now().toString().slice(-4),
      clientName,
      eventType: document.getElementById("qtEventType").value.trim(),
      eventDate: document.getElementById("qtDate").value,
      eventStart: document.getElementById("qtStart").value,
      room: document.getElementById("qtRoom").value.trim(),
      guests,
      gamingHours: hours,
      discountPct,
      total,
      notes: document.getElementById("qtNotes").value.trim(),
      status: "draft",
      createdAt: appNow().toISOString()
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`🧾 Preventivo per ${clientName} salvato (€ ${total.toFixed(2)})!`);
  }

  async function updateQuoteStatus(id, status) {
    const quote = (state.quotes || []).find(q => q.id === id);
    if (!quote) return;
    quote.status = status;
    quote.updatedAt = appNow().toISOString();
    state.auditLogs.unshift({ id: "LOG-" + Date.now(), time: appNow().toLocaleTimeString("it-IT"), role: currentOperator.fullName, module: "Preventivi", action: `Preventivo ${id} -> ${(quoteStatus[status] || [status])[0]}` });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`✅ Preventivo ${id}: ${(quoteStatus[status] || [status])[0]}.`);
  }
  async function confirmQuote(id) { const q = (state.quotes || []).find(x => x.id === id); if (q && confirm(`Confermare il preventivo di ${q.clientName}?`)) await updateQuoteStatus(id, "confirmed"); }
  async function cancelQuote(id) { const q = (state.quotes || []).find(x => x.id === id); if (q && confirm(`Annullare il preventivo di ${q.clientName}?`)) await updateQuoteStatus(id, "cancelled"); }
  async function reopenQuote(id) { await updateQuoteStatus(id, "draft"); }
  async function closeQuote(id) { if (confirm('Chiudere questo evento?')) await updateQuoteStatus(id, 'closed'); }
  async function cleanupClosedQuotes() { const n = (state.quotes || []).filter(q => q.status === 'closed' || q.status === 'cancelled').length; if (!n) return notifyAdmin('ℹ️ Non ci sono preventivi chiusi o annullati.'); if (!confirm(`Cancellare ${n} preventivi chiusi o annullati?`)) return; state.quotes = state.quotes.filter(q => q.status !== 'closed' && q.status !== 'cancelled'); await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin(`🗑️ ${n} preventivi eliminati.`); }
  async function cleanupAllQuotes() { const n = (state.quotes || []).length; if (!n) return notifyAdmin('ℹ️ La lista preventivi è già vuota.'); if (!confirm(`Cancellare TUTTI i ${n} preventivi? Questa operazione non si può annullare.`)) return; if (!confirm('Confermi definitivamente la cancellazione di tutti i preventivi?')) return; state.quotes = []; await syncEngine.pushFullSnapshot(false); renderAll(); notifyAdmin(`🗑️ ${n} preventivi eliminati dalla lista.`); }

  // =========================================================================
  // 10. MODULO 12: CLIENTI, GESTIONE OPERATORI (SICUREZZA) & LOG
  // =========================================================================
  function renderM12() {
    const isAdmin = currentOperator && currentOperator.role === "Admin";
    return `
      <div class="space-y-6">
        ${isAdmin ? `
          <div class="bg-slate-900 border-2 border-indigo-500/40 rounded-2xl p-5">
            <div class="mb-4">
              <h2 class="font-extrabold text-base text-white">🔐 Gestione Operatori & Credenziali di Accesso</h2>
              <p class="text-xs text-slate-400">Crea nuovi account per camerieri o cassieri, oppure abilita/disabilita gli accessi esistenti.</p>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form onsubmit="addOperatorAccount(event)" class="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
                <div class="font-bold text-sm text-indigo-300">➕ Nuovo Account Operatore</div>
                  <div class="grid grid-cols-2 gap-2"><input id="opFirstName" type="text" required placeholder="Nome" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" /><input id="opLastName" type="text" required placeholder="Cognome" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" /></div>
                  <input id="opFullName" type="hidden" />
                  <input id="opPhone" type="tel" required placeholder="Numero di telefono" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                  <input id="opEmail" type="email" required placeholder="Email per invio credenziali" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                <input id="opUsername" type="text" required placeholder="Username (es. cassa2)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                <p class="text-[11px] text-slate-500">Il dipendente imposterà il proprio PIN tramite un link personale valido 24 ore.</p>
                <select id="opRole" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white">
                  <option value="Cassiere">Cassiere (Incassi + Tavoli)</option>
                  <option value="Cameriere">Cameriere (Solo Tavoli & Comande)</option>
                  <option value="Event Manager">Event Manager (Sale & Preventivi)</option>
                  <option value="Admin">Admin (Accesso Completo)</option>
                </select>
                <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-2.5 rounded-xl">Crea e invia invito</button>
              </form>

              <div class="lg:col-span-7 space-y-2">
                ${(state.operators || []).map(op => `
                  <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div class="font-bold text-sm text-white">${op.fullName}</div>
                <div class="text-slate-400">Username: <b class="text-indigo-300">${op.username}</b> • Ruolo: <b>${op.role}</b> · ${op.email || 'email non inserita'}</div>
                    </div>
                    ${op.id !== "OP1" ? `
                      <div class="flex flex-wrap gap-2"><button onclick="toggleOperatorActive('${op.id}')" class="px-3 py-1.5 rounded-lg font-bold ${
                        op.active !== false ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }">
                        ${op.status === 'pending' ? '✉️ Invito pendente' : op.active !== false ? '🟢 Attivo' : '⛔ Disabilitato'}
                      </button><button onclick="deleteOperatorAccount('${op.id}')" class="px-3 py-1.5 rounded-lg bg-rose-600/20 text-rose-300 font-bold">🗑️ Elimina</button></div>
                    ` : `<span class="text-[11px] text-slate-500 font-semibold">Admin Principale</span>`}
                  </div>
                `).join("")}
              </div>
            </div>
          </div>
        ` : ""}

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div class="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <h2 class="font-extrabold text-base text-white mb-3">👥 Rubrica Clienti</h2>
            <div class="space-y-2">
              ${state.customers.map(c => `
                <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs flex justify-between items-center">
                  <div>
                    <div class="font-bold text-sm text-white">${c.name}</div>
                    <div class="text-slate-400">${c.phone} • ${c.segment}</div>
                  </div>
                  <div class="font-extrabold text-emerald-400">€ ${c.totalSpent.toFixed(0)}</div>
                </div>
              `).join("")}
            </div>
          </div>

          <div class="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <h2 class="font-extrabold text-base text-white mb-3">📜 Registro Attività Operatori (Audit Log)</h2>
            <div class="space-y-1.5 max-h-72 overflow-y-auto text-xs font-mono">
              ${state.auditLogs.slice(0, 25).map(l => `
                <div class="bg-slate-950 border border-slate-800/80 rounded-lg px-2.5 py-2">
                  <span class="text-slate-500">[${l.time}]</span>
                  <span class="text-indigo-400 font-bold">${l.role}:</span>
                  <span class="text-slate-200">${l.action}</span>
                </div>
              `).join("")}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  async function addOperatorAccount(e) {
    e.preventDefault();
    const firstName = document.getElementById("opFirstName").value.trim();
    const lastName = document.getElementById("opLastName").value.trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const phone = document.getElementById("opPhone").value.trim();
    const email = document.getElementById("opEmail").value.trim().toLowerCase();
    const username = document.getElementById("opUsername").value.trim().toLowerCase();
    const role = document.getElementById("opRole").value;
    if (!firstName || !lastName || !phone || !fullName || !username) return notifyAdmin("⚠️ Compila tutti i campi del dipendente.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return notifyAdmin("⚠️ Inserisci un indirizzo email valido.");
    try { const vr = await fetch('/api/verify-email', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email}) }); const vd = await vr.json(); if (!vr.ok || !vd.valid) return notifyAdmin(`⚠️ Email non verificata: ${vd.error || 'dominio non raggiungibile'}.`); } catch (_) { return notifyAdmin('⚠️ Impossibile verificare l’email: controlla la connessione.'); }

    if (state.operators.some(o => o.username.toLowerCase() === username)) {
      notifyAdmin("⚠️ Username già esistente!");
      return;
    }

    const inviteResponse = await fetch('/api/operator-invite', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ username, fullName, phone, email, role }) });
    const inviteData = await inviteResponse.json();
    if (!inviteResponse.ok) return notifyAdmin(`⚠️ Invito non creato: ${inviteData.error || 'errore server'}.`);
    state.operators.push({
      id: "OP-" + Date.now().toString().slice(-4),
      username,
      fullName,
      role,
      active: false, status: "pending", firstName, lastName, phone, email, emailVerified: true, inviteSentAt: Date.now()
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    try { await navigator.clipboard.writeText(inviteData.inviteUrl); } catch (_) {}
    notifyAdmin(`✅ Invito creato per <b>${fullName}</b>. Link copiato negli appunti; apri la mail precompilata per inviarlo.`);
    window.location.href = inviteData.mailto;
  }

  async function toggleOperatorActive(opId) {
    const op = state.operators.find(o => o.id === opId);
    if (!op) return;
    op.active = op.active === false ? true : false;
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`🔄 Stato operatore ${op.username} aggiornato.`);
  }
  async function deleteOperatorAccount(opId) {
    const op = state.operators.find(o => o.id === opId);
    if (!op || op.id === "OP1") return notifyAdmin("⛔ L’Admin principale non può essere eliminato.");
    if (!confirm(`Eliminare definitivamente l’utente ${op.fullName} (${op.username})?`)) return;
    const res = await fetch('/api/operator-delete', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ username: op.username }) });
    if (!res.ok) return notifyAdmin('⛔ Eliminazione non riuscita.');
    state.operators = state.operators.filter(x => x.id !== opId);
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`🗑️ Utente ${op.username} eliminato.`);
  }

  // =========================================================================
  // 11. QR CODES MODAL
  // =========================================================================
  async function showQrModal() {
    const tableTokens = await (await fetch("/api/tokens")).json();
    const host = syncEngine.lanIp || location.hostname;
    const baseDir = `${location.protocol}//${host}:${syncEngine.lanPort || location.port || 8081}/`;
    const grid = document.getElementById("qrGrid");
    document.getElementById('qrBaseUrlNote').textContent = `Apri ${baseDir} sul telefono collegato alla stessa rete Wi‑Fi. Se Safari non apre il link, verifica che il PC e l’iPhone siano sulla stessa rete e che la porta ${syncEngine.lanPort || 8081} sia consentita.`;
    grid.innerHTML = state.tables.map(t => {
      const targetUrl = `${baseDir}ambiente2_menu_qr.html?k=${tableTokens[t.id]}`;
      const svg = QRCodeSVG.toSVG(targetUrl, 4);
      return `
        <div class="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col items-center text-center">
          <div class="font-bold text-sm text-white">${t.name}</div>
          <div class="text-[11px] text-indigo-400 mb-2">${t.area}</div>
          <div class="w-36 h-36 bg-white p-2 rounded-xl shadow">${svg}</div>
          <a href="${targetUrl}" target="_blank" class="mt-2.5 text-[11px] font-bold text-emerald-400 hover:underline">Apri Link Tavolo ↗</a>
        </div>
      `;
    }).join("");
    const m = document.getElementById("qrModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
  }

  function closeQrModal() {
    const m = document.getElementById("qrModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  // =========================================================================
  // 12. RENDER CONTROLLER & BOOTSTRAP
  // =========================================================================
  function renderAll() {
    if (!currentOperator) return;
    renderSidebar();
    renderLiveAlertBanner();
    const ws = document.getElementById("mainWorkspace");
    if (currentModule === "m07") ws.innerHTML = renderM07();
    else if (currentModule === "m08") ws.innerHTML = renderM08();
    else if (currentModule === "m_menu") ws.innerHTML = renderMenuManager();
    else if (currentModule === "m06") ws.innerHTML = renderM06();
    else if (currentModule === "m09") ws.innerHTML = renderM09();
    else if (currentModule === "m10") ws.innerHTML = renderM10();
    else if (currentModule === "m11") ws.innerHTML = renderM11();
    else if (currentModule === "m12") ws.innerHTML = renderM12();
  }

  window.addEventListener("DOMContentLoaded", async () => {
    syncEngine = new InfinitySyncEngine(
      (newState) => {
        state = newState;
        if (currentOperator) renderAll();
      },
      (evt) => {
        if (!currentOperator) return;
        if (evt.type === "NEW_QR_ORDER") {
          notifyAdmin(`🔔 Nuova comanda QR da <b>${evt.payload.order.tableName}</b> (€ ${evt.payload.order.total.toFixed(2)})!`);
        } else if (evt.type === "SERVICE_ALERT") {
          notifyAdmin(`📣 <b>${evt.payload.alert.tableName}</b>: ${evt.payload.alert.details}`);
        }
      }
    );
    state = syncEngine.state;

    // Ripristina sessione operatore se già loggato in questa scheda
    const savedOpId = sessionStorage.getItem("infinity_logged_operator_id");
    if (savedOpId) {
      const found = (state.operators || []).find(o => o.id === savedOpId && o.active !== false);
      if (found) currentOperator = found;
    }

    const net = await syncEngine.initNetworkSync();
    calendarDate = appNow().toISOString().slice(0, 10);
    if (net.serverMode) {
      document.getElementById("lanStatusTitle").textContent = `Wi-Fi LAN Attivo (${net.lanIp})`;
      document.getElementById("lanStatusSub").textContent = `Smartphone: http://${net.lanIp}:${net.lanPort}/ambiente2_menu_qr.html`;
    }

    applySessionUI();
    setInterval(() => { if (currentOperator && currentModule === "m10") renderAll(); }, 30000);
  });
