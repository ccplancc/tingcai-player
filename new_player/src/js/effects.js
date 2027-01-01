/* 听彩 · 音效中心（31 段 EQ + 预设 + 方形按钮平铺音效） */
(function (global) {
  'use strict';

  var EFFECTS = [
    { id: 'off', name: '原声关闭', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5M8.5 8.5a5 5 0 1 0 7 0"/>' },
    { id: '3d', name: '三维丽音', icon: '<path d="M12 2l8 4.5v11L12 22l-8-4.5v-11z"/><path d="M12 2v9M4 6.5l8 4.5 8-4.5M12 11v11"/>' },
    { id: 'super_bass', name: '超重低音', icon: '<path d="M4 9v6h4l6 4V5L8 9H4z"/><path d="M17 8a5 5 0 0 1 0 8M19.5 5a9 9 0 0 1 0 14"/>' },
    { id: 'vocal', name: '纯净人声', icon: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>' },
    { id: 'live', name: '现场临境', icon: '<path d="M4 20h16"/><path d="M6 20V9l6-4 6 4v11"/><path d="M9 20v-6h6v6"/><path d="M10 5L8 2M14 5l2-3"/>' },
    { id: 'surround', name: '环绕', icon: '<circle cx="12" cy="12" r="2"/><path d="M6.5 6.5a8 8 0 0 0 0 11M17.5 6.5a8 8 0 0 1 0 11M3.5 3.5a12 12 0 0 0 0 17M20.5 3.5a12 12 0 0 1 0 17"/>' },
    { id: 'hall', name: '大厅', icon: '<path d="M3 20h18M5 20V9l7-5 7 5v11"/><path d="M9 20v-6h6v6M9 10h6"/>' },
    { id: 'freq', name: '频扩', icon: '<path d="M2 18h4V12h4V7h4v5h4v6h2"/><path d="M14 3l4 4-4 4"/>' },
    { id: 'mellow', name: '醇音', icon: '<path d="M6 3h12l-1 7a5 5 0 0 1-10 0z"/><path d="M12 15v6M8 21h8"/>' },
    { id: 'mb', name: '低频增强', icon: '<path d="M2 13h3l2-6 3 12 3-15 2 9h7"/>' },
    { id: 'heavy', name: '沉重', icon: '<path d="M12 3v10M8 9l4 4 4-4"/><path d="M4 19h16M6 19v2M18 19v2"/>' },
    { id: 'outdoor', name: '露天', icon: '<circle cx="12" cy="9" r="4"/><path d="M12 2v2M4 9H2M22 9h-2M5 2l1.5 1.5M19 2l-1.5 1.5M3 20h18"/>' },
    { id: 'living', name: '客厅', icon: '<path d="M4 12V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M2 12h20v6H2z"/><path d="M4 18v2M20 18v2"/>' },
    { id: 'nature', name: '自然', icon: '<path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16z"/><path d="M4 20c3-5 7-9 13-12"/>' },
    { id: 'amp', name: '耳放', icon: '<path d="M4 13v-2a8 8 0 0 1 16 0v2"/><rect x="2" y="12" width="4" height="6" rx="2"/><rect x="18" y="12" width="4" height="6" rx="2"/><path d="M12 18v2M10 21h4"/>' },
    { id: 'room', name: '房间', icon: '<path d="M4 21V5l8-3 8 3v16H4z"/><path d="M9 21v-6h6v6"/>' },
    { id: 'bw', name: '黑白音场', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 3a9 9 0 0 1 0 18"/>' },
    { id: 'headphone', name: '耳机', icon: '<path d="M4 13v-2a8 8 0 0 1 16 0v2"/><rect x="2" y="12" width="4" height="7" rx="2"/><rect x="18" y="12" width="4" height="7" rx="2"/>' },
    { id: 'sub', name: '重低', icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2"/>' },
    { id: '3dpro', name: '立体声场', icon: '<path d="M2 12h20M6 8l-4 4 4 4M18 8l4 4-4 4"/><path d="M9 7v10M15 7v10"/>' },
    { id: 'nokia', name: '复古音染', icon: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M7 9h10M7 13h10M7 16h6"/>' },
    { id: 'diff', name: '差分环绕', icon: '<path d="M2 12c3-5 5 5 8 0s5-5 8 0 3 0 4 0"/><path d="M2 17c3-4 5 4 8 0s5-4 8 0"/>' },
    { id: 'large', name: '宏大声场', icon: '<rect x="3" y="6" width="4" height="12" rx="1"/><rect x="10" y="3" width="4" height="18" rx="1"/><rect x="17" y="8" width="4" height="10" rx="1"/>' }
  ];

  var PRESETS = [
    { id: 'flat', name: '原声平直', anchors: [] },
    { id: 'pop', name: '流行', anchors: [[60, -2], [200, 0], [1000, 2], [4000, 3], [12000, 2]] },
    { id: 'folk', name: '民乐', anchors: [[80, -1], [500, 2], [2000, 3], [8000, 2]] },
    { id: 'classical', name: '古典', anchors: [[60, 1], [400, 0], [2500, 1], [10000, 3]] },
    { id: 'pure', name: '纯音乐', anchors: [[60, 1], [250, 0], [3000, 1], [12000, 3]] },
    { id: 'rock', name: '摇滚', anchors: [[80, 5], [300, -1], [2500, 2], [8000, 4]] },
    { id: 'bass', name: '重低音', anchors: [[40, 7], [100, 5], [400, -1], [4000, 1]] },
    { id: 'vocal', name: '人声', anchors: [[100, -3], [800, 2], [2500, 4], [8000, 0]] }
  ];

  var state = { effect: 'off', eq: new Array(31).fill(0), preset: 'flat', preamp: 0 };
  var engine = null;

  function interpolate(anchors, freqs) {
    if (!anchors.length) return new Array(freqs.length).fill(0);
    return freqs.map(function (f) {
      var lo = anchors[0], hi = anchors[anchors.length - 1];
      for (var i = 0; i < anchors.length - 1; i++) {
        if (f >= anchors[i][0] && f <= anchors[i + 1][0]) { lo = anchors[i]; hi = anchors[i + 1]; break; }
      }
      if (f <= anchors[0][0]) return anchors[0][1];
      if (f >= anchors[anchors.length - 1][0]) return anchors[anchors.length - 1][1];
      var t = (Math.log(f) - Math.log(lo[0])) / (Math.log(hi[0]) - Math.log(lo[0]));
      return Math.round(lo[1] + (hi[1] - lo[1]) * t);
    });
  }

  var KEY_FREQ_LABEL = { 0: '20', 4: '50', 7: '100', 10: '200', 14: '500', 17: '1k', 20: '2k', 24: '5k', 27: '10k', 30: '20k' };
  function freqLabel(i) {
    return KEY_FREQ_LABEL[i] || '';
  }
  function gainLabel(v) {
    var n = Math.round(Number(v) || 0);
    return n > 0 ? ('+' + n) : String(n);
  }

  function apply() {
    if (!engine) return;
    engine.setEq(state.eq);
    engine.setPreamp(state.preamp);
    engine.setEffect(state.effect);
    window.yunx.storeSet({ soundStudio: state });
  }

  function open() {
    var root = document.getElementById('modalRoot');
    root.style.display = 'flex';
    root.innerHTML = [
      '<div class="modal-box wide">',
      '<div class="modal-hd"><b>音效中心</b><button id="ssClose" class="modal-x">×</button></div>',
      '<div class="modal-bd ss-bd">',
      '<div class="ss-label">音效平铺</div><div id="ssEffects" class="ss-effects"></div>',
      '<div class="ss-label">均衡预设</div><div id="ssPresets" class="ss-presets"></div>',
      '<div class="ss-eq-head"><span>31 段均衡器 <em>拖动推子调节各频段，0 dB 为平直</em></span>' +
      '<label class="ss-preamp">前置增益 <input id="ssPreamp" type="range" min="-12" max="12" step="1" value="' + state.preamp + '"> <b id="ssPreampVal">' + state.preamp + ' dB</b></label></div>',
      '<div class="ss-eq-wrap"><div class="ss-db-scale"><span>+12</span><span>0</span><span>-12</span></div><div id="ssEq" class="ss-eq"></div></div>',
      '<div id="ssEqReadout" class="ss-eq-readout">悬停或拖动推子查看频段与增益</div>',
      '</div>',
      '<div class="modal-ft"><button id="ssReset" class="">恢复默认</button><button id="ssDone" class="primary">完成</button></div>',
      '</div>'
    ].join('');

    function drawEffects() {
      document.getElementById('ssEffects').innerHTML = EFFECTS.map(function (e) {
        return '<button class="ss-effect' + (state.effect === e.id ? ' active' : '') + '" data-effect="' + e.id + '" title="' + e.name + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + e.icon + '</svg>' +
          '<span>' + e.name + '</span></button>';
      }).join('');
    }
    function drawPresets() {
      document.getElementById('ssPresets').innerHTML = PRESETS.map(function (p) {
        return '<button class="ss-preset' + (state.preset === p.id ? ' active' : '') + '" data-preset="' + p.id + '">' + p.name + '</button>';
      }).join('');
    }
    function setReadout(i, v) {
      var box = document.getElementById('ssEqReadout');
      if (!box) return;
      if (i == null) { box.textContent = '悬停或拖动推子查看频段与增益'; return; }
      var f = window.YunxAudio.EQ_FREQS[i];
      box.textContent = '频段 ' + f + ' Hz　增益 ' + gainLabel(v) + ' dB';
    }
    function faderPos(v) { return (Math.max(-12, Math.min(12, v)) + 12) / 24 * 100; }
    function setBandVisual(band, i, v) {
      var pos = faderPos(v);
      band.classList.toggle('zero', v === 0);
      band.title = window.YunxAudio.EQ_FREQS[i] + ' Hz · ' + gainLabel(v) + ' dB';
      band.querySelector('.ss-val').textContent = gainLabel(v);
      band.querySelector('.ss-knob').style.bottom = pos + '%';
      var fill = band.querySelector('.ss-fill');
      fill.style.bottom = Math.min(50, pos) + '%';
      fill.style.height = Math.abs(pos - 50) + '%';
    }
    function drawEq() {
      var freqs = window.YunxAudio.EQ_FREQS;
      document.getElementById('ssEq').innerHTML = freqs.map(function (f, i) {
        var v = Math.round(Number(state.eq[i]) || 0);
        return '<div class="ss-band' + (v === 0 ? ' zero' : '') + '" data-i="' + i + '" title="' + f + ' Hz · ' + gainLabel(v) + ' dB">' +
          '<b class="ss-val">' + gainLabel(v) + '</b>' +
          '<div class="ss-fader" data-i="' + i + '"><div class="ss-track">' +
          '<div class="ss-fill" style="bottom:' + Math.min(50, faderPos(v)) + '%;height:' + Math.abs(faderPos(v) - 50) + '%"></div>' +
          '<div class="ss-knob" style="bottom:' + faderPos(v) + '%"></div></div></div>' +
          '<span class="ss-freq' + (KEY_FREQ_LABEL[i] ? '' : ' hide') + '">' + freqLabel(i) + '</span></div>';
      }).join('');
      setReadout(null);
    }
    drawEffects(); drawPresets(); drawEq();

    function close() { root.style.display = 'none'; root.innerHTML = ''; }
    document.getElementById('ssClose').onclick = close;
    document.getElementById('ssDone').onclick = close;
    document.getElementById('ssEffects').onclick = function (e) {
      var b = e.target.closest('[data-effect]'); if (!b) return;
      state.effect = b.getAttribute('data-effect');
      drawEffects(); apply();
    };
    document.getElementById('ssPresets').onclick = function (e) {
      var b = e.target.closest('[data-preset]'); if (!b) return;
      var p = PRESETS.filter(function (x) { return x.id === b.getAttribute('data-preset'); })[0];
      if (!p) return;
      state.preset = p.id;
      state.eq = interpolate(p.anchors, window.YunxAudio.EQ_FREQS);
      drawPresets(); drawEq(); apply();
    };
    var eqBox = document.getElementById('ssEq');
    var dragging = null;
    function valueFromPointer(fader, clientY) {
      var r = fader.getBoundingClientRect();
      var ratio = 1 - (clientY - r.top) / Math.max(1, r.height);
      return Math.max(-12, Math.min(12, Math.round(ratio * 24 - 12)));
    }
    function updateBand(i, v) {
      state.eq[i] = v;
      state.preset = 'custom';
      setBandVisual(eqBox.querySelector('.ss-band[data-i="' + i + '"]'), i, v);
      setReadout(i, v);
      drawPresets(); apply();
    }
    eqBox.onpointerdown = function (e) {
      var fader = e.target.closest('.ss-fader'); if (!fader) return;
      var i = Number(fader.getAttribute('data-i'));
      dragging = i;
      eqBox.querySelector('.ss-band[data-i="' + i + '"]').classList.add('active');
      updateBand(i, valueFromPointer(fader, e.clientY));
      e.preventDefault();
    };
    eqBox.onpointerover = function (e) {
      var fader = e.target.closest('.ss-fader'); if (!fader) return;
      var i = Number(fader.getAttribute('data-i'));
      if (dragging === null) setReadout(i, state.eq[i]);
    };
    eqBox.onpointerleave = function () { if (dragging === null) setReadout(null); };
    document.addEventListener('pointermove', function (e) {
      if (dragging === null) return;
      var fader = eqBox.querySelector('.ss-fader[data-i="' + dragging + '"]');
      if (fader) updateBand(dragging, valueFromPointer(fader, e.clientY));
    });
    document.addEventListener('pointerup', function () {
      if (dragging === null) return;
      var band = eqBox.querySelector('.ss-band[data-i="' + dragging + '"]');
      if (band) band.classList.remove('active');
      dragging = null;
    });
    eqBox.onwheel = function (e) {
      var fader = e.target.closest('.ss-fader'); if (!fader) return;
      var i = Number(fader.getAttribute('data-i'));
      updateBand(i, Math.max(-12, Math.min(12, state.eq[i] + (e.deltaY < 0 ? 1 : -1))));
      e.preventDefault();
    };
    document.getElementById('ssPreamp').oninput = function () {
      state.preamp = Number(this.value);
      document.getElementById('ssPreampVal').textContent = state.preamp + ' dB';
      apply();
    };
    document.getElementById('ssReset').onclick = function () {
      state.effect = 'off'; state.eq = new Array(31).fill(0); state.preset = 'flat'; state.preamp = 0;
      document.getElementById('ssPreamp').value = 0;
      document.getElementById('ssPreampVal').textContent = '0 dB';
      drawEffects(); drawPresets(); drawEq(); apply();
    };
  }

  function init(eng, saved) {
    engine = eng;
    if (saved) {
      state.effect = saved.effect || 'off';
      state.eq = (saved.eq && saved.eq.length === 31) ? saved.eq.map(function (v) { return Math.round(Number(v) || 0); }) : new Array(31).fill(0);
      state.preset = saved.preset || 'flat';
      state.preamp = Number(saved.preamp) || 0;
    }
    apply();
  }

  global.YunxEffects = { init: init, open: open, state: state, apply: apply };
})(window);
