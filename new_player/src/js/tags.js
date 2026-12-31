/* 听彩 · 音乐标签（颜色心情单选 + 类型多选/自定义） */
(function (global) {
  'use strict';

  var MOODS = [
    { id: 'joy', name: '明快', color: '#f5b942' },
    { id: 'calm', name: '宁静', color: '#5ac8c8' },
    { id: 'warm', name: '温暖', color: '#e68a6a' },
    { id: 'melancholy', name: '忧郁', color: '#6c8ae5' },
    { id: 'passion', name: '激昂', color: '#e25b6b' },
    { id: 'mystic', name: '空灵', color: '#a98be0' }
  ];
  var GENRES = ['流行', '民乐', '古典', '纯音乐', '摇滚', '民谣', '爵士', '电子', '节奏布鲁斯', '国风', '轻音乐', '影视原声'];
  var STORE_KEY = 'yunx_tags_v1';
  var data = {};
  var onChange = null;

  function load() {
    try { data = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { data = {}; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) {}
    if (onChange) onChange();
  }
  function keyOf(song) {
    return [String((song && song.songName) || '').trim().toLowerCase(),
            String((song && song.singerName) || '').trim().toLowerCase()].join('|');
  }
  function get(song) {
    var t = data[keyOf(song)];
    return t ? { mood: t.mood || '', genres: (t.genres || []).slice() } : { mood: '', genres: [] };
  }
  function set(song, mood, genres) {
    var k = keyOf(song);
    if (!k.replace('|', '')) return;
    if (!mood && !genres.length) delete data[k];
    else data[k] = { mood: mood || '', genres: genres || [] };
    save();
  }
  function allGenres() {
    var set = {};
    GENRES.forEach(function (g) { set[g] = 1; });
    Object.keys(data).forEach(function (k) { (data[k].genres || []).forEach(function (g) { if (g) set[g] = 1; }); });
    return Object.keys(set);
  }
  function match(song, filter) {
    var t = get(song);
    if (filter.mood && t.mood !== filter.mood) return false;
    if (filter.genre && t.genres.indexOf(filter.genre) < 0) return false;
    return true;
  }

  function openEditor(song) {
    if (!song) return;
    var cur = get(song);
    var root = document.getElementById('modalRoot');
    var selectedGenres = cur.genres.slice();
    root.style.display = 'flex';
    root.innerHTML = [
      '<div class="modal-box small">',
      '<div class="modal-hd"><b>音乐标签 · ' + esc(song.songName) + '</b><button id="tgClose" class="modal-x">×</button></div>',
      '<div class="modal-bd">',
      '<div class="tg-label">颜色心情（单选）</div><div id="tgMoods" class="tg-moods"></div>',
      '<div class="tg-label">音乐类型（可多选）</div><div id="tgGenres" class="tg-genres"></div>',
      '<div class="tg-custom"><input id="tgNew" placeholder="自定义类型，回车添加"><button id="tgAdd">添加</button></div>',
      '<div class="tg-label">当前标签</div><div id="tgCur" class="tg-cur"></div>',
      '</div>',
      '<div class="modal-ft"><button id="tgSave" class="primary">保存标签</button><button id="tgCancel">取消</button></div>',
      '</div>'
    ].join('');

    var mood = cur.mood;
    function drawMoods() {
      document.getElementById('tgMoods').innerHTML = MOODS.map(function (m) {
        return '<button class="tg-mood' + (mood === m.id ? ' active' : '') + '" data-m="' + m.id + '">' +
          '<i style="background:' + m.color + '"></i>' + m.name + '</button>';
      }).join('');
    }
    function drawGenres() {
      document.getElementById('tgGenres').innerHTML = allGenres().map(function (g) {
        return '<button class="tg-genre' + (selectedGenres.indexOf(g) >= 0 ? ' active' : '') + '" data-g="' + esc(g) + '">' + esc(g) + '</button>';
      }).join('');
    }
    function drawCur() {
      var m = MOODS.filter(function (x) { return x.id === mood; })[0];
      document.getElementById('tgCur').innerHTML = (m ? '<span class="tg-chip" style="border-color:' + m.color + ';color:' + m.color + '">' + m.name + '</span>' : '') +
        selectedGenres.map(function (g) { return '<span class="tg-chip">' + esc(g) + '</span>'; }).join('');
    }
    function redraw() { drawMoods(); drawGenres(); drawCur(); }
    redraw();
    function close() { root.style.display = 'none'; root.innerHTML = ''; }
    document.getElementById('tgClose').onclick = close;
    document.getElementById('tgCancel').onclick = close;
    document.getElementById('tgMoods').onclick = function (e) {
      var b = e.target.closest('[data-m]');
      if (!b) return;
      mood = mood === b.getAttribute('data-m') ? '' : b.getAttribute('data-m');
      redraw();
    };
    document.getElementById('tgGenres').onclick = function (e) {
      var b = e.target.closest('[data-g]');
      if (!b) return;
      var g = b.getAttribute('data-g'), i = selectedGenres.indexOf(g);
      if (i >= 0) selectedGenres.splice(i, 1); else selectedGenres.push(g);
      redraw();
    };
    function addCustom() {
      var inp = document.getElementById('tgNew'), v = inp.value.trim();
      if (!v) return;
      if (selectedGenres.indexOf(v) < 0) selectedGenres.push(v);
      inp.value = '';
      redraw();
    }
    document.getElementById('tgAdd').onclick = addCustom;
    document.getElementById('tgNew').onkeydown = function (e) { if (e.key === 'Enter') addCustom(); };
    document.getElementById('tgSave').onclick = function () {
      set(song, mood, selectedGenres);
      close();
      if (global.YunxApp && YunxApp.refreshTags) YunxApp.refreshTags();
    };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  load();
  global.YunxTags = {
    MOODS: MOODS, GENRES: GENRES,
    get: get, set: set, match: match, allGenres: allGenres,
    openEditor: openEditor, keyOf: keyOf,
    setOnChange: function (fn) { onChange = fn; }
  };
})(window);
