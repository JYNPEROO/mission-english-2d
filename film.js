/* 2.5D 情景片互动层：长按打开，双视角，拖动/点击/对话选择 */
(function () {
  "use strict";

  var DATA_REF = (typeof DATA !== "undefined") ? DATA : null;
  var REACTIONS = [
    "他挑了下眉。",
    "他眨了下眼，视线没有移开。",
    "他轻轻吸了口气，肩膀放松了一点。",
    "他把手边的表格往你这边推了推。",
    "他偏了下头，像在等你说下去。"
  ];
  var YOU_REACTIONS = [
    "你听见自己的呼吸。",
    "你把手机握紧了一点。",
    "你抬头看向他。",
    "你迟疑了半秒。"
  ];
  var state = {
    open: false,
    view: "npc",
    drag: null,
    moved: 0,
    bgmWasPlaying: false,
    lastReact: -1,
    reactMark: 0,
    reactTimer: 0,
    toastTimer: 0,
    videoReady: { npc: false, you: false },
    info: null,
    scene: null,
    choiceLine: null
  };

  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function sceneKey(info) {
    var lesson = String((DATA_REF && DATA_REF.lesson) || "L01").replace(/[^0-9]/g, "");
    return "M" + pad(parseInt(lesson || "1", 10)) + "S" + (info.scene || 1);
  }
  function currentInfo() {
    return window.__me2dLine || null;
  }
  function currentScene(info) {
    if (!DATA_REF || !DATA_REF.scenes) return null;
    return DATA_REF.scenes[(info.scene || 1) - 1] || DATA_REF.scenes[0] || null;
  }
  function toast(msg) {
    var t = $("filmToast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { t.classList.remove("on"); }, 2600);
  }

  /* ---------- DOM ---------- */
  function build() {
    if ($("filmView")) return;

    var toastEl = document.createElement("div");
    toastEl.id = "filmToast";
    toastEl.className = "film-toast";
    toastEl.setAttribute("role", "status");
    document.body.appendChild(toastEl);

    var wrap = document.createElement("div");
    wrap.id = "filmView";
    wrap.className = "film";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "2.5D 情景片互动");
    wrap.innerHTML = [
      '<div class="film-inner">',
      '  <div class="film-stage" id="filmStage">',
      '    <div class="film-fallback" id="filmFallback"></div>',
      '    <video class="film-video active" id="filmNpc" muted loop playsinline preload="metadata"></video>',
      '    <video class="film-video" id="filmYou" muted loop playsinline preload="metadata"></video>',
      '    <audio id="filmAudio" preload="none"></audio>',
      '    <div class="film-loading" id="filmLoading"><i></i><span>正在展开这一幕…</span></div>',
      '    <div class="film-top">',
      '      <span class="film-kicker">2.5D SCENE FILM · 长按打开</span>',
      '      <h2 id="filmTitle">情景片</h2>',
      '      <p id="filmSub"></p>',
      '    </div>',
      '    <button class="film-close" id="filmClose" type="button" aria-label="关闭情景片">×</button>',
      '    <div class="film-tabs" role="tablist" aria-label="视角">',
      '      <button class="film-tab" id="filmTabNpc" type="button" role="tab" aria-selected="true">NPC 视角</button>',
      '      <button class="film-tab" id="filmTabYou" type="button" role="tab" aria-selected="false">你的视角</button>',
      '    </div>',
      '    <div class="film-foot">',
      '      <button class="film-mini" id="filmSpeak" type="button">▶ 播一遍</button>',
      '      <button class="film-mini" id="filmBack" type="button">回课堂说</button>',
      '    </div>',
      '    <div class="film-bubble" id="filmBubble" aria-live="polite">',
      '      <span class="film-who" id="filmWho">NPC</span>',
      '      <p class="film-line-text" id="filmText"></p>',
      '    </div>',
      '    <div class="film-reaction" id="filmReaction" aria-live="polite"></div>',
      '    <div class="film-choices" id="filmChoices"></div>',
      '    <div class="film-hint">拖动画面看细节 · 点亮人物触发反应 · 选择一句接下去</div>',
      '  </div>',
      '</div>'
    ].join("");
    document.body.appendChild(wrap);

    var btn = document.createElement("button");
    btn.id = "filmBtn";
    btn.className = "ctrl film-btn";
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.title = "长按 0.7 秒打开 2.5D 情景片";
    btn.innerHTML = '<span class="fb-dot" aria-hidden="true"></span>情景片';
    var controls = document.querySelector(".controls");
    var blind = $("blindBtn");
    if (controls && blind && blind.parentNode === controls) controls.insertBefore(btn, blind.nextSibling);
    else if (controls) controls.appendChild(btn);

    bindLongPress(btn);
    $("filmClose").addEventListener("click", close);
    $("filmBack").addEventListener("click", backToTalk);
    $("filmSpeak").addEventListener("click", speakCurrent);
    $("filmTabNpc").addEventListener("click", function () { switchView("npc"); });
    $("filmTabYou").addEventListener("click", function () { switchView("you"); });
    $("filmStage").addEventListener("pointerdown", onDown);
    $("filmStage").addEventListener("pointermove", onMove);
    $("filmStage").addEventListener("pointerup", onUp);
    $("filmStage").addEventListener("pointercancel", onUp);
    $("filmStage").addEventListener("click", onStageClick);
    $("filmNpc").addEventListener("loadeddata", function () { markReady("npc"); });
    $("filmYou").addEventListener("loadeddata", function () { markReady("you"); });
    $("filmNpc").addEventListener("error", function () { videoFail("npc"); });
    $("filmYou").addEventListener("error", function () { videoFail("you"); });
    $("filmNpc").addEventListener("timeupdate", onTime);
    document.addEventListener("keydown", function (e) {
      if (state.open && (e.key === "Escape" || e.key === "Esc")) { e.preventDefault(); close(); }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && state.open) pauseVideos();
    });
  }

  function bindLongPress(btn) {
    var timer = 0, fired = false, start = 0;
    function clear() {
      clearTimeout(timer);
      timer = 0;
      btn.classList.remove("holding");
    }
    btn.addEventListener("pointerdown", function (e) {
      if (e.button && e.button !== 0) return;
      fired = false;
      start = Date.now();
      btn.classList.add("holding");
      timer = setTimeout(function () {
        fired = true;
        btn.classList.remove("holding");
        open();
      }, 700);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
      btn.addEventListener(ev, function () {
        var held = Date.now() - start;
        clear();
        if (!fired && held < 700) toast("长按 0.7 秒打开情景片");
      });
    });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      if (e.detail === 0) open();
    });
  }

  /* ---------- open / close ---------- */
  function open() {
    if (state.open) return;
    var info = currentInfo();
    if (!info || !DATA_REF) { toast("先开始一节课，再打开情景片。"); return; }
    var scene = currentScene(info);
    if (!scene) { toast("这一幕还没有片场。"); return; }

    state.open = true;
    state.info = info;
    state.scene = scene;
    state.view = "npc";
    state.videoReady = { npc: false, you: false };
    state.choiceLine = null;
    state.lastReact = -1;
    state.reactMark = 0;
    clearTimeout(state.reactTimer);

    var key = sceneKey(info);
    var npc = $("filmNpc"), you = $("filmYou"), fallback = $("filmFallback");
    var bg = scene.bg || (DATA_REF.cast && DATA_REF.cast[scene.npc] && DATA_REF.cast[scene.npc].bg) || "";
    fallback.style.backgroundImage = bg ? 'url("' + bg + '")' : "none";
    fallback.classList.remove("on");
    npc.classList.add("active");
    you.classList.remove("active");
    $("filmTabNpc").setAttribute("aria-selected", "true");
    $("filmTabYou").setAttribute("aria-selected", "false");
    $("filmTitle").textContent = scene.name || "情景片";
    $("filmSub").textContent = (scene.place || "") + (scene.npc ? " · " + scene.npc : "") + " · 5 秒循环";
    $("filmBubble").style.display = "";
    $("filmReaction").classList.remove("on");
    $("filmLoading").classList.add("on");

    setVideo(npc, "assets/video/" + key + "_npc.mp4?v=film2");
    setVideo(you, "assets/video/" + key + "_you.mp4?v=film2");
    setLineAudio(info.line);
    renderView("npc");

    var bgm = $("bgm");
    state.bgmWasPlaying = !!(bgm && !bgm.paused);
    if (bgm) bgm.pause();
    if (typeof window.stopAudio === "function") { try { window.stopAudio(); } catch (_) {} }

    $("filmView").hidden = false;
    document.body.classList.add("film-open");
    $("filmBtn").setAttribute("aria-expanded", "true");
    requestAnimationFrame(function () {
      $("filmView").classList.add("on");
      setTimeout(function () { $("filmClose").focus(); }, 60);
    });
    playVideo(npc);
    playLineAudio();
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    pauseVideos();
    pauseLineAudio();
    $("filmView").classList.remove("on");
    $("filmReaction").classList.remove("on");
    document.body.classList.remove("film-open");
    $("filmBtn").setAttribute("aria-expanded", "false");
    setTimeout(function () {
      if (!state.open) $("filmView").hidden = true;
    }, 320);
    if (state.bgmWasPlaying) {
      var bgm = $("bgm");
      if (bgm) { var p = bgm.play(); if (p && p.catch) p.catch(function () {}); }
    }
    $("filmBtn").focus();
  }

  function backToTalk() {
    close();
    setTimeout(function () {
      var mic = $("micBtn");
      if (mic) { mic.focus(); toast("回到课堂，点麦克风自己说一句。"); }
    }, 320);
  }

  function pauseVideos() {
    ["filmNpc", "filmYou"].forEach(function (id) {
      var v = $(id);
      if (v) { try { v.pause(); } catch (_) {} }
    });
  }

  function setVideo(el, src) {
    if (!el) return;
    try { el.pause(); } catch (_) {}
    el.src = src;
    try { el.load(); } catch (_) {}
  }

  function playVideo(el) {
    if (!el) return;
    var p = el.play();
    if (p && p.catch) p.catch(function () {});
  }

  function markReady(which) {
    state.videoReady[which] = true;
    if (state.view === which) {
      $("filmFallback").classList.remove("on");
      $("filmLoading").classList.remove("on");
    }
  }

  function videoFail(which) {
    state.videoReady[which] = false;
    if (state.view === which) {
      $("filmLoading").classList.remove("on");
      $("filmFallback").classList.add("on");
    }
    if (!state.videoReady.npc && !state.videoReady.you) toast("这一幕的 2.5D 素材还在生成，先用剧照占位。");
  }

  /* ---------- views / lines ---------- */
  function switchView(view) {
    if (!state.open || state.view === view) return;
    state.view = view;
    $("filmTabNpc").setAttribute("aria-selected", view === "npc" ? "true" : "false");
    $("filmTabYou").setAttribute("aria-selected", view === "you" ? "true" : "false");
    var npc = $("filmNpc"), you = $("filmYou");
    npc.classList.toggle("active", view === "npc");
    you.classList.toggle("active", view === "you");
    if (!state.videoReady[view]) $("filmLoading").classList.add("on");
    else $("filmLoading").classList.remove("on");
    if (view === "npc") { playVideo(npc); try { you.pause(); } catch (_) {} }
    else { playVideo(you); try { npc.pause(); } catch (_) {} }
    var hint = document.querySelector(".film-hint");
    if (hint) hint.textContent = view === "you"
      ? "拖动画面看细节 · 选择一句接下去"
      : "拖动画面看细节 · 点亮人物触发反应 · 选择一句接下去";
    if (view === "you") pauseLineAudio(); else playLineAudio();
    renderView(view);
  }

  function renderView(view) {
    var scene = state.scene, info = state.info;
    if (!scene || !info) return;
    var line = info.line || {};
    var text = line.text || "";
    var who = line.who === "you" ? "YOU" : (scene.npc || "NPC");
    if (view === "you" && line.who !== "you") {
      who = "YOU";
      text = "轮到你说。选一句，或回课堂用麦克风自己说。";
    } else if (view === "npc" && line.who === "you") {
      var prev = previousNpcLine(info.index);
      if (prev) { text = prev.text || ""; who = scene.npc || "NPC"; }
    }
    $("filmWho").textContent = who;
    $("filmText").textContent = text;
    renderChoices(view, line);
  }

  function previousNpcLine(index) {
    var lines = (state.scene && state.scene.lines) || [];
    for (var i = Math.min(index - 1, lines.length - 1); i >= 0; i--) {
      if (lines[i].who === "npc") return lines[i];
    }
    return null;
  }

  function renderChoices(view, line) {
    var box = $("filmChoices");
    box.innerHTML = "";
    if (state.choiceLine) {
      var chosen = document.createElement("button");
      chosen.type = "button";
      chosen.className = "film-choice";
      chosen.innerHTML = '<span>YOU</span>' + escapeHtml(state.choiceLine);
      chosen.addEventListener("click", nextNpcLine);
      box.appendChild(chosen);
      return;
    }
    if (view === "npc" && line.who !== "npc") return;
    var a = document.createElement("button");
    a.type = "button"; a.className = "film-choice";
    a.innerHTML = '<span>A</span>I’m here for this. Could you show me where to start?';
    var b = document.createElement("button");
    b.type = "button"; b.className = "film-choice";
    b.innerHTML = '<span>B</span>Sorry — could you say the key part again, a little slower?';
    a.addEventListener("click", function () { choose("I’m here for this. Could you show me where to start?"); });
    b.addEventListener("click", function () { choose("Sorry — could you say the key part again, a little slower?"); });
    box.appendChild(a); box.appendChild(b);
  }

  function choose(text) {
    pauseLineAudio();
    if (state.view !== "you") switchView("you");
    state.choiceLine = text;
    $("filmWho").textContent = "YOU";
    $("filmText").textContent = text;
    $("filmChoices").innerHTML = "";
    var next = document.createElement("button");
    next.type = "button"; next.className = "film-choice";
    next.innerHTML = '<span>▶</span>让 NPC 接一句';
    next.addEventListener("click", nextNpcLine);
    $("filmChoices").appendChild(next);
    react(4);
  }

  function nextNpcLine() {
    var lines = (state.scene && state.scene.lines) || [];
    var start = (state.info.index || 0) + 1;
    for (var i = start; i < lines.length; i++) {
      if (lines[i].who === "npc") {
        state.choiceLine = null;
        if (state.view !== "npc") switchView("npc");
        $("filmWho").textContent = state.scene.npc || "NPC";
        $("filmText").textContent = lines[i].text || "";
        setLineAudio(lines[i]);
        playLineAudio();
        renderChoices("npc", lines[i]);
        react(0);
        return;
      }
    }
    $("filmWho").textContent = "SCENE";
    $("filmText").textContent = "这一幕到这里。回课堂点“继续”，或者自己接一句。";
    $("filmChoices").innerHTML = "";
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  /* ---------- interactions ---------- */
  function onDown(e) {
    if (e.target.closest("button")) return;
    state.drag = { x: e.clientX, y: e.clientY, ox: 0, oy: 0 };
    state.moved = 0;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {}
  }

  function onMove(e) {
    if (!state.drag) return;
    var dx = e.clientX - state.drag.x, dy = e.clientY - state.drag.y;
    state.moved = Math.max(state.moved, Math.abs(dx) + Math.abs(dy));
    var cx = Math.max(-16, Math.min(16, dx * 0.08));
    var cy = Math.max(-12, Math.min(12, dy * 0.06));
    var stage = $("filmStage");
    stage.style.setProperty("--fx", cx.toFixed(2));
    stage.style.setProperty("--fy", cy.toFixed(2));
    stage.style.setProperty("--fz", "1.06");
  }

  function onUp() {
    if (!state.drag) return;
    var moved = state.moved;
    state.drag = null;
    if (moved < 8) return;
    clearTimeout(state.reactTimer);
    state.reactTimer = setTimeout(function () {
      var stage = $("filmStage");
      stage.style.setProperty("--fx", "0");
      stage.style.setProperty("--fy", "0");
      stage.style.setProperty("--fz", "1.02");
    }, 900);
  }

  function onStageClick(e) {
    if (e.target.closest("button")) return;
    if (state.moved > 8) return;
    react(-1);
  }

  function react(index) {
    var el = $("filmReaction");
    var list = state.view === "you" ? YOU_REACTIONS : REACTIONS;
    var i = index;
    if (i == null || i < 0) {
      i = state.lastReact;
      do { i = (i + 1) % list.length; } while (i === state.lastReact && list.length > 1);
    }
    if (i >= list.length) i = 0;
    state.lastReact = i;
    el.textContent = list[i];
    el.classList.add("on");
    $("filmStage").classList.add("react");
    clearTimeout(state.reactTimer);
    state.reactTimer = setTimeout(function () {
      el.classList.remove("on");
      $("filmStage").classList.remove("react");
    }, 1800);
  }

  function onTime() {
    if (!state.open || state.view !== "npc") return;
    var t = $("filmNpc").currentTime;
    if (t < 0.4) state.reactMark = 0;
    if ((t > 1.2 && t < 1.55 && state.reactMark !== 1) || (t > 3.4 && t < 3.75 && state.reactMark !== 3)) {
      state.reactMark = t > 3 ? 3 : 1;
      react(state.reactMark === 3 ? 2 : 0);
    }
  }

  function setLineAudio(line) {
    var a = $("filmAudio");
    if (!a) return;
    var src = (line && line.who === "npc" && line.audio) ? line.audio : "";
    if (src) {
      a.src = src;
      try { a.load(); } catch (_) {}
    } else {
      a.removeAttribute("src");
      try { a.load(); } catch (_) {}
    }
  }

  function playLineAudio() {
    var a = $("filmAudio");
    if (!a || !a.getAttribute("src")) return;
    a.volume = 1;
    var p = a.play();
    if (p && p.catch) p.catch(function () {});
  }

  function pauseLineAudio() {
    var a = $("filmAudio");
    if (a) { try { a.pause(); } catch (_) {} }
  }

  function speakCurrent() {
    if (state.view === "npc" && $("filmAudio").getAttribute("src")) {
      $("filmAudio").currentTime = 0;
      playLineAudio();
      return;
    }
    var text = $("filmText").textContent || "";
    if (!text || text.indexOf("轮到你说") === 0) return;
    if (typeof window.ME2D_SPEAK === "function") {
      try { window.ME2D_SPEAK(text, state.view === "you" ? "you" : "npc"); return; } catch (_) {}
    }
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US"; u.rate = 0.9;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (_) {}
  }

  function boot() {
    build();
    var info = currentInfo();
    if (!info) return;
    var key = sceneKey(info);
    try { new Image().src = "assets/video/" + key + "_npc.mp4"; } catch (_) {}
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.ME2D_FILM = { open: open, close: close, build: build };
})();
