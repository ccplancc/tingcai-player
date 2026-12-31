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
  /** 自动为缺失封面补全：并发 2，单次最多 14 个，结果写入 store 缓存 */
  async function autoMatch(kind, songs, store, saveStore, onUpdate) {
    if (running || !songs || !songs.length) return 0;
    var mapName = kind === 'artist' ? 'artistCovers' : 'albumCovers';
    var map = Object.assign({}, store[mapName] || {});
    var groups = {};
    songs.forEach(function (s) {
      var key = kind === 'artist' ? artistKey(s) : albumKey(s);
      if (!key || key === '未知歌手' || key === '未知专辑') return;
      // 歌手卡片优先使用歌手肖像，因此即使曲目有内嵌封面也继续关联肖像；
      // 专辑卡片则优先内嵌/同目录封面，缺失才联网关联。
      var priority = kind === 'artist' ? toUrl((store.artistCovers || {})[key]) : coverOf(s, store, kind);
      if (priority || map[key]) return;
      if (!groups[key]) groups[key] = { name: key, artist: artistsOf(s)[0] || '', sample: s };
    });
    var keys = Object.keys(groups).slice(0, 14);
    if (!keys.length) return 0;
    running = true;
    var done = 0;
    var queue = keys.slice();
    async function worker() {
      while (queue.length) {
        var k = queue.shift();
        var g = groups[k];
        try {
          var r = await window.yunx.coversSmart(kind, g.name, kind === 'artist' ? '' : g.artist);
          if (r && r.ok && r.path) {
            map[k] = r.path;
            done++;
            saveStore((function () { var p = {}; p[mapName] = map; return p; })());
            if (onUpdate) onUpdate();
          }
        } catch (e) {}
      }
    }
    await Promise.all([worker(), worker()]);
    running = false;
    return done;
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
