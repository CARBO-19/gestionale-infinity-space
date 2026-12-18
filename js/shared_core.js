// ============================================================================
// PURE JS ISO/IEC 18004 QR CODE GENERATOR (Byte Mode, ECC Level L, Ver 1-8)
// 100% offline, zero external dependencies, scannable by any smartphone camera
// ============================================================================
const QRCodeSVG = (function() {
  // Capacity (data codewords) for Versions 1..8 at ECC Level L
  const DATA_CODEWORDS_L = [0, 19, 34, 55, 80, 108, 136, 156, 194];
  const ECC_CODEWORDS_L  = [0,  7, 10, 15, 20,  26,  18,  20,  24]; // per block
  const NUM_BLOCKS_L     = [0,  1,  1,  1,  1,   1,   2,   2,   2];
  const ALIGN_POS = [
    [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42]
  ];

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, eccLen) {
    const gen = rsGeneratorPoly(eccLen);
    const res = new Uint8Array(data.length + eccLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function getFormatBits(mask) {
    // ECC Level L = 01, format = (01 << 3) | mask
    let data = (1 << 3) | mask;
    let rem = data << 10;
    const poly = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= poly << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function getVersionBits(ver) {
    let rem = ver << 12;
    const poly = 0x1f25;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= poly << (i - 12);
    }
    return (ver << 12) | rem;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let ver = 1;
    while (ver <= 8 && DATA_CODEWORDS_L[ver] < bytes.length + 2) ver++;
    if (ver > 8) ver = 8; // clamp

    const totalDataCW = DATA_CODEWORDS_L[ver];
    const eccPerBlock = ECC_CODEWORDS_L[ver];
    const numBlocks = NUM_BLOCKS_L[ver];

    // Bit buffer
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Mode 0100 (Byte), length (8 bits for ver 1..9)
    pushBits(0b0100, 4);
    const maxBytes = totalDataCW - 2;
    const payload = bytes.slice(0, maxBytes);
    pushBits(payload.length, 8);
    for (let b of payload) pushBits(b, 8);

    // Terminator
    const capBits = totalDataCW * 8;
    const termLen = Math.min(4, capBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    // Pad bytes 0xEC, 0x11
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < capBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }

    const dataCW = new Uint8Array(totalDataCW);
    for (let i = 0; i < totalDataCW; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
      dataCW[i] = b;
    }

    // Split into blocks & compute RS ECC
    const blockLen = Math.floor(totalDataCW / numBlocks);
    const dataBlocks = [];
    const eccBlocks = [];
    for (let b = 0; b < numBlocks; b++) {
      const slice = dataCW.slice(b * blockLen, (b + 1) * blockLen);
      dataBlocks.push(slice);
      eccBlocks.push(rsCompute(slice, eccPerBlock));
    }

    // Interleave
    const codewords = [];
    for (let i = 0; i < blockLen; i++) {
      for (let b = 0; b < numBlocks; b++) codewords.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < eccPerBlock; i++) {
      for (let b = 0; b < numBlocks; b++) codewords.push(eccBlocks[b][i]);
    }

    // Build Matrix
    const size = ver * 4 + 17;
    const modules = Array.from({ length: size }, () => new Int8Array(size)); // 0=unset, 1=dark, -1=light
    const isFunc  = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = dark ? 1 : -1;
        isFunc[r][c] = 1;
      }
    };

    // Finder patterns + separators
    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r0 + dr, c0 + dc, inOuter && (onBorder || inInner));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const ap = ALIGN_POS[ver];
    for (let r of ap) {
      for (let c of ap) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Reserve format & dark module
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
      setFunc(size - 1 - i, 8, false);
    }

    // Version info if ver >= 7
    if (ver >= 7) {
      const vbits = getVersionBits(ver);
      for (let i = 0; i < 18; i++) {
        const dark = ((vbits >> i) & 1) === 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, dark);
        setFunc(c, r, dark);
      }
    }

    // Place data bits (mask 0: (r + c) % 2 === 0)
    const allBits = [];
    for (let cw of codewords) {
      for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    }

    const mask = 0;
    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!isFunc[r][c]) {
            let bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            if ((r + c) % 2 === 0) bit ^= 1;
            modules[r][c] = bit ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }

    // Write format info (mask 0)
    const fbits = getFormatBits(mask);
    for (let i = 0; i < 15; i++) {
      const dark = ((fbits >> i) & 1) === 1;
      // Vertical
      if (i < 6) modules[i][8] = dark ? 1 : -1;
      else if (i < 8) modules[i + 1][8] = dark ? 1 : -1;
      else modules[size - 15 + i][8] = dark ? 1 : -1;
      // Horizontal
      if (i < 8) modules[8][size - 1 - i] = dark ? 1 : -1;
      else if (i < 9) modules[8][15 - i] = dark ? 1 : -1;
      else modules[8][14 - i] = dark ? 1 : -1;
    }

    // Render crisp SVG
    const quiet = 3;
    const dim = size + quiet * 2;
    let rects = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c] === 1) {
          rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" class="w-full h-full bg-white rounded-xl p-2 shadow-inner"><rect width="${dim}" height="${dim}" fill="#ffffff"/><g fill="#0f172a">${rects}</g></svg>`;
  }

  return { toSVG: encode };
})();

