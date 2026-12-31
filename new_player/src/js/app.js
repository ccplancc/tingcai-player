/* 听彩 · 主应用 */
(function () {
  'use strict';

  var audio = new window.YunxAudio.Engine();
  var store = {};
  var songs = [];
  var recent = [];
  var filter = { view: 'all', mood: '', genre: '', keyword: '', folder: '', groupField: '', group: '' };
  var playModes = [
    { id: 'loop', name: '列表循环', icon: '⟳' },
    { id: 'single', name: '单曲循环', icon: '⟲' },
    { id: 'order', name: '顺序播放', icon: '⇥' },
    { id: 'random', name: '随机播放', icon: '⤨' }
  ];
  var playMode = 'loop';
  var foldMood = true;
  var foldGenre = true;
  var foldTool = true;
  var current = null;
  var playing = false;
  var toastTimer = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtTime(ms) {
    ms = Math.max(0, Number(ms) || 0);
    var s = Math.floor(ms / 1000);
    return (Math.floor(s / 60) < 10 ? '0' : '') + Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function baseName(p) { return String(p || '').replace(/\\/g, '/').split('/').filter(Boolean).pop() || p; }
  function splitArtists(s) {
    return String(s || '').split(/[、,，&/]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function inFolder(s, folder) {
    var p = String(s.path || '').replace(/\\/g, '/').toLowerCase();
    var f = String(folder || '').replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
    return p.indexOf(f + '/') === 0;
  }

  function loadStore() {
    return window.yunx.storeGet().then(function (s) {
      store = s || {};
      // 星虹夜色品牌升级：旧安装默认切换到新皮肤，用户仍可手动切回
      if (!store.skinMigrated) {
        if (store.skin === 'jade' || store.skin === 'classic') store.skin = 'starlight';
        store.skinMigrated = true;
        window.yunx.storeSet({ skin: store.skin, skinMigrated: true });
      }
      var sk = store.skin || 'starlight';
      ['starlight', 'jade', 'classic'].forEach(function (n) {
        document.body.classList.toggle('skin-' + n, sk === n);
      });
      window.YunxEffects.init(audio, store.soundStudio);
      audio.setVolume(store.volume == null ? 0.7 : store.volume);
      document.getElementById('pbVolume').value = Math.round(audio.volume * 100);
      playMode = store.playMode || 'loop';
      foldMood = store.foldMood !== false;
      foldGenre = store.foldGenre !== false;
      foldTool = store.foldTool !== false;
      updateModeBtn();
      applyFolds();
      if (window.YunxSpectrum) window.YunxSpectrum.init(audio.el, store.spectrumOn !== false);
      return store;
    });
  }
  function saveStore(patch) {
    Object.assign(store, patch);
    window.yunx.storeSet(patch);
  }

  function scan() {
    var folders = store.folders || [];
    if (!folders.length) { songs = []; renderList(); renderNav(); return Promise.resolve(); }
    return window.yunx.scanLibrary(folders).then(function (list) {
      songs = list || [];
      renderList();
      renderNav();
    });
  }

  function visibleSongs() {
    var kw = filter.keyword.trim().toLowerCase();
    var list = songs;
    if (filter.view === 'recent') list = recent;
    if (filter.view === 'folder') list = songs.filter(function (s) { return inFolder(s, filter.folder); });
    if (filter.view === 'group') {
      list = songs.filter(function (s) {
        if (filter.groupField === 'singerName') return splitArtists(s.singerName).indexOf(filter.group) >= 0;
        return String(s.albumName || '未知专辑') === filter.group;
      });
    }
    if (['effects', 'tagEdit', 'albums', 'artists', 'quality'].indexOf(filter.view) < 0) {
      list = list.filter(function (s) {
        if (!window.YunxTags.match(s, filter)) return false;
        if (kw) {
          return [s.songName, s.singerName, s.albumName].join(' ').toLowerCase().indexOf(kw) >= 0;
        }
        return true;
      });
    }
    return list;
  }

  function applyFolds() {
    document.getElementById('moodGroup').classList.toggle('collapsed', foldMood);
    document.getElementById('genreGroup').classList.toggle('collapsed', foldGenre);
    document.getElementById('moodNav').classList.toggle('folded', foldMood);
    document.getElementById('genreNav').classList.toggle('folded', foldGenre);
    document.getElementById('toolGroup').classList.toggle('collapsed', foldTool);
    document.getElementById('toolNav').classList.toggle('folded', foldTool);
  }

  function renderNav() {
    var folders = store.folders || [];
    var fn = document.getElementById('folderNav');
    fn.innerHTML = folders.map(function (f, i) {
      var cnt = songs.filter(function (s) { return inFolder(s, f); }).length;
      var active = filter.view === 'folder' && filter.folder === f;
      return '<div class="folder-item' + (active ? ' active' : '') + '" data-f="' + esc(f) + '" title="' + esc(f) + '">' +
        '<span class="folder-ico">📁</span><span class="folder-name">' + esc(baseName(f)) + '</span>' +
        '<span class="folder-cnt">' + cnt + '</span><button class="folder-x" data-i="' + i + '" title="移除目录">×</button></div>';
    }).join('') + '<a class="folder-add" id="folderAdd">＋ 添加目录</a>';

    applyFolds();
    var moods = document.getElementById('moodNav');
    moods.innerHTML = window.YunxTags.MOODS.map(function (m) {
      return '<a class="side-tag' + (filter.mood === m.id ? ' active' : '') + '" data-mood="' + m.id + '">' +
        '<i class="dot" style="background:' + m.color + '"></i>' + m.name + '</a>';
    }).join('') + '<a class="side-tag' + (!filter.mood ? ' active' : '') + '" data-mood="">全部心情</a>';
    var genres = document.getElementById('genreNav');
    genres.innerHTML = window.YunxTags.allGenres().map(function (g) {
      return '<a class="side-tag' + (filter.genre === g ? ' active' : '') + '" data-genre="' + esc(g) + '">' + esc(g) + '</a>';
    }).join('');
  }

  function renderSongRows(list, targetId) {
    var h = [];
    list.forEach(function (s, i) {
      var t = window.YunxTags.get(s);
      var mood = window.YunxTags.MOODS.filter(function (m) { return m.id === t.mood; })[0];
      var chips = (mood ? '<i class="row-mood" style="background:' + mood.color + '" title="' + mood.name + '"></i>' : '') +
        t.genres.map(function (g) { return '<span class="row-tag">' + esc(g) + '</span>'; }).join('');
      h.push('<div class="row' + (current && current.path === s.path ? ' active' : '') + '" data-id="' + esc(s.id) + '">' +
        '<span class="col-idx">' + (i + 1) + '</span>' +
        '<span class="col-song"><b>' + esc(s.songName) + '</b>' + (chips ? '<span class="row-tags">' + chips + '</span>' : '') + '</span>' +
        '<span class="col-singer">' + esc(s.singerName) + '</span>' +
        '<span class="col-album">' + esc(s.albumName) + '</span>' +
        '<span class="col-dur">' + fmtTime(s.duration) + '</span></div>');
    });
    document.getElementById(targetId || 'songList').innerHTML = h.join('');
  }

  function coverHtml(cover, glyph) {
    if (cover) {
      var s = String(cover).replace(/\\/g, '/');
      if (/^file:\/\/\//i.test(s)) s = s.replace(/^file:\/\/\//i, '');
      return '<img src="file:///' + esc(s) + '" alt="">';
    }
    return '<span class="media-glyph">' + esc(glyph || '♫') + '</span>';
  }

  function groupedCards(field) {
    var map = {};
    songs.forEach(function (s) {
      var keys = field === 'singerName' ? splitArtists(s.singerName) : [String(s.albumName || '未知专辑')];
      if (!keys.length) keys = ['未知歌手'];
      keys.forEach(function (k) {
        if (!map[k]) map[k] = { name: k, items: [], cover: '' };
        map[k].items.push(s);
        if (!map[k].cover) {
          var isArtist = field === 'singerName';
          var cv = isArtist
            ? ((store.artistCovers || {})[k] || window.YunxCovers.coverOf(s, store, 'artist'))
            : window.YunxCovers.coverOf(s, store, 'album');
          if (cv) map[k].cover = cv;
        }
      });
    });
    return Object.keys(map).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); }).map(function (k) { return map[k]; });
  }

  function openGroup(field, name) {
    filter.view = 'group';
    filter.groupField = field;
    filter.group = name;
    filter.mood = ''; filter.genre = '';
    document.querySelectorAll('.side-item').forEach(function (x) { x.classList.remove('active'); });
    renderNav(); renderList();
  }

  function openQualityModal() {
    window.YunxQuality.open(songs, store.qualityCache || {}, function (cache) {
      saveStore({ qualityCache: cache });
    }, playSong);
  }

  function renderList() {
    var list = visibleSongs();
    document.getElementById('tableHead').style.display =
      ['effects', 'tagEdit', 'albums', 'artists', 'quality', 'group'].indexOf(filter.view) >= 0 ? 'none' : 'flex';
    document.getElementById('cntAll').textContent = songs.length;
    document.getElementById('viewCount').textContent = list.length + ' 首';
    var titles = {
      all: '全部歌曲', recent: '最近播放', effects: '音效中心', tagEdit: '标签管理',
      albums: '全部专辑', artists: '歌手', quality: '品质检测', folder: baseName(filter.folder), group: filter.group
    };
    document.getElementById('viewTitle').textContent = filter.mood ? ('心情 · ' + (window.YunxTags.MOODS.filter(function (m) { return m.id === filter.mood; })[0] || {}).name)
      : (filter.genre ? ('类型 · ' + filter.genre) : (titles[filter.view] || '全部歌曲'));

    if (filter.view === 'effects') {
      document.getElementById('songList').innerHTML = '<div class="placeholder">点击下方按钮打开音效中心<br><button id="openEffects" class="primary big">打开音效中心</button></div>';
      document.getElementById('openEffects').onclick = function () { window.YunxEffects.open(); };
      return;
    }
    if (filter.view === 'tagEdit') {
      document.getElementById('songList').innerHTML = '<div class="placeholder">音乐标签支持「颜色心情」单选与「音乐类型」多选/自定义<br>在歌曲行右键即可编辑标签，也可按左上角标签分类筛选。</div>';
      return;
    }
    if (filter.view === 'quality') {
      var cache = store.qualityCache || {};
      var fake = songs.filter(function (s) { var r = cache[window.YunxQuality.cacheKey(s)]; return r && r.verdict === 'fake'; }).length;
      var checked = songs.filter(function (s) { return !!cache[window.YunxQuality.cacheKey(s)]; }).length;
      document.getElementById('songList').innerHTML = '<div class="placeholder">检测每首音频的实际编码参数与高频截止，识别「假无损」<br>' +
        '已检测 ' + checked + ' / ' + songs.length + ' 首，发现疑似假无损 <b style="color:#e6a15c">' + fake + '</b> 首<br><br>' +
        '<button id="openQuality" class="primary big">开始品质检测</button></div>';
      document.getElementById('openQuality').onclick = openQualityModal;
      return;
    }
    if (filter.view === 'albums' || filter.view === 'artists') {
      var kind = filter.view === 'albums' ? 'album' : 'artist';
      var groups = groupedCards(filter.view === 'albums' ? 'albumName' : 'singerName');
      document.getElementById('viewCount').textContent = groups.length + (filter.view === 'albums' ? ' 张专辑' : ' 位歌手');
      if (!groups.length) {
        var q = window.YunxHealing ? window.YunxHealing.pick() : '听见色彩，也听见自己';
      document.getElementById('songList').innerHTML = '<div class="empty-healing"><b>' + esc(q) + '</b>' +
        '暂无歌曲，点击右上角「＋ 添加目录」导入本地音乐</div>';
        return;
      }
      document.getElementById('songList').innerHTML = '<div class="card-grid">' + groups.map(function (g) {
        var first = g.items[0] || {};
        var sub = filter.view === 'albums'
          ? (splitArtists(first.singerName).join('、') || '未知歌手') + ' · ' + g.items.length + ' 首'
          : g.items.length + ' 首';
        var cv = g.cover || window.YunxCovers.groupCover(g, store, kind);
        return '<div class="media-card" data-field="' + filter.view + '" data-name="' + esc(g.name) + '">' +
          '<div class="media-cover' + (filter.view === 'artists' ? ' artist-cover' : '') + '">' + coverHtml(cv, g.name.slice(0, 1)) + '</div>' +
          '<div class="media-name" title="' + esc(g.name) + '">' + esc(g.name) + '</div>' +
          '<div class="media-sub">' + esc(sub) + '</div></div>';
      }).join('') + '</div>';
      window.YunxCovers.autoMatch(kind, songs, store, saveStore, renderList);
      return;
    }
    if (filter.view === 'group') {
      var gname = filter.group;
      var cover = window.YunxCovers.coverOf(list[0], store, filter.groupField === 'singerName' ? 'artist' : 'album');
      document.getElementById('songList').innerHTML =
        '<div class="detail-head"><div class="media-cover">' + coverHtml(cover, gname.slice(0, 1)) + '</div>' +
        '<div class="detail-meta"><h3>' + esc(gname) + '</h3><p>' + list.length + ' 首歌曲</p>' +
        '<button id="btnGroupPlay" class="primary">播放全部</button></div></div>' +
        '<div class="table-head"><span>#</span><span>歌曲</span><span>歌手</span><span>专辑</span><span>时长</span></div>' +
        '<div id="groupRows"></div>';
      renderSongRows(list, 'groupRows');
      document.getElementById('btnGroupPlay').onclick = function () { if (list.length) playSong(list[0]); };
      return;
    }
    if (!list.length) {
      var q = window.YunxHealing ? window.YunxHealing.pick() : '听见色彩，也听见自己';
      document.getElementById('songList').innerHTML = '<div class="empty-healing"><b>' + esc(q) + '</b>' +
        '暂无歌曲，点击右上角「＋ 添加目录」导入本地音乐</div>';
      return;
    }
    renderSongRows(list);
  }

  function syncSpectrumMood() {
    if (!window.YunxSpectrum || !window.YunxSpectrum.setMood) return;
    var m = current ? window.YunxTags.get(current).mood : '';
    window.YunxSpectrum.setMood(m);
  }
  function refreshTags() { renderNav(); renderList(); syncSpectrumMood(); }

  function updateModeBtn() {
    var m = playModes.filter(function (x) { return x.id === playMode; })[0] || playModes[0];
    var b = document.getElementById('btnMode');
    b.textContent = m.icon;
    b.title = '播放模式：' + m.name + '（点击切换）';
    b.classList.toggle('mode-single', playMode === 'single');
    b.classList.toggle('mode-random', playMode === 'random');
    if (audio.el) audio.el.loop = playMode === 'single';
  }
  function toggleMode() {
    var idx = 0;
    playModes.forEach(function (m, i) { if (m.id === playMode) idx = i; });
    playMode = playModes[(idx + 1) % playModes.length].id;
    updateModeBtn();
    saveStore({ playMode: playMode });
    var m = playModes.filter(function (x) { return x.id === playMode; })[0];
    toast('播放模式：' + m.name);
  }

  function togglePlay() {
    if (!current) return;
    if (playing) audio.pause(); else audio.play();
  }
  var playSeq = 0;
  function playSong(song) {
    if (!song) return;
    current = song;
    var seq = ++playSeq;
    recent = [song].concat(recent.filter(function (s) { return s.path !== song.path; })).slice(0, 200);
    saveStore({ recent: recent.map(function (s) { return s.id; }) });
    document.getElementById('pbSong').textContent = song.singerName ? (song.songName + ' - ' + song.singerName) : song.songName;
    document.getElementById('btnPlay').textContent = '⏸';
    window.YunxLyrics.setSong(song);
    syncSpectrumMood();
    if (store.autoLyrics !== false) {
      setTimeout(function () {
        if (current && current.path === song.path) window.YunxLyrics.autoMatch(song, store.ai, true);
      }, 120);
    }
    audio.el.loop = playMode === 'single';
    var orig = 'file:///' + song.path.replace(/\\/g, '/');
    renderList();
    function start(src) {
      if (seq !== playSeq || !current || current.path !== song.path) return;
      audio.load(src);
      audio.play().catch(function () {});
    }
    if (window.yunx.audioPrepare) {
      window.yunx.audioPrepare(song).then(function (r) {
        if (r && r.ok && r.url) {
          if (!r.direct && r.codec) toast('已解码 ' + r.codec.toUpperCase() + ' 音频' + (r.cached ? '（缓存）' : ''));
          start(r.url);
        } else start(orig);
      }).catch(function () { start(orig); });
    } else start(orig);
  }
  function step(delta, isEnded) {
    var list = visibleSongs();
    if (!list.length || !current) return;
    if (isEnded && playMode === 'single') return;
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].path === current.path) { idx = i; break; }
    if (idx < 0) { playSong(list[0]); return; }
    if (playMode === 'random' && list.length > 1) {
      var n = idx;
      while (n === idx) n = Math.floor(Math.random() * list.length);
      playSong(list[n]);
      return;
    }
    if (isEnded && playMode === 'order' && idx === list.length - 1) {
      audio.pause();
      return;
    }
    playSong(list[(idx + delta + list.length) % list.length]);
  }

  function bind() {
    audio.onTime = function (pos, dur) {
      window.YunxLyrics.update(pos);
      document.getElementById('pbTime').textContent = fmtTime(pos) + ' / ' + fmtTime(dur);
      if (dur > 0) document.getElementById('pbSeek').value = Math.round(pos / dur * 1000);
    };
    audio.onEnded = function () { step(1, true); };
    audio.onState = function (p) {
      playing = p;
      document.body.classList.toggle('playing', !!p);
      document.getElementById('btnPlay').textContent = p ? '⏸' : '▶';
    };

    document.getElementById('songList').onclick = function (e) {
      var card = e.target.closest('.media-card');
      if (card) { openGroup(card.getAttribute('data-field'), card.getAttribute('data-name')); return; }
      var row = e.target.closest('.row'); if (!row) return;
      var s = songs.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
      if (s) playSong(s);
    };
    document.getElementById('songList').oncontextmenu = function (e) {
      var row = e.target.closest('.row'); if (!row) return;
      e.preventDefault();
      var s = songs.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
      if (!s) return;
      var menu = document.createElement('div');
      menu.className = 'ctx-menu';
      menu.style.left = e.clientX + 'px'; menu.style.top = e.clientY + 'px';
      menu.innerHTML = '<a data-act="play">播放</a><a data-act="tag">编辑音乐标签</a><a data-act="lrc">搜索歌词</a><a data-act="dir">打开所在目录</a>';
      document.body.appendChild(menu);
      menu.onclick = function (ev) {
        var a = ev.target.closest('[data-act]'); if (!a) return;
        var act = a.getAttribute('data-act');
        if (act === 'play') playSong(s);
        if (act === 'tag') window.YunxTags.openEditor(s);
        if (act === 'lrc') { if (current && current.path !== s.path) playSong(s); window.YunxLyrics.openSearch(); }
        if (act === 'dir') window.yunx.openPath(s.path);
        menu.remove();
      };
      setTimeout(function () { document.addEventListener('click', function h() { menu.remove(); document.removeEventListener('click', h); }); }, 0);
    };

    document.getElementById('topSearch').oninput = function () { filter.keyword = this.value; renderList(); };
    document.querySelectorAll('.side-item').forEach(function (a) {
      a.onclick = function () {
        filter.view = a.getAttribute('data-view');
        filter.mood = ''; filter.genre = ''; filter.folder = ''; filter.group = '';
        document.querySelectorAll('.side-item').forEach(function (x) { x.classList.toggle('active', x === a); });
        renderNav(); renderList();
        if (filter.view === 'quality') openQualityModal();
      };
    });
    document.getElementById('folderNav').onclick = function (e) {
      var x = e.target.closest('.folder-x');
      if (x) {
        e.stopPropagation();
        var idx = Number(x.getAttribute('data-i'));
        var f = (store.folders || [])[idx];
        if (!f) return;
        var nf = (store.folders || []).filter(function (_, i) { return i !== idx; });
        if (filter.view === 'folder' && filter.folder === f) {
          filter.view = 'all'; filter.folder = '';
          document.querySelectorAll('.side-item').forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-view') === 'all'); });
        }
        saveStore({ folders: nf });
        scan().then(function () { toast('已移除目录：' + baseName(f)); });
        return;
      }
      if (e.target.closest('#folderAdd')) { document.getElementById('btnAddFolder').click(); return; }
      var item = e.target.closest('.folder-item');
      if (!item) return;
      filter.view = 'folder';
      filter.folder = item.getAttribute('data-f');
      filter.mood = ''; filter.genre = ''; filter.group = '';
      document.querySelectorAll('.side-item').forEach(function (a) { a.classList.remove('active'); });
      renderNav(); renderList();
    };
    document.getElementById('moodGroup').onclick = function () { foldMood = !foldMood; saveStore({ foldMood: foldMood }); applyFolds(); };
    document.getElementById('genreGroup').onclick = function () { foldGenre = !foldGenre; saveStore({ foldGenre: foldGenre }); applyFolds(); };
    document.getElementById('toolGroup').onclick = function () { foldTool = !foldTool; saveStore({ foldTool: foldTool }); applyFolds(); };
    document.getElementById('moodNav').onclick = function (e) {
      var a = e.target.closest('[data-mood]'); if (!a) return;
      filter.mood = a.getAttribute('data-mood'); filter.genre = '';
      renderNav(); renderList();
    };
    document.getElementById('genreNav').onclick = function (e) {
      var a = e.target.closest('[data-genre]'); if (!a) return;
      filter.genre = a.getAttribute('data-genre'); filter.mood = '';
      renderNav(); renderList();
    };

    document.getElementById('btnAddFolder').onclick = function () {
      window.yunx.dialogFolders().then(function (dirs) {
        if (!dirs.length) return;
        var old = store.folders || [];
        var added = dirs.filter(function (d) { return old.indexOf(d) < 0; });
        store.folders = old.concat(added);
        saveStore({ folders: store.folders });
        scan().then(function () { toast('已添加 ' + added.length + ' 个目录，共 ' + songs.length + ' 首'); });
      });
    };
    document.getElementById('btnImportFiles').onclick = function () {
      window.yunx.dialogFiles().then(function (files) {
        if (!files.length) return;
        window.yunx.scanLibrary(files).then(function (list) {
          songs = songs.concat(list || []);
          renderList();
          toast('已导入 ' + list.length + ' 首');
        });
      });
    };
    document.getElementById('btnSkin').onclick = function () {
      var order = ['starlight', 'jade', 'classic'];
      var names = { starlight: '星虹夜色', jade: '墨玉青玉', classic: '经典深黑' };
      var cur = order[(order.indexOf(store.skin || 'starlight') + 1) % order.length];
      saveStore({ skin: cur });
      order.forEach(function (n) { document.body.classList.toggle('skin-' + n, cur === n); });
      toast('已切换：' + names[cur]);
    };
    document.getElementById('btnLyricSearch').onclick = function () { window.YunxLyrics.openSearch(); };
    document.getElementById('btnEq').onclick = function () { window.YunxEffects.open(); };
    document.getElementById('btnLrcExpand').onclick = function () {
      var panel = document.getElementById('lyricPanel');
      var exp = panel.classList.toggle('expanded');
      this.textContent = exp ? '›' : '‹';
      this.title = exp ? '收起歌词面板' : '展开歌词面板';
      window.YunxLyrics.update(window.YunxLyrics.state.position, true);
      if (window.YunxSpectrum) window.YunxSpectrum.resize();
    };
    document.getElementById('btnSpectrum').onclick = function () {
      var on = window.YunxSpectrum.toggle();
      saveStore({ spectrumOn: on });
      toast(on ? ('频谱光效：' + window.YunxSpectrum.moodName()) : '频谱光效：已关闭');
    };
    document.getElementById('btnAutoLrc').onclick = function () {
      if (!current) { toast('请先选择一首歌曲'); return; }
      toast('正在智能分析歌曲并匹配歌词…');
      window.YunxLyrics.autoMatch(current, store.ai, false);
    };
    document.getElementById('btnCoverMatch').onclick = function () {
      if (window.YunxCovers.isRunning()) { toast('正在智能关联封面，请稍候'); return; }
      window.YunxCovers.autoMatch('album', songs, store, saveStore, renderList)
        .then(function (a) {
          return window.YunxCovers.autoMatch('artist', songs, store, saveStore, renderList)
            .then(function (b) { return a + b; });
        })
        .then(function (total) {
          toast('智能配图完成，新增 ' + total + ' 张封面');
        });
    };
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.getElementById('lyricPanel').classList.contains('expanded')) {
        document.getElementById('btnLrcExpand').click();
      }
    });
    document.getElementById('btnMode').onclick = toggleMode;
    document.getElementById('btnPlayAll').onclick = function () {
      var list = visibleSongs();
      if (!list.length) { toast('当前列表为空'); return; }
      playSong(list[0]);
    };

    document.getElementById('btnPlay').onclick = togglePlay;
    document.getElementById('btnPrev').onclick = function () { step(-1); };
    document.getElementById('btnNext').onclick = function () { step(1); };
    document.getElementById('pbSeek').oninput = function () {
      var d = audio.el.duration || 0;
      if (d > 0) audio.seek(Number(this.value) / 1000 * d * 1000);
    };
    document.getElementById('pbVolume').oninput = function () {
      audio.setVolume(Number(this.value) / 100);
      saveStore({ volume: audio.volume });
    };
    document.getElementById('btnMute').onclick = function () {
      audio.setMuted(!audio.muted);
      this.textContent = audio.muted ? '🔇' : '🔊';
    };
    document.getElementById('btnBatchTag').onclick = function () {
      var list = visibleSongs();
      if (!list.length) { toast('当前列表为空'); return; }
      var root = document.getElementById('modalRoot');
      root.style.display = 'flex';
      root.innerHTML = '<div class="modal-box small"><div class="modal-hd"><b>批量打标</b><button id="btClose" class="modal-x">×</button></div>' +
        '<div class="modal-bd"><p class="lm-tip">为当前列表的 ' + list.length + ' 首歌曲统一设置心情 / 类型（留空则不改动）</p>' +
        '<div class="tg-label">颜色心情</div><select id="btMood"><option value="">不修改</option>' +
        window.YunxTags.MOODS.map(function (m) { return '<option value="' + m.id + '">' + m.name + '</option>'; }).join('') +
        '</select><div class="tg-label">音乐类型</div><input id="btGenre" placeholder="如：流行、民乐（逗号分隔）"></div>' +
        '<div class="modal-ft"><button id="btOk" class="primary">应用</button><button id="btCancel">取消</button></div></div>';
      function close() { root.style.display = 'none'; root.innerHTML = ''; }
      document.getElementById('btClose').onclick = close;
      document.getElementById('btCancel').onclick = close;
      document.getElementById('btOk').onclick = function () {
        var mood = document.getElementById('btMood').value;
        var gs = document.getElementById('btGenre').value.split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean);
        list.forEach(function (s) {
          var cur = window.YunxTags.get(s);
          window.YunxTags.set(s, mood || cur.mood, gs.length ? gs : cur.genres);
        });
        close(); refreshTags(); toast('已为 ' + list.length + ' 首歌曲更新标签');
      };
    };
    document.getElementById('btnMini').onclick = function () { window.yunx.minimize(); };
    document.getElementById('btnClose').onclick = function () { window.yunx.close(); };

    window.YunxTags.setOnChange(refreshTags);
    window.addEventListener('resize', function () { window.YunxLyrics.update(window.YunxLyrics.state.position, true); });
  }

  function init() {
    bind();
    if (window.YunxHealing) window.YunxHealing.init();
    loadStore().then(function () {
      var ids = store.recent || [];
      if (ids.length) recent = ids.map(function (id) { return { id: id }; });
      return scan();
    }).then(function () {
      // 恢复最近播放曲目用于歌词区展示
      if (recent.length && songs.length) {
        var last = songs.filter(function (s) { return s.id === recent[0].id; })[0];
        if (last) { window.YunxLyrics.setSong(last); syncSpectrumMood(); }
      }
    });
  }

  window.YunxApp = { toast: toast, refreshTags: refreshTags, playSong: playSong, songs: function () { return songs; }, openQuality: openQualityModal };
  init();
})();
