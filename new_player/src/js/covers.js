/* 听彩 · 封面抓取与智能关联（内嵌 → 本地文件 → 联网智能匹配并缓存） */
(function (global) {
  'use strict';

  function norm(s) { return String(s == null ? '' : s).trim(); }
  function artistsOf(s) {
    return String((s && s.singerName) || '').split(/[、,，&/]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function albumKey(s) {
    return norm(s && s.albumName) || '未知专辑';
  }
  function artistKey(s) {
    return artistsOf(s)[0] || '未知歌手';
  }
  function toUrl(p) {
    return p ? 'file:///' + String(p).replace(/\\/g, '/') : '';
  }
  /** 按优先级取封面：内嵌封面 → 同目录封面文件 → 已缓存智能关联 */
  function coverOf(song, store, kind) {
    if (song && song.cover) return toUrl(song.cover);
    if (song && song.localCover) return toUrl(song.localCover);
    var map = (store && (kind === 'artist' ? store.artistCovers : store.albumCovers)) || {};
    var key = kind === 'artist' ? artistKey(song) : albumKey(song);
    return toUrl(map[key]);
  }
  function groupCover(group, store, kind) {
    var first = group.items && group.items[0];
    return coverOf(first, store, kind);
  }

  var running = false;
  /** 自动为缺失封面补全；opts.force=true 时手动重新匹配已有缓存，opts.names 限定当前视图 */
  async function autoMatch(kind, songs, store, saveStore, onUpdate, opts) {
    opts = opts || {};
    if (running || !songs || !songs.length) return { added: 0, updated: 0, failed: 0 };
    var mapName = kind === 'artist' ? 'artistCovers' : 'albumCovers';
    var map = Object.assign({}, store[mapName] || {});
    var names = opts.names ? new Set(opts.names) : null;
    var groups = {};
    songs.forEach(function (s) {
      var key = kind === 'artist' ? artistKey(s) : albumKey(s);
      if (!key || key === '未知歌手' || key === '未知专辑') return;
      if (names && !names.has(key)) return;
      var priority = kind === 'artist' ? toUrl(map[key]) : coverOf(s, store, kind);
      if (!opts.force && (priority || map[key])) return;
      if (!groups[key]) groups[key] = { name: key, artist: artistsOf(s)[0] || '', sample: s };
    });
    var keys = Object.keys(groups).slice(0, opts.max || 14);
    if (!keys.length) return { added: 0, updated: 0, failed: 0 };
    running = true;
    var res = { added: 0, updated: 0, failed: 0 };
    var queue = keys.slice();
    async function worker() {
      while (queue.length) {
        var k = queue.shift();
        var g = groups[k];
        try {
          var r = await window.yunx.coversSmart(kind, g.name, kind === 'artist' ? '' : g.artist, !!opts.force);
          if (r && r.ok && r.path) {
            if (map[k]) res.updated++; else res.added++;
            map[k] = r.path;
            saveStore((function () { var p = {}; p[mapName] = map; return p; })());
            if (onUpdate) onUpdate();
          } else res.failed++;
        } catch (e) { res.failed++; }
      }
    }
    await Promise.all([worker(), worker()]);
    running = false;
    return res;
  }

  global.YunxCovers = {
    albumKey: albumKey,
    artistKey: artistKey,
    artistsOf: artistsOf,
    coverOf: coverOf,
    groupCover: groupCover,
    autoMatch: autoMatch,
    isRunning: function () { return running; }
  };
})(window);
