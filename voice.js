/* VoiceCheck · 逐句语音识别与约束评分
 * 用法：
 *   const ctrl = VoiceCheck.listen({expected, variants, onUpdate, onResult, onError});
 *   ctrl.stop();
 * 说明：语音转写用浏览器 SpeechRecognition（Chrome/Edge）；评分用“文本相似 + 关键词召回 + 数字槽位”，
 * 不是声学打分，但能挡住“随便说一句”的假通过。
 */
(function (global) {
  "use strict";

  var SR = global.SpeechRecognition || global.webkitSpeechRecognition;

  var STOP = {};
  ("a an the and or but if so because as of to in on at for from by with without about into over after before " +
   "is am are was were be been being do does did done have has had having i you he she it we they me him her us them " +
   "my your his its our their this that these those there here what which who whom whose when where why how " +
   "not no yes just very really too also then than now please thanks thank ok okay well oh ah um uh " +
   "can could will would shall should may might must").split(" ").forEach(function (w) { STOP[w] = 1; });

  var CONTRACT = {
    "i'm": "i am", "i've": "i have", "i'll": "i will", "i'd": "i would",
    "you're": "you are", "you've": "you have", "you'll": "you will",
    "he's": "he is", "she's": "she is", "it's": "it is", "that's": "that is",
    "there's": "there is", "what's": "what is", "who's": "who is",
    "we're": "we are", "they're": "they are", "don't": "do not",
    "doesn't": "does not", "didn't": "did not", "isn't": "is not",
    "aren't": "are not", "wasn't": "was not", "weren't": "were not",
    "can't": "cannot", "couldn't": "could not", "won't": "will not",
    "wouldn't": "would not", "shouldn't": "should not", "haven't": "have not",
    "hasn't": "has not", "let's": "let us"
  };

  function normalize(s) {
    s = String(s || "").toLowerCase();
    s = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
    Object.keys(CONTRACT).forEach(function (k) {
      var re = new RegExp("\\b" + k.replace(/'/g, "['’]") + "\\b", "g");
      s = s.replace(re, CONTRACT[k]);
    });
    s = s.replace(/'/g, "");
    s = s.replace(/[^a-z0-9' ]+/g, " ");
    return s.replace(/\s+/g, " ").trim();
  }

  function stem(w) {
    if (w.length <= 3) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + "y";
    if (/ing$/.test(w) && w.length > 5) return w.slice(0, -3);
    if (/ed$/.test(w) && w.length > 4) return w.slice(0, -2);
    if (/es$/.test(w) && w.length > 4) return w.slice(0, -2);
    if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) return w.slice(0, -1);
    return w;
  }

  function tokens(s) {
    return normalize(s).split(" ").filter(Boolean);
  }

  function contentSet(s) {
    var out = {};
    tokens(s).forEach(function (w) {
      if (!STOP[w] && !/^\d+$/.test(w)) out[stem(w)] = 1;
    });
    return out;
  }

  function numbers(s) {
    return (normalize(s).match(/\b\d+\b/g) || []);
  }

  function lev(a, b) {
    a = a.split(""); b = b.split("");
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      prev = cur.slice();
    }
    return prev[b.length];
  }

  function similarity(a, b) {
    var x = normalize(a), y = normalize(b);
    if (!x && !y) return 0;
    if (!x || !y) return 0;
    var max = Math.max(x.length, y.length);
    return Math.max(0, 1 - lev(x, y) / max);
  }

  function scoreOne(transcript, expected) {
    var t = normalize(transcript);
    var exp = contentSet(expected);
    var got = contentSet(transcript);
    var keys = Object.keys(exp);
    var hit = 0, missing = [];
    keys.forEach(function (k) {
      if (got[k]) hit++;
      else missing.push(k);
    });
    var recall = keys.length ? hit / keys.length : 0;
    var precision = Object.keys(got).length ? hit / Object.keys(got).length : 0;
    var expNum = numbers(expected);
    var gotNum = numbers(transcript);
    var slot = 1;
    if (expNum.length) {
      var nHit = expNum.filter(function (n) { return gotNum.indexOf(n) !== -1; }).length;
      slot = nHit / expNum.length;
    }
    var sim = similarity(transcript, expected);
    var total = 0.45 * sim + 0.35 * recall + 0.10 * precision + 0.10 * slot;
    var pass = total >= 0.70 || (recall >= 0.85 && slot >= 1) || sim >= 0.82;
    return {
      score: Math.max(0, Math.min(1, total)),
      similarity: sim,
      recall: recall,
      slot: slot,
      pass: !!pass,
      missing: missing,
      expected: expected,
      transcript: String(transcript || "").trim()
    };
  }

  function score(transcript, expected, variants) {
    var cands = [expected].concat(variants || []);
    var best = null;
    cands.forEach(function (c) {
      var r = scoreOne(transcript, c);
      if (!best || r.score > best.score) best = r;
    });
    if (!best) best = scoreOne(transcript, expected);
    if (!String(transcript || "").trim()) {
      best.score = 0; best.pass = false; best.missing = best.missing || [];
      best.reason = "no-speech";
    }
    return best;
  }

  function listen(opts) {
    opts = opts || {};
    if (!SR) {
      if (opts.onError) opts.onError("unsupported");
      return null;
    }
    var rec = new SR();
    var finalText = "", interim = "", done = false, restarts = 0;
    var started = Date.now(), silenceTimer = null, maxTimer = null;
    var expect = opts.expected || "";
    var variants = opts.variants || [];

    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    function elapsed() { return Date.now() - started; }

    function emit() {
      if (opts.onUpdate) {
        opts.onUpdate({ final: finalText.trim(), interim: interim, transcript: (finalText + " " + interim).trim(), seconds: elapsed() / 1000 });
      }
    }

    function armSilence() {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(function () { stop(); }, 1400);
    }

    function restart() {
      if (done || elapsed() > 30000) { stop(); return; }
      restarts++;
      setTimeout(function () {
        if (done) return;
        try { rec.start(); } catch (e) { setTimeout(function () { try { rec.start(); } catch (e2) {} }, 220); }
      }, 160);
    }

    function stop() {
      if (done) return;
      done = true;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      try { rec.stop(); } catch (e) {}
      var text = (finalText + " " + interim).trim();
      var result = score(text, expect, variants);
      if (opts.onResult) opts.onResult(result);
    }

    rec.onresult = function (e) {
      var i, interimNow = "";
      for (i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) finalText += " " + r[0].transcript;
        else interimNow += " " + r[0].transcript;
      }
      interim = interimNow.trim();
      emit();
      armSilence();
    };

    rec.onerror = function (e) {
      if (done) return;
      if (e.error === "no-speech") { restart(); return; }
      if (e.error === "aborted") return;
      done = true;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      if (opts.onError) opts.onError(e.error || "speech-error");
    };

    rec.onend = function () {
      if (!done) restart();
    };

    try {
      rec.start();
    } catch (e) {
      if (opts.onError) opts.onError("start-failed");
      return null;
    }
    maxTimer = setTimeout(function () { stop(); }, 30000);

    return { stop: stop, isDone: function () { return done; } };
  }

  global.VoiceCheck = {
    supported: function () { return !!SR; },
    recordingSupported: function () {
      return !!(global.navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && global.MediaRecorder);
    },
    score: score,
    listen: listen,
    normalize: normalize
  };
})(window);