// ============================================================================
// INFINITY MANAGER v2 - SHARED DATA & DUAL-SYNC ENGINE (LAN HTTP + BROADCAST)
// ============================================================================
const STORAGE_KEY = "infinity_manager_state_v2";
const CHANNEL_NAME = "infinity_manager_bus_v2";

function productIsAvailable(item, inventory = []) {
  if (!item || item.available === false) return false;
  if (!Array.isArray(item.ingredients) || item.ingredients.length === 0) return true;
  return item.ingredients.every(link => {
    const stock = inventory.find(i => i.id === link.inventoryId);
    return stock && Number(stock.stock) >= Math.max(0, Number(link.qty) || 0);
  });
}

function getDefaultState() {
  const now = Date.now();
  return {
    version: 2,
    lastUpdated: now,
    processedEventIds: [],
    operators: [
      { id: "OP1", username: "admin",  fullName: "Marco (Amministratore)", role: "Admin", active: true, email: "" },
      { id: "OP2", username: "cassa1", fullName: "Sara (Cassiera)",        role: "Cassiere", active: true, email: "" },
      { id: "OP3", username: "sala1",  fullName: "Luca (Cameriere)",       role: "Cameriere", active: true, email: "" },
      { id: "OP4", username: "eventi", fullName: "Giulia (Eventi)",        role: "Event Manager", active: true, email: "" }
    ],
    tables: [
      { id: "T1",   name: "Tavolo 01",        area: "Bistrot",    seats: 4, occupiedSeats: 2, status: "occupied", total: 28.50 },
      { id: "T2",   name: "Tavolo 02",        area: "Bistrot",    seats: 4, occupiedSeats: 0, status: "free",     total: 0 },
      { id: "T3",   name: "Tavolo 03",        area: "Bistrot",    seats: 6, occupiedSeats: 5, status: "occupied", total: 64.00 },
      { id: "T4",   name: "Tavolo 04",        area: "Bistrot",    seats: 2, occupiedSeats: 0, status: "reserved", total: 0 },
      { id: "T5",   name: "Tavolo 05",        area: "Bistrot",    seats: 4, occupiedSeats: 0, status: "cleaning", total: 0 },
      { id: "T6",   name: "Tavolo 06",        area: "Bistrot",    seats: 8, occupiedSeats: 0, status: "free",     total: 0 },
      { id: "VR1",  name: "Pod VR 01",        area: "Arena VR",   seats: 2, occupiedSeats: 2, status: "occupied", total: 36.00 },
      { id: "VR2",  name: "Pod VR 02",        area: "Arena VR",   seats: 2, occupiedSeats: 0, status: "free",     total: 0 },
      { id: "VR3",  name: "Pod VR 03",        area: "Arena VR",   seats: 4, occupiedSeats: 0, status: "reserved", total: 0 },
      { id: "SIM1", name: "Simulatore F1 #1", area: "Simulatori", seats: 1, occupiedSeats: 1, status: "occupied", total: 22.00 },
      { id: "SIM2", name: "Simulatore F1 #2", area: "Simulatori", seats: 1, occupiedSeats: 0, status: "free",     total: 0 }
    ],
    catalog: [
      { id: "P01", name: "Uramaki Dragon Roll (8 pz)", category: "Sushi & Roll", price: 13.50, cost: 3.90, emoji: "🍣", veg: false, available: true, desc: "Gambero in tempura, avocado, salmone scottato, salsa teriyaki e sesamo." },
      { id: "P02", name: "Salmon Nigiri Mix (6 pz)", category: "Sushi & Roll", price: 11.00, cost: 3.40, emoji: "🍱", veg: false, available: true, desc: "Selezione di nigiri al salmone norvegese fresco con riso condito." },
      { id: "P03", name: "Green Zen Roll (8 pz)", category: "Sushi & Roll", price: 10.50, cost: 2.60, emoji: "🥑", veg: true, available: true, desc: "Avocado hass, cetriolo croccante, crema di tofu alle erbe e mandorle tostate." },
      { id: "P04", name: "Edamame Piccanti al Sale Nero", category: "Sushi & Roll", price: 5.50, cost: 1.20, emoji: "🫛", veg: true, available: true, desc: "Baccelli di soia al vapore saltati con olio al peperoncino e sale nero." },
      { id: "P05", name: "Infinity Smash Burger", category: "Bistrot & Burger", price: 14.00, cost: 4.10, emoji: "🍔", veg: false, available: true, desc: "Doppio smash manzo 200g, cheddar fuso, cipolla caramellata, salsa Infinity e patatine." },
      { id: "P06", name: "Veggie Beyond Crispy Burger", category: "Bistrot & Burger", price: 13.50, cost: 4.30, emoji: "🥗", veg: true, available: true, desc: "Burger 100% vegetale, insalata croccante, pomodoro cuore di bue e maionese veg." },
      { id: "P07", name: "Nachos Supreme & Guacamole", category: "Bistrot & Burger", price: 8.50, cost: 2.10, emoji: "🌮", veg: true, available: true, desc: "Tortilla chips calde con fonduta cheddar, jalapeños, pico de gallo e guacamole." },
      { id: "P08", name: "Cyber Spritz Yuzu", category: "Drink & Bar", price: 7.50, cost: 1.65, emoji: "🍹", veg: true, available: true, desc: "Liquore allo yuzu giapponese, prosecco DOCG, soda e scorza di lime." },
      { id: "P09", name: "Matcha Tonic Zero Alcol", category: "Drink & Bar", price: 6.50, cost: 1.40, emoji: "🍵", veg: true, available: true, desc: "Tè matcha cerimoniale freddo, acqua tonica artigianale e menta fresca." },
      { id: "P10", name: "Birra Artigianale IPA 40cl", category: "Drink & Bar", price: 6.00, cost: 1.80, emoji: "🍺", veg: true, available: true, desc: "IPA ambrata non filtrata con note agrumate e luppolo aromatico." },
      { id: "P11", name: "Sessione Arena VR (30 min)", category: "Gaming & VR", price: 18.00, cost: 2.45, emoji: "🥽", veg: true, available: true, desc: "Esperienza immersiva free-roam con visore Meta Quest 3 / PCVR e controller aptici." },
      { id: "P12", name: "Gran Premio Simulatore F1 (20 min)", category: "Gaming & VR", price: 22.00, cost: 3.10, emoji: "🏎️", veg: true, available: true, desc: "Postazione dinamica 3-DOF con volante Direct Drive e pedaliera load-cell." },
      { id: "P13", name: "Pass PC Gaming Pro (1 ora)", category: "Gaming & VR", price: 8.00, cost: 1.15, emoji: "🖥️", veg: true, available: true, desc: "Postazione RTX 4080, monitor 240Hz, periferiche meccaniche e fibra 2.5Gbps." }
    ],
    qrOrders: [
      {
        id: "ORD-101",
        tableId: "T1",
        tableName: "Tavolo 01",
        area: "Bistrot",
        items: [
          { id: "P01", name: "Uramaki Dragon Roll (8 pz)", qty: 1, price: 13.50, note: "Senza sesamo" },
          { id: "P08", name: "Cyber Spritz Yuzu", qty: 2, price: 7.50, note: "" }
        ],
        total: 28.50,
        status: "accepted",
        timestamp: new Date(now - 12 * 60000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
        source: "QR_TAVOLO"
      }
    ],
    serviceAlerts: [],
    transactions: [
      {
        id: "TX-901",
        tableId: "T6",
        tableName: "Tavolo 06",
        itemsCount: 6,
        subtotal: 74.00,
        discount: 0,
        total: 74.00,
        method: "POS Carta",
        operator: "Sara (Cassiera)",
        cost: 0,
        margin: 74.00,
        timestamp: "12:45"
      },
      {
        id: "TX-902",
        tableId: "VR2",
        tableName: "Pod VR 02",
        itemsCount: 2,
        subtotal: 36.00,
        discount: 0,
        total: 36.00,
        method: "Contanti",
        operator: "Sara (Cassiera)",
        cost: 0,
        margin: 36.00,
        timestamp: "13:15"
      }
    ],
    inventory: [
      { id: "INV1", name: "Salmone Fresco Norvegia (kg)", category: "Food", supplier: "Ittica Adriatica Srl", stock: 6.5, minStock: 4.0, unit: "kg", unitCost: 18.50 },
      { id: "INV2", name: "Riso Sushi Premium (kg)", category: "Food", supplier: "Nippon Food Italia", stock: 18.0, minStock: 10.0, unit: "kg", unitCost: 3.20 },
      { id: "INV3", name: "Avocado Hass (pz)", category: "Food", supplier: "Ortofrutta Sud", stock: 9, minStock: 15, unit: "pz", unitCost: 1.15 },
      { id: "INV4", name: "Hamburger Manzo Smash 100g (pz)", category: "Food", supplier: "Macelleria Centrale", stock: 24, minStock: 20, unit: "pz", unitCost: 1.45 },
      { id: "INV5", name: "Liquore Yuzu 70cl (bott.)", category: "Drink", supplier: "Beverage Pro", stock: 3, minStock: 4, unit: "bt", unitCost: 22.00 },
      { id: "INV6", name: "Mascherine Igieniche Monouso VR (conf.)", category: "Gaming", supplier: "VR Supply EU", stock: 4, minStock: 5, unit: "cf", unitCost: 12.00 }
    ],
    recipes: [
      {
        id: "REC1",
        name: "Uramaki Dragon Roll (8 pz)",
        sellPrice: 13.50,
        ingredients: [
          { name: "Salmone Fresco (90g)", cost: 1.67 },
          { name: "Riso Sushi (140g)", cost: 0.45 },
          { name: "Avocado Hass (0.5 pz)", cost: 0.58 },
          { name: "Gambero Tempura + Alga + Salse", cost: 1.20 }
        ]
      },
      {
        id: "REC2",
        name: "Infinity Smash Burger",
        sellPrice: 14.00,
        ingredients: [
          { name: "Doppio Smash Manzo (200g)", cost: 2.90 },
          { name: "Bun Artigianale + Cheddar", cost: 0.65 },
          { name: "Patatine + Salsa Infinity", cost: 0.55 }
        ]
      }
    ],
    gameStations: [
      { id: "GS1", name: "Arena VR Free-Roam (Postazione)", quantity: 2, sellPriceHour: 36.00, kwhHour: 0.85, energyCostKwh: 0.28, licenseHour: 1.80, maintenanceHour: 1.45, depreciationHour: 1.40 },
      { id: "GS2", name: "Simulatore F1 Dinamico 3-DOF", quantity: 2, sellPriceHour: 66.00, kwhHour: 1.20, energyCostKwh: 0.28, licenseHour: 2.50, maintenanceHour: 2.80, depreciationHour: 3.65 },
      { id: "GS3", name: "PC Gaming RTX 4080 Pro", quantity: 4, sellPriceHour: 8.00, kwhHour: 0.55, energyCostKwh: 0.28, licenseHour: 0.35, maintenanceHour: 0.25, depreciationHour: 0.40 }
    ],
    bookings: [
      { id: "BK-01", date: new Date().toISOString().slice(0, 10), start: "16:00", end: "18:30", resource: "Sala Feste VIP", title: "Compleanno Marco (14 anni)", guests: 14, deposit: "paid", depositAmount: 100, notes: "Torta ore 17:45, 2 allergie lattosio" },
      { id: "BK-02", date: new Date().toISOString().slice(0, 10), start: "17:00", end: "18:00", resource: "Pod VR 01", title: "Sfida VR Team Rossi", guests: 2, deposit: "paid", depositAmount: 36, notes: "Richiesto tutorial iniziale" },
      { id: "BK-03", date: new Date().toISOString().slice(0, 10), start: "20:30", end: "22:30", resource: "Simulatore F1 #1", title: "Torneo Time-Attack Serale", guests: 4, deposit: "pending", depositAmount: 40, notes: "Setup Monza asciutto" }
    ],
    quotes: [
      {
        id: "QT-2026-01",
        versionLabel: "v1.0",
        clientName: "Giulia Ferretti",
        eventType: "Festa di Laurea",
        guests: 20,
        room: "Sala Feste VIP + Bistrot",
        gamingHours: 2,
        foodTier: "Apericena Sushi & Burger",
        extras: ["Torta Personalizzata", "Torneo F1 Dedicato"],
        discountPct: 10,
        total: 612.00,
        status: "draft",
        createdAt: "Oggi, 10:20"
      }
    ],
    customers: [
      { id: "C01", code: "CL-8841", name: "Marco Bellini", email: "m.bellini@example.it", phone: "+39 340 5512901", segment: "VIP Gamer", visits: 9, totalSpent: 485.00, rating: 5, stage: "Confermato", nextFollowup: "Domani", notes: "Preferisce Simulatore F1 #1 e Dragon Roll" },
      { id: "C02", code: "CL-8842", name: "Giulia Ferretti", email: "giulia.f@example.it", phone: "+39 347 8821044", segment: "Eventi & Feste", visits: 2, totalSpent: 612.00, rating: 5, stage: "Preventivo Inviato", nextFollowup: "Oggi 18:00", notes: "In attesa conferma numero definitivo invitati" },
      { id: "C03", code: "CL-8843", name: "Luca Santoro", email: "l.santoro@example.it", phone: "+39 333 9102833", segment: "Bistrot & Sushi", visits: 5, totalSpent: 210.00, rating: 4, stage: "Follow-up Post-Evento", nextFollowup: "Venerdì", notes: "Richiesto buono sconto 10% prossima visita" },
      { id: "C04", code: "CL-8844", name: "Elena Rinaldi", email: "elena.r@example.it", phone: "+39 328 4401922", segment: "Family & Compleanni", visits: 1, totalSpent: 320.00, rating: 5, stage: "Nuova Richiesta", nextFollowup: "Entro 24h", notes: "Interessata a pacchetto compleanno VR per sabato prossimo" }
    ],
    auditLogs: [
      { id: "LOG-1", time: "09:00:12", role: "Marco (Amministratore)", module: "Sistema", action: "Avvio Infinity Manager v2 con login operatori e sync live" },
      { id: "LOG-2", time: "12:45:03", role: "Sara (Cassiera)", module: "Cassa", action: "Incassato Tavolo 06 (€ 74,00 - POS Carta)" }
    ]
  };
}

class InfinitySyncEngine {
  constructor(onStateChange, onIncomingEvent) {
    this.onStateChange = onStateChange;
    this.onIncomingEvent = onIncomingEvent || (() => {});
    this.state = this.loadLocalState();
    this.serverMode = false;
    this.lanIp = null;
    this.lanPort = 8081;
    this.channel = null;

    if ("BroadcastChannel" in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (msg) => {
        if (msg.data && msg.data.type === "EVENT") {
          this.applyEvent(msg.data.event, false);
        } else if (msg.data && msg.data.type === "SNAPSHOT") {
          this.state = msg.data.state;
          this.saveLocalState(false);
          this.onStateChange(this.state);
        }
      };
    }

    window.addEventListener("storage", (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          this.state = JSON.parse(e.newValue);
          this.onStateChange(this.state);
        } catch (err) {}
      }
    });
  }

  loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.tables && parsed.catalog && parsed.operators) {
          parsed.gameStations = (parsed.gameStations || []).map(gs => ({ ...gs, quantity: Math.max(1, Number(gs.quantity) || 1) }));
          parsed.transactions = (parsed.transactions || []).map(tx => ({ ...tx, cost: Math.max(0, Number(tx.cost) || 0), margin: Number.isFinite(Number(tx.margin)) ? Number(tx.margin) : Number(tx.total || 0) - Math.max(0, Number(tx.cost) || 0) }));
          return parsed;
        }
      }
    } catch (e) {}
    const def = getDefaultState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(def));
    return def;
  }

  saveLocalState(broadcast = true) {
    this.state.lastUpdated = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    if (broadcast && this.channel) {
      this.channel.postMessage({ type: "SNAPSHOT", state: this.state });
    }
  }

  async initNetworkSync() {
    if (window.location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/ping", { cache: "no-store" });
        if (res.ok) {
          const info = await res.json();
          if (info.ok) {
            this.serverMode = true;
            this.lanIp = info.ip;
            this.lanPort = info.port || 8081;
            try {
              const clock = await fetch("/api/time", { cache: "no-store" }).then(r => r.json());
              if (Number.isFinite(clock.now)) window.infinityServerTimeOffset = clock.now - Date.now();
            } catch (e) {}
            await this.pullFromServer();
            setInterval(() => this.pullFromServer(), 1200);
          }
        }
      } catch (e) {
        this.serverMode = false;
      }
    }
    this.onStateChange(this.state);
    return { serverMode: this.serverMode, lanIp: this.lanIp, lanPort: this.lanPort };
  }

  async pullFromServer() {
    if (!this.serverMode) return;
    try {
      const res = await fetch("/api/sync", { cache: "no-store" });
      if (!res.ok) return;
      const remote = await res.json();
      let changed = false;

      if (remote.snapshot && (!this.state.lastUpdated || remote.snapshot.lastUpdated > this.state.lastUpdated)) {
        this.state = remote.snapshot;
        changed = true;
      }

      if (Array.isArray(remote.events)) {
        for (const evt of remote.events) {
          if (!this.state.processedEventIds.includes(evt.id)) {
            this.applyEvent(evt, false);
            changed = true;
          }
        }
      }

      if (changed) {
        this.saveLocalState(true);
        this.onStateChange(this.state);
      }
    } catch (e) {}
  }

  async dispatchEvent(type, payload, summary = "") {
    const evt = {
      id: "EVT-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      type,
      payload,
      summary,
      createdAt: Date.now()
    };

    this.applyEvent(evt, true);

    if (this.channel) {
      this.channel.postMessage({ type: "EVENT", event: evt });
    }

    if (this.serverMode) {
      try {
        await fetch("/api/event", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: evt })
        });
      } catch (e) {}
    }
    return evt;
  }

  async pushFullSnapshot(clearEvents = false) {
    this.saveLocalState(true);
    if (this.serverMode) {
      try {
        await fetch("/api/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ snapshot: this.state, clearEvents })
        });
      } catch (e) {}
    }
  }

  applyEvent(evt, isLocalOrigin = false) {
    if (!evt || !evt.id) return;
    if (this.state.processedEventIds.includes(evt.id)) return;
    this.state.processedEventIds.push(evt.id);
    if (this.state.processedEventIds.length > 300) {
      this.state.processedEventIds = this.state.processedEventIds.slice(-300);
    }

    const p = evt.payload || {};
    const timeStr = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

    switch (evt.type) {
      case "NEW_QR_ORDER": {
        this.state.qrOrders.unshift(p.order);
        const tbl = this.state.tables.find(t => t.id === p.order.tableId);
        if (tbl) {
          if (tbl.status === "free" || tbl.status === "reserved") {
            tbl.status = "occupied";
            tbl.occupiedSeats = Math.max(1, tbl.occupiedSeats || 2);
          }
          tbl.total = Number((tbl.total + p.order.total).toFixed(2));
        }
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: "Cliente QR",
          module: "Comande QR",
          action: `Nuova comanda da ${p.order.tableName} (€ ${p.order.total.toFixed(2)})`
        });
        break;
      }
      case "SERVICE_ALERT": {
        this.state.serviceAlerts.unshift(p.alert);
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: "Cliente QR",
          module: "Sala QR",
          action: `${p.alert.type === "bill" ? "Richiesta Conto" : "Chiamata Cameriere"} da ${p.alert.tableName}: ${p.alert.details}`
        });
        break;
      }
      case "ORDER_STATUS_UPDATE": {
        const ord = this.state.qrOrders.find(o => o.id === p.orderId);
        if (ord) ord.status = p.status;
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: p.operator || "Operatore",
          module: "Comande",
          action: `Ordine ${p.orderId} -> "${p.status}"`
        });
        break;
      }
      case "ALERT_RESOLVED": {
        const al = this.state.serviceAlerts.find(a => a.id === p.alertId);
        if (al) al.resolved = true;
        break;
      }
      case "TABLE_UPDATE": {
        const tbl = this.state.tables.find(t => t.id === p.tableId);
        if (tbl) Object.assign(tbl, p.updates);
        if (p.transferFromId) {
          const src = this.state.tables.find(t => t.id === p.transferFromId);
          if (src) {
            src.status = "cleaning";
            src.occupiedSeats = 0;
            src.total = 0;
          }
          this.state.qrOrders.forEach(o => {
            if (o.tableId === p.transferFromId && o.status !== "paid") {
              o.tableId = p.tableId;
              o.tableName = tbl ? tbl.name : p.tableId;
            }
          });
        }
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: p.operator || "Operatore",
          module: "Tavoli",
          action: p.logMsg || `Aggiornato ${p.tableId}`
        });
        break;
      }
      case "POS_CHECKOUT": {
        this.state.transactions.unshift(p.tx);
        if (p.tableId) {
          const tbl = this.state.tables.find(t => t.id === p.tableId);
          if (p.partial && Array.isArray(p.settledItems)) {
            for (const settled of p.settledItems) {
              const order = this.state.qrOrders.find(o => o.id === settled.orderId && o.tableId === p.tableId && o.status !== "paid");
              if (!order) continue;
              let remaining = Math.max(0, Number(settled.qty) || 0);
              for (let i = order.items.length - 1; i >= 0 && remaining > 0; i--) {
                const line = order.items[i];
                if (line.id !== settled.id || (line.note || "") !== (settled.note || "")) continue;
                const removed = Math.min(line.qty, remaining);
                line.qty -= removed; remaining -= removed;
                if (line.qty <= 0) order.items.splice(i, 1);
              }
              order.total = Number(order.items.reduce((sum, line) => sum + line.qty * line.price, 0).toFixed(2));
              if (!order.items.length || order.total <= 0) order.status = "paid";
            }
            const openTotal = this.state.qrOrders.filter(o => o.tableId === p.tableId && o.status !== "paid").reduce((sum, o) => sum + (Number(o.total) || 0), 0);
            if (tbl) {
              tbl.total = Number(openTotal.toFixed(2));
              if (openTotal <= 0) { tbl.status = "cleaning"; tbl.occupiedSeats = 0; }
            }
          } else {
            if (tbl) {
              tbl.status = "cleaning";
              tbl.occupiedSeats = 0;
              tbl.total = 0;
            }
            this.state.qrOrders.forEach(o => {
              if (o.tableId === p.tableId && o.status !== "paid") o.status = "paid";
            });
          }
          this.state.serviceAlerts.forEach(a => {
            if (a.tableId === p.tableId && a.type === "bill") {
              a.resolved = true;
            }
          });
        }
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: p.operator || "Cassiere",
          module: "Cassa",
          action: `Incassato ${p.tx.tableName} (${p.tx.id}) - € ${p.tx.total.toFixed(2)} [${p.tx.method}]`
        });
        break;
      }
      case "CATALOG_UPDATE": {
        if (p.action === "add" && p.item) {
          this.state.catalog.unshift(p.item);
        } else if (p.action === "edit" && p.item) {
          const item = this.state.catalog.find(i => i.id === p.item.id);
          if (item) Object.assign(item, p.item);
        } else if (p.action === "remove" && p.itemId) {
          this.state.catalog = this.state.catalog.filter(i => i.id !== p.itemId);
        } else if (p.action === "toggle" && p.itemId) {
          const it = this.state.catalog.find(i => i.id === p.itemId);
          if (it) it.available = !it.available;
        }
        this.state.auditLogs.unshift({
          id: "LOG-" + Date.now(),
          time: timeStr,
          role: p.operator || "Admin",
          module: "Menù",
          action: p.logMsg || "Aggiornamento menù"
        });
        break;
      }
    }

    this.saveLocalState(false);
    this.onStateChange(this.state);
    if (!isLocalOrigin) {
      this.onIncomingEvent(evt);
    }
  }
}
