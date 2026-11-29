/*
 * Reproductor.
 * - En el televisor Samsung usa AVPlay (reproductor nativo de Tizen): soporta
 *   HLS (.m3u8), MPEG-TS (.ts), DASH, RTSP, etc.
 * - En un navegador de PC usa <video> (solo para probar la interfaz).
 */
var Player = (function () {
  'use strict';

  var av = (window.webapis && window.webapis.avplay) ? window.webapis.avplay : null;
  var video = null;
  var hls = null;
  var HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js';
  var cb = {};
  var token = 0;
  var current = null;
  var rect = { x: 0, y: 0, w: 0, h: 0 };
  var DISPLAY_MODES = [
    { av: 'PLAYER_DISPLAY_MODE_LETTER_BOX', css: 'contain', label: 'Original' },
    { av: 'PLAYER_DISPLAY_MODE_FULL_SCREEN', css: 'fill', label: 'Estirar' },
    { av: 'PLAYER_DISPLAY_MODE_CROPPED_FULL', css: 'cover', label: 'Zoom' }
  ];
  var displayMode = 0;

  function emit(name, arg) {
    if (cb[name]) {
      try { cb[name](arg); } catch (e) { if (window.console) console.error(e); }
    }
  }

  function init(callbacks) {
    cb = callbacks || {};
    video = document.getElementById('html5-video');
    if (av) {
      if (video) video.style.display = 'none';
      return;
    }
    var obj = document.getElementById('av-player');
    if (obj) obj.style.display = 'none';
    // En el PC, Chrome/Edge no siempre reproducen HLS (.m3u8): se carga hls.js solo aquí
    var sc = document.createElement('script');
    sc.src = HLS_JS;
    document.head.appendChild(sc);
    video.addEventListener('waiting', function () { emit('buffering', -1); });
    video.addEventListener('playing', function () { emit('playing'); });
    video.addEventListener('ended', function () { emit('ended'); });
    video.addEventListener('error', function () {
      var err = video.error;
      emit('error', err ? 'Código ' + err.code : 'desconocido');
    });
  }

  function isNative() { return !!av; }

  function applyRect() {
    if (av) {
      // AVPlay usa siempre coordenadas sobre una pantalla de 1920x1080
      var f = 1920 / (window.innerWidth || 1920);
      try {
        av.setDisplayRect(Math.round(rect.x * f), Math.round(rect.y * f),
          Math.max(1, Math.round(rect.w * f)), Math.max(1, Math.round(rect.h * f)));
      } catch (e) { /* el estado del reproductor no lo permite todavía */ }
    } else if (video) {
      video.style.left = rect.x + 'px';
      video.style.top = rect.y + 'px';
      video.style.width = rect.w + 'px';
      video.style.height = rect.h + 'px';
    }
  }

  function setRect(x, y, w, h) {
    rect = { x: x, y: y, w: w, h: h };
    applyRect();
  }

  function setFullscreen() {
    setRect(0, 0, window.innerWidth, window.innerHeight);
  }

  function stopNative() {
    try {
      var s = av.getState();
      if (s === 'PLAYING' || s === 'PAUSED' || s === 'READY') av.stop();
    } catch (e) { /* nada */ }
    try { av.close(); } catch (e2) { /* nada */ }
  }

  function stop() {
    token++;
    current = null;
    if (av) {
      stopNative();
    } else if (video) {
      if (hls) { try { hls.destroy(); } catch (e0) { /* nada */ } hls = null; }
      try { video.pause(); } catch (e) { /* nada */ }
      video.removeAttribute('src');
      try { video.load(); } catch (e2) { /* nada */ }
    }
  }

  function play(channel) {
    stop();
    var my = ++token;
    current = channel;
    emit('buffering', 0);

    if (!av) {
      video.style.objectFit = DISPLAY_MODES[displayMode].css;
      applyRect();
      var startVideo = function () {
        var p = video.play();
        if (p && p.catch) p.catch(function (e) { if (my === token) emit('error', e.message); });
      };
      var isHls = /m3u8/i.test(channel.url);
      if (isHls && window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls();
        hls.on(window.Hls.Events.ERROR, function (ev, data) {
          if (data && data.fatal && my === token) emit('error', data.details || 'error HLS');
        });
        hls.on(window.Hls.Events.MANIFEST_PARSED, startVideo);
        hls.loadSource(channel.url);
        hls.attachMedia(video);
      } else {
        video.src = channel.url;
        startVideo();
      }
      return;
    }

    try {
      av.open(channel.url);
      av.setListener({
        onbufferingstart: function () { if (my === token) emit('buffering', 0); },
        onbufferingprogress: function (pct) { if (my === token) emit('buffering', pct); },
        onbufferingcomplete: function () { if (my === token) emit('playing'); },
        onstreamcompleted: function () { if (my === token) emit('ended'); },
        onerror: function (err) { if (my === token) emit('error', String(err)); },
        onevent: function () { /* sin uso */ }
      });
      if (channel.userAgent) {
        try { av.setStreamingProperty('USER_AGENT', channel.userAgent); } catch (e1) { /* no soportado */ }
      }
      try { av.setDisplayMethod(DISPLAY_MODES[displayMode].av); } catch (e2) { /* no soportado */ }
      applyRect();
      av.prepareAsync(function () {
        if (my !== token) return;
        try {
          applyRect();
          av.play();
          emit('playing');
        } catch (e3) { emit('error', e3.message || String(e3)); }
      }, function (err) {
        if (my === token) emit('error', (err && (err.name || err.message)) || String(err));
      });
    } catch (e) {
      emit('error', e.message || String(e));
    }
  }

  function cycleDisplayMode() {
    displayMode = (displayMode + 1) % DISPLAY_MODES.length;
    var m = DISPLAY_MODES[displayMode];
    if (av) {
      try { av.setDisplayMethod(m.av); applyRect(); } catch (e) { /* nada */ }
    } else if (video) {
      video.style.objectFit = m.css;
    }
    return m.label;
  }

  // Cambia a la siguiente pista de audio (canales con doble idioma)
  function cycleAudioTrack() {
    if (!av) return null;
    try {
      var tracks = av.getTotalTrackInfo();
      var audio = [];
      for (var i = 0; i < tracks.length; i++) {
        if (tracks[i].type === 'AUDIO') audio.push(tracks[i]);
      }
      if (audio.length < 2) return audio.length ? 'Solo hay una pista de audio' : null;
      var curIdx = -1;
      var info = av.getCurrentStreamInfo();
      for (var j = 0; j < info.length; j++) {
        if (info[j].type === 'AUDIO') curIdx = info[j].index;
      }
      var pos = 0;
      for (var k = 0; k < audio.length; k++) {
        if (audio[k].index === curIdx) pos = k;
      }
      var next = audio[(pos + 1) % audio.length];
      av.setSelectTrack('AUDIO', next.index);
      var lang = '';
      try { lang = JSON.parse(next.extra_info).language || ''; } catch (e) { /* nada */ }
      return 'Audio ' + ((pos + 1) % audio.length + 1) + '/' + audio.length + (lang ? ' (' + lang + ')' : '');
    } catch (e2) {
      return null;
    }
  }

  function getCurrent() { return current; }

  return {
    init: init,
    play: play,
    stop: stop,
    setRect: setRect,
    setFullscreen: setFullscreen,
    cycleDisplayMode: cycleDisplayMode,
    cycleAudioTrack: cycleAudioTrack,
    getCurrent: getCurrent,
    isNative: isNative
  };
})();
