(() => {
  const PRIZES = [50, 100, 200, 300, 500, 1000];

  // Storage keys (same across all pages)
  const RESULTS_KEY = "yono777_plinko_results_v3";
  const QUOTA_KEY   = "yono777_plinko_quota_v3";

  // Default winners per prize (editable via Settings)
  const QUOTA_DEFAULT = {
    50: 20,
    100: 15,
    200: 10,
    300: 10,
    500: 10,
    1000: 5
  };

  const $ = (id) => document.getElementById(id);

  /* ---------- DOM (works across index/history) ---------- */
  const canvas = $("plinkoCanvas");
  const ctx = canvas?.getContext("2d");

  const uidInput = $("uidInput");
  const uidList = $("uidList");
  const btnAddUid = $("btnAddUid");
  const btnDrop = $("btnDrop");
  const nextUidText = $("nextUidText");

  const uidFile = $("uidFile");
  const btnImportUids = $("btnImportUids");

  const modalBackdrop = $("modalBackdrop");
  const modalUid = $("modalUid");
  const modalPrize = $("modalPrize");
  const btnCloseModal = $("btnCloseModal");
  const btnConfirmWinner = $("btnConfirmWinner");
  const btnDropNext = $("btnDropNext");

  const resultsList = $("resultsList");
  const btnExportCsv = $("btnExportCsv");
  const btnCopyJson = $("btnCopyJson");
  const btnClearResults = $("btnClearResults");

  const quotaGrid = $("quotaGrid");

  const tickerTrack = $("tickerTrack");

  const confettiCanvas = $("confettiCanvas");
  const cctx = confettiCanvas?.getContext("2d");

  const stageUid = $("stageUid");
  const stagePrize = $("stagePrize");

  const hud = $("hud");
  const hudHits = $("hudHits");

  // Settings modal
  const btnOpenSettings = $("btnOpenSettings");
  const settingsBackdrop = $("settingsBackdrop");
  const btnCloseSettings = $("btnCloseSettings");
  const settingsGrid = $("settingsGrid");
  const btnSaveSettings = $("btnSaveSettings");
  const btnResetDefaults = $("btnResetDefaults");

  // Curtain
  const curtainOverlay = $("curtainOverlay");
  const btnSkipCurtain = $("btnSkipCurtain");

  /* ---------- State ---------- */
  let uidQueue = [];
  let results = [];
  let quota = {}; // { "1000": { total, left } }
  let lastResult = null;

  /* ---------- Plinko physics state (only if canvas exists) ---------- */
  const gravity = 0.38;
  const bounce = 0.82; // more bouncy
  const pegR = 6;
  const ballR = 8;

  let speed = 1.0;
  let pegs = [];
  let slots = [];
  let ball = null;
  let animating = false;

  // sparkles
  let sparkles = [];

  // confetti particles
  let confetti = [];

  /* ---------- Utilities ---------- */
  function fmtTime(ts){
    try { return new Date(ts).toLocaleString(); } catch { return ""; }
  }

  function loadResults(){
    try{
      const data = JSON.parse(localStorage.getItem(RESULTS_KEY) || "[]");
      results = Array.isArray(data) ? data : [];
    } catch {
      results = [];
    }
  }
  function saveResults(){
    localStorage.setItem(RESULTS_KEY, JSON.stringify(results));
  }

  function loadQuota(){
    try{
      const saved = JSON.parse(localStorage.getItem(QUOTA_KEY) || "null");
      if(saved && typeof saved === "object"){
        quota = saved;
        return;
      }
    } catch {}

    // init defaults
    quota = {};
    Object.keys(QUOTA_DEFAULT).forEach(k=>{
      quota[k] = { total: QUOTA_DEFAULT[k], left: QUOTA_DEFAULT[k] };
    });
    saveQuota();
  }
  function saveQuota(){
    localStorage.setItem(QUOTA_KEY, JSON.stringify(quota));
  }

  function renderResults(){
    if(!resultsList) return;

    if(!results.length){
      resultsList.innerHTML = `<div style="opacity:.85">No confirmed winners yet.</div>`;
      return;
    }

    const items = [...results].slice(-80).reverse();
    resultsList.innerHTML = items.map(r => `
      <div class="result-card">
        <div>
          <div><b>${r.uid}</b></div>
          <div class="meta">${fmtTime(r.time)}</div>
        </div>
        <div class="prize">₹${Number(r.prize).toLocaleString()}</div>
      </div>
    `).join("");
  }

  function buildTicker(){
    if(!tickerTrack) return;
    const last = results.slice(-10);

    const pills = last.length
      ? last.map(r => `
          <span class="tickerPill">
            Winner: <span>${r.uid}</span> • <b>₹${Number(r.prize).toLocaleString()}</b>
          </span>
        `).join("")
      : `<span class="tickerPill">No winners yet • Waiting for drop…</span>`;

    tickerTrack.innerHTML = pills + pills;
    tickerTrack.style.animationDuration = last.length <= 2 ? "28s" : "18s";
  }

  function renderQuota(){
    if(!quotaGrid) return;

    const prizes = [...PRIZES].sort((a,b)=>a-b);
    quotaGrid.innerHTML = prizes.map(p=>{
      const q = quota[String(p)] || { total: QUOTA_DEFAULT[p], left: QUOTA_DEFAULT[p] };
      const pct = q.total ? Math.round((q.left / q.total) * 100) : 0;
      const empty = q.left <= 0;

      return `
        <div class="quotaCard ${empty ? "quotaEmpty" : ""}">
          <div class="quotaPrize">₹${p.toLocaleString()}</div>
          <div class="quotaMeta">Left: <b>${q.left}</b> / ${q.total}</div>
          <div class="quotaBar"><div class="quotaFill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("");
  }

  function decrementQuota(prize){
    const key = String(prize);
    if(!quota[key]) quota[key] = { total: 0, left: 0 };
    if(quota[key].left > 0){
      quota[key].left -= 1;
      saveQuota();
      renderQuota();
      return true;
    }
    return false;
  }

  /* ---------- Export / Copy ---------- */
  function exportCsv(){
    const header = ["time", "uid", "prize"];
    const rows = results.map(r => [new Date(r.time).toISOString(), r.uid, r.prize]);
    const csv = [header.join(","), ...rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(","))].join("\n");

    const blob = new Blob([csv], { type:"text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `yono777_plinko_history_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function copyJson(){
    try{
      await navigator.clipboard.writeText(JSON.stringify(results, null, 2));
      if(btnCopyJson){
        const prev = btnCopyJson.textContent;
        btnCopyJson.textContent = "Copied!";
        setTimeout(()=>btnCopyJson.textContent = prev, 900);
      }
    } catch {
      alert("Clipboard blocked. Use HTTPS or allow clipboard permission.");
    }
  }

  /* ---------- UID queue ---------- */
  function updateNextUidLabel(){
    if(nextUidText) nextUidText.textContent = uidQueue.length ? uidQueue[0] : "—";
  }

  function renderUIDs(){
    if(!uidList) { updateNextUidLabel(); return; }

    uidList.innerHTML = uidQueue.map((u,i)=>`
      <div>
        <span style="opacity:.95">${i+1}. ${u}</span>
        <button data-del="${u}">Remove</button>
      </div>
    `).join("");

    uidList.querySelectorAll("button[data-del]").forEach(b=>{
      b.addEventListener("click", ()=>{
        const id = b.getAttribute("data-del");
        uidQueue = uidQueue.filter(x => x !== id);
        renderUIDs();
      });
    });

    updateNextUidLabel();
  }

  function addUidsFromText(raw){
    if(!raw) return;
    raw.split(/[\n,]+/).map(x=>x.trim()).filter(Boolean).forEach(uid=>{
      if(!uidQueue.includes(uid)) uidQueue.push(uid);
    });
    renderUIDs();
  }

  function addUidsFromInput(){
    const raw = (uidInput?.value || "").trim();
    if(!raw) return;
    addUidsFromText(raw);
    if(uidInput) uidInput.value = "";
  }

  btnAddUid?.addEventListener("click", addUidsFromInput);
  uidInput?.addEventListener("keydown", (e)=>{
    if(e.key === "Enter"){
      e.preventDefault();
      addUidsFromInput();
    }
  });

  /* ---------- Import Excel/CSV UIDs ---------- */
  async function importUidFile(){
    if(!uidFile || !uidFile.files || !uidFile.files[0]){
      alert("Please choose a .xlsx or .csv file first.");
      return;
    }

    const file = uidFile.files[0];
    const name = (file.name || "").toLowerCase();

    // CSV
    if(name.endsWith(".csv")){
      const text = await file.text();
      // Accept first column as UID, one per line
      const lines = text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const firstCol = lines.map(l => l.split(",")[0]?.trim()).filter(Boolean);
      addUidsFromText(firstCol.join("\n"));
      alert(`Imported ${firstCol.length} UID(s) from CSV.`);
      return;
    }

    // XLSX/XLS (SheetJS)
    if(typeof XLSX === "undefined"){
      alert("Excel parser not loaded. Check your internet or SheetJS CDN.");
      return;
    }

    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type:"array" });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const json = XLSX.utils.sheet_to_json(ws, { header: 1 }); // array-of-arrays

    // Take first column values (skip header-like if it's not UID)
    const col = json
      .map(row => (row && row.length ? String(row[0] ?? "").trim() : ""))
      .filter(Boolean);

    addUidsFromText(col.join("\n"));
    alert(`Imported ${col.length} UID(s) from Excel.`);
  }

  btnImportUids?.addEventListener("click", importUidFile);

  /* ---------- Settings (dynamic winners per prize) ---------- */
  function openSettings(){
    if(!settingsBackdrop) return;
    buildSettingsGrid();
    settingsBackdrop.classList.remove("hidden");
  }
  function closeSettings(){
    settingsBackdrop?.classList.add("hidden");
  }

  function getQuotaTotalForPrize(prize){
    const k = String(prize);
    const q = quota[k];
    if(q && Number.isFinite(q.total)) return q.total;
    return QUOTA_DEFAULT[prize] ?? 0;
  }

  function buildSettingsGrid(){
    if(!settingsGrid) return;
    const prizes = [...PRIZES].sort((a,b)=>a-b);

    settingsGrid.innerHTML = prizes.map(p=>{
      const val = getQuotaTotalForPrize(p);
      return `
        <div class="settingsRow" data-prize="${p}">
          <div class="prizeTag">₹${p.toLocaleString()}</div>
          <div class="stepper">
            <button class="stepBtn" data-act="dec">−</button>
            <input class="stepInput" type="number" min="0" step="1" value="${val}" />
            <button class="stepBtn" data-act="inc">+</button>
          </div>
        </div>
      `;
    }).join("");

    settingsGrid.querySelectorAll(".settingsRow").forEach(row=>{
      const input = row.querySelector(".stepInput");
      row.querySelectorAll(".stepBtn").forEach(btn=>{
        btn.addEventListener("click", ()=>{
          const act = btn.getAttribute("data-act");
          const cur = Number(input.value || 0);
          const next = act === "inc" ? cur + 1 : Math.max(0, cur - 1);
          input.value = String(next);
        });
      });
    });
  }

  function resetDefaults(){
    quota = {};
    Object.keys(QUOTA_DEFAULT).forEach(k=>{
      quota[k] = { total: QUOTA_DEFAULT[k], left: QUOTA_DEFAULT[k] };
    });
    saveQuota();
    renderQuota();
    buildSettingsGrid();
  }

  function saveSettings(){
    if(!settingsGrid) return;

    // Save totals and RESET left = total (to keep consistent for events)
    settingsGrid.querySelectorAll(".settingsRow").forEach(row=>{
      const prize = row.getAttribute("data-prize");
      const input = row.querySelector(".stepInput");
      const total = Math.max(0, Number(input.value || 0));

      quota[String(prize)] = { total, left: total };
    });

    saveQuota();
    renderQuota();
    closeSettings();
  }

  btnOpenSettings?.addEventListener("click", openSettings);
  btnCloseSettings?.addEventListener("click", closeSettings);
  settingsBackdrop?.addEventListener("click", (e)=>{
    if(e.target === settingsBackdrop) closeSettings();
  });
  btnResetDefaults?.addEventListener("click", resetDefaults);
  btnSaveSettings?.addEventListener("click", saveSettings);

  /* ---------- Speed controls ---------- */
  function setSpeed(val){
    speed = val;
    document.querySelectorAll(".speedBtn").forEach(btn=>{
      const s = Number(btn.dataset.speed);
      btn.classList.toggle("speedActive", s === speed);
    });
  }
  document.querySelectorAll(".speedBtn").forEach(btn=>{
    btn.addEventListener("click", ()=> setSpeed(Number(btn.dataset.speed) || 1));
  });
  setSpeed(1);

  /* ---------- Curtain ---------- */
  function hideCurtain(){
    if(!curtainOverlay) return;
    curtainOverlay.style.display = "none";
  }
  // Auto-hide after animation (2.3s)
  if(curtainOverlay){
    setTimeout(hideCurtain, 2400);
    btnSkipCurtain?.addEventListener("click", hideCurtain);
  }

  /* ---------- Modal ---------- */
  function openWinnerModal(uid, prize){
    lastResult = { uid, prize, time: Date.now() };
    if(modalUid) modalUid.textContent = uid;
    if(modalPrize) modalPrize.textContent = `₹${prize}`;
    modalBackdrop?.classList.remove("hidden");
    burstConfetti();
  }
  function closeWinnerModal(){
    modalBackdrop?.classList.add("hidden");
  }
  btnCloseModal?.addEventListener("click", closeWinnerModal);
  modalBackdrop?.addEventListener("click", (e)=>{
    if(e.target === modalBackdrop) closeWinnerModal();
  });

  btnConfirmWinner?.addEventListener("click", ()=>{
    if(lastResult){
      const ok = decrementQuota(lastResult.prize);
      if(!ok){
        alert(`Quota for ₹${lastResult.prize} is locked (0 left).`);
        return;
      }
      results.push(lastResult);
      saveResults();
      renderResults();
      buildTicker();
    }
    closeWinnerModal();

    if(uidQueue.length){
      const uid = uidQueue.shift();
      renderUIDs();
      dropBall(uid);
    }
  });

  btnDropNext?.addEventListener("click", ()=>{
    closeWinnerModal();
    if(uidQueue.length){
      const uid = uidQueue.shift();
      renderUIDs();
      dropBall(uid);
    }
  });

  /* ---------- History page buttons ---------- */
  btnExportCsv?.addEventListener("click", exportCsv);
  btnCopyJson?.addEventListener("click", copyJson);
  btnClearResults?.addEventListener("click", ()=>{
    const ok = confirm("Clear all confirmed history?");
    if(!ok) return;
    results = [];
    saveResults();
    renderResults();
    buildTicker();
  });

  /* ---------- Confetti ---------- */
  function fitConfetti(){
    if(!confettiCanvas || !cctx) return;
    confettiCanvas.width = Math.floor(innerWidth * devicePixelRatio);
    confettiCanvas.height = Math.floor(innerHeight * devicePixelRatio);
    confettiCanvas.style.width = innerWidth + "px";
    confettiCanvas.style.height = innerHeight + "px";
    cctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
  }

  function burstConfetti(){
    if(!confettiCanvas || !cctx) return;
    fitConfetti();

    confettiCanvas.classList.remove("hidden");
    confetti = [];
    const count = 150;

    for(let i=0;i<count;i++){
      confetti.push({
        x: innerWidth/2,
        y: innerHeight*0.22,
        vx: (Math.random()-0.5)*11,
        vy: (Math.random()-1.2)*11,
        rot: Math.random()*Math.PI*2,
        vr: (Math.random()-0.5)*0.35,
        life: 90 + Math.floor(Math.random()*50),
        w: 3 + Math.random()*4,
        h: 2 + Math.random()*3,
      });
    }
    requestAnimationFrame(updateConfetti);
  }

  function updateConfetti(){
    if(!confettiCanvas || !cctx) return;

    cctx.clearRect(0,0,innerWidth,innerHeight);

    for(const p of confetti){
      p.life--;
      p.vy += 0.18;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;

      cctx.save();
      cctx.translate(p.x, p.y);
      cctx.rotate(p.rot);
      cctx.globalAlpha = Math.max(0, p.life/140);

      const pick = Math.random();
      cctx.fillStyle = pick < 0.34 ? "rgba(255,62,165,.95)" : pick < 0.67 ? "rgba(139,92,246,.95)" : "rgba(56,189,248,.95)";
      cctx.fillRect(-p.w, -p.h, p.w*2.4, p.h*1.4);

      cctx.restore();
    }

    confetti = confetti.filter(p => p.life > 0 && p.y < innerHeight + 80);

    if(confetti.length) requestAnimationFrame(updateConfetti);
    else{
      confettiCanvas.classList.add("hidden");
      cctx.clearRect(0,0,innerWidth,innerHeight);
    }
  }

  /* =====================================================
     Plinko engine: only initialize if canvas exists
     ===================================================== */
  function updateHud(){
    if(!hud || !hudHits) return;
    if(ball && animating){
      hud.classList.remove("hidden");
      hudHits.textContent = `${ball.hits || 0}/10`;
    } else {
      hud.classList.add("hidden");
    }
  }

  function fitCanvas(){
    if(!canvas) return;
    const parent = canvas.parentElement;
    const w = parent.clientWidth;
    const h = parent.clientHeight;

    canvas.width = Math.floor(w * devicePixelRatio);
    canvas.height = Math.floor(h * devicePixelRatio);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
  }

  function buildBoard(){
    pegs = [];
    slots = [];

    const W = canvas.parentElement.clientWidth;
    const H = canvas.parentElement.clientHeight;

    const topPad = 46;
    const slotH = 96;

    const rows = 10;
    const cols = 9;

    const usableH = H - slotH - topPad - 10;
    const spacingY = usableH / rows;
    const spacingX = W / (cols + 1);

    for(let r=0;r<rows;r++){
      for(let c=0;c<cols;c++){
        const offset = r % 2 ? spacingX/2 : 0;
        pegs.push({ x: spacingX*(c+1)+offset, y: topPad + spacingY*(r+1) });
      }
    }

    const slotW = W / PRIZES.length;
    PRIZES.forEach((p,i)=> slots.push({ x:i*slotW, w:slotW, prize:p }));
  }

  function spawnSparkle(x,y){
    for(let i=0;i<10;i++){
      sparkles.push({
        x, y,
        vx:(Math.random()-0.5)*4.8,
        vy:(Math.random()-0.9)*4.8,
        life: 18 + Math.floor(Math.random()*12)
      });
    }
  }
  function updateSparkles(){
    for(const s of sparkles){
      s.life--;
      s.vy += 0.08;
      s.x += s.vx;
      s.y += s.vy;
    }
    sparkles = sparkles.filter(s=>s.life>0);
  }
  function drawSparkles(){
    if(!sparkles.length) return;
    ctx.save();
    for(const s of sparkles){
      const a = Math.max(0, s.life/30);
      ctx.globalAlpha = a;
      ctx.fillStyle = "rgba(255,255,255,1)";
      ctx.shadowBlur = 14;
      ctx.shadowColor = "rgba(255,62,165,.85)";
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.0, 0, Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBoard(){
    const W = canvas.parentElement.clientWidth;
    const H = canvas.parentElement.clientHeight;
    const slotY = H - 96;

    ctx.clearRect(0,0,W,H);

    // inner glow background
    const g = ctx.createRadialGradient(W*0.2,H*0.15,40, W*0.5,H*0.55, W);
    g.addColorStop(0, "rgba(255,62,165,.18)");
    g.addColorStop(0.35, "rgba(139,92,246,.16)");
    g.addColorStop(0.75, "rgba(56,189,248,.10)");
    g.addColorStop(1, "rgba(0,0,0,.18)");
    ctx.fillStyle = g;
    ctx.fillRect(0,0,W,H);

    // active slot highlight by ball x
    let activeSlot = -1;
    if(ball){
      activeSlot = Math.min(slots.length-1, Math.max(0, Math.floor(ball.x / (W/slots.length))));
    }

    // slots
    for(let i=0;i<slots.length;i++){
      const s = slots[i];
      const isActive = i === activeSlot;

      ctx.save();
      ctx.fillStyle = isActive ? "rgba(255,62,165,.22)" : "rgba(255,255,255,.08)";
      ctx.fillRect(s.x, slotY, s.w, 96);

      ctx.strokeStyle = isActive ? "rgba(255,62,165,.55)" : "rgba(255,255,255,.18)";
      ctx.lineWidth = isActive ? 2 : 1;
      ctx.strokeRect(s.x+0.5, slotY+0.5, s.w-1, 96-1);

      ctx.textAlign="center";
      ctx.font="900 18px system-ui";
      ctx.shadowBlur = isActive ? 18 : 10;
      ctx.shadowColor = isActive ? "rgba(255,62,165,.85)" : "rgba(139,92,246,.45)";
      ctx.fillStyle="rgba(255,255,255,.95)";
      ctx.fillText(`₹${s.prize}`, s.x + s.w/2, slotY + 58);
      ctx.restore();
    }

    // pegs (glowy)
    ctx.save();
    ctx.fillStyle="rgba(255,255,255,.92)";
    ctx.shadowBlur=14;
    ctx.shadowColor="rgba(56,189,248,.55)";
    for(const p of pegs){
      ctx.beginPath();
      ctx.arc(p.x,p.y,pegR,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();

    // ball (glowy)
    if(ball){
      ctx.save();
      ctx.shadowBlur=26;
      ctx.shadowColor="rgba(255,62,165,.55)";
      ctx.fillStyle="rgba(255,255,255,.95)";
      ctx.beginPath();
      ctx.arc(ball.x,ball.y,ballR,0,Math.PI*2);
      ctx.fill();

      ctx.shadowBlur=44;
      ctx.shadowColor="rgba(139,92,246,.35)";
      ctx.globalAlpha=0.22;
      ctx.beginPath();
      ctx.arc(ball.x,ball.y,ballR*2.4,0,Math.PI*2);
      ctx.fill();
      ctx.restore();
    }

    drawSparkles();
  }

  function updateNextUidLabel(){
    if(nextUidText) nextUidText.textContent = uidQueue.length ? uidQueue[0] : "—";
  }
  function renderUIDs(){
    if(!uidList){ updateNextUidLabel(); return; }

    uidList.innerHTML = uidQueue.map((u,i)=>`
      <div>
        <span style="opacity:.95">${i+1}. ${u}</span>
        <button data-del="${u}">Remove</button>
      </div>
    `).join("");

    uidList.querySelectorAll("button[data-del]").forEach(b=>{
      b.addEventListener("click", ()=>{
        const id=b.getAttribute("data-del");
        uidQueue = uidQueue.filter(x=>x!==id);
        renderUIDs();
      });
    });

    updateNextUidLabel();
  }

  function dropBall(uid){
    if(animating) return;
    if(!uid) return;

    animating = true;
    const W = canvas.parentElement.clientWidth;

    ball = {
      uid,
      x: W/2,
      y: 20,
      vx: (Math.random()-0.5)*3.4, // more sideways
      vy: 0,
      hits: 0,
      landedAllowed: false
    };

    updateHud();
    requestAnimationFrame(update);
  }

  function update(){
    if(!ball) return;

    const W = canvas.parentElement.clientWidth;
    const H = canvas.parentElement.clientHeight;
    const slotY = H - 96;

    // physics
    ball.vy += gravity * speed;
    ball.x += ball.vx * speed;
    ball.y += ball.vy * speed;

    // walls
    if(ball.x < ballR){ ball.x = ballR; ball.vx *= -0.78; }
    if(ball.x > W - ballR){ ball.x = W - ballR; ball.vx *= -0.78; }

    // collisions (max 10 peg hits)
    for(const p of pegs){
      const dx = ball.x - p.x;
      const dy = ball.y - p.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      const minDist = pegR + ballR;

      if(dist < minDist){
        // after 10 hits, ignore further peg collisions so it can land
        if(ball.hits >= 10) continue;

        spawnSparkle(p.x, p.y);

        const nx = dx / (dist || 1);
        const ny = dy / (dist || 1);

        ball.x = p.x + nx*(minDist + 0.8);
        ball.y = p.y + ny*(minDist + 0.8);

        ball.hits += 1;
        if(ball.hits >= 5) ball.landedAllowed = true;

        ball.vy *= -bounce;

        const kick = 1.35 + Math.random()*0.7;
        ball.vx += nx * kick;
        ball.vx += (Math.random()-0.5)*0.35;
        ball.vx = Math.max(-6, Math.min(6, ball.vx));
      }
    }

    updateSparkles();
    updateHud();

    // landing rule: must hit >= 5 pegs before it can finish
    if(ball.y >= slotY - ballR){
      if(!ball.landedAllowed){
        ball.y = slotY - ballR - 2;
        ball.vy *= -0.95;
        ball.vx += (Math.random()-0.5)*1.2;
        ball.vx = Math.max(-6, Math.min(6, ball.vx));
      } else {
        const slot = slots.find(s => ball.x >= s.x && ball.x <= s.x + s.w);
        finishDrop(slot ? slot.prize : 0);
        return;
      }
    }

    drawBoard();
    requestAnimationFrame(update);
  }

  function finishDrop(prize){
    animating = false;
    const uid = ball.uid;
    ball = null;

    drawBoard();
    updateHud();

    if(stageUid) stageUid.textContent = `UID: ${uid}`;
    if(stagePrize) stagePrize.textContent = `Prize: ₹${prize}`;

    openWinnerModal(uid, prize);
  }

  // Drop controls (only on index page)
  btnDrop?.addEventListener("click", ()=>{
    if(!uidQueue.length) return;
    const uid = uidQueue.shift();
    renderUIDs();
    dropBall(uid);
  });

  // click canvas to drop (backup)
  if(canvas){
    canvas.addEventListener("click", ()=>{
      if(!uidQueue.length) return;
      const uid = uidQueue.shift();
      renderUIDs();
      dropBall(uid);
    });
  }

  // init board if canvas exists
  function initBoard(){
    fitCanvas();
    buildBoard();
    drawBoard();
    updateHud();
  }

  // window resize
  window.addEventListener("resize", ()=>{
    fitConfetti();
    if(canvas && ctx){
      initBoard();
    }
  });

  // Init global
  loadResults();
  loadQuota();
  renderResults();
  renderQuota();
  buildTicker();
  renderUIDs();

  if(canvas && ctx){
    initBoard();
  }
})();
