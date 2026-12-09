// In-app island: mirrors state to the desktop overlay and only shows itself when the overlay is not running.
(function () {
  const root = document.createElement("div");
  root.className = "island";
  root.hidden = true;
  root.innerHTML = '<button class="island-pill" type="button" aria-label="Estado de Demon GPT">' +
    '<canvas width="136" height="136"></canvas><span class="island-label" aria-live="polite"></span></button>' +
    '<div class="island-card" hidden><div class="island-title">Demon quiere ejecutar</div>' +
    '<div class="island-cmds"></div><div class="island-actions">' +
    '<button class="island-no" type="button">Rechazar</button>' +
    '<button class="island-yes" type="button">Aprobar</button></div></div>';
  document.querySelector(".app").appendChild(root);

  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const label = root.querySelector(".island-label");
  const card = root.querySelector(".island-card");
  const cmds = root.querySelector(".island-cmds");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let state = "greet", level = 0, resetTimer = null, answer = null, askId = 0, last = 0;

  const post = (url, body) => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).then((r) => r.json());

  function paint(next, text) {
    state = next;
    label.textContent = text || "";
    root.dataset.state = next;
    if (still) DemonSprite.draw(ctx, { state, t: 0, size: canvas.width });
  }

  function set(next, text) {
    clearTimeout(resetTimer);
    paint(next, text);
    post("/api/island", { state: next, label: text || "" }).catch(() => {});
    if (next === "done" || next === "error") {
      resetTimer = setTimeout(() => set("idle", "Demon GPT"), next === "done" ? 2600 : 5000);
    }
  }

  function settle(ok, tellServer) {
    if (!answer) return;
    const done = answer;
    answer = null;
    card.hidden = true;
    if (tellServer && askId) post("/api/island/answer", { ask_id: askId, ok }).catch(() => {});
    done(ok);
  }

  async function ask(commands) {
    settle(false, true);
    clearTimeout(resetTimer);
    cmds.replaceChildren(...commands.map((c) => {
      const row = document.createElement("code");
      row.textContent = "$ " + c;
      return row;
    }));
    paint("approval", "Esperando tu permiso");
    askId = 0;
    const pending = new Promise((resolve) => { answer = resolve; });
    card.hidden = false;
    askId = (await post("/api/island/ask", { commands })).ask_id;
    return pending;
  }

  async function sync() {
    try {
      const s = await (await fetch("/api/island")).json();
      root.hidden = s.overlay;
      if (answer && askId && s.ask_id === askId && s.answer !== null) settle(s.answer, false);
    } catch { root.hidden = false; }
    setTimeout(sync, 400);
  }

  root.querySelector(".island-yes").addEventListener("click", () => settle(true, true));
  root.querySelector(".island-no").addEventListener("click", () => settle(false, true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") settle(false, true); });

  function frame(now) {
    requestAnimationFrame(frame);
    if (root.hidden || now - last < 83) return; // 12 fps suits the pixel art and keeps CPU low
    last = now;
    DemonSprite.draw(ctx, { state, t: now / 1000, size: canvas.width, level });
  }
  if (!still) requestAnimationFrame(frame);

  set("greet", "Demon GPT");
  resetTimer = setTimeout(() => set("idle", "Demon GPT"), 2400);
  sync();
  window.DemonIsland = { set, ask, setLevel: (v) => { level = v; } };
})();
