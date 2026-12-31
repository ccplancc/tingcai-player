/* 听彩 · 空白区域随机浮动治愈系短文案 */
(function (global) {
  'use strict';

  var QUOTES = [
    '听见色彩，也听见自己',
    '音乐会把今天轻轻放平',
    '慢一点，世界会更温柔',
    '把心事交给旋律就好',
    '此刻的风刚好，歌也刚好',
    '你不必立刻变好，先听一首歌',
    '所有情绪，都值得被温柔安放',
    '让耳朵先去旅行吧',
    '一天里总有一段属于自己的旋律',
    '别着急，光会慢慢落下来',
    '听彩，把平凡染成温柔的颜色',
    '疲惫的时候，把音量调成拥抱',
    '有些答案，藏在副歌里',
    '愿你听见自己心里的那束光',
    '一杯热茶，一首老歌，刚好',
    '把今天的褶皱交给晚风',
    '不用赶路，听完整首再走',
    '温柔不是慢，是刚好合拍',
    '每个音符都在替你说：辛苦了',
    '心事有回声，旋律会接住',
    '给心情一点留白，给音乐一点空间',
    '这一刻，只属于你和耳机',
    '世界嘈杂，你自有频率',
    '让旋律替你把日子擦亮',
    '轻轻听，慢慢就好',
    '色彩会记得你此刻的心情',
    '把遗憾调到最低，把喜欢调高一点',
    '再忙，也留三分钟给自己',
    '好音乐从来不催人长大',
    '今天也辛苦了，听首歌吧'
  ];

  var lastIdx = -1, topTimer = null, floatTimer = null, lyricEmpty = true;

  function pick() {
    var i = Math.floor(Math.random() * QUOTES.length);
    if (i === lastIdx) i = (i + 1) % QUOTES.length;
    lastIdx = i;
    return QUOTES[i];
  }

  function topTick() {
    var box = document.getElementById('topQuote');
    var txt = document.getElementById('topQuoteText');
    if (!box || !txt) return;
    box.classList.add('fade');
    setTimeout(function () {
      txt.textContent = pick();
      box.classList.remove('fade');
    }, 420);
  }

  function spawnFloat() {
    var layer = document.getElementById('healingLayer');
    if (!layer || !lyricEmpty) return;
    if (layer.children.length >= 3) return;
    var el = document.createElement('div');
    el.className = 'healing-float' + (Math.random() < 0.35 ? ' rainbow' : '');
    el.textContent = pick();
    el.style.left = (8 + Math.random() * 44) + '%';
    el.style.top = (26 + Math.random() * 58) + '%';
    el.style.fontSize = (11 + Math.floor(Math.random() * 3)) + 'px';
    el.style.animationDuration = (12 + Math.floor(Math.random() * 6)) + 's';
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 19000);
  }

  function setLyricEmpty(empty) {
    lyricEmpty = !!empty;
    var layer = document.getElementById('healingLayer');
    if (!layer) return;
    if (!lyricEmpty) {
      layer.innerHTML = '';
    } else if (!layer.children.length) {
      spawnFloat();
      setTimeout(spawnFloat, 2400);
    }
  }

  function init() {
    var txt = document.getElementById('topQuoteText');
    if (txt) txt.textContent = pick();
    spawnFloat();
    setTimeout(spawnFloat, 2600);
    topTimer = setInterval(topTick, 9500);
    floatTimer = setInterval(spawnFloat, 6200);
  }

  global.YunxHealing = {
    init: init,
    pick: pick,
    setLyricEmpty: setLyricEmpty,
    quotes: QUOTES
  };
})(window);
