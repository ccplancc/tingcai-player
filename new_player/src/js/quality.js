/* 听彩 · 品质检测（编码参数分析 + 高频截止识别假无损） */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtRate(v) { return v ? (v / 1000).toFixed(0) + ' kbps' : '—'; }
  function fmtSr(v) { return v ? (v / 1000).toFixed(1) + ' kHz' : '—'; }
  function cacheKey(s) { return [s.path, s.mtime || 0, s.size || 0].join('|'); }

  /** 对单个音频采样约 0.35 秒，返回高频相对中频的能量差（dB） */
  function sampleSpectrum(song) {
    return new Promise(function (resolve) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) { resolve(null); return; }
      var ctx = null, el = null, frames = [], timer = null, done = false;
      function finish(val) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { if (el) { el.pause(); el.removeAttribute('src'); el.load(); } } catch (e) {}
        try { if (ctx) ctx.close(); } catch (e) {}
        resolve(val);
      }
      try {
        ctx = new AC();
        el = new Audio();
        el.src = 'file:///' + String(song.path).replace(/\\/g, '/');
        el.preload = 'auto';
        var src = ctx.createMediaElementSource(el);
        var an = ctx.createAnalyser();
        an.fftSize = 4096;
        an.smoothingTimeConstant = 0;
        var silent = ctx.createGain();
        silent.gain.value = 0;
        src.connect(an);
        an.connect(silent);
        silent.connect(ctx.destination);
        var buf = new Float32Array(an.frequencyBinCount);
        var nyquist = ctx.sampleRate / 2;

        el.onloadedmetadata = function () {
          var dur = el.duration || 0;
          if (!isFinite(dur) || dur <= 0) { finish(null); return; }
          try { el.currentTime = Math.min(dur * 0.32, Math.max(1, dur - 1)); } catch (e) {}
          ctx.resume().catch(function () {});
          el.play().then(function () {
            var tick = setInterval(function () {
              an.getFloatFrequencyData(buf);
              frames.push({ data: new Float32Array(buf), sr: ctx.sampleRate });
              if (frames.length >= 12) {
                clearInterval(tick);
                finish(analyze(frames, nyquist));
              }
            }, 30);
            timer = setTimeout(function () { clearInterval(tick); finish(null); }, 3500);
          }).catch(function () { finish(null); });
        };
        el.onerror = function () { finish(null); };
        timer = setTimeout(function () { finish(null); }, 5000);
      } catch (e) { finish(null); }
    });
  }

  function analyze(frames, nyquist) {
    if (!frames.length) return null;
    var mid = [], high = [];
    frames.forEach(function (f) {
      var d = f.data, n = d.length, ny = f.sr / 2;
      var midLo = Math.floor(n * 0.05 / 1), midHi = Math.floor(n * 0.35);
      var hiLo = Math.floor(n * (16000 / ny)), hiHi = Math.floor(n * (20000 / ny));
      if (hiHi >= n) hiHi = n - 1;
      if (hiLo >= hiHi) { hiLo = Math.floor(n * 0.72); hiHi = Math.floor(n * 0.95); }
      var m = 0, mc = 0, h = 0, hc = 0;
      for (var i = midLo; i < midHi; i++) { if (isFinite(d[i])) { m += d[i]; mc++; } }
      for (var j = hiLo; j <= hiHi; j++) { if (isFinite(d[j])) { h += d[j]; hc++; } }
      if (mc) mid.push(m / mc);
      if (hc) high.push(h / hc);
    });
    function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : -120; }
    return { mid: avg(mid), high: avg(high), diff: avg(high) - avg(mid), nyquist: nyquist };
  }

  function judge(song, spec) {
    var ext = String(song.path.split('.').pop() || '').toUpperCase();
    var reasons = [];
    var verdict = song.lossless ? 'lossless' : 'lossy';
    // 扩展名与真实编码不符
    if (song.codec && ext && ['FLAC', 'WAV', 'APE', 'ALAC'].indexOf(ext) >= 0) {
      var cc = song.codec.toUpperCase();
      if (cc.indexOf('FLAC') < 0 && cc.indexOf('PCM') < 0 && cc.indexOf('APE') < 0 && cc.indexOf('ALAC') < 0) {
        reasons.push('容器为 ' + ext + '，实际编码 ' + song.codec);
        verdict = 'fake';
      }
    }
    if (song.lossless && song.bitrate && song.bitrate < 300000) {
      reasons.push('无损格式码率异常偏低（' + fmtRate(song.bitrate) + '）');
      verdict = 'fake';
    }
    if (song.lossless && spec && spec.diff < -45) {
      reasons.push('16k–20kHz 高频陡峭截止（较中频低 ' + Math.round(-spec.diff) + ' dB），疑似有损转码');
      verdict = 'fake';
    }
    return {
      key: cacheKey(song),
      verdict: verdict,
      reasons: reasons,
      spec: spec,
      time: Date.now()
    };
  }

  function verdictLabel(v) {
    return { fake: '疑似假无损', lossless: '无损', lossy: '有损', unknown: '未检测' }[v] || '未检测';
  }

  var openState = { canceled: false, running: false };

  function open(songs, savedCache, onSave, onPlay) {
    if (!songs || !songs.length) return;
    var cache = savedCache || {};
    var rows = songs.map(function (s) {
      return { song: s, result: cache[cacheKey(s)] || null };
    });
    var filter = 'all';
    openState.canceled = false;
    openState.running = false;
    var root = document.getElementById('modalRoot');
    root.style.display = 'flex';
    root.innerHTML = [
      '<div class="modal-box wide">',
      '<div class="modal-hd"><b>品质检测</b><button id="qcClose" class="modal-x">×</button></div>',
      '<div class="modal-bd">',
      '<div class="qc-bar"><span id="qcSummary">正在统计…</span><div class="qc-actions">',
      '<button id="qcStart" class="primary">开始检测</button><button id="qcCancel">停止</button></div></div>',
      '<div id="qcProgress" class="qc-progress"><i id="qcFill"></i></div>',
      '<div class="qc-filters"><button data-f="all" class="active">全部</button><button data-f="fake">疑似假无损</button>',
      '<button data-f="lossless">无损</button><button data-f="lossy">有损</button></div>',
      '<div id="qcList" class="qc-list"></div>',
      '</div>',
      '<div class="modal-ft"><button id="qcDone">完成</button></div>',
      '</div>'
    ].join('');

    function close() {
      openState.canceled = true;
      root.style.display = 'none';
      root.innerHTML = '';
    }
    function summary() {
      var c = { fake: 0, lossless: 0, lossy: 0, unknown: 0 };
      rows.forEach(function (r) { c[r.result ? r.result.verdict : 'unknown']++; });
      document.getElementById('qcSummary').innerHTML =
        '共 <b>' + rows.length + '</b> 首 · 无损 <b>' + c.lossless +
        '</b> · 有损 <b>' + c.lossy + '</b> · <span class="qc-fake">疑似假无损 <b>' + c.fake + '</b></span> · 未检测 <b>' + c.unknown + '</b>';
    }
    function render() {
      var list = rows.filter(function (r) {
        return filter === 'all' || (r.result ? r.result.verdict === filter : filter === 'unknown');
      });
      var box = document.getElementById('qcList');
      if (!list.length) { box.innerHTML = '<p class="lm-tip">该分类下暂无歌曲</p>'; return; }
      box.innerHTML = '<table class="qc-table"><thead><tr><th>歌曲</th><th>格式</th><th>采样率</th><th>位深</th><th>码率</th><th>高频</th><th>判定</th><th></th></tr></thead><tbody>' +
        list.map(function (r) {
          var s = r.song, res = r.result;
          var ext = String(s.path.split('.').pop() || '').toUpperCase();
          var reasons = res && res.reasons && res.reasons.length ? '<div class="qc-reason">' + esc(res.reasons.join('；')) + '</div>' : '';
          var hf = res && res.spec ? Math.round(res.spec.diff) + ' dB' : '—';
          return '<tr data-path="' + esc(s.path) + '">' +
            '<td class="qc-name"><b>' + esc(s.songName) + '</b><span>' + esc(s.singerName) + '</span>' + reasons + '</td>' +
            '<td>' + esc(s.codec || ext) + '</td>' +
            '<td>' + fmtSr(s.sampleRate) + '</td>' +
            '<td>' + (s.bitsPerSample ? s.bitsPerSample + ' bit' : '—') + '</td>' +
            '<td>' + fmtRate(s.bitrate) + '</td>' +
            '<td>' + hf + '</td>' +
            '<td><span class="qc-tag ' + (res ? res.verdict : 'unknown') + '">' + verdictLabel(res && res.verdict) + '</span></td>' +
            '<td><button class="qc-play" title="播放">▶</button><button class="qc-dir" title="打开所在目录">📁</button></td>' +
            '</tr>';
        }).join('') + '</tbody></table>';
    }
    function refresh() { summary(); render(); }
    refresh();

    document.getElementById('qcClose').onclick = close;
    document.getElementById('qcDone').onclick = close;
    document.getElementById('qcCancel').onclick = function () { openState.canceled = true; };
    document.querySelector('.qc-filters').onclick = function (e) {
      var b = e.target.closest('[data-f]'); if (!b) return;
      filter = b.getAttribute('data-f');
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
      render();
    };
    document.getElementById('qcList').onclick = function (e) {
      var tr = e.target.closest('tr[data-path]'); if (!tr) return;
      var s = rows.filter(function (r) { return r.song.path === tr.getAttribute('data-path'); })[0];
      if (!s) return;
      if (e.target.closest('.qc-play')) { if (onPlay) onPlay(s.song); }
      if (e.target.closest('.qc-dir')) { window.yunx.openPath(s.song.path); }
    };

    document.getElementById('qcStart').onclick = async function () {
      if (openState.running) return;
      openState.running = true;
      openState.canceled = false;
      var fill = document.getElementById('qcFill');
      var btn = document.getElementById('qcStart');
      btn.disabled = true;
      var done = 0, changed = 0;
      for (var i = 0; i < rows.length; i++) {
        if (openState.canceled) break;
        var r = rows[i], s = r.song;
        var spec = null;
        if (s.lossless) spec = await sampleSpectrum(s);
        var res = judge(s, spec);
        if (!r.result || r.result.verdict !== res.verdict || r.result.time !== res.time) {
          changed++;
        } else {
          res.time = r.result.time;
        }
        r.result = res;
        cache[res.key] = res;
        done++;
        if (fill) fill.style.width = Math.round(done / rows.length * 100) + '%';
        if (i % 2 === 0 || done === rows.length) refresh();
      }
      openState.running = false;
      btn.disabled = false;
      if (onSave) onSave(cache);
      refresh();
      global.YunxApp && global.YunxApp.toast('品质检测完成：已分析 ' + done + ' 首');
    };
  }

  global.YunxQuality = { open: open, judge: judge, cacheKey: cacheKey, verdictLabel: verdictLabel, state: openState };
})(window);
