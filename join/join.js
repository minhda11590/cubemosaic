// The join page: reads the code after "#", shows the picture, the shares and this builder's
// cubes face by face. Everything happens on the phone: nothing is sent anywhere.
(function () {
  "use strict";
  const CM = window.CubeMosaic;
  const config = window.CubeMosaicConfig || {};

  // Sticker colours as the app draws them (ImageMosaic.stickerRGB).
  const RGB = {
    white: "#f5f5f0", red: "#d62630", green: "#17a659", yellow: "#ffd421", orange: "#ff7a0a", blue: "#1461d9",
  };
  const REASONS = {
    "empty": "There is no code in this link.",
    "too long": "The code is far too long to be a picture.",
    "not a code": "The link has characters a code never has. It may have been cut or changed.",
    "cut short": "The code is incomplete. The link may have been cut short.",
    "unknown cube size": "The code asks for a cube size the app doesn't make.",
    "bad size": "The picture's size in the code doesn't add up.",
    "bad colour": "The code has a colour no cube has.",
    "bad share": "The builder number in the code doesn't add up.",
    "made by a newer app": "This code was made by a newer version of the app. Update the app, or ask for a new card.",
  };

  const $ = (id) => document.getElementById(id);

  function fail(reason) {
    $("build").hidden = true;
    $("error").hidden = false;
    $("error-reason").textContent = REASONS[reason] || "Something in the code doesn't add up.";
    $("title").textContent = "Join the build";
    $("subtitle").textContent = "";
  }

  /** A short, stable key for this picture, so ticks survive reloads but never mix pictures. */
  function pictureKey(invite) {
    let h = 0x811c9dc5;
    const feed = (x) => { h ^= x; h = Math.imul(h, 0x01000193) >>> 0; };
    for (const ch of invite.title) feed(ch.codePointAt(0) & 0xffff);
    [invite.cubeSize, invite.width, invite.height, invite.builders].forEach(feed);
    invite.cells.forEach(feed);
    return h.toString(36);
  }

  function loadDone(key) {
    try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); } catch (e) { return new Set(); }
  }
  function saveDone(key, done) {
    try { localStorage.setItem(key, JSON.stringify([...done])); } catch (e) { /* private mode: ticks last this visit */ }
  }

  function drawPicture(canvas, invite, shares, zone) {
    const n = invite.cubeSize;
    const s = Math.max(4, Math.floor(1400 / Math.max(invite.width, invite.height)));
    canvas.width = invite.width * s;
    canvas.height = invite.height * s;
    const ctx = canvas.getContext("2d");
    for (let r = 0; r < invite.height; r++) {
      for (let c = 0; c < invite.width; c++) {
        ctx.fillStyle = RGB[CM.COLOURS[invite.cells[r * invite.width + c]]];
        ctx.fillRect(c * s, r * s, s, s);
      }
    }
    // Sticker gaps, then cube lines.
    ctx.strokeStyle = "rgba(0,0,0,.35)";
    ctx.lineWidth = Math.max(1, s / 10);
    for (let x = 0; x <= invite.width; x++) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, canvas.height); ctx.stroke(); }
    for (let y = 0; y <= invite.height; y++) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(canvas.width, y * s); ctx.stroke(); }
    ctx.strokeStyle = "#111";
    ctx.lineWidth = Math.max(2, s / 4);
    for (let x = 0; x <= invite.width; x += n) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, canvas.height); ctx.stroke(); }
    for (let y = 0; y <= invite.height; y += n) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(canvas.width, y * s); ctx.stroke(); }
    // Other shares dimmed, this one outlined.
    const mine = new Set((shares[zone] || []).map(CM.label));
    const cube = n * s;
    ctx.fillStyle = "rgba(20,20,20,.45)";
    for (const share of shares) for (const b of share) {
      if (!mine.has(CM.label(b))) ctx.fillRect(b.column * cube, b.row * cube, cube, cube);
    }
    ctx.strokeStyle = "#ff2d95";
    ctx.lineWidth = Math.max(4, s / 2);
    for (const b of shares[zone] || []) {
      const x = b.column * cube, y = b.row * cube;
      const inShare = (r, c) => mine.has(CM.label({ row: r, column: c }));
      const edge = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
      // Drawn just inside the share, so the outline is whole at the picture's edge too.
      const h = ctx.lineWidth / 2;
      if (!inShare(b.row - 1, b.column)) edge(x, y + h, x + cube, y + h);
      if (!inShare(b.row + 1, b.column)) edge(x, y + cube - h, x + cube, y + cube - h);
      if (!inShare(b.row, b.column - 1)) edge(x + h, y, x + h, y + cube);
      if (!inShare(b.row, b.column + 1)) edge(x + cube - h, y, x + cube - h, y + cube);
    }
  }

  function faceElement(invite, block) {
    const n = invite.cubeSize;
    const el = document.createElement("div");
    el.className = "face";
    el.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
    el.setAttribute("role", "img");
    const names = CM.face(invite, block).map((c) => CM.COLOURS[c]);
    el.setAttribute("aria-label", `Face ${CM.label(block)}: ${names.join(", ")}, row by row from the top left`);
    for (const name of names) {
      const sticker = document.createElement("span");
      sticker.style.background = RGB[name];
      el.appendChild(sticker);
    }
    return el;
  }

  function render(invite, zone) {
    // A big wall's card carries only its own share: the other shares are not known here.
    const shares = invite.share
      ? Array.from({ length: invite.builders }, (_, i) => (i === invite.zone ? invite.share : []))
      : CM.zones(invite, invite.builders);
    zone = Math.min(zone, shares.length - 1);
    const key = `cubemosaic.done.${pictureKey(invite)}.${zone}`;
    const done = loadDone(key);
    const mine = shares[zone];

    $("title").textContent = invite.title || "Our cube mosaic";
    $("subtitle").textContent =
      `${CM.columns(invite)} × ${CM.rowsOfBlocks(invite)} cubes (${invite.cubeSize}×${invite.cubeSize}) · ${shares.length} builders`;

    const picker = $("zone-picker");
    picker.textContent = "";
    picker.hidden = !!invite.share;
    shares.forEach((share, i) => {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = `${i + 1} of ${shares.length} (${share.length} cubes)`;
      option.selected = i === zone;
      picker.appendChild(option);
    });
    picker.onchange = () => render(invite, Number(picker.value));

    drawPicture($("picture"), invite, shares, zone);
    $("mine-title").textContent = `Builder ${zone + 1}: your ${mine.length} ${mine.length === 1 ? "cube" : "cubes"}`;

    // The same face again: say so, it is made the same way.
    const firstWith = new Map();
    const list = $("cubes");
    list.textContent = "";
    const update = () => {
      const count = mine.filter((b) => done.has(CM.label(b))).length;
      $("progress-text").textContent = `${count} of ${mine.length} done`;
      $("progress-bar").style.width = `${mine.length ? (100 * count) / mine.length : 0}%`;
    };
    for (const block of mine) {
      const name = CM.label(block);
      const faceKey = CM.face(invite, block).join("");
      const item = document.createElement("li");
      item.className = "cube" + (done.has(name) ? " done" : "");
      const title = document.createElement("div");
      title.className = "name";
      title.textContent = name;
      const note = document.createElement("div");
      note.className = "note";
      const counts = {};
      for (const c of CM.face(invite, block)) counts[c] = (counts[c] || 0) + 1;
      if (Object.keys(counts).length === 1) note.textContent = "One colour: no turns";
      else if (firstWith.has(faceKey)) note.textContent = `Same as ${firstWith.get(faceKey)}`;
      if (!firstWith.has(faceKey)) firstWith.set(faceKey, name);
      const tick = document.createElement("label");
      tick.className = "tick";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = done.has(name);
      box.onchange = () => {
        if (box.checked) done.add(name); else done.delete(name);
        item.classList.toggle("done", box.checked);
        saveDone(key, done);
        update();
      };
      tick.append(box, document.createTextNode("Done"));
      item.append(title, faceElement(invite, block), note, tick);
      list.appendChild(item);
    }
    update();
    $("error").hidden = true;
    $("build").hidden = false;
  }

  function start() {
    const code = CM.codeFromLink(location.hash);
    let invite;
    try {
      invite = CM.decode(code);
    } catch (e) {
      fail(e instanceof CM.CodeError ? e.message : "");
      return;
    }
    $("open-app").href = `cubemosaic://join/${code}`;
    $("get-app").href = config.appStoreURL || "https://apps.apple.com/";
    render(invite, invite.zone);
  }

  window.addEventListener("hashchange", start);
  start();
})();
