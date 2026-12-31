/* 听彩 · 播放频谱光效（Web Audio 分析 + Canvas 绘制 + 颜色标签联动） */
(function (global) {
  'use strict';

  var canvas = null, ctx2d = null, analyser = null, silent = null, data = null;
  var levels = new Float32Array(72);
  var enabled = true;
  var frame = 0, w = 0, h = 0;
  var bassSmooth = 0;
  var mood = '';

  // 颜色心情 → 频谱光效方案（配色、律动、光晕与形态各不相同）
  var MOOD_SCHEMES = {
    joy:        { name: '明快跃动', rgb: '245, 185, 66',  rgb2: '255, 231, 152', gain: 1.22, decay: 0.62, glow: 0.22, height: 0.20, sparkle: 0 },
    calm:       { name: '静谧柔波', rgb: '90, 200, 200',  rgb2: '176, 238, 234', gain: 0.78, decay: 0.90, glow: 0.13, height: 0.12, sparkle: 0 },
    warm:       { name: '暖阳余晖', rgb: '230, 138, 106', rgb2: '250, 203, 156', gain: 1.00, decay: 0.78, glow: 0.18, height: 0.16, sparkle: 0 },
    melancholy: { name: '深蓝雨幕', rgb: '108, 138, 229', rgb2: '168, 194, 250', gain: 0.86, decay: 0.86, glow: 0.16, height: 0.14, sparkle: 0 },
    passion:    { name: '炽烈节拍', rgb: '226, 91, 107',  rgb2: '255, 166, 140', gain: 1.45, decay: 0.52, glow: 0.30, height: 0.25, sparkle: 0 },
    mystic:     { name: '紫雾星尘', rgb: '169, 139, 224', rgb2: '222, 192, 255', gain: 0.95, decay: 0.82, glow: 0.24, height: 0.17, sparkle: 1 }
  };

  function resize() {
    if (!canvas) return;
    var r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    w = Math.round(r.width * dpr);
    h = Math.round(r.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
    }
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    w = r.width; h = r.height;
  }

  function ensureAnalyser() {
    if (analyser) return true;
    var eng = global.YunxAudio && global.YunxAudio.engine;
    if (!eng || !eng.ctx || !eng.preamp) return false;
    try {
      analyser = eng.ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;
      silent = eng.ctx.createGain();
      silent.gain.value = 0;
      eng.preamp.connect(analyser);
      analyser.connect(silent);
      silent.connect(eng.ctx.destination);
      data = new Uint8Array(analyser.frequencyBinCount);
      return true;
    } catch (e) { return false; }
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    if (!enabled || !canvas || !ctx2d) return;
    if (!w || !h) resize();
    if (!w || !h) return;
    var expanded = document.getElementById('lyricPanel').classList.contains('expanded');
    var jade = document.body.classList.contains('skin-jade');
    var sch = MOOD_SCHEMES[mood] || null;
    var rainbow = !sch && document.body.classList.contains('skin-starlight');
    var accent = sch ? sch.rgb : (rainbow ? '180, 151, 255' : (jade ? '111, 211, 194' : '79, 195, 247'));
    var accent2 = sch ? sch.rgb2 : (rainbow ? '255, 160, 200' : (jade ? '164, 232, 220' : '146, 220, 255'));
    var gain = sch ? sch.gain : 1;
    var decay = sch ? sch.decay : 0.88;
    var glowK = sch ? sch.glow : 0.16;
    var heightK = sch ? sch.height : (expanded ? 0.26 : 0.16);
    ctx2d.clearRect(0, 0, w, h);

    var playing = false, bass = 0;
    if (ensureAnalyser() && analyser) {
      analyser.getByteFrequencyData(data);
      playing = true;
    }
    var count = expanded ? 72 : 40;
    var maxBin = data ? Math.min(data.length - 1, expanded ? 180 : 130) : 0;
    for (var i = 0; i < count; i++) {
      var v = 0;
      if (playing && data) {
        var t = i / (count - 1);
        var bin = Math.floor(2 + Math.pow(t, 1.45) * (maxBin - 2));
        bin = Math.max(2, Math.min(maxBin, bin));
        v = data[bin] / 255;
        if (i < 8) bass += v;
      }
      levels[i] = Math.max(v * gain, levels[i] * decay);
    }
    bassSmooth = bassSmooth * 0.8 + (bass / 8) * 0.2;

    // 黑胶背后柔和光晕随低频呼吸
    if (bassSmooth > 0.02) {
      var cx = w / 2, cy = expanded ? h * 0.28 : 110;
      var rad = expanded ? 220 : 120;
      var grad = ctx2d.createRadialGradient(cx, cy, 10, cx, cy, rad);
      grad.addColorStop(0, 'rgba(' + accent + ',' + (glowK * bassSmooth).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(' + accent + ',0)');
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, w, h);
    }

    // 底部频谱柱
    var baseY = h - 4;
    var barGap = expanded ? 3 : 2;
    var barW = Math.max(2, (w - 24 - barGap * (count - 1)) / count);
    var maxH = h * heightK;
    ctx2d.save();
    ctx2d.shadowBlur = sch && mood === 'passion' ? 16 : 10;
    ctx2d.shadowColor = 'rgba(' + accent + ',0.55)';
    for (var k = 0; k < count; k++) {
      var bh = Math.max(2, levels[k] * maxH);
      var x = 12 + k * (barW + barGap);
      var a = (0.12 + Math.min(0.72, levels[k] * 0.9)) * (expanded ? 0.68 : 1);
      if (rainbow) {
        var hue = 345 + (k / Math.max(1, count - 1)) * 265; // 红→橙→黄→绿→青→蓝→紫
        hue = hue % 360;
        var bg2 = ctx2d.createLinearGradient(0, baseY, 0, baseY - bh);
        bg2.addColorStop(0, 'hsla(' + hue + ',92%,60%,' + (a * 0.25).toFixed(3) + ')');
        bg2.addColorStop(1, 'hsla(' + hue + ',98%,68%,' + a.toFixed(3) + ')');
        ctx2d.fillStyle = bg2;
      } else {
        var bg = ctx2d.createLinearGradient(0, baseY, 0, baseY - bh);
        bg.addColorStop(0, 'rgba(' + accent + ',' + (a * 0.25).toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(' + accent2 + ',' + a.toFixed(3) + ')');
        ctx2d.fillStyle = bg;
      }
      ctx2d.fillRect(x, baseY - bh, barW, bh);
    }
    // 空灵方案：星尘微光
    if (sch && sch.sparkle && playing) {
      var now = Date.now() / 1000;
      for (var s = 0; s < 18; s++) {
        var px = 20 + ((s * 73.7) % Math.max(1, w - 40));
        var py = h * 0.42 + ((s * 37.3) % Math.max(1, h * 0.42)) - Math.sin(now * 1.4 + s) * 12;
        var al = 0.10 + 0.18 * (0.5 + 0.5 * Math.sin(now * 2.2 + s * 1.7));
        ctx2d.fillStyle = 'rgba(' + accent2 + ',' + al.toFixed(3) + ')';
        ctx2d.beginPath();
        ctx2d.arc(px, py, 1.2 + (s % 3) * 0.4, 0, 6.283);
        ctx2d.fill();
      }
    }
    ctx2d.restore();
  }

  function init(audioEl, on) {
    canvas = document.getElementById('spectrumCanvas');
    ctx2d = canvas && canvas.getContext('2d');
    enabled = on !== false;
    resize();
    global.addEventListener('resize', resize);
    if (!frame) draw();
  }
  function toggle() {
    enabled = !enabled;
    if (!enabled && ctx2d && w && h) ctx2d.clearRect(0, 0, w, h);
    return enabled;
  }
  function setMood(moodId) {
    mood = MOOD_SCHEMES[moodId] ? moodId : '';
    return mood ? MOOD_SCHEMES[mood].name : '默认光效';
  }
  global.YunxSpectrum = {
    init: init, toggle: toggle, resize: resize, setMood: setMood,
    isOn: function () { return enabled; },
    moodName: function () { return mood ? MOOD_SCHEMES[mood].name : '默认光效'; },
    schemes: MOOD_SCHEMES
  };
})(window);
