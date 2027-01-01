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
  var current = null;
  var playing = false;
  var toastTimer = null;
  var selectedIds = {};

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
      // 皮肤精简为单一星曜黑：忽略旧版皮肤字段，统一使用品牌黑色主题
      document.body.classList.add('skin-starlight');
      window.YunxEffects.init(audio, store.soundStudio);
      audio.setVolume(store.volume == null ? 0.7 : store.volume);
      document.getElementById('pbVolume').value = Math.round(audio.volume * 100);
      playMode = store.playMode || 'loop';
      foldMood = store.foldMood !== false;
      foldGenre = store.foldGenre !== false;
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

  function applySidebarWidth() {
    var w = Math.max(150, Math.min(360, Number(store.sidebarWidth) || 210));
    document.documentElement.style.setProperty('--side-w', w + 'px');
  }
  function applyFolds() {
    applySidebarWidth();
    document.getElementById('moodGroup').classList.toggle('collapsed', foldMood);
    document.getElementById('genreGroup').classList.toggle('collapsed', foldGenre);
    document.getElementById('moodNav').classList.toggle('folded', foldMood);
    document.getElementById('genreNav').classList.toggle('folded', foldGenre);
  }

  function folderKey(p) { return String(p || '').replace(/\\/g, '/').toLowerCase().replace(/\/+$/, ''); }
  function isUnder(child, parent) {
    var c = folderKey(child), p = folderKey(parent);
    return !!p && c.indexOf(p + '/') === 0;
  }
  /** 递归构建目录树（支持任意层级，默认展示时逐级折叠） */
  function buildFolderTree(root) {
    var rk = folderKey(root);
    var rootRaw = String(root).replace(/\\/g, '/').replace(/\/+$/, '');
    var node = { path: root, name: baseName(root), count: 0, children: {}, root: true };
    songs.forEach(function (s) {
      var p = String(s.path || '').replace(/\\/g, '/');
      if (folderKey(p).indexOf(rk + '/') !== 0) return;
      node.count++;
      var rel = p.slice(rootRaw.length + 1);
      var parts = rel.split('/');
      var cur = node, acc = rootRaw;
      for (var i = 0; i < parts.length - 1; i++) {
        var part = parts[i];
        if (!part) continue;
        acc += '/' + part;
        if (!cur.children[acc]) cur.children[acc] = { path: acc, name: part, count: 0, children: {}, root: false };
        cur = cur.children[acc];
        cur.count++;
      }
    });
    function freeze(n) {
      n.children = Object.keys(n.children).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); })
        .map(function (k) { return freeze(n.children[k]); });
      return n;
    }
    return freeze(node);
  }

  var folderShowAll = {};
  var folderNodeMap = {};
  var folderTrees = [];
  function renderFolderNode(node, depth, folds, h) {
    var kids = node.children || [];
    var hasKids = kids.length > 0;
    var folded = folds[node.path] !== false;
    var active = filter.view === 'folder' && filter.folder === node.path;
    folderNodeMap[node.path] = node;
    h.push('<div class="folder-item' + (active ? ' active' : '') + (node.root ? ' root' : ' sub') +
      '" data-f="' + esc(node.path) + '" style="padding-left:' + (10 + Math.min(depth, 7) * 13) + 'px" title="' + esc(node.path) + '">' +
      (hasKids
        ? '<button class="folder-toggle" data-toggle="' + esc(node.path) + '" title="' + (folded ? '展开子文件夹' : '收起子文件夹') + '">' + (folded ? '▸' : '▾') + '</button>'
        : '<span class="folder-toggle blank"></span>') +
      '<span class="folder-ico">' + (node.root ? '📁' : '📂') + '</span>' +
      '<span class="folder-name">' + esc(node.name) + '</span>' +
      '<span class="folder-cnt">' + node.count + '</span>' +
      (node.root ? '<button class="folder-x" data-i="' + (store.folders || []).indexOf(node.path) + '" title="移除目录">×</button>' : '') +
      '</div>');
    if (hasKids && !folded) {
      var shown = folderShowAll[node.path] ? kids : kids.slice(0, 8);
      shown.forEach(function (c) { renderFolderNode(c, depth + 1, folds, h); });
      if (kids.length > shown.length) {
        h.push('<div class="folder-more" style="padding-left:' + (24 + Math.min(depth, 7) * 13) + 'px" data-more="' + esc(node.path) + '">＋ 其余 ' +
          (kids.length - shown.length) + ' 个文件夹</div>');
      }
    }
  }
  function renderNav() {
    var folders = store.folders || [];
    var folds = store.folderFolds || {};
    var fn = document.getElementById('folderNav');
    var h = [];
    folderNodeMap = {};
    folderTrees = folders.map(function (f) { return buildFolderTree(f); });
    folderTrees.forEach(function (node) { renderFolderNode(node, 0, folds, h); });
    h.push('<a class="folder-add" id="folderAdd">＋ 添加目录</a>');
    fn.innerHTML = h.join('');

    var fg = document.getElementById('folderGroup');
    if (fg) fg.classList.toggle('active', filter.view === 'folder');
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
      var isPlaying = current && (current.id === s.id || (!current.id && current.path === s.path));
      h.push('<div class="row' + (isPlaying ? ' active' : '') + (selectedIds[s.id] ? ' selected' : '') + '" data-id="' + esc(s.id) + '">' +
        '<span class="col-check"><input type="checkbox" class="row-check"' + (selectedIds[s.id] ? ' checked' : '') + ' title="单独选中此曲"></span>' +
        '<span class="col-idx">' + (i + 1) + '</span>' +
        '<span class="col-song"><b>' + esc(s.songName) + '</b>' + (chips ? '<span class="row-tags">' + chips + '</span>' : '') + '</span>' +
        '<span class="col-singer">' + esc(s.singerName) + '</span>' +
        '<span class="col-album">' + esc(s.albumName) + '</span>' +
        '<span class="col-dur">' + fmtTime(s.duration) + '</span></div>');
    });
    document.getElementById(targetId || 'songList').innerHTML = h.join('');
    syncCheckAll();
  }

  function syncCheckAll() {
    var box = document.getElementById('checkAll');
    if (!box) return;
    var list = visibleSongs();
    var n = list.filter(function (s) { return selectedIds[s.id]; }).length;
    box.checked = !!list.length && n === list.length;
    box.indeterminate = n > 0 && n < list.length;
    box.title = n ? ('已单独选中 ' + n + ' 首') : '全选 / 取消';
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

  function openAssocModal() {
    var root = document.getElementById('modalRoot');
    root.style.display = 'flex';
    root.innerHTML = '<div class="modal-box small"><div class="modal-hd"><b>文件关联</b><button id="faClose" class="modal-x">×</button></div>' +
      '<div class="modal-bd"><p class="lm-tip">将 MP3 / FLAC / WAV / APE / M4A / AAC / OGG / WMA 共 8 种音频格式的默认打开方式设为听彩，' +
      '并启用专属星虹图标；仅写入当前用户注册表，无需管理员权限。</p>' +
      '<div id="faStatus" class="fa-status">正在检测当前关联状态…</div></div>' +
      '<div class="modal-ft"><button id="faSet" class="primary">关联全部格式</button><button id="faUnset">取消关联</button><button id="faClose2">关闭</button></div></div>';
    function close() { root.style.display = 'none'; root.innerHTML = ''; }
    document.getElementById('faClose').onclick = close;
    document.getElementById('faClose2').onclick = close;
    var status = document.getElementById('faStatus');
    function refresh() {
      window.yunx.fileAssoc('check').then(function (r) {
        status.textContent = r && r.associated ? '当前状态：已关联听彩（MP3 等 8 种格式）' : '当前状态：未关联听彩';
      }).catch(function () { status.textContent = '当前状态：检测失败'; });
    }
    function run(act) {
      status.textContent = act === 'unset' ? '正在取消关联…' : '正在关联音频格式…';
      window.yunx.fileAssoc(act).then(function (r) {
        status.textContent = r && r.ok
          ? (act === 'unset' ? '已取消听彩文件关联' : (r.output || '已关联 8 种音频格式'))
          : ('操作失败：' + ((r && (r.reason || r.output)) || '未知错误'));
        toast(r && r.ok ? (act === 'unset' ? '已取消文件关联' : '已关联 8 种音频格式') : '文件关联操作失败');
      }).catch(function (e) { status.textContent = '操作失败：' + String(e); });
    }
    document.getElementById('faSet').onclick = function () { run('set'); };
    document.getElementById('faUnset').onclick = function () { run('unset'); };
    refresh();
  }

  function openUpdateModal() {
    var root = document.getElementById('modalRoot');
    root.style.display = 'flex';
    root.innerHTML = '<div class="modal-box small"><div class="modal-hd"><b>检查更新</b><button id="upClose" class="modal-x">×</button></div>' +
      '<div class="modal-bd" id="upBody"><p style="color:var(--dim);font-size:12px">正在连接 GitHub 检查最新版本…</p></div>' +
      '<div class="modal-ft"><button id="upSite">GitHub 发布页</button><button id="upClose2">关闭</button></div></div>';
    function close() { root.style.display = 'none'; root.innerHTML = ''; }
    document.getElementById('upClose').onclick = close;
    document.getElementById('upClose2').onclick = close;
    document.getElementById('upSite').onclick = function () {
      window.yunx.openUrl('https://github.com/ccplancc/tingcai-player/releases');
    };
    if (!window.yunx.updateCheck) {
      document.getElementById('upBody').innerHTML = '<p style="color:var(--dim);font-size:12px">当前环境不支持自动更新，请前往 GitHub 发布页手动下载。</p>';
      return;
    }
    window.yunx.updateCheck().then(function (r) {
      var body = document.getElementById('upBody');
      if (!body) return;
      if (!r || !r.ok) {
        body.innerHTML = '<p style="color:var(--dim);font-size:12px">检查失败：' + esc((r && r.reason) || '网络不可用') +
          '<br>可点击「GitHub 发布页」手动下载。</p>';
        return;
      }
      var notes = String(r.notes || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); }).slice(0, 18).join('\n');
      body.innerHTML = '<div style="font-size:13px;color:var(--text);margin-bottom:10px">当前版本：<b>v' + esc(r.current) + '</b>　' +
        (r.hasUpdate ? '最新版本：<b style="color:var(--accent)">v' + esc(r.latest) + '</b>' : '已是最新版本') + '</div>' +
        (r.hasUpdate ? '<div style="font-size:11px;color:var(--dim);margin-bottom:10px">' + esc(r.name) +
          (r.publishedAt ? ' · ' + esc(r.publishedAt.slice(0, 10)) : '') + '</div>' : '') +
        (r.hasUpdate && notes ? '<pre style="white-space:pre-wrap;word-break:break-word;font:11px/1.6 inherit;color:var(--dim);background:rgba(0,0,0,.18);padding:10px;border-radius:5px;max-height:220px;overflow:auto">' + esc(notes) + '</pre>' : '') +
        (r.hasUpdate ? '<div id="upStatus" style="font-size:11px;color:var(--dim);margin-top:10px"></div>' : '');
      if (r.hasUpdate && r.asset) {
        var btn = document.createElement('button');
        btn.className = 'primary';
        btn.textContent = '下载并更新';
        btn.style.marginTop = '12px';
        btn.onclick = function () {
          btn.disabled = true; btn.textContent = '正在下载…';
          var st = document.getElementById('upStatus');
          if (st) st.textContent = '正在从 GitHub 下载 ' + (Math.round(r.asset.size / 1048576)) + ' MB 更新包…';
          window.yunx.updateInstall(r).then(function (res) {
            if (res && res.ok) {
              if (st) st.textContent = '下载完成，正在替换文件并自动重启…';
              setTimeout(function () { window.yunx.close(); }, 600);
            } else {
              btn.disabled = false; btn.textContent = '下载并更新';
              if (st) st.textContent = '更新失败：' + ((res && res.reason) || '未知错误');
            }
          }).catch(function (err) {
            btn.disabled = false; btn.textContent = '下载并更新';
            if (st) st.textContent = '更新失败：' + String(err);
          });
        };
        body.appendChild(btn);
      }
    }).catch(function (err) {
      var body = document.getElementById('upBody');
      if (body) body.innerHTML = '<p style="color:var(--dim);font-size:12px">检查失败：' + esc(String(err)) + '</p>';
    });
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
      document.getElementById('songList').innerHTML = '<div class="placeholder">音乐标签支持「颜色心情」单选与「音乐类型」多选/自定义<br>' +
        '在歌曲行右键即可编辑属性与标签，也可按左上角标签分类筛选。<br>' +
        '勾选歌曲后可点「批量打标」统一设置颜色心情与音乐类型。</div>';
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
        return '<div class="media-card" data-groupfield="' + (filter.view === 'artists' ? 'singerName' : 'albumName') + '" data-name="' + esc(g.name) + '">' +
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
    recent = [song].concat(recent.filter(function (s) { return s.id !== song.id; })).slice(0, 200);
    saveStore({ recent: recent.map(function (s) { return s.id; }) });
    document.getElementById('pbSong').textContent = song.singerName ? (song.songName + ' - ' + song.singerName) : song.songName;
    window.YunxLyrics.setSong(song);
    syncSpectrumMood();
    if (store.autoLyrics !== false) {
      setTimeout(function () {
        if (current && current.id === song.id) window.YunxLyrics.autoMatch(song, true);
      }, 120);
    }
    audio.el.loop = playMode === 'single';
    var orig = 'file:///' + song.path.replace(/\\/g, '/');
    renderList();
    function start(src) {
      if (seq !== playSeq || !current || current.id !== song.id) return;
      audio.load(src, song.cue ? song.cue.startMs : 0);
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
    for (var i = 0; i < list.length; i++) if (list[i].id === current.id) { idx = i; break; }
    if (idx < 0) for (var i = 0; i < list.length; i++) if (list[i].path === current.path) { idx = i; break; }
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
    var cueAdvancing = false;
    audio.onTime = function (pos, dur) {
      var s = current && current.cue;
      if (s) {
        var startMs = s.startMs || 0, endMs = s.endMs || dur;
        var rpos = Math.max(0, pos - startMs), rdur = Math.max(1, endMs - startMs);
        if (pos >= endMs - 120 && playing && !cueAdvancing) {
          cueAdvancing = true;
          if (playMode === 'single') audio.seek(startMs);
          else step(1, true);
          setTimeout(function () { cueAdvancing = false; }, 600);
        }
        window.YunxLyrics.update(rpos);
        document.getElementById('pbTime').textContent = fmtTime(rpos) + ' / ' + fmtTime(rdur);
        document.getElementById('pbSeek').value = Math.round(Math.min(1, rpos / rdur) * 1000);
        return;
      }
      cueAdvancing = false;
      window.YunxLyrics.update(pos);
      document.getElementById('pbTime').textContent = fmtTime(pos) + ' / ' + fmtTime(dur);
      if (dur > 0) document.getElementById('pbSeek').value = Math.round(pos / dur * 1000);
    };
    audio.onEnded = function () { step(1, true); };
    audio.onState = function (p) {
      playing = p;
      document.body.classList.toggle('playing', !!p);
    };

    document.getElementById('songList').onclick = function (e) {
      var card = e.target.closest('.media-card');
      if (card) { openGroup(card.getAttribute('data-groupfield'), card.getAttribute('data-name')); return; }
      var row = e.target.closest('.row'); if (!row) return;
      var s = songs.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
      if (!s) return;
      if (e.target.closest('.row-check')) {
        if (selectedIds[s.id]) delete selectedIds[s.id]; else selectedIds[s.id] = true;
        row.classList.toggle('selected', !!selectedIds[s.id]);
        syncCheckAll();
        return;
      }
      playSong(s);
    };
    document.getElementById('checkAll').onchange = function () {
      var on = this.checked;
      visibleSongs().forEach(function (s) {
        if (on) selectedIds[s.id] = true; else delete selectedIds[s.id];
      });
      renderList();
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
      if (a.getAttribute('data-action')) return;
      a.onclick = function () {
        filter.view = a.getAttribute('data-view');
        filter.mood = ''; filter.genre = ''; filter.folder = ''; filter.group = '';
        document.querySelectorAll('.side-item').forEach(function (x) { x.classList.toggle('active', x === a); });
        renderNav(); renderList();
        if (filter.view === 'quality') openQualityModal();
      };
    });
    function toggleFolderFold(path) {
      var folds = Object.assign({}, store.folderFolds || {});
      folds[path] = folds[path] === false; // 默认折叠，点击展开；再次点击收起
      if (folds[path]) delete folderShowAll[path];
      saveStore({ folderFolds: folds });
    }
    document.getElementById('btnRefreshFolders').onclick = function (e) {
      e.stopPropagation();
      if (this.dataset.busy === '1') return;
      var btn = this, before = songs.length;
      btn.dataset.busy = '1';
      btn.textContent = '扫描中';
      scan().then(function () {
        btn.dataset.busy = '0';
        btn.textContent = '刷新';
        toast('文件夹已刷新：' + songs.length + ' 首（新增 ' + Math.max(0, songs.length - before) + ' 首）');
      }).catch(function () {
        btn.dataset.busy = '0';
        btn.textContent = '刷新';
        toast('刷新失败，请重试');
      });
    };
    document.getElementById('btnFoldAllFolders').onclick = function (e) {
      e.stopPropagation();
      var folds = Object.assign({}, store.folderFolds || {});
      Object.keys(folderNodeMap).forEach(function (p) { folds[p] = true; });
      (store.folders || []).forEach(function (p) { folds[p] = true; });
      folderShowAll = {};
      saveStore({ folderFolds: folds });
      renderNav();
    };
    document.getElementById('folderNav').onclick = function (e) {
      var tg = e.target.closest('.folder-toggle');
      if (tg && !tg.classList.contains('blank')) {
        e.stopPropagation();
        toggleFolderFold(tg.getAttribute('data-toggle'));
        renderNav();
        return;
      }
      var more = e.target.closest('.folder-more');
      if (more) {
        e.stopPropagation();
        folderShowAll[more.getAttribute('data-more')] = true;
        renderNav();
        return;
      }
      var x = e.target.closest('.folder-x');
      if (x) {
        e.stopPropagation();
        var idx = Number(x.getAttribute('data-i'));
        var f = (store.folders || [])[idx];
        if (!f) return;
        var nf = (store.folders || []).filter(function (_, i) { return i !== idx; });
        if (filter.view === 'folder' && isUnder(filter.folder, f)) {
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
      var fp = item.getAttribute('data-f');
      var node = folderNodeMap[fp];
      if (node && node.children && node.children.length) toggleFolderFold(fp);
      filter.view = 'folder';
      filter.folder = fp;
      filter.mood = ''; filter.genre = ''; filter.group = '';
      document.querySelectorAll('.side-item').forEach(function (a) { a.classList.remove('active'); });
      renderNav(); renderList();
    };
    document.getElementById('moodGroup').onclick = function () { foldMood = !foldMood; saveStore({ foldMood: foldMood }); applyFolds(); };
    document.getElementById('genreGroup').onclick = function () { foldGenre = !foldGenre; saveStore({ foldGenre: foldGenre }); applyFolds(); };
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
        var normalized = dirs.map(function (d) { return String(d).replace(/\\/g, '/'); });
        // 新根目录覆盖旧根目录时移除旧根，避免重叠目录重复扫描
        var keep = (store.folders || []).map(function (d) { return String(d).replace(/\\/g, '/'); })
          .filter(function (o) {
            return !normalized.some(function (n) { return folderKey(o) === folderKey(n) || isUnder(o, n); });
          });
        var added = [];
        normalized.forEach(function (n) {
          if (keep.some(function (o) { return folderKey(n) === folderKey(o); })) return;
          if (keep.some(function (o) { return isUnder(n, o); })) return;
          keep.push(n);
          added.push(n);
        });
        store.folders = keep;
        saveStore({ folders: keep });
        scan().then(function () {
          if (!added.length && normalized.length === 1) {
            filter.view = 'folder'; filter.folder = normalized[0];
            filter.mood = ''; filter.genre = ''; filter.group = '';
            document.querySelectorAll('.side-item').forEach(function (a) { a.classList.remove('active'); });
            renderNav(); renderList();
          }
          toast(added.length ? ('已添加 ' + added.length + ' 个目录，自动分配 ' + songs.length + ' 首') : ('目录已存在，共 ' + songs.length + ' 首'));
        });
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
    var moreBtn = document.getElementById('btnMore');
    var moreMenu = document.getElementById('moreMenu');
    function closeMoreMenu() { moreMenu.style.display = 'none'; }
    moreBtn.onclick = function (e) {
      e.stopPropagation();
      moreMenu.style.display = moreMenu.style.display === 'block' ? 'none' : 'block';
    };
    moreMenu.onclick = function (e) {
      var a = e.target.closest('[data-mm]');
      if (!a) return;
      e.stopPropagation();
      closeMoreMenu();
      var act = a.getAttribute('data-mm');
      if (act === 'effects' || act === 'tagEdit') {
        filter.view = act;
        filter.mood = ''; filter.genre = ''; filter.folder = ''; filter.group = '';
        document.querySelectorAll('.side-item').forEach(function (x) { x.classList.remove('active'); });
        renderNav(); renderList();
      } else if (act === 'assoc') {
        openAssocModal();
      } else if (act === 'update') {
        openUpdateModal();
      }
    };
    var cpuBox = document.getElementById('mmCpuExclusive');
    cpuBox.checked = !!store.cpuExclusive;
    cpuBox.onchange = function () {
      var on = cpuBox.checked;
      window.yunx.cpuExclusive(on).then(function (r) {
        if (r && r.ok) {
          saveStore({ cpuExclusive: on });
          toast(on ? ('CPU 独占已开启：高优先级 · 亲和 ' + (r.cores - 1) + ' 核') : 'CPU 独占已关闭，恢复默认');
        } else {
          cpuBox.checked = !on;
          toast('CPU 独占设置失败：' + ((r && r.reason) || '未知错误'));
        }
      }).catch(function () { cpuBox.checked = !on; toast('CPU 独占设置失败'); });
    };
    document.addEventListener('click', function (e) {
      if (moreMenu.style.display === 'block' && !e.target.closest('#moreMenu') && !e.target.closest('#btnMore')) closeMoreMenu();
    });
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
      toast('正在重新检索歌词…');
      window.YunxLyrics.autoMatch(current, false, true);
    };
    document.getElementById('btnCoverMatch').onclick = function () {
      if (window.YunxCovers.isRunning()) { toast('正在智能关联封面，请稍候'); return; }
      var names = null, kinds = ['album', 'artist'];
      if (filter.view === 'artists') { kinds = ['artist']; names = groupedCards('singerName').map(function (g) { return g.name; }); }
      else if (filter.view === 'albums') { kinds = ['album']; names = groupedCards('albumName').map(function (g) { return g.name; }); }
      var st = store;
      toast('正在重新检索封面…');
      var chain = Promise.resolve({ added: 0, updated: 0, failed: 0 });
      kinds.forEach(function (kind) {
        chain = chain.then(function (total) {
          return window.YunxCovers.autoMatch(kind, songs, st, saveStore, renderList,
            { force: true, names: names, max: 12 })
            .then(function (r) {
              return { added: total.added + r.added, updated: total.updated + r.updated,
                failed: total.failed + r.failed };
            });
        });
      });
      chain.then(function (total) {
        toast('封面匹配完成：新增 ' + total.added + ' 张、更新 ' + total.updated + ' 张' +
          (total.failed ? '、未匹配 ' + total.failed + ' 项' : ''));
      });
    };
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (moreMenu.style.display === 'block') closeMoreMenu();
        else if (document.getElementById('lyricPanel').classList.contains('expanded')) document.getElementById('btnLrcExpand').click();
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
      var ratio = Number(this.value) / 1000;
      if (current && current.cue) {
        var s = current.cue.startMs || 0, e = current.cue.endMs || 0;
        audio.seek(s + ratio * (e - s));
        return;
      }
      var d = audio.el.duration || 0;
      if (d > 0) audio.seek(ratio * d * 1000);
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
      var all = visibleSongs();
      var list = all.filter(function (s) { return selectedIds[s.id]; });
      var picked = list.length > 0;
      if (!picked) list = all;
      if (!list.length) { toast('当前列表为空'); return; }
      var root = document.getElementById('modalRoot');
      root.style.display = 'flex';
      root.innerHTML = '<div class="modal-box small"><div class="modal-hd"><b>批量打标</b><button id="btClose" class="modal-x">×</button></div>' +
        '<div class="modal-bd"><p class="lm-tip">为' + (picked ? '已单独选中的 ' : '当前列表的 ') + list.length + ' 首歌曲统一设置心情 / 类型（留空则不改动）</p>' +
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
        close();
        if (picked) { list.forEach(function (s) { delete selectedIds[s.id]; }); renderList(); }
        refreshTags(); toast('已为 ' + list.length + ' 首歌曲更新标签');
      };
    };
    var splitter = document.getElementById('sideSplitter');
    splitter.onmousedown = function (e) {
      e.preventDefault();
      var startX = e.clientX, startW = Math.max(150, Math.min(360, Number(store.sidebarWidth) || 210));
      document.body.classList.add('resizing-side');
      function mv(ev) {
        var w = Math.max(150, Math.min(360, startW + ev.clientX - startX));
        document.documentElement.style.setProperty('--side-w', w + 'px');
      }
      function up(ev) {
        document.body.classList.remove('resizing-side');
        document.removeEventListener('mousemove', mv);
        document.removeEventListener('mouseup', up);
        var w = Math.max(150, Math.min(360, startW + ev.clientX - startX));
        store.sidebarWidth = w;
        saveStore({ sidebarWidth: w });
        if (window.YunxSpectrum) window.YunxSpectrum.resize();
      }
      document.addEventListener('mousemove', mv);
      document.addEventListener('mouseup', up);
    };
    splitter.ondblclick = function () { store.sidebarWidth = 210; saveStore({ sidebarWidth: 210 }); applySidebarWidth(); };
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
