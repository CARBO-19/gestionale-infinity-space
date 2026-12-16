// Sessione operatore verificata dal server
const rawFetch = window.fetch.bind(window);
window.fetch = (url, opt = {}) => rawFetch(url, String(url).startsWith("/api/")
  ? { ...opt, headers: { ...opt.headers, "X-Token": sessionStorage.getItem("infinity_token") || "" } } : opt);

if (!sessionStorage.getItem("infinity_token")) sessionStorage.removeItem("infinity_logged_operator_id");

handleOperatorLogin = async function (e) {
  e.preventDefault();
  const err = document.getElementById("loginErrorBox");
  const res = await rawFetch("/api/login", { method: "POST", body: JSON.stringify({
    username: document.getElementById("loginUsername").value,
    pin: document.getElementById("loginPin").value.trim() }) });
  const data = await res.json();
  if (!res.ok) { err.textContent = "❌ " + data.error; err.classList.remove("hidden"); return; }
  sessionStorage.setItem("infinity_token", data.token);
  sessionStorage.setItem("infinity_logged_operator_id", data.opId);
  // Il server è la fonte dei dati; al primo avvio riceve quelli locali
  const remote = await (await fetch("/api/sync")).json();
  if (remote.snapshot) syncEngine.state = remote.snapshot;
  syncEngine.saveLocalState(false);
  if (!remote.snapshot) { syncEngine.serverMode = true; await syncEngine.pushFullSnapshot(false); }
  location.reload();
};

// Ogni evento ricevuto o generato aggiorna anche la copia sul server
const applyOriginal = InfinitySyncEngine.prototype.applyEvent;
let pushTimer;
InfinitySyncEngine.prototype.applyEvent = function (evt, local) {
  applyOriginal.call(this, evt, local);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => this.pushFullSnapshot(false), 300);
};
