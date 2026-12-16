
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
  let calendarDate = new Date().toISOString().slice(0, 10);

  // =========================================================================
  // 1. SICUREZZA & GESTIONE ACCESSI OPERATORE
  // =========================================================================
  const ROLE_PERMISSIONS = {
    "Admin":         ["m07", "m08", "m_menu", "m06", "m09", "m10", "m11", "m12"],
    "Cassiere":      ["m07", "m08", "m10", "m06"],
    "Cameriere":     ["m07", "m08"],
    "Event Manager": ["m06", "m10", "m11", "m12"]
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

    const allowed = ROLE_PERMISSIONS[op.role] || ["m07"];
    if (!allowed.includes(currentModule)) {
      currentModule = allowed[0];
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
    renderAll();
  }

  function canAccess(modId) {
    if (!currentOperator) return false;
    return (ROLE_PERMISSIONS[currentOperator.role] || []).includes(modId);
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
    const getTableOpenTotal = (tableId) => {
      return state.qrOrders
        .filter(o => o.tableId === tableId && o.status !== "paid")
        .reduce((s, o) => s + o.total, 0);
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
                  const tableGrandTotal = getTableOpenTotal(ord.tableId);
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
                        <div class="text-[11px] text-slate-400">Totale da incassare (${ord.tableName}):</div>
                        <div class="font-extrabold text-xl text-emerald-400">€ ${tableGrandTotal.toFixed(2)}</div>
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

                        ${canCashout() ? `
                          <button onclick="quickCashoutTable('${ord.tableId}', 'POS Carta')" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs px-4 py-2.5 rounded-xl shadow transition">
                            💳 Incassa Carta
                          </button>
                          <button onclick="quickCashoutTable('${ord.tableId}', 'Contanti')" class="bg-teal-600 hover:bg-teal-500 text-white font-extrabold text-xs px-4 py-2.5 rounded-xl shadow transition">
                            💵 Incassa Contanti
                          </button>
                          <button onclick="loadTableOrdersToPos('${ord.tableId}')" class="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs px-3 py-2.5 rounded-xl transition" title="Carica in cassa per aggiungere articoli, fare sconti o dividere il conto">
                            ✏️ Modifica / Dividi
                          </button>
                        ` : ""}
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
                  ${state.tables.map(t => `<option value="${t.id}" ${posTableId === t.id ? "selected" : ""}>${t.name} (${t.area})</option>`).join("")}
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
        totalAmount += ord.total;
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
                  ${state.tables.filter(t => t.id !== sel.id && t.status === "free").map(t => `<option value="${t.id}">${t.name} (${t.area})</option>`).join("")}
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
                const isAvail = item.available !== false;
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
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 class="font-extrabold text-base text-white mb-3">📦 Scorte Magazzino & Sottoscorta</h2>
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
                ${state.inventory.map((inv, idx) => {
                  const low = inv.stock <= inv.minStock;
                  return `
                    <tr>
                      <td class="py-2.5 font-bold text-white">${inv.name} ${low ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">SOTTOSCORTA</span>' : ''}</td>
                      <td class="py-2.5 font-extrabold ${low ? 'text-rose-400' : 'text-emerald-400'}">${inv.stock} ${inv.unit}</td>
                      <td class="py-2.5 text-slate-400">${inv.minStock} ${inv.unit}</td>
                      <td class="py-2.5 text-right">
                        <button onclick="adjustStock(${idx}, 5)" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 font-bold">+5 ${inv.unit}</button>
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
    state.inventory[idx].stock = Number(Math.max(0, state.inventory[idx].stock + delta).toFixed(2));
    await syncEngine.pushFullSnapshot(false);
    renderAll();
  }

  // =========================================================================
  // 8. MODULO 10: CALENDARIO & SALE
  // =========================================================================
  function renderM10() {
    const dayBookings = state.bookings.filter(b => b.date === calendarDate);
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 class="font-extrabold text-base text-white mb-3">➕ Nuova Prenotazione Sala / VR</h2>
          <form onsubmit="addBooking(event)" class="space-y-3 text-xs">
            <input id="bkTitle" type="text" required placeholder="Titolo (es. Compleanno Luca)" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" />
            <select id="bkResource" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white">
              <option>Sala Feste VIP</option>
              <option>Pod VR 01</option>
              <option>Pod VR 02</option>
              <option>Simulatore F1 #1</option>
              <option>Tavolo 06 (8 posti)</option>
            </select>
            <div class="grid grid-cols-2 gap-2">
              <input id="bkStart" type="time" value="18:00" required class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" />
              <input id="bkEnd" type="time" value="20:00" required class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" />
            </div>
            <input id="bkGuests" type="number" min="1" max="50" value="8" placeholder="Ospiti" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" />
            <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-3 rounded-xl">Salva Prenotazione</button>
          </form>
        </div>

        <div class="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="font-extrabold text-base text-white">📅 Prenotazioni del Giorno</h2>
            <input type="date" value="${calendarDate}" onchange="calendarDate=this.value; renderAll();" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white" />
          </div>
          ${dayBookings.length === 0 ? `<div class="text-center py-8 text-xs text-slate-500">Nessuna prenotazione in questa data.</div>` : dayBookings.map(b => `
            <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="text-xs font-extrabold text-indigo-400">${b.start} – ${b.end} • ${b.resource}</div>
                <div class="font-bold text-sm text-white">${b.title} (${b.guests} ospiti)</div>
              </div>
              <span class="px-2.5 py-1 rounded-full text-xs font-bold ${b.deposit === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}">
                ${b.deposit === 'paid' ? 'Caparra OK' : 'In Attesa Caparra'}
              </span>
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
    if (calendarDate < new Date().toLocaleDateString("sv")) return notifyAdmin("⚠️ Data già passata.");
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
      deposit: "paid",
      depositAmount: 50,
      notes: ""
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin("📅 Prenotazione salvata!");
  }

  // =========================================================================
  // 9. MODULO 11: PREVENTIVI EVENTI
  // =========================================================================
  function renderM11() {
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h2 class="font-extrabold text-base text-white mb-3">🧾 Crea Preventivo Festa / Evento</h2>
          <form onsubmit="createQuote(event)" class="space-y-3 text-xs">
            <input id="qtClient" type="text" required placeholder="Nome Cliente" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white" />
            <div class="grid grid-cols-2 gap-2">
              <input id="qtGuests" type="number" min="4" max="100" value="15" placeholder="N° Ospiti" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" />
              <input id="qtHours" type="number" min="1" max="6" value="2" placeholder="Ore VR/Gaming" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white" />
            </div>
            <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-3 rounded-xl">Calcola e Salva Preventivo</button>
          </form>
        </div>
        <div class="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 class="font-extrabold text-base text-white">📄 Preventivi Emessi</h2>
          ${state.quotes.map(q => `
            <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
              <div>
                <div class="font-bold text-sm text-white">${q.clientName} (${q.guests} ospiti)</div>
                <div class="text-xs text-slate-400">${q.id} • ${q.gamingHours}h Gaming & Buffet</div>
              </div>
              <div class="font-extrabold text-lg text-emerald-400">€ ${q.total.toFixed(2)}</div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  async function createQuote(e) {
    e.preventDefault();
    const clientName = document.getElementById("qtClient").value.trim();
    const guests = Number(document.getElementById("qtGuests").value) || 15;
    const hours = Number(document.getElementById("qtHours").value) || 2;
    const total = Number(((guests * 16) + (hours * 75)).toFixed(2));
    state.quotes.unshift({
      id: "QT-" + Date.now().toString().slice(-4),
      clientName,
      guests,
      gamingHours: hours,
      total
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`🧾 Preventivo per ${clientName} salvato (€ ${total.toFixed(2)})!`);
  }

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
                <input id="opFullName" type="text" required placeholder="Nome e Ruolo (es. Chiara - Cassa Sera)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                <div class="grid grid-cols-2 gap-2">
                  <input id="opUsername" type="text" required placeholder="Username (es. cassa2)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                  <input id="opPin" type="text" required placeholder="PIN (es. 4444)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white" />
                </div>
                <select id="opRole" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white">
                  <option value="Cassiere">Cassiere (Incassi + Tavoli)</option>
                  <option value="Cameriere">Cameriere (Solo Tavoli & Comande)</option>
                  <option value="Event Manager">Event Manager (Sale & Preventivi)</option>
                  <option value="Admin">Admin (Accesso Completo)</option>
                </select>
                <button type="submit" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold py-2.5 rounded-xl">Crea Operatore</button>
              </form>

              <div class="lg:col-span-7 space-y-2">
                ${(state.operators || []).map(op => `
                  <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div class="font-bold text-sm text-white">${op.fullName}</div>
                      <div class="text-slate-400">Username: <b class="text-indigo-300">${op.username}</b> • PIN: <b class="text-amber-300">••••</b> • Ruolo: <b>${op.role}</b></div>
                    </div>
                    ${op.id !== "OP1" ? `
                      <button onclick="toggleOperatorActive('${op.id}')" class="px-3 py-1.5 rounded-lg font-bold ${
                        op.active !== false ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }">
                        ${op.active !== false ? '🟢 Attivo' : '⛔ Disabilitato'}
                      </button>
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
    const fullName = document.getElementById("opFullName").value.trim();
    const username = document.getElementById("opUsername").value.trim().toLowerCase();
    const pin = document.getElementById("opPin").value.trim();
    const role = document.getElementById("opRole").value;
    if (!fullName || !username || !pin) return;

    if (state.operators.some(o => o.username.toLowerCase() === username)) {
      notifyAdmin("⚠️ Username già esistente!");
      return;
    }

    state.operators.push({
      id: "OP-" + Date.now().toString().slice(-4),
      username,
      pin,
      fullName,
      role,
      active: true
    });
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`✅ Operatore <b>${fullName}</b> (${username}) creato!`);
  }

  async function toggleOperatorActive(opId) {
    const op = state.operators.find(o => o.id === opId);
    if (!op) return;
    op.active = op.active === false ? true : false;
    await syncEngine.pushFullSnapshot(false);
    renderAll();
    notifyAdmin(`🔄 Stato operatore ${op.username} aggiornato.`);
  }

  // =========================================================================
  // 11. QR CODES MODAL
  // =========================================================================
  async function showQrModal() {
    const tableTokens = await (await fetch("/api/tokens")).json();
    const baseDir = `http://${syncEngine.lanIp}:${syncEngine.lanPort}/`;
    const grid = document.getElementById("qrGrid");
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
    if (net.serverMode) {
      document.getElementById("lanStatusTitle").textContent = `Wi-Fi LAN Attivo (${net.lanIp})`;
      document.getElementById("lanStatusSub").textContent = `Smartphone: http://${net.lanIp}:${net.lanPort}/ambiente2_menu_qr.html`;
    }

    applySessionUI();
  });
