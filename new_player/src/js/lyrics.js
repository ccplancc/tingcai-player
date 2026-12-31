/* 听彩 · 原版黑胶歌词区 + 歌词搜索/保存即时同步 */
(function (global) {
  'use strict';

  var state = { song: null, lines: [], activeIdx: -1, position: 0, text: '' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function keyOf(song) {
    if (!song) return '';
    return [norm(song.songName), norm(song.singerName)].join('|');
  }

  /** 转换 KRC 明文行 [start,dur]<off,dur,flag>字... 为普通文本行 */
  function krcToLrc(text) {
    var lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    var out = [];
    lines.forEach(function (raw) {
      var m = /^\[(\d+),(\d+)\](.*)$/.exec(raw.trim());
      if (!m) { out.push(raw); return; }
      var ms = Number(m[1]);
      var body = m[3].replace(/<\d+,\d+,\d+>/g, '');
      var mm = Math.floor(ms / 60000), ss = Math.floor((ms % 60000) / 1000), cs = Math.floor((ms % 1000) / 10);
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      out.push('[' + pad(mm) + ':' + pad(ss) + '.' + pad(cs) + ']' + body);
    });
    return out.join('\n');
  }

  function parseLrc(text) {
    var out = [], offset = 0;
    String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (raw) {
      var om = /\[offset:\s*(-?\d+)\s*\]/i.exec(raw);
      if (om) { offset = parseInt(om[1], 10) || 0; return; }
      // 忽略歌词文件头元信息（[ti:]/[ar:]/[al:]/[by:]/[id:]/[hash:] 等），不显示在歌词面板
      if (/^\[(?:ti|ar|al|by|id|hash|total|qrc|re|ve|offset|length)\s*:/i.test(raw.trim()) &&
          !/\[\d{1,2}:\d{2}/.test(raw)) return;
      var re = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
      var times = [], m, last = 0;
      while ((m = re.exec(raw)) !== null) {
        var frac = m[3] || '0';
        while (frac.length < 3) frac += '0';
        times.push(parseInt(m[1], 10) * 60000 + parseInt(m[2], 10) * 1000 + parseInt(frac.slice(0, 3), 10) + offset);
        last = re.lastIndex;
      }
      var content = raw.slice(last).replace(/\[[^\]]*\]/g, '').trim();
      if (!times.length) {
        if (content) out.push({ t: -1, text: content, meta: true });
        return;
      }
      times.forEach(function (t) { out.push({ t: Math.max(0, t), text: content }); });
    });
    out.sort(function (a, b) {
      if (a.t < 0 && b.t < 0) return 0;
      if (a.t < 0) return -1;
      if (b.t < 0) return 1;
      return a.t - b.t;
    });
    return out;
  }

  function renderTitle(song) {
    var s = String((song && song.singerName) || '').replace(/[&,，/]/g, '、').trim();
    var n = String((song && song.songName) || '听彩').trim();
    document.getElementById('lyricTitle').textContent = s ? s + ' - ' + n : n;
  }

  function moveTrack(idx) {
    var body = document.getElementById('lyricBody');
    var track = document.getElementById('lyricTrack');
    if (!body || !track) return;
    var y = 36;
    if (idx >= 0 && track.children[idx]) {
      var el = track.children[idx];
      y = body.clientHeight * 0.44 - (el.offsetTop + el.offsetHeight / 2);
    }
    y = Math.round(y);
    track.style.webkitTransform = 'translate3d(0,' + y + 'px,0)';
    track.style.transform = 'translate3d(0,' + y + 'px,0)';
    for (var i = 0; i < track.children.length; i++) {
      var dist = idx < 0 ? i : Math.abs(i - idx);
      track.children[i].style.opacity = (1 - Math.min(0.82, dist * 0.14)).toFixed(2);
    }
  }

  function render(text) {
    state.text = String(text || '');
    state.lines = parseLrc(state.text);
    var track = document.getElementById('lyricTrack');
    if (global.YunxHealing) global.YunxHealing.setLyricEmpty(!state.lines.length);
    if (!state.lines.length) {
      track.innerHTML = '<div class="lyric-empty">正在智能关联歌词…<br/>也可点击「搜索」手动获取</div>';
      state.activeIdx = -1;
      moveTrack(-1);
      return;
    }
    var h = [];
    state.lines.forEach(function (l, i) {
      h.push('<p class="lyric-line' + (l.meta ? ' meta' : '') + '" data-i="' + i + '">' + esc(l.text || ' ') + '</p>');
    });
    track.innerHTML = h.join('');
    state.activeIdx = -1;
    update(state.position, true);
  }

  function update(position, force) {
    state.position = Number(position) || 0;
    if (!state.lines.length) return;
    var idx = -1;
    for (var i = 0; i < state.lines.length; i++) {
      if (state.lines[i].t < 0) continue;
      if (state.lines[i].t <= state.position) idx = i;
      else break;
    }
    if (idx === state.activeIdx && !force) return;
    var track = document.getElementById('lyricTrack');
    var old = track.querySelector('.lyric-line.active');
    if (old) old.classList.remove('active');
    state.activeIdx = idx;
    if (idx >= 0) {
      var el = track.querySelector('.lyric-line[data-i="' + idx + '"]');
      if (el) el.classList.add('active');
    }
    moveTrack(idx);
  }

  function setSong(song) {
    state.song = song;
    state.position = 0;
    renderTitle(song);
    render('');
    if (!song) return;
    window.yunx.getLyrics(keyOf(song)).then(function (text) {
      if (!state.song || keyOf(state.song) !== keyOf(song)) return;
      if (text) render(text);
    });
  }

  /** 基于歌曲文件元数据自动关联歌词：内嵌 → 本地 → 四源智能评分 → 可选 AI 校验 */
  function autoMatch(song, ai, silent) {
    song = song || state.song;
    if (!song) return Promise.resolve({ ok: false, reason: '未选择歌曲' });
    return window.yunx.lyricsAutoMatch(song, ai).then(function (r) {
      if (!r || !r.ok) {
        if (!silent && global.YunxApp && YunxApp.toast) YunxApp.toast((r && r.reason) || '未匹配到合适歌词');
        return r;
      }
      if (state.song && keyOf(state.song) === keyOf(song)) applySaved(r.text);
      if (!silent && global.YunxApp && YunxApp.toast) {
        var tag = r.cached ? '本地已存' : (r.engine === 'AI 语义校验' ? 'AI 校验' : '智能匹配');
        YunxApp.toast(tag + '：' + r.source + ' · 契合度 ' + r.score + '%');
      }
      return r;
    }).catch(function () { return { ok: false, reason: '智能关联失败' }; });
  }

  function applySaved(text) {
    var t = /^\[\d+,\d+\]/m.test(text) ? krcToLrc(text) : text;
    render(t);
    update(state.position, true);
    if (state.song) window.yunx.saveLyrics(keyOf(state.song), t);
  }

  function openSearch() {
    var song = state.song;
    if (!song) return;
    var root = document.getElementById('modalRoot');
    var q = (song.singerName ? song.singerName + ' ' : '') + song.songName;
    root.style.display = 'flex';
    root.innerHTML = [
      '<div class="modal-box">',
      '<div class="modal-hd"><b>歌词搜索</b><button id="lmClose" class="modal-x">×</button></div>',
      '<div class="modal-bd">',
      '<div class="lm-song">当前歌曲：<b>' + esc(song.songName) + '</b>' + (song.singerName ? ' <span>' + esc(song.singerName) + '</span>' : '') + '</div>',
      '<div class="lm-search"><input id="lmQuery" value="' + esc(q) + '" placeholder="歌名 / 歌手"><button id="lmDo">搜索</button></div>',
      '<div id="lmResults" class="lm-results"><p class="lm-tip">自动整合酷狗、开放曲库、网易云音乐与 QQ 音乐，按歌名/歌手/时长/歌词质量智能评分；也可导入 .lrc 或粘贴。</p></div>',
      '<textarea id="lmText" spellcheck="false" placeholder="[00:00.00] 在此粘贴 LRC 歌词…">' + esc(state.text) + '</textarea>',
      '<div class="lm-tools"><button id="lmAuto" class="lm-btn">AI 智能匹配</button><button id="lmAiCfg" class="lm-btn">AI 设置</button><label class="lm-btn">导入 .lrc<input id="lmPick" type="file" accept=".lrc,.txt" hidden></label><button id="lmClear" class="lm-btn">清空</button><span id="lmMsg" class="lm-msg"></span></div>',
      '</div>',
      '<div class="modal-ft"><button id="lmSave" class="primary">保存并同步</button><button id="lmCancel">取消</button></div>',
      '</div>'
    ].join('');

    function close() { root.style.display = 'none'; root.innerHTML = ''; }
    function msg(s) { document.getElementById('lmMsg').textContent = s || ''; }
    function loadResults(list) {
      var box = document.getElementById('lmResults');
      if (!list.length) { box.innerHTML = '<p class="lm-tip">未找到匹配歌词，可手动导入或粘贴。</p>'; return; }
      var h = ['<ul class="lm-list">'];
      list.forEach(function (item, i) {
        h.push('<li data-i="' + i + '"><span class="lm-name">' + esc(item.songName || '未知曲目') +
          '</span><span class="lm-artist">' + esc(item.singerName || '') +           '</span><span class="lm-src">' +
          ({ kugou: '酷狗', lrclib: '开放曲库', netease: '网易云', qq: 'QQ音乐' }[item.source] || '曲库') + '</span></li>');
      });
      h.push('</ul>');
      box.innerHTML = h.join('');
      box.onclick = function (e) {
        var li = e.target.closest('li');
        if (!li) return;
        var item = list[Number(li.getAttribute('data-i'))];
        if (!item) return;
        document.getElementById('lmText').value = item.text;
        box.querySelectorAll('li').forEach(function (x) { x.classList.remove('selected'); });
        li.classList.add('selected');
        msg('已载入「' + (item.songName || '') + '」，点击「保存并同步」');
      };
    }
    function doSearch() {
      var query = document.getElementById('lmQuery').value.trim();
      if (!query) return;
      msg('搜索中…');
      document.getElementById('lmResults').innerHTML = '<p class="lm-tip">搜索中…</p>';
      Promise.all([
        window.yunx.searchKugou(query), window.yunx.searchLRCLIB(query),
        window.yunx.searchNetease(query), window.yunx.searchQQ(query)
      ]).then(function (r) {
        msg('');
        loadResults([].concat(r[0] || [], r[1] || [], r[2] || [], r[3] || []));
      });
    }
    function openAiConfig() {
      window.yunx.storeGet().then(function (st) {
        var ai = (st && st.ai) || {};
        root.innerHTML = [
          '<div class="modal-box">',
          '<div class="modal-hd"><b>AI 语义校验设置</b><button id="aiClose" class="modal-x">×</button></div>',
          '<div class="modal-bd">',
          '<p class="lm-tip">不配置也可使用本地智能评分自动关联歌词；填写兼容 OpenAI 的接口后，可让模型在多个候选歌词中复核选择最准确的一条（可选，密钥仅保存在本机）。</p>',
          '<label class="ai-field">接口地址<input id="aiBase" value="' + esc(ai.baseUrl || '') + '" placeholder="https://api.example.com/v1"></label>',
          '<label class="ai-field">模型名称<input id="aiModel" value="' + esc(ai.model || '') + '" placeholder="gpt-4o-mini / deepseek-chat"></label>',
          '<label class="ai-field">密钥<input id="aiKey" type="password" value="' + esc(ai.apiKey || '') + '" placeholder="sk-..."></label>',
          '</div>',
          '<div class="modal-ft"><button id="aiSave" class="primary">保存</button><button id="aiBack">返回</button></div>',
          '</div>'
        ].join('');
        document.getElementById('aiClose').onclick = openSearch;
        document.getElementById('aiBack').onclick = openSearch;
        document.getElementById('aiSave').onclick = function () {
          window.yunx.storeSet({ ai: {
            baseUrl: document.getElementById('aiBase').value.trim(),
            model: document.getElementById('aiModel').value.trim(),
            apiKey: document.getElementById('aiKey').value.trim()
          } }).then(function () { openSearch(); if (global.YunxApp) YunxApp.toast('AI 设置已保存'); });
        };
      });
    }
    document.getElementById('lmAuto').onclick = function () {
      var mySong = song;
      msg('正在自动分析歌曲文件并关联歌词…');
      window.yunx.storeGet().then(function (st) {
        return autoMatch(mySong, st && st.ai, true);
      }).then(function (r) {
        msg(r && r.ok ? ('已同步：' + r.source + ' · 契合度 ' + r.score + '% · ' + r.engine) : ((r && r.reason) || '未找到匹配歌词'));
        if (r && r.ok) document.getElementById('lmText').value = r.text;
      });
    };
    document.getElementById('lmAiCfg').onclick = openAiConfig;
    document.getElementById('lmClose').onclick = close;
    document.getElementById('lmCancel').onclick = close;
    document.getElementById('lmDo').onclick = doSearch;
    document.getElementById('lmQuery').onkeydown = function (e) { if (e.key === 'Enter') doSearch(); };
    document.getElementById('lmPick').onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function (e) { document.getElementById('lmText').value = e.target.result; msg('已导入，点击「保存并同步」'); };
      r.readAsText(f, 'utf8');
    };
    document.getElementById('lmClear').onclick = function () { document.getElementById('lmText').value = ''; msg(''); };
    document.getElementById('lmSave').onclick = function () {
      applySaved(document.getElementById('lmText').value);
      close();
      if (global.YunxApp && YunxApp.toast) YunxApp.toast('歌词已保存并同步到歌词面板');
    };
    setTimeout(function () { document.getElementById('lmQuery').focus(); }, 30);
  }

  global.YunxLyrics = {
    setSong: setSong,
    update: update,
    render: render,
    applySaved: applySaved,
    openSearch: openSearch,
    keyOf: keyOf,
    parseLrc: parseLrc,
    state: state
  };
})(window);
