/* 听彩 · Web Audio 播放与音效引擎 */
(function (global) {
  'use strict';

  var EQ_FREQS = [];
  (function () {
    var n = 31, f0 = 20, f1 = 20000;
    for (var i = 0; i < n; i++) EQ_FREQS.push(Math.round(f0 * Math.pow(f1 / f0, i / (n - 1))));
  })();

  function AudioEngine() {
    this.el = new Audio();
    this.el.preload = 'metadata';
    this.ctx = null;
    this.source = null;
    this.filters = [];
    this.preamp = null;
    this.effectNodes = {};
    this.eqGains = new Array(EQ_FREQS.length).fill(0);
    this.effect = '';
    this.volume = 0.7;
    this.muted = false;
    this.onTime = null;
    this.onEnded = null;
    this.onState = null;
    var self = this;
    this.el.addEventListener('timeupdate', function () {
      if (self.onTime) self.onTime(self.el.currentTime * 1000, (self.el.duration || 0) * 1000);
    });
    this.el.addEventListener('ended', function () { if (self.onEnded) self.onEnded(); });
    this.el.addEventListener('play', function () { if (self.onState) self.onState(true); });
    this.el.addEventListener('pause', function () { if (self.onState) self.onState(false); });
    global.YunxAudio.engine = this;
  }

  AudioEngine.prototype.initGraph = function () {
    if (this.ctx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.source = this.ctx.createMediaElementSource(this.el);
    this.preamp = this.ctx.createGain();
    this.preamp.gain.value = 1;
    var node = this.source;

    // 音效节点（按开关旁通）
    var bass = this.ctx.createBiquadFilter();
    bass.type = 'lowshelf'; bass.frequency.value = 110; bass.gain.value = 0;
    var vocal = this.ctx.createBiquadFilter();
    vocal.type = 'peaking'; vocal.frequency.value = 2400; vocal.Q.value = 0.9; vocal.gain.value = 0;
    var brilliance = this.ctx.createBiquadFilter();
    brilliance.type = 'highshelf'; brilliance.frequency.value = 8000; brilliance.gain.value = 0;
    this.effectNodes = { bass: bass, vocal: vocal, brilliance: brilliance };

    node.connect(bass); node = bass;
    node.connect(vocal); node = vocal;
    node.connect(brilliance); node = brilliance;

    // 31 段 EQ
    this.filters = [];
    for (var i = 0; i < EQ_FREQS.length; i++) {
      var f = this.ctx.createBiquadFilter();
      f.type = i === 0 ? 'lowshelf' : (i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking');
      f.frequency.value = EQ_FREQS[i];
      f.Q.value = 1.4;
      f.gain.value = this.eqGains[i];
      node.connect(f); node = f;
      this.filters.push(f);
    }
    node.connect(this.preamp);
    this.preamp.connect(this.ctx.destination);
  };

  AudioEngine.prototype.load = function (src, startMs) {
    this.initGraph();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    var self = this;
    this.el.onloadedmetadata = function () {
      if (startMs > 0) {
        try { self.el.currentTime = Math.min(startMs / 1000, Math.max(0, (self.el.duration || 0) - 0.05)); } catch (e) {}
      }
    };
    this.el.src = src;
    this.el.load();
  };
  AudioEngine.prototype.play = function () {
    this.initGraph();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.el.play();
  };
  AudioEngine.prototype.pause = function () { this.el.pause(); };
  AudioEngine.prototype.seek = function (ms) {
    var d = this.el.duration || 0;
    if (d > 0) this.el.currentTime = Math.max(0, Math.min(d, ms / 1000));
  };
  AudioEngine.prototype.setVolume = function (v) {
    this.volume = Math.max(0, Math.min(1, v));
    this.el.volume = this.muted ? 0 : this.volume;
  };
  AudioEngine.prototype.setMuted = function (m) {
    this.muted = !!m;
    this.el.volume = this.muted ? 0 : this.volume;
  };
  AudioEngine.prototype.setEq = function (gains) {
    for (var i = 0; i < this.filters.length; i++) {
      var g = Number(gains[i] || 0);
      this.eqGains[i] = g;
      this.filters[i].gain.value = g;
    }
  };
  AudioEngine.prototype.setPreamp = function (db) {
    if (this.preamp) this.preamp.gain.value = Math.pow(10, (Number(db) || 0) / 20);
  };
  AudioEngine.prototype.setEffect = function (id) {
    this.effect = id || '';
    if (!this.ctx) return;
    var b = this.effectNodes.bass.gain, v = this.effectNodes.vocal.gain, h = this.effectNodes.brilliance.gain;
    b.value = 0; v.value = 0; h.value = 0;
    var map = {
      bass_boost: [7, 0, 0], super_bass: [10, 0, 0], vocal: [-1, 5, 1],
      crystal: [0, 1, 5], surround: [2, 1, 3], live: [2, 2, 3],
      soft: [-2, 1, -3], concert: [3, 1, 4], headphone: [1, 2, 2]
    };
    var p = map[this.effect] || [0, 0, 0];
    b.value = p[0]; v.value = p[1]; h.value = p[2];
  };

  global.YunxAudio = { Engine: AudioEngine, EQ_FREQS: EQ_FREQS };
})(window);
