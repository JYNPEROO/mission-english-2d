/* feedback.js · 语音作答后的四段式反馈：直译 → 回译对照 → 正确表达/错误高亮 → 评分建议 + 本地记录 */
(function (global) {
  "use strict";

  var TR_KEY = "me2d.trcache.v1";
  var REC_KEY = "me2d.records.v1";
  var CORR_KEY = "me2d.corrections.v1";
  var trCache = read(TR_KEY, {});
  var panel = null, live = null;
  var cur = null, saved = false;

  function read(k, d) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; }
  }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(w) { return String(w || "").toLowerCase().replace(/[^a-z0-9']/g, ""); }
  function tokens(s) { return String(s || "").match(/[A-Za-z0-9']+|[^\sA-Za-z0-9']/g) || []; }

  function ensurePanel() {
    if (panel) return;
    panel = document.createElement("section");
    panel.id = "learnPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-label", "本次练习反馈");
    panel.innerHTML = '<button class="lp-close" type="button" aria-label="关闭反馈">×</button>' +
      '<div class="lp-kicker" id="lpKicker">SPEAKING REVIEW</div>' +
      '<h3 id="lpTitle">本次表达</h3>' +
      '<div class="lp-sec lp-npc-sec" id="lpNpcSec" style="display:none"><div class="lp-lab">NPC 原句 · 中文</div>' +
      '<div class="lp-npc-en" id="lpNpcEn"></div><div class="lp-cn" id="lpNpcZh"></div></div>' +
      '<div class="lp-score"><div class="lp-num" id="lpNum">0<small>/100</small></div>' +
      '<div class="lp-verdict" id="lpVerdict"><b></b><span></span></div></div>' +
      '<div class="lp-sec"><div class="lp-lab">01 · 我的回答 · 点读 / 可修改</div>' +
      '<div class="lp-answer" id="lpAnswer"></div>' +
      '<div class="lp-actions"><button type="button" id="lpSpeak">🔊 点读我的回答</button><button type="button" class="ghost" id="lpEditToggle">修改这句</button></div>' +
      '<div id="lpEditWrap" style="display:none"><textarea id="lpEdit" placeholder="修改你的句子，点“重新提交纠错”会重新判分并记下这次修改"></textarea>' +
      '<div class="lp-actions"><button type="button" class="primary" id="lpResubmit">重新提交纠错</button></div></div></div>' +
      '<div class="lp-sec"><div class="lp-lab">02 · 我的英语 → 中文直译</div>' +
      '<div class="lp-cn loading" id="lpLiteral">正在翻译你的句子…</div>' +
      '<div class="lp-actions"><button type="button" class="ghost" id="lpSkip">跳过翻译</button></div></div>' +
      '<div class="lp-sec"><div class="lp-lab">03 · 参考表达 → 中文回译</div>' +
      '<div class="lp-cn loading" id="lpBack">正在回译参考表达…</div></div>' +
      '<div class="lp-sec"><div class="lp-lab">04 · 更自然的说法 · 错误高亮</div>' +
      '<div class="lp-correct" id="lpCorrect"></div><div class="lp-miss" id="lpMiss"></div>' +
      '<div class="lp-text muted" id="lpMine" style="margin-top:6px"></div></div>' +
      '<div class="lp-sec"><div class="lp-lab">05 · 本次评分与建议</div>' +
      '<ul class="lp-tips" id="lpTips"></ul></div>' +
      '<div class="lp-actions" style="justify-content:space-between;margin-top:10px">' +
      '<span class="lp-text muted" id="lpSaved">已自动保存到本地记录</span>' +
      '<span><a href="records.html" style="font-size:11.5px;color:#8b5a3c">查看记录 →</a></span></div>' +
      '<div class="lp-actions"><button type="button" class="primary" id="lpNext">继续 →</button>' +
      '<button type="button" class="ghost" id="lpRetry">再说一次</button></div>' +
      '<details><summary>中文输入 · 自己先翻译（可选）</summary>' +
      '<textarea id="lpZh" placeholder="把你想说的中文写在这里，翻成英文再对照"></textarea>' +
      '<div class="lp-actions"><button type="button" id="lpZhGo">翻成英文对照</button></div>' +
      '<div class="lp-text" id="lpZhOut" style="margin-top:7px"></div></details>';
    document.body.appendChild(panel);
    live = document.createElement("div");
    live.className = "sr-only"; live.setAttribute("aria-live", "polite");
    document.body.appendChild(live);
    panel.querySelector(".lp-close").onclick = function () { close(); };
    panel.querySelector("#lpEditToggle").onclick = function () {
      var w = panel.querySelector("#lpEditWrap");
      w.style.display = w.style.display === "none" ? "" : "none";
      if (w.style.display !== "none") panel.querySelector("#lpEdit").focus();
    };
    panel.querySelector("#lpSpeak").onclick = function () {
      if (cur && typeof cur.onSpeak === "function") { cur.onSpeak(); return; }
      speakText(cur && cur.transcript ? cur.transcript : "");
    };
    panel.querySelector("#lpResubmit").onclick = function () {
      var t = panel.querySelector("#lpEdit").value.trim();
      var c = cur;
      if (!t) { panel.querySelector("#lpEdit").focus(); return; }
      if (c && c.transcript && t !== c.transcript) {
        saveCorrection({ lessonId: c.lessonId, lessonTitle: c.lessonTitle, scene: c.scene, lineIndex: c.lineIndex,
          original: c.transcript, corrected: t, expected: c.expected });
      }
      if (c && typeof c.onResubmit === "function") c.onResubmit(t);
    };
    panel.querySelector("#lpSkip").onclick = function () {
      panel.querySelector("#lpLiteral").textContent = "已跳过直译";
      panel.querySelector("#lpLiteral").classList.remove("loading");
      panel.querySelector("#lpBack").textContent = "已跳过回译对照";
      panel.querySelector("#lpBack").classList.remove("loading");
    };
    panel.querySelector("#lpNext").onclick = function () {
      var c = cur; close();
      if (c && typeof c.onContinue === "function") c.onContinue();
    };
    panel.querySelector("#lpRetry").onclick = function () {
      var c = cur; close();
      if (c && typeof c.onRetry === "function") c.onRetry();
    };
    panel.querySelector("#lpZhGo").onclick = function () {
      var s = panel.querySelector("#lpZh").value.trim();
      var out = panel.querySelector("#lpZhOut");
      if (!s) { out.textContent = "先写一句中文。"; return; }
      out.textContent = "翻译中…";
      translate(s, "zh-CN|en").then(function (r) {
        out.textContent = r.text ? "英文：" + r.text : "暂时翻不了，检查网络后再试。";
      });
    };
  }

  function translate(text, pair) {
    text = String(text || "").trim();
    if (!text) return Promise.resolve({ text: "", source: "none" });
    var key = pair + "|" + text;
    if (trCache[key]) return Promise.resolve({ text: trCache[key], source: "cache" });
    if (!global.fetch) return Promise.resolve({ text: "", source: "none" });
    var ctrl = global.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 9000);
    var url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(text.slice(0, 480)) + "&langpair=" + encodeURIComponent(pair);
    return fetch(url, { mode: "cors", signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var t = j && j.responseData && j.responseData.translatedText;
        t = String(t || "").replace(/<[^>]+>/g, "").trim();
        if (!t) throw new Error("empty");
        trCache[key] = t;
        try { localStorage.setItem(TR_KEY, JSON.stringify(trCache)); } catch (e) {}
        return { text: t, source: "api" };
      })
      .catch(function () { return { text: "", source: "fail" }; })
      .then(function (r) { clearTimeout(timer); return r; });
  }

  function gloss(text) {
    var ts = tokens(text);
    var out = [];
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      if (!/[A-Za-z]/.test(t)) continue;
      var r = global.EnHance && EnHance.lookup ? EnHance.lookup(t) : null;
      var zh = r && r.data && r.data.zh ? r.data.zh.split(/[；;]/)[0] : "";
      out.push(zh ? t + "（" + zh + "）" : t);
    }
    return out.join(" · ");
  }

  function lcs(a, b) {
    var n = a.length, m = b.length, dp = [], i, j;
    for (i = 0; i <= n; i++) { dp[i] = []; for (j = 0; j <= m; j++) dp[i][j] = 0; }
    for (i = 1; i <= n; i++) for (j = 1; j <= m; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
    var keep = {}, x = n, y = m;
    while (x > 0 && y > 0) {
      if (a[x - 1] === b[y - 1]) { keep[(x - 1) + ":" + (y - 1)] = 1; x--; y--; }
      else if (dp[x - 1][y] >= dp[x][y - 1]) x--; else y--;
    }
    return keep;
  }

  function diff(expected, transcript) {
    var e = tokens(expected), t = tokens(transcript);
    var eWords = e.filter(function (x) { return /[A-Za-z0-9]/.test(x); });
    var tWords = t.filter(function (x) { return /[A-Za-z0-9]/.test(x); });
    var keep = lcs(eWords.map(norm), tWords.map(norm));
    var correct = [], missing = [], extra = [];
    var i = 0, j = 0;
    // mark expected tokens not in LCS
    var eIndex = 0;
    eWords.forEach(function (w, idx) {
      var hit = false;
      for (var k = 0; k < tWords.length; k++) if (keep[idx + ":" + k]) { hit = true; break; }
      if (hit) correct.push(esc(w)); else { correct.push('<span class="err">' + esc(w) + "</span>"); missing.push(w); }
    });
    // extra tokens from transcript not matched to any expected
    tWords.forEach(function (w, idx) {
      var hit = false;
      for (var k = 0; k < eWords.length; k++) if (keep[k + ":" + idx]) { hit = true; break; }
      if (!hit) extra.push(w);
    });
    return { html: correct.join(" "), missing: missing, extra: extra };
  }

  function saveRecord(o) {
    var list = read(REC_KEY, []);
    if (!Array.isArray(list)) list = [];
    var rec = {
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      ts: new Date().toISOString(),
      lessonId: o.lessonId || "",
      lessonTitle: o.lessonTitle || "",
      scene: o.scene || 0,
      lineIndex: o.lineIndex || 0,
      score: Math.round((o.score || 0) * 100),
      pass: !!o.pass,
      transcript: o.transcript || "",
      expected: o.expected || "",
      missing: (o.missing || []).slice(0, 12),
      extra: (o.extra || []).slice(0, 12)
    };
    list.unshift(rec);
    if (list.length > 300) list = list.slice(0, 300);
    write(REC_KEY, list);
    return rec;
  }

  function speakText(text) {
    if (!text) return;
    if (global.ME2D_SPEAK) { global.ME2D_SPEAK(text); return; }
    if (!global.speechSynthesis) return;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US"; u.rate = .9;
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function saveCorrection(o) {
    var list = read(CORR_KEY, []);
    if (!Array.isArray(list)) list = [];
    list.unshift({
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 5),
      ts: new Date().toISOString(),
      lessonId: o.lessonId || "", lessonTitle: o.lessonTitle || "",
      scene: o.scene || 0, lineIndex: o.lineIndex || 0,
      original: o.original || "", corrected: o.corrected || "", expected: o.expected || ""
    });
    if (list.length > 200) list = list.slice(0, 200);
    write(CORR_KEY, list);
  }

  function renderAnswer(text) {
    var el = panel.querySelector("#lpAnswer");
    if (!text) { el.innerHTML = '<span class="lp-text muted">（没有识别到语音）</span>'; return; }
    var seg = String(text).split(/([A-Za-z][A-Za-z'’\-]*)/), html = "";
    for (var i = 0; i < seg.length; i++) {
      var w = seg[i];
      if (!w) continue;
      if (/[A-Za-z]/.test(w)) html += '<span class="lp-word" data-w="' + esc(w) + '">' + esc(w) + "</span>";
      else html += esc(w);
    }
    el.innerHTML = html;
  }

  function review(o) {
    ensurePanel();
    cur = o || {}; saved = false;
    var pct = Math.round((cur.score || 0) * 100);
    var pass = !!cur.pass;
    cur.expected = cur.expected || "";
    var d = diff(cur.expected, cur.transcript || "");
    panel.querySelector("#lpKicker").textContent = "SPEAKING REVIEW · " + (cur.lessonId || "");
    var npcSec = panel.querySelector("#lpNpcSec");
    if (cur.npcText) {
      npcSec.style.display = "";
      panel.querySelector("#lpNpcEn").textContent = cur.npcText;
      panel.querySelector("#lpNpcZh").className = "lp-cn loading";
      panel.querySelector("#lpNpcZh").textContent = "正在翻译 NPC 这句…";
      translate(cur.npcText, "en|zh-CN").then(function (r) {
        var z = panel.querySelector("#lpNpcZh"); if (!z || !panel.classList.contains("on")) return;
        z.classList.remove("loading");
        z.textContent = r.text || ("离线逐词：" + gloss(cur.npcText));
      });
    } else { npcSec.style.display = "none"; }
    renderAnswer(cur.transcript || "");
    panel.querySelector("#lpEdit").value = cur.transcript || "";
    panel.querySelector("#lpEditWrap").style.display = "none";
    panel.querySelector("#lpTitle").textContent = pass ? "这句说通了。" : "这句还差一点。";
    panel.querySelector("#lpNum").innerHTML = pct + "<small>/100</small>";
    panel.querySelector("#lpVerdict").innerHTML = "<b>" + (pass ? "通过 · 关键词与信息基本对上" : "待改 · 先把缺的信息补上") + "</b><span>" +
      (cur.transcript ? "识别：" + esc(cur.transcript) : "没有识别到语音") + "</span>";
    panel.querySelector("#lpCorrect").innerHTML = d.html;
    panel.querySelector("#lpMiss").innerHTML = d.missing.length
      ? d.missing.slice(0, 8).map(function (w) { return "<i>缺 " + esc(w) + "</i>"; }).join("")
      : '<i style="background:#e4f0e6;color:#2f6b45">关键词齐全</i>';
    panel.querySelector("#lpMine").textContent = d.extra.length
      ? "你说的里多出：" + d.extra.slice(0, 8).join(" / ") + "（已划线）"
      : (cur.transcript ? "你的句子结构已对齐参考表达。" : "");
    var tips = [];
    if (!cur.transcript) tips.push("先点麦克风，把整句说完；停 1 秒会自动判分。");
    else if (pass) tips.push("下一步练语气：把重音放在关键词上，不要逐词平读。");
    if (d.missing.length) tips.push("补上这些信息：" + d.missing.slice(0, 5).join("、") + "。");
    if (d.extra.length) tips.push("删掉或替换多余表达：" + d.extra.slice(0, 4).join("、") + "。");
    if (!pass) tips.push("可以先照“更自然的说法”读一遍，再不看字幕说一遍。");
    if (pass) tips.push("这句已计入本地记录，记录页能看到趋势。");
    panel.querySelector("#lpTips").innerHTML = tips.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
    panel.querySelector("#lpLiteral").className = "lp-cn loading";
    panel.querySelector("#lpLiteral").textContent = "正在翻译你的句子…";
    panel.querySelector("#lpBack").className = "lp-cn loading";
    panel.querySelector("#lpBack").textContent = "正在回译参考表达…";
    panel.querySelector("#lpZhOut").textContent = "";
    panel.querySelector("#lpZh").value = "";
    panel.classList.add("on");
    if (live) live.textContent = "本次得分 " + pct + " 分。" + (pass ? "通过。" : "待改。") + "反馈面板已打开。";

    // 直译：优先在线；失败退回逐词
    if (cur.transcript) {
      translate(cur.transcript, "en|zh-CN").then(function (r) {
        var el = panel.querySelector("#lpLiteral"); if (!el || !panel.classList.contains("on")) return;
        el.classList.remove("loading");
        el.textContent = r.text || ("离线逐词：" + gloss(cur.transcript));
        if (!r.text) el.classList.add("muted");
      });
    } else {
      panel.querySelector("#lpLiteral").className = "lp-cn muted";
      panel.querySelector("#lpLiteral").textContent = "（没有识别到语音，跳过直译）";
    }
    // 回译：参考表达中文
    translate(cur.expected, "en|zh-CN").then(function (r) {
      var el = panel.querySelector("#lpBack"); if (!el || !panel.classList.contains("on")) return;
      el.classList.remove("loading");
      el.textContent = r.text || ("离线逐词：" + gloss(cur.expected));
      if (!r.text) el.classList.add("muted");
    });
    // 保存一次
    if (!saved) {
      saveRecord({ lessonId: cur.lessonId, lessonTitle: cur.lessonTitle, scene: cur.scene, lineIndex: cur.lineIndex,
        score: cur.score, pass: pass, transcript: cur.transcript, expected: cur.expected, missing: d.missing, extra: d.extra });
      saved = true;
    }
  }

  function close() {
    if (panel) panel.classList.remove("on");
    cur = null;
    if (live) live.textContent = "";
  }

  global.LearningFeedback = {
    review: review,
    close: close,
    translate: translate,
    recordsKey: REC_KEY,
    correctionsKey: CORR_KEY,
    saveCorrection: saveCorrection,
    gloss: gloss
  };
})(window);
