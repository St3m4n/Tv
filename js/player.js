/*
 * Reproductor.
 * - En el televisor Samsung usa AVPlay (reproductor nativo de Tizen): soporta
 *   HLS (.m3u8), MPEG-TS (.ts), DASH, RTSP, etc.
 * - En un navegador de PC usa <video> + hls.js. Si la app se abre con
 *   `node server.js`, los canales que el navegador bloquea (CORS) o que piden
 *   User-Agent/Referer pasan por el proxy local.
 */
var Player = (function () {
  'use strict';

  var av = (window.webapis && window.webapis.avplay) ? window.webapis.avplay : null;
  var video = null;
  var hls = null;
  var HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js';
  var hlsWaiting = [];
  var proxyOk = false;
  var volume = 1;
  var muted = false;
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
    sc.onload = sc.onerror = function () {
      var q = hlsWaiting;
      hlsWaiting = [];
      for (var i = 0; i < q.length; i++) q[i]();
    };
    document.head.appendChild(sc);
    try {
      var v = parseFloat(window.localStorage.getItem('iptv_volume'));
      if (v >= 0 && v <= 1) volume = v;
    } catch (e) { /* nada */ }
    video.volume = volume;
    video.addEventListener('waiting', function () { emit('buffering', -1); });
    video.addEventListener('playing', function () { emit('playing'); });
    video.addEventListener('ended', function () { emit('ended'); });
  }

  function isNative() { return !!av; }

  // ¿Está corriendo `node server.js`? (si se abrió index.html con doble clic, no)
  function detectProxy(done) {
    if (!/^https?:$/.test(location.protocol)) { if (done) done(false); return; }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'proxy/ping', true);
      xhr.timeout = 3000;
      xhr.onloadend = function () {
        proxyOk = xhr.status === 200 && xhr.responseText === 'ok';
        if (done) done(proxyOk);
      };
      xhr.send();
    } catch (e) { if (done) done(false); }
  }

  function hasProxy() { return proxyOk; }

  function proxyUrl(url, ua, ref) {
    var q = 'proxy?url=' + encodeURIComponent(url);
    if (ua) q += '&ua=' + encodeURIComponent(ua);
    if (ref) q += '&ref=' + encodeURIComponent(ref);
    return q;
  }

  function whenHlsReady(fn) {
    if (window.Hls) fn(); else hlsWaiting.push(fn);
  }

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

  // Traduce los errores de hls.js a algo entendible
  function friendlyError(data) {
    var code = data.response && data.response.code;
    if (code === 403 || code === 401) return 'el servidor del canal no permite verlo desde tu conexión: suele ser bloqueo por país';
    if (code === 404 || code === 410) return 'el canal ya no existe en esa dirección (caído)';
    if (code >= 500) return 'el servidor del canal no responde (error ' + code + ')';
    if (/timeout/i.test(data.details || '')) return 'el servidor del canal tardó demasiado en responder';
    return data.details || 'error HLS';
  }

  function resetBrowser() {
    if (hls) { try { hls.destroy(); } catch (e0) { /* nada */ } hls = null; }
    video.onerror = null;
    try { video.pause(); } catch (e) { /* nada */ }
    video.removeAttribute('src');
    try { video.load(); } catch (e2) { /* nada */ }
  }

  function stop() {
    token++;
    current = null;
    if (av) stopNative();
    else if (video) resetBrowser();
  }

  function play(channel) {
    stop();
    var my = ++token;
    current = channel;
    emit('buffering', 0);

    if (!av) {
      video.style.objectFit = DISPLAY_MODES[displayMode].css;
      applyRect();
      // Con proxy, los canales que piden User-Agent/Referer van directo por él
      playBrowser(channel, my, proxyOk && !!(channel.userAgent || channel.referrer));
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

  function playBrowser(channel, my, viaProxy) {
    var url = viaProxy ? proxyUrl(channel.url, channel.userAgent, channel.referrer) : channel.url;
    var failed = false;

    function fail(msg) {
      if (failed || my !== token) return;
      failed = true;
      // Sin proxy el navegador bloquea muchos canales (CORS): reintentar por el proxy
      if (!viaProxy && proxyOk) {
        resetBrowser();
        emit('buffering', 0);
        playBrowser(channel, my, true);
        return;
      }
      emit('error', msg);
    }

    function startVideo() {
      var p = video.play();
      if (!p || !p.catch) return;
      p.catch(function (e) {
        if (my !== token) return;
        // Chrome no deja reproducir con sonido antes del primer clic: probar en silencio
        if (e && e.name === 'NotAllowedError' && !video.muted) {
          video.muted = true;
          emit('autoplayMuted');
          video.play().catch(function (e2) { fail(e2.message); });
        } else if (e && e.name !== 'AbortError') {
          fail(e.message);
        }
      });
    }

    video.onerror = function () {
      if (my !== token || hls) return;
      var err = video.error;
      fail(err ? 'código ' + err.code : 'desconocido');
    };

    whenHlsReady(function () {
      if (my !== token) return;
      var isHls = /m3u8/i.test(channel.url);
      if (isHls && window.Hls && window.Hls.isSupported()) {
        var mediaRecoveries = 0;
        hls = new window.Hls({ manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2 });
        hls.on(window.Hls.Events.ERROR, function (ev, data) {
          if (my !== token || !data || !data.fatal) return;
          if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
            mediaRecoveries++;
            hls.recoverMediaError();
            return;
          }
          fail(friendlyError(data));
        });
        hls.on(window.Hls.Events.MANIFEST_PARSED, startVideo);
        hls.loadSource(url);
        hls.attachMedia(video);
      } else {
        video.src = url;
        startVideo();
      }
    });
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
    if (!av) {
      var tracks = hls && hls.audioTracks;
      if (!tracks || tracks.length < 2) return tracks && tracks.length === 1 ? 'Solo hay una pista de audio' : null;
      var n = (hls.audioTrack + 1) % tracks.length;
      hls.audioTrack = n;
      var name = tracks[n].name || tracks[n].lang || '';
      return 'Audio ' + (n + 1) + '/' + tracks.length + (name ? ' (' + name + ')' : '');
    }
    try {
      var all = av.getTotalTrackInfo();
      var audio = [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].type === 'AUDIO') audio.push(all[i]);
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

  // Volumen (solo en el PC; en el TV se usa el volumen del televisor)
  function changeVolume(delta) {
    if (av || !video) return null;
    volume = Math.max(0, Math.min(1, Math.round((volume + delta) * 20) / 20));
    muted = false;
    video.muted = false;
    video.volume = volume;
    try { window.localStorage.setItem('iptv_volume', String(volume)); } catch (e) { /* nada */ }
    return Math.round(volume * 100);
  }

  function toggleMute() {
    if (av || !video) return null;
    muted = !video.muted;
    video.muted = muted;
    return muted;
  }

  // Tras el primer clic/tecla se puede activar el sonido que Chrome bloqueó al inicio
  function unmuteIfAuto() {
    if (av || !video || muted) return false;
    if (video.muted) { video.muted = false; return true; }
    return false;
  }

  return {
    init: init,
    play: play,
    stop: stop,
    setRect: setRect,
    setFullscreen: setFullscreen,
    cycleDisplayMode: cycleDisplayMode,
    cycleAudioTrack: cycleAudioTrack,
    getCurrent: getCurrent,
    isNative: isNative,
    hasProxy: hasProxy,
    detectProxy: detectProxy,
    proxyUrl: proxyUrl,
    changeVolume: changeVolume,
    toggleMute: toggleMute,
    unmuteIfAuto: unmuteIfAuto
  };
})();
