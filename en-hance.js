/* en-hance.js · 英文点词释义气泡（单词级 / 音标 / 词性 / 中文）
 * 单例气泡；点同一词收起；点别处、滚动、Esc 关闭；移动端长按；触摸拖动关闭。
 * 依赖 data/dict.json（由 tools/build_dict.py 生成），未知词可走 MyMemory 兜底。
 */
(function (global) {
  "use strict";

  var DICT_URL = global.ME2D_DICT || "data/dict.json?v=6";
  var CACHE_KEY = "me2d.wordcache.v2";
  var dict = null, dictLoading = null;
  var bubble = null, live = null, current = null;
  var pressTimer = null, touchStart = null, suppressUntil = 0;
  var wordCache = readCache();

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(wordCache)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lower(w) { return String(w || "").toLowerCase().replace(/[’]/g, "'"); }

  var IRREG = {
    am: "be", is: "be", are: "be", was: "be", were: "be", been: "be", being: "be",
    has: "have", had: "have", having: "have", does: "do", did: "do", done: "do", doing: "do",
    went: "go", gone: "go", going: "go", saw: "see", seen: "see", seeing: "see",
    made: "make", making: "make", took: "take", taken: "take", taking: "take",
    came: "come", coming: "come", got: "get", gotten: "get", getting: "get",
    said: "say", saying: "say", told: "tell", telling: "tell", thought: "think",
    knew: "know", known: "know", knows: "know", found: "find", finding: "find",
    gave: "give", given: "give", left: "leave", leaving: "leave", felt: "feel",
    kept: "keep", keeping: "keep", brought: "bring", bought: "buy", built: "build",
    sent: "send", spent: "spend", held: "hold", stood: "stand", understood: "understand",
    wrote: "write", written: "write", spoke: "speak", spoken: "speak", broke: "break",
    broken: "break", chose: "choose", chosen: "choose", began: "begin", begun: "begin",
    ran: "run", running: "run", sat: "sit", sitting: "sit", met: "meet", meeting: "meet",
    paid: "pay", lay: "lie", lain: "lie", led: "lead", read: "read", ate: "eat", eaten: "eat",
    children: "child", women: "woman", men: "man", people: "person", feet: "foot", teeth: "tooth"
  };

  function lemmaList(w) {
    var out = [w];
    if (IRREG[w]) out.push(IRREG[w]);
    if (/['']s$/.test(w)) out.push(w.slice(0, -2));
    if (/s'$/.test(w)) out.push(w.slice(0, -1));
    if (/ies$/.test(w)) out.push(w.slice(0, -3) + "y");
    if (/ves$/.test(w)) out.push(w.slice(0, -3) + "f", w.slice(0, -3) + "fe");
    if (/ing$/.test(w) && w.length > 5) out.push(w.slice(0, -3), w.slice(0, -3) + "e");
    if (/ed$/.test(w) && w.length > 4) out.push(w.slice(0, -2), w.slice(0, -1));
    if (/es$/.test(w) && w.length > 4) out.push(w.slice(0, -2));
    if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) out.push(w.slice(0, -1));
    if (/ly$/.test(w) && w.length > 5) out.push(w.slice(0, -2));
    return out;
  }

  function lookup(word) {
    var w = lower(word);
    for (var i = 0; i < lemmaList(w).length; i++) {
      var k = lemmaList(w)[i];
      if (dict && dict[k]) return { key: k, data: dict[k] };
    }
    return { key: w, data: null };
  }

  function loadDict() {
    if (dict) return Promise.resolve(dict);
    if (dictLoading) return dictLoading;
    dictLoading = fetch(DICT_URL, { cache: "force-cache" })
      .then(function (r) { if (!r.ok) throw new Error("dict " + r.status); return r.json(); })
      .then(function (d) { dict = d; return d; })
      .catch(function () { dict = {}; return dict; });
    return dictLoading;
  }

  function ensureBubble() {
    if (bubble) return;
    bubble = document.createElement("div");
    bubble.id = "ehBubble";
    bubble.setAttribute("role", "tooltip");
    bubble.setAttribute("aria-hidden", "true");
    bubble.innerHTML = '<button class="eh-x" type="button" aria-label="关闭释义">×</button>' +
      '<div class="eh-top"><b class="eh-word"></b><span class="eh-ipa"></span><span class="eh-pos"></span></div>' +
      '<div class="eh-zh"></div><div class="eh-note"></div><div class="eh-bar"></div>';
    document.body.appendChild(bubble);
    live = document.createElement("div");
    live.className = "sr-only";
    live.setAttribute("aria-live", "polite");
    live.setAttribute("aria-atomic", "true");
    document.body.appendChild(live);
    bubble.querySelector(".eh-x").addEventListener("click", close);
    // 触摸拖动关闭：从气泡上拖动超过 28px
    var drag = null;
    bubble.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch") return;
      drag = { x: e.clientX, y: e.clientY };
    }, { passive: true });
    bubble.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerType !== "touch") return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 28) { drag = null; close(); }
    }, { passive: true });
    bubble.addEventListener("pointerup", function () { drag = null; }, { passive: true });
  }

  function caretRange(x, y) {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    if (document.caretPositionFromPoint) {
      var p = document.caretPositionFromPoint(x, y);
      if (!p) return null;
      var r = document.createRange();
      r.setStart(p.offsetNode, p.offset);
      r.collapse(true);
      return r;
    }
    return null;
  }

  function wordAt(x, y) {
    var range = caretRange(x, y);
    if (!range || !range.startContainer || range.startContainer.nodeType !== 3) return null;
    var node = range.startContainer, off = range.startOffset, text = node.data;
    if (!text) return null;
    var left = off, right = off;
    while (left > 0 && /[A-Za-z'’\-]/.test(text.charAt(left - 1))) left--;
    while (right < text.length && /[A-Za-z'’\-]/.test(text.charAt(right))) right++;
    var raw = text.slice(left, right).replace(/^[-'’]+|[-'’]+$/g, "");
    if (!raw || !/[A-Za-z]/.test(raw)) return null;
    left += text.slice(left, right).indexOf(raw);
    right = left + raw.length;
    var r = document.createRange();
    r.setStart(node, left); r.setEnd(node, right);
    return { word: raw, range: r, node: node, left: left, right: right };
  }

  function sameRange(a, b) {
    return a && b && a.node === b.node && a.left === b.left && a.right === b.right;
  }

  function setHighlight(range) {
    clearHighlight();
    if (global.CSS && CSS.highlights && global.Highlight) {
      try {
        var h = new Highlight(range);
        CSS.highlights.set("eh-word", h);
        current.highlight = "css";
        return;
      } catch (e) {}
    }
    try {
      var span = document.createElement("span");
      span.className = "eh-hl";
      range.surroundContents(span);
      current.span = span;
    } catch (e) {}
  }
  function clearHighlight() {
    if (global.CSS && CSS.highlights) { try { CSS.highlights.delete("eh-word"); } catch (e) {} }
    if (current && current.span && current.span.parentNode) {
      var p = current.span.parentNode;
      p.replaceChild(document.createTextNode(current.span.textContent), current.span);
    }
  }

  var speakSeq = 0, wordAudio = null;
  function audioUrl(word, alt) {
    if (alt) return "https://api.dictionaryapi.dev/media/pronunciations/en/" + encodeURIComponent(word) + "-us.mp3";
    return "https://dict.youdao.com/dictvoice?audio=" + encodeURIComponent(word) + "&type=2";
  }
  function playWordAudio(word, alt) {
    if (!global.Audio) return false;
    try {
      if (wordAudio) { wordAudio.pause(); wordAudio = null; }
      var a = new Audio(audioUrl(word, alt));
      a.volume = 1;
      a.onerror = function () { if (!alt) playWordAudio(word, true); };
      wordAudio = a;
      var p = a.play();
      if (p && p.catch) p.catch(function () { if (!alt) playWordAudio(word, true); });
      return true;
    } catch (e) { return false; }
  }
  function speakWord(word) {
    if (!word) return false;
    var seq = ++speakSeq;
    if (global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(String(word));
        u.lang = "en-US"; u.rate = 0.8; u.pitch = 1; u.volume = 1;
        var voices = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
        var en = [], i;
        for (i = 0; i < voices.length; i++) if (/^en[-_]/i.test(voices[i].lang)) en.push(voices[i]);
        for (i = 0; i < en.length; i++) {
          if (/Google|Samantha|Zira|Aria|Jenny|Natural|Microsoft/i.test(en[i].name)) { u.voice = en[i]; break; }
        }
        if (!u.voice && en.length) u.voice = en[0];
        var started = false, fellBack = false;
        function fallback() {
          if (fellBack || seq !== speakSeq) return;
          fellBack = true;
          try { global.speechSynthesis.cancel(); } catch (e) {}
          playWordAudio(String(word));
        }
        u.onstart = function () { started = true; };
        u.onerror = fallback;
        var watchdog = setTimeout(function () { if (!started) fallback(); }, 450);
        u.onend = function () { clearTimeout(watchdog); };
        global.speechSynthesis.speak(u);
        if (!en.length) fallback();
        return true;
      } catch (e) {}
    }
    return playWordAudio(String(word));
  }

  function renderBubble(word, entry, x, y, ipaOnly) {
    if (!bubble) ensureBubble();
    var data = entry && entry.data;
    var ipa = data && data.ipa ? data.ipa : "—";
    var pos = data && data.pos ? data.pos : "—";
    var zh = ipaOnly ? "只读音标（右键）" : (data && data.zh ? data.zh : "词义加载中…");
    bubble.querySelector(".eh-word").textContent = word;
    bubble.querySelector(".eh-ipa").textContent = ipa;
    var posEl = bubble.querySelector(".eh-pos");
    posEl.textContent = pos;
    posEl.style.display = pos && pos !== "—" ? "" : "none";
    bubble.querySelector(".eh-zh").textContent = zh;
    bubble.querySelector(".eh-note").textContent = ipaOnly
      ? "右键音标 · 左键点词会读一遍"
      : (data && data.zh ? "本地词库 · 左键点词发音 · 右键看音标 · 点词外关闭" : "本地词库暂无，联网直译中（单词级，可能不准）…");
    bubble.classList.toggle("ipa-only", !!ipaOnly);
    bubble.classList.add("on");
    bubble.setAttribute("aria-hidden", "false");
    positionBubble(x, y);
    if (live) live.textContent = word + "，" + (pos !== "—" ? pos + "，" : "") + zh;
    if (!ipaOnly && dict && (!data || !data.zh)) fillOnline(word, entry, x, y);
  }

  function positionBubble(x, y) {
    if (!bubble) return;
    var w = bubble.offsetWidth || 300, h = bubble.offsetHeight || 130;
    var left = x + 16, top = y + 18;
    if (left + w > innerWidth - 8) left = x - w - 16;
    if (top + h > innerHeight - 8) top = y - h - 16;
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    top = Math.max(8, Math.min(top, innerHeight - h - 8));
    bubble.style.left = left + "px";
    bubble.style.top = top + "px";
  }

  function fillOnline(word, entry, x, y) {
    var key = lower(word);
    if (wordCache[key] && wordCache[key].zh) {
      var base = (entry && entry.data) || {};
      var cached = wordCache[key];
      bubble.querySelector(".eh-zh").textContent = cached.zh;
      bubble.querySelector(".eh-ipa").textContent = base.ipa || cached.ipa || "—";
      var pEl = bubble.querySelector(".eh-pos");
      pEl.textContent = base.pos || cached.pos || "";
      pEl.style.display = pEl.textContent ? "" : "none";
      bubble.querySelector(".eh-note").textContent = "联网直译 · 已缓存（单词级，可能不准）";
      return;
    }
    if (!global.fetch) return;
    var url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(word) + "&langpair=en%7Czh-CN";
    fetch(url, { mode: "cors" }).then(function (r) { return r.json(); }).then(function (j) {
      var zh = j && j.responseData && j.responseData.translatedText;
      if (!zh || !current || current.word !== word) return;
      zh = String(zh).replace(/<[^>]+>/g, "").trim();
      if (!zh || /^[A-Za-z\s.,!?'-]+$/.test(zh)) return;
      wordCache[key] = { word: word, pos: "", zh: zh, ipa: "" };
      saveCache();
      bubble.querySelector(".eh-zh").textContent = zh;
      bubble.querySelector(".eh-note").textContent = "联网直译 · 已缓存（单词级，可能不准）";
      if (live) live.textContent = word + "，" + zh;
      positionBubble(x, y);
    }).catch(function () {
      if (bubble && current && current.word === word) {
        bubble.querySelector(".eh-zh").textContent = "暂无本地释义";
        bubble.querySelector(".eh-note").textContent = "可尝试联网，或换一个词";
      }
    });
  }

  function open(word, range, x, y, ipaOnly, skipSpeak) {
    ensureBubble();
    var entry = lookup(word);
    current = { word: word, node: range.startContainer, left: range.startOffset, right: range.endOffset, range: range, x: x, y: y, ipaOnly: ipaOnly };
    setHighlight(range);
    renderBubble(word, entry, x, y, ipaOnly);
    if (!ipaOnly && !skipSpeak) speakWord(word);
  }

  function showAt(x, y, ipaOnly) {
    var found = wordAt(x, y);
    if (!found) { close(); return; }
    if (current && sameRange(current, found)) { close(); return; }
    close();
    if (!ipaOnly) speakWord(found.word);
    open(found.word, found.range, x, y, ipaOnly, true);
    if (!dict) {
      loadDict().then(function () {
        if (!current || current.word !== found.word) return;
        renderBubble(found.word, lookup(found.word), current.x, current.y, current.ipaOnly);
      });
    }
  }

  function close() {
    if (!bubble) return;
    clearHighlight();
    bubble.classList.remove("on");
    bubble.setAttribute("aria-hidden", "true");
    current = null;
    if (live) live.textContent = "";
  }

  function onClick(e) {
    if (Date.now() < suppressUntil) return;
    if (bubble && bubble.contains(e.target)) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("a,button,input,textarea,select,label,[role=button],.eh-no")) return;
    var sel = global.getSelection && String(global.getSelection());
    if (sel && sel.trim()) return;
    showAt(e.clientX, e.clientY);
  }

  function onPointerDown(e) {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    if (bubble && bubble.contains(e.target)) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("a,button,input,textarea,select,label,[role=button],.eh-no")) return;
    var x = e.clientX, y = e.clientY;
    touchStart = { x: x, y: y };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () {
      pressTimer = null;
      suppressUntil = Date.now() + 700;
      showAt(x, y);
    }, 460);
  }
  function onPointerMove(e) {
    if (touchStart && Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) > 10) {
      clearTimeout(pressTimer); pressTimer = null; touchStart = null;
    }
    if (bubble && current && e.pointerType === "mouse") positionBubble(e.clientX, e.clientY);
  }
  function onPointerUp() {
    clearTimeout(pressTimer); pressTimer = null; touchStart = null;
  }

  function onContextMenu(e) {
    if (bubble && bubble.contains(e.target)) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("a,button,input,textarea,select,label,[role=button]")) return;
    var found = wordAt(e.clientX, e.clientY);
    if (!found) return;
    e.preventDefault();
    showAt(e.clientX, e.clientY, true);
  }

  function init() {
    ensureBubble();
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerup", onPointerUp, { passive: true });
    document.addEventListener("pointercancel", onPointerUp, { passive: true });
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("scroll", function () { close(); }, true);
    global.addEventListener("resize", close, { passive: true });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }

  global.EnHance = { init: init, close: close, lookup: function (w) { return lookup(w); }, speak: speakWord };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window);
