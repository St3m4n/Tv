/* IPTV Libre - lógica principal y navegación con el control remoto */
(function () {
  'use strict';

  var IS_TIZEN = typeof window.tizen !== 'undefined';

  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
    CH_UP: 427, CH_DOWN: 428, PAGE_UP: 33, PAGE_DOWN: 34,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413,
    INFO: 457, PRECH: 10190, IME_DONE: 65376, IME_CANCEL: 65385,
    ESC: 27, BACKSPACE: 8,
    // solo PC (códigos propios, no existen en el control del TV)
    VOL_UP: 900001, VOL_DOWN: 900002, MUTE: 900003, FULLSCREEN: 900004
  };

  // Teclado del PC -> botones del control
  var PC_KEYS = {
    27: 'BACK', 8: 'BACK', 82: 'RED', 71: 'GREEN', 89: 'YELLOW', 66: 'BLUE',
    32: 'PLAYPAUSE', 73: 'INFO', 80: 'PRECH', 83: 'STOP',
    187: 'VOL_UP', 107: 'VOL_UP', 61: 'VOL_UP', 171: 'VOL_UP',
    189: 'VOL_DOWN', 109: 'VOL_DOWN', 173: 'VOL_DOWN',
    77: 'MUTE', 70: 'FULLSCREEN'
  };

  var TV_KEYS = ['ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow',
    'ColorF3Blue', 'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'Info',
    'PreviousChannel', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

  var MAX_RETRIES = 3;
  var MAX_RECENT = 20;
  var ALL_IDX = 3; // posición de "Todos los canales" en la lista de categorías

  var state = {
    screen: 'main',          // main | player | settings
    focus: 'groups',         // groups | channels | search
    playlists: [],
    activeId: null,
    settings: { autoplay: true },
    favs: {},
    recent: [],
    channels: [],
    groups: [],
    searchQuery: '',
    searchResults: [],
    playing: null,
    playList: [],
    playIndex: -1,
    prevChannel: null,
    retries: 0,
    stopped: false,
    numBuf: '',
    exitArmed: false,
    loadedId: null
  };

  var groupList, channelList;
  var timers = {};

  /* ---------- utilidades ---------- */

  function $(id) { return document.getElementById(id); }
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function timeStr() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function norm(s) {
    s = (s || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return s;
  }
  function later(name, ms, fn) {
    clearTimeout(timers[name]);
    timers[name] = setTimeout(fn, ms);
  }

  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    show(t);
    later('toast', ms || 3000, function () { hide(t); });
  }

  function spinner(text) {
    if (text) { $('spinner-text').textContent = text; show($('spinner')); } else hide($('spinner'));
  }

  function scaleUI() {
    document.documentElement.style.fontSize = (window.innerWidth / 1920 * 10) + 'px';
  }

  function httpGet(url, cb) {
    var xhr = new XMLHttpRequest();
    var done = false;
    function finish(err, text) { if (!done) { done = true; cb(err, text); } }
    try {
      xhr.open('GET', url, true);
      xhr.timeout = 45000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText)) {
          finish(null, xhr.responseText);
        } else {
          finish(xhr.status ? 'HTTP ' + xhr.status : 'sin conexión');
        }
      };
      xhr.ontimeout = function () { finish('tiempo de espera agotado'); };
      xhr.onerror = function () { finish('sin conexión'); };
      xhr.send();
    } catch (e) {
      finish(e.message);
    }
  }

  /* ---------- lista virtual (solo dibuja las filas visibles) ---------- */

  function VList(ul, opts) {
    this.ul = ul;
    this.items = [];
    this.index = 0;
    this.top = 0;
    this.rowH = 0;
    this.renderItem = opts.render;
    this.counter = opts.counter;
    this.emptyText = opts.empty || '';
    this.onClick = opts.onClick;
  }
  VList.prototype.measure = function () {
    var probe = el('li', null, 'X');
    this.ul.appendChild(probe);
    this.rowH = probe.offsetHeight || 70;
    this.ul.removeChild(probe);
  };
  VList.prototype.rows = function () {
    if (!this.rowH) this.measure();
    return Math.max(1, Math.floor(this.ul.clientHeight / this.rowH));
  };
  VList.prototype.setItems = function (items, index, emptyText) {
    this.items = items || [];
    this.index = clamp(index || 0, 0, Math.max(0, this.items.length - 1));
    this.top = 0;
    if (emptyText !== undefined) this.emptyText = emptyText;
    this.draw();
  };
  VList.prototype.current = function () { return this.items[this.index]; };
  VList.prototype.move = function (delta) {
    if (!this.items.length) return false;
    var n = clamp(this.index + delta, 0, this.items.length - 1);
    if (n === this.index) return false;
    this.index = n;
    this.draw();
    return true;
  };
  VList.prototype.select = function (i) {
    this.index = clamp(i, 0, Math.max(0, this.items.length - 1));
    this.draw();
  };
  VList.prototype.draw = function () {
    var self = this;
    var rows = this.rows();
    if (this.index < this.top) this.top = this.index;
    if (this.index >= this.top + rows) this.top = this.index - rows + 1;
    this.top = clamp(this.top, 0, Math.max(0, this.items.length - rows));
    this.ul.innerHTML = '';
    if (!this.items.length) {
      if (this.emptyText) this.ul.appendChild(el('li', 'empty', this.emptyText));
      if (this.counter) this.counter.textContent = '';
      return;
    }
    var end = Math.min(this.items.length, this.top + rows);
    var frag = document.createDocumentFragment();
    for (var i = this.top; i < end; i++) {
      var li = this.renderItem(this.items[i], i);
      if (i === this.index) li.className += ' selected';
      if (this.onClick) {
        (function (idx) {
          li.onclick = function () { self.select(idx); self.onClick(idx); };
        })(i);
      }
      frag.appendChild(li);
    }
    this.ul.appendChild(frag);
    if (this.counter) this.counter.textContent = (this.index + 1) + ' / ' + this.items.length;
  };

  /* ---------- datos ---------- */

  function saveState() {
    Store.set('playlists', state.playlists);
    Store.set('activeId', state.activeId);
    Store.set('settings', state.settings);
  }

  function activePlaylist() {
    for (var i = 0; i < state.playlists.length; i++) {
      if (state.playlists[i].id === state.activeId) return state.playlists[i];
    }
    return state.playlists[0] || null;
  }

  function playlistUrl(pl) {
    return pl.type === 'xtream' ? M3U.xtreamUrl(pl.server, pl.username, pl.password) : pl.url;
  }

  function newId() { return 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1000); }

  function addPlaylist(pl) {
    pl.id = newId();
    state.playlists.push(pl);
    if (!state.activeId || !activePlaylist()) state.activeId = pl.id;
    saveState();
    return pl;
  }

  // En el PC, si el navegador bloquea la lista (CORS), se pide por el proxy local
  function fetchPlaylist(url, cb) {
    httpGet(url, function (err, text) {
      if (err && !IS_TIZEN && Player.hasProxy()) {
        httpGet(Player.proxyUrl(url), cb);
        return;
      }
      cb(err, text);
    });
  }

  function loadActivePlaylist() {
    var pl = activePlaylist();
    if (!pl) { openSettings('Agrega tu lista M3U o tu cuenta Xtream Codes para empezar.'); return; }
    state.activeId = pl.id;
    spinner('Cargando "' + pl.name + '"…');
    fetchPlaylist(playlistUrl(pl), function (err, text) {
      spinner(false);
      if (err) {
        var cached = Store.getRaw('cache_' + pl.id);
        if (cached) {
          toast('No se pudo descargar la lista (' + err + '). Usando la copia guardada.', 5000);
          text = cached;
        } else {
          openSettings('No se pudo descargar la lista "' + pl.name + '": ' + err + '. Revisa la dirección y la conexión.');
          return;
        }
      } else if (text.length < 2000000) {
        Store.setRaw('cache_' + pl.id, text);
      }
      var chans = M3U.parse(text);
      if (!chans.length) {
        openSettings('La lista "' + pl.name + '" no contiene canales. ¿La dirección es correcta?');
        return;
      }
      state.loadedId = pl.id;
      $('playlist-name').textContent = pl.name + ' · ' + chans.length + ' canales';
      setChannels(chans);
    });
  }

  // Nombres de categoría usados por iptv-org y otras listas públicas
  var GROUP_ES = {
    animation: 'Animación', auto: 'Autos', business: 'Negocios', classic: 'Clásicos',
    comedy: 'Comedia', cooking: 'Cocina', culture: 'Cultura', documentary: 'Documentales',
    education: 'Educación', entertainment: 'Entretenimiento', family: 'Familia',
    general: 'General', kids: 'Infantil', legislative: 'Legislativo', lifestyle: 'Estilo de vida',
    movies: 'Películas', music: 'Música', news: 'Noticias', outdoor: 'Aire libre',
    relax: 'Relax', religious: 'Religión', science: 'Ciencia', series: 'Series',
    shop: 'Compras', sports: 'Deportes', travel: 'Viajes', weather: 'Clima',
    undefined: 'Otros', xxx: 'Adultos'
  };

  function niceGroup(g) {
    var first = (g || '').split(';')[0].replace(/^\s+|\s+$/g, '') || 'Sin categoría';
    return GROUP_ES[first.toLowerCase()] || first;
  }

  function setChannels(chans) {
    var groupsMap = {};
    var groupsOrder = [];
    for (var i = 0; i < chans.length; i++) {
      var c = chans[i];
      var n = parseInt(c.chno, 10);
      c.num = (n > 0) ? n : i + 1;
      c.group = niceGroup(c.group);
      if (!groupsMap[c.group]) { groupsMap[c.group] = []; groupsOrder.push(c.group); }
      groupsMap[c.group].push(c);
    }
    state.channels = chans;
    state.groups = [
      { type: 'search', name: '🔍 Buscar' },
      { type: 'fav', name: '★ Favoritos' },
      { type: 'recent', name: '🕘 Recientes' },
      { type: 'all', name: 'Todos los canales' }
    ];
    for (var g = 0; g < groupsOrder.length; g++) {
      state.groups.push({ type: 'group', name: groupsOrder[g], channels: groupsMap[groupsOrder[g]] });
    }
    state.groups.push({ type: 'settings', name: '⚙ Ajustes' });

    // Restaurar la última posición
    var lastGroup = Store.get('lastGroup', 'all');
    var gi = ALL_IDX;
    for (var k = 0; k < state.groups.length; k++) {
      var key = state.groups[k].type === 'group' ? 'g:' + state.groups[k].name : state.groups[k].type;
      if (key === lastGroup && state.groups[k].type !== 'search' && state.groups[k].type !== 'settings') gi = k;
    }
    var lastUrl = Store.get('lastChannel', null);
    var list = listForGroup(state.groups[gi]);
    var ci = -1;
    for (var j = 0; j < list.length; j++) { if (list[j].url === lastUrl) { ci = j; break; } }
    if (ci < 0 && lastUrl) {
      // el último canal no está en la última categoría: abrir "Todos los canales"
      for (var a = 0; a < chans.length; a++) {
        if (chans[a].url === lastUrl) { gi = ALL_IDX; list = state.channels; ci = a; break; }
      }
    }
    if (ci < 0) ci = 0;
    groupList.setItems(state.groups, gi);
    channelList.setItems(list, ci, emptyTextFor(state.groups[gi]));
    updateChannelsTitle();
    setFocus(list.length ? 'channels' : 'groups');

    if (state.settings.autoplay && list[ci] && list[ci].url === lastUrl) {
      playChannel(list, ci);
    }
  }

  function groupKey(g) { return g.type === 'group' ? 'g:' + g.name : g.type; }

  function favList() {
    var out = [];
    for (var i = 0; i < state.channels.length; i++) {
      if (state.favs[state.channels[i].url]) out.push(state.channels[i]);
    }
    return out;
  }

  // Últimos canales vistos, del más reciente al más antiguo
  function recentList() {
    var byUrl = {};
    for (var i = 0; i < state.channels.length; i++) byUrl[state.channels[i].url] = state.channels[i];
    var out = [];
    for (var j = 0; j < state.recent.length; j++) {
      if (byUrl[state.recent[j]]) out.push(byUrl[state.recent[j]]);
    }
    return out;
  }

  function addRecent(ch) {
    var r = [ch.url];
    for (var i = 0; i < state.recent.length && r.length < MAX_RECENT; i++) {
      if (state.recent[i] !== ch.url) r.push(state.recent[i]);
    }
    state.recent = r;
    Store.set('recent', r);
  }

  function listForGroup(g) {
    if (!g) return [];
    switch (g.type) {
      case 'all': return state.channels;
      case 'fav': return favList();
      case 'recent': return recentList();
      case 'group': return g.channels;
      case 'search': return state.searchResults;
      default: return [];
    }
  }

  function emptyTextFor(g) {
    if (!g) return '';
    switch (g.type) {
      case 'recent': return 'Aquí aparecerán los últimos canales que veas.';
      case 'fav': return IS_TIZEN ? 'Aún no tienes favoritos. Elige un canal y presiona el botón ROJO.' : 'Aún no tienes favoritos. Elige un canal y presiona R.';
      case 'search': return state.searchQuery ? 'Sin resultados para "' + state.searchQuery + '".' : (IS_TIZEN ? 'Presiona OK' : 'Haz clic o presiona Enter') + ' para escribir el nombre del canal.';
      case 'settings': return (IS_TIZEN ? 'Presiona OK' : 'Haz clic o presiona Enter') + ' para abrir los ajustes: agregar listas, cuentas Xtream y opciones.';
      default: return 'No hay canales.';
    }
  }

  function countFor(g) {
    switch (g.type) {
      case 'all': return state.channels.length;
      case 'fav': return favList().length;
      case 'recent': return recentList().length;
      case 'group': return g.channels.length;
      case 'search': return state.searchQuery ? state.searchResults.length : '';
      default: return '';
    }
  }

  /* ---------- dibujo ---------- */

  function renderGroup(g) {
    var li = el('li');
    li.appendChild(el('span', 'g-name', g.name));
    var c = countFor(g);
    if (c !== '') li.appendChild(el('span', 'g-count', c));
    return li;
  }

  function renderChannel(ch) {
    var li = el('li');
    li.appendChild(el('span', 'ch-num', ch.num));
    var logo = el('span', 'ch-logo');
    if (ch.logo) {
      var img = document.createElement('img');
      img.onerror = function () { logo.removeChild(img); logo.textContent = initials(ch.name); };
      img.src = ch.logo;
      logo.appendChild(img);
    } else {
      logo.textContent = initials(ch.name);
    }
    li.appendChild(logo);
    li.appendChild(el('span', 'ch-name', ch.name));
    if (state.favs[ch.url]) li.appendChild(el('span', 'ch-fav', '★'));
    if (state.playing === ch && !state.stopped) li.appendChild(el('span', 'ch-playing', '▶'));
    return li;
  }

  function initials(name) {
    var clean = (name || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^\w\sáéíóúñ]/gi, ' ');
    var words = clean.split(/\s+/).filter(function (w) { return w; });
    if (!words.length) return '?';
    var s = words.length === 1 ? words[0].substring(0, 2) : words[0].charAt(0) + words[1].charAt(0);
    return s.toUpperCase();
  }

  function updateChannelsTitle() {
    var g = groupList.current();
    $('channels-title').textContent = g ? (g.type === 'search' && state.searchQuery ? 'Buscar: ' + state.searchQuery : g.name) : 'Canales';
    updateRail();
  }

  function setFocus(f) {
    var wasCollapsed = $('main').classList.contains('collapsed');
    state.focus = f;
    $('groups').classList.toggle('active', f === 'groups');
    $('channels').classList.toggle('active', f === 'channels' || f === 'search');
    // Al estar en los canales, las categorías se ocultan y queda más espacio
    var collapse = f === 'channels' && channelList.items.length > 0;
    if (collapse !== wasCollapsed) {
      $('main').classList.toggle('collapsed', collapse);
      updateRail();
      if (!collapse) { groupList.rowH = 0; groupList.draw(); }
      relayoutVideo();
    }
  }

  function updateRail() {
    var g = groupList.current();
    $('rail-name').textContent = g ? g.name : '';
  }

  // El tamaño de la vista previa cambia con la animación: reubicar el video durante y al final
  function relayoutVideo() {
    if (state.screen !== 'main') return;
    placeVideo();
    later('relayout1', 120, placeVideo);
    later('relayout2', 320, placeVideo);
  }

  function previewRect() {
    var r = $('preview').getBoundingClientRect();
    var b = 3 * (window.innerWidth / 1920); // grosor del borde
    return { x: r.left + b, y: r.top + b, w: r.width - 2 * b, h: r.height - 2 * b };
  }

  function placeVideo() {
    if (state.screen === 'player') {
      Player.setFullscreen();
    } else {
      var r = previewRect();
      Player.setRect(r.x, r.y, r.w, r.h);
    }
  }

  function setStatus(text, isError) {
    var s = $('now-status');
    s.textContent = text || '';
    s.classList.toggle('err', !!isError);
    var o = $('osd-status');
    o.textContent = text || '';
    o.classList.toggle('err', !!isError);
  }

  function updateNowInfo() {
    var ch = state.playing;
    $('now-name').textContent = ch ? ch.num + '  ' + ch.name : '—';
    $('now-group').textContent = ch ? ch.group : '';
    var logo = $('now-logo');
    logo.innerHTML = '';
    if (ch && ch.logo) {
      var img = document.createElement('img');
      img.onerror = function () { logo.innerHTML = ''; logo.textContent = initials(ch.name); };
      img.src = ch.logo;
      logo.appendChild(img);
    } else if (ch) {
      logo.textContent = initials(ch.name);
    }
    logo.style.display = ch ? '' : 'none';
    $('preview-msg').style.display = (ch && !state.stopped) ? 'none' : '';
  }

  /* ---------- reproducción ---------- */

  function playChannel(list, index) {
    var ch = list[index];
    if (!ch) return;
    if (state.playing && state.playing !== ch) state.prevChannel = state.playing;
    state.playList = list;
    state.playIndex = index;
    state.playing = ch;
    state.retries = 0;
    state.stopped = false;
    Store.set('lastChannel', ch.url);
    addRecent(ch);
    groupList.draw();
    updateNowInfo();
    setStatus('Conectando…');
    placeVideo();
    Player.play(ch);
    channelList.draw();
    if (state.screen === 'player') showOSD();
  }

  function replay() {
    if (!state.playing) return;
    state.stopped = false;
    updateNowInfo();
    placeVideo();
    Player.play(state.playing);
    channelList.draw();
  }

  function stopPlayback(keepInfo) {
    Player.stop();
    state.stopped = true;
    clearTimeout(timers.retry);
    if (!keepInfo) setStatus('Detenido');
    updateNowInfo();
    channelList.draw();
  }

  function zap(delta) {
    var list = state.playList;
    if (!list || !list.length) return;
    var i = state.playIndex + delta;
    if (i < 0) i = list.length - 1;
    if (i >= list.length) i = 0;
    playChannel(list, i);
    if (state.screen !== 'player' && channelList.items === list) channelList.select(i);
  }

  function onPlayerError(msg) {
    if (!state.playing || state.stopped) return;
    if (state.retries < MAX_RETRIES) {
      state.retries++;
      setStatus('Reintentando (' + state.retries + '/' + MAX_RETRIES + ')…', true);
      var ch = state.playing;
      later('retry', 2000 * state.retries, function () {
        if (state.playing === ch && !state.stopped) { placeVideo(); Player.play(ch); }
      });
    } else {
      setStatus('No se pudo reproducir este canal (' + msg + ')', true);
      if (state.screen === 'player') showOSD();
    }
  }

  /* ---------- pantalla completa ---------- */

  // En el PC también se pone el navegador en pantalla completa
  function browserFullscreen(on) {
    if (IS_TIZEN) return;
    var d = document;
    var isOn = !!(d.fullscreenElement || d.webkitFullscreenElement);
    try {
      if (on && !isOn) {
        var r = d.documentElement;
        var p = r.requestFullscreen ? r.requestFullscreen() : (r.webkitRequestFullscreen && r.webkitRequestFullscreen());
        if (p && p.catch) p.catch(function () { /* el navegador lo rechazó: queda en la ventana */ });
      } else if (!on && isOn) {
        var q = d.exitFullscreen ? d.exitFullscreen() : (d.webkitExitFullscreen && d.webkitExitFullscreen());
        if (q && q.catch) q.catch(function () { /* nada */ });
      }
    } catch (e) { /* nada */ }
  }

  function onBrowserFullscreenChange() {
    // Esc del navegador sale de la pantalla completa: volver también a la lista
    if (!document.fullscreenElement && !document.webkitFullscreenElement && state.screen === 'player') exitFullscreen();
  }

  function enterFullscreen() {
    if (!state.playing) return;
    state.screen = 'player';
    hide($('main'));
    browserFullscreen(true);
    Player.setFullscreen();
    showOSD();
  }

  function exitFullscreen() {
    if (state.screen !== 'player') return;
    browserFullscreen(false);
    document.body.classList.remove('nocursor');
    state.screen = 'main';
    hide($('osd'));
    show($('main'));
    // seleccionar el canal que se está viendo
    var i = channelList.items.indexOf(state.playing);
    if (i >= 0) channelList.select(i); else channelList.draw();
    setFocus('channels');
    placeVideo();
  }

  function showOSD() {
    var ch = state.playing;
    if (!ch) return;
    $('osd-num').textContent = ch.num;
    $('osd-name').textContent = (state.favs[ch.url] ? '★ ' : '') + ch.name;
    $('osd-group').textContent = ch.group + '  ·  ' + (state.playIndex + 1) + ' de ' + state.playList.length;
    $('osd-clock').textContent = timeStr();
    var logo = $('osd-logo');
    if (ch.logo) { logo.src = ch.logo; logo.style.display = ''; logo.onerror = function () { logo.style.display = 'none'; }; } else logo.style.display = 'none';
    show($('osd'));
    later('osd', 5000, function () { hide($('osd')); });
  }

  /* ---------- favoritos y número de canal ---------- */

  function toggleFav(ch) {
    if (!ch) return;
    if (state.favs[ch.url]) { delete state.favs[ch.url]; toast('Quitado de favoritos: ' + ch.name); } else { state.favs[ch.url] = 1; toast('★ Agregado a favoritos: ' + ch.name); }
    Store.set('favs', state.favs);
    var g = groupList.current();
    if (g && g.type === 'fav') {
      channelList.setItems(favList(), channelList.index, emptyTextFor(g));
      if (state.playList && state.screen !== 'player') { /* la lista de zapping se conserva */ }
    } else {
      channelList.draw();
    }
    groupList.draw();
    if (state.screen === 'player') showOSD();
  }

  function digit(d) {
    if (state.numBuf.length >= 5) return;
    state.numBuf += d;
    var box = $('numinput');
    box.textContent = state.numBuf;
    show(box);
    later('num', 1800, commitNumber);
  }

  function commitNumber() {
    var n = parseInt(state.numBuf, 10);
    state.numBuf = '';
    hide($('numinput'));
    var idx = -1;
    for (var i = 0; i < state.channels.length; i++) { if (state.channels[i].num === n) { idx = i; break; } }
    if (idx < 0) { toast('No existe el canal ' + n); return; }
    if (state.screen === 'main') {
      groupList.select(ALL_IDX); // Todos los canales
      channelList.setItems(state.channels, idx, emptyTextFor(state.groups[ALL_IDX]));
      updateChannelsTitle();
      setFocus('channels');
    }
    playChannel(state.channels, idx);
  }

  function previousChannel() {
    var p = state.prevChannel;
    if (!p) return;
    var list = state.playList.indexOf(p) >= 0 ? state.playList : state.channels;
    playChannel(list, list.indexOf(p));
  }

  /* ---------- búsqueda ---------- */

  function startSearch() {
    var input = $('search-input');
    show(input);
    input.value = state.searchQuery;
    setFocus('search');
    input.focus();
  }

  function runSearch(q) {
    state.searchQuery = q.replace(/^\s+|\s+$/g, '');
    var nq = norm(state.searchQuery);
    var out = [];
    if (nq) {
      for (var i = 0; i < state.channels.length; i++) {
        var c = state.channels[i];
        if (c._n === undefined) c._n = norm(c.name);
        if (c._n.indexOf(nq) >= 0) out.push(c);
      }
    }
    state.searchResults = out;
    var g = groupList.current();
    if (g && g.type === 'search') {
      channelList.setItems(out, 0, emptyTextFor(g));
      groupList.draw();
      updateChannelsTitle();
    }
  }

  function endSearch(goToResults) {
    var input = $('search-input');
    runSearch(input.value);
    input.blur();
    hide(input);
    setFocus(goToResults && state.searchResults.length ? 'channels' : 'groups');
  }

  /* ---------- navegación en la pantalla principal ---------- */

  function onGroupChanged() {
    var g = groupList.current();
    channelList.setItems(listForGroup(g), 0, emptyTextFor(g));
    updateChannelsTitle();
    if (g.type !== 'search' && g.type !== 'settings') Store.set('lastGroup', groupKey(g));
  }

  function enterGroup() {
    var g = groupList.current();
    if (!g) return;
    if (g.type === 'settings') { openSettings(); return; }
    if (g.type === 'search') { startSearch(); return; }
    if (channelList.items.length) setFocus('channels');
  }

  function enterChannel() {
    var ch = channelList.current();
    if (!ch) return;
    if (state.playing === ch && !state.stopped) enterFullscreen();
    else playChannel(channelList.items, channelList.index);
  }

  function jumpToSearch() {
    for (var i = 0; i < state.groups.length; i++) {
      if (state.groups[i].type === 'search') {
        groupList.select(i);
        onGroupChanged();
        startSearch();
        return;
      }
    }
  }

  function handleMain(k) {
    var page = channelList.rows();
    if (state.focus === 'groups') {
      switch (k) {
        case KEY.UP: if (groupList.move(-1)) onGroupChanged(); return true;
        case KEY.DOWN: if (groupList.move(1)) onGroupChanged(); return true;
        case KEY.PAGE_UP: if (groupList.move(-groupList.rows())) onGroupChanged(); return true;
        case KEY.PAGE_DOWN: if (groupList.move(groupList.rows())) onGroupChanged(); return true;
        case KEY.RIGHT: case KEY.ENTER: enterGroup(); return true;
        case KEY.BACK: askExit(); return true;
      }
    } else if (state.focus === 'channels') {
      switch (k) {
        case KEY.UP: channelList.move(-1); return true;
        case KEY.DOWN: channelList.move(1); return true;
        case KEY.PAGE_UP: channelList.move(-page); return true;
        case KEY.PAGE_DOWN: channelList.move(page); return true;
        case KEY.LEFT: case KEY.BACK: setFocus('groups'); return true;
        case KEY.RIGHT: if (state.playing && !state.stopped) enterFullscreen(); return true;
        case KEY.ENTER: enterChannel(); return true;
        case KEY.RED: toggleFav(channelList.current()); return true;
      }
    }
    switch (k) {
      case KEY.CH_UP: zap(1); return true;
      case KEY.CH_DOWN: zap(-1); return true;
      case KEY.BLUE: jumpToSearch(); return true;
    }
    return false;
  }

  function handlePlayer(k) {
    switch (k) {
      case KEY.UP: case KEY.CH_UP: case KEY.PAGE_UP: zap(1); return true;
      case KEY.DOWN: case KEY.CH_DOWN: case KEY.PAGE_DOWN: zap(-1); return true;
      case KEY.ENTER: case KEY.INFO: case KEY.LEFT: case KEY.RIGHT:
        if ($('osd').classList.contains('hidden')) showOSD(); else hide($('osd'));
        return true;
      case KEY.BACK: exitFullscreen(); return true;
      case KEY.RED: toggleFav(state.playing); return true;
    }
    return false;
  }

  function handleCommon(k) {
    switch (k) {
      case KEY.GREEN: {
        var a = Player.cycleAudioTrack();
        toast(a || 'Sin pistas de audio alternativas');
        return true;
      }
      case KEY.YELLOW: toast('Imagen: ' + Player.cycleDisplayMode()); return true;
      case KEY.STOP: stopPlayback(); return true;
      case KEY.PLAY: case KEY.PLAYPAUSE: case KEY.PAUSE:
        if (state.stopped || k === KEY.PLAY) replay(); else if (k === KEY.PAUSE || k === KEY.PLAYPAUSE) stopPlayback();
        return true;
      case KEY.PRECH: previousChannel(); return true;
      case KEY.VOL_UP: case KEY.VOL_DOWN: {
        var vol = Player.changeVolume(k === KEY.VOL_UP ? 0.05 : -0.05);
        if (vol !== null) toast('Volumen ' + vol + '%', 1200);
        return true;
      }
      case KEY.MUTE: {
        var m = Player.toggleMute();
        if (m !== null) toast(m ? 'Sonido silenciado' : 'Sonido activado', 1200);
        return true;
      }
      case KEY.FULLSCREEN:
        if (state.screen === 'player') exitFullscreen(); else enterFullscreen();
        return true;
    }
    if (k >= 48 && k <= 57) { digit(String(k - 48)); return true; }
    return false;
  }

  function askExit() {
    if (!IS_TIZEN) return; // en el PC se cierra la pestaña
    if (state.exitArmed) { exitApp(); return; }
    state.exitArmed = true;
    toast('Presiona Atrás otra vez para salir', 2000);
    later('exit', 2000, function () { state.exitArmed = false; });
  }

  function exitApp() {
    Player.stop();
    if (IS_TIZEN) {
      try { window.tizen.application.getCurrentApplication().exit(); } catch (e) { /* nada */ }
    }
  }

  /* ---------- ajustes ---------- */

  var settingsFocus = 0;
  var settingsActions = {};
  var confirmDelete = null;

  function openSettings(msg) {
    if (state.screen === 'player') { hide($('osd')); }
    state.resumeAfterSettings = !!(state.playing && !state.stopped);
    if (state.resumeAfterSettings) stopPlayback(true);
    state.screen = 'settings';
    hide($('main'));
    show($('settings'));
    settingsFocus = 0;
    renderSettings(msg);
  }

  function closeSettings() {
    hide($('settings'));
    show($('main'));
    state.screen = 'main';
    var pl = activePlaylist();
    if (pl && pl.id !== state.loadedId) {
      state.playing = null;
      state.stopped = true;
      updateNowInfo();
      setStatus('');
      loadActivePlaylist();
      return;
    }
    groupList.draw();
    channelList.draw();
    setFocus(channelList.items.length ? 'channels' : 'groups');
    if (state.playing && state.resumeAfterSettings) replay();
  }

  function sButton(label, action, extraCls) {
    var b = el('div', 'btn focusable' + (extraCls ? ' ' + extraCls : ''), label);
    b.setAttribute('data-action', action);
    return b;
  }

  function sInput(id, placeholder, type) {
    var i = document.createElement('input');
    i.id = id;
    i.type = type || 'text';
    i.placeholder = placeholder;
    i.className = 'focusable';
    i.setAttribute('autocomplete', 'off');
    i.setAttribute('autocapitalize', 'off');
    i.setAttribute('spellcheck', 'false');
    return i;
  }

  function sField(label, input) {
    var row = el('div', 'srow');
    row.appendChild(el('div', 'field-label', label));
    row.appendChild(input);
    return row;
  }

  function renderSettings(msg) {
    var body = $('settings-body');
    var values = {};
    var olds = body.querySelectorAll('input');
    for (var v = 0; v < olds.length; v++) values[olds[v].id] = olds[v].value;
    body.innerHTML = '';
    settingsActions = {};

    if (msg) body.appendChild(el('div', 'notice', msg));

    body.appendChild(el('h2', null, 'Mis listas'));
    if (!state.playlists.length) body.appendChild(el('div', 'srow', 'Todavía no hay listas guardadas.'));
    for (var i = 0; i < state.playlists.length; i++) {
      (function (pl) {
        var row = el('div', 'srow');
        var info = el('div', 'pl-info');
        var name = el('div', 'pl-name', pl.name);
        if (pl.id === state.activeId) name.appendChild(el('span', 'badge', 'EN USO'));
        info.appendChild(name);
        info.appendChild(el('div', 'pl-url', pl.type === 'xtream' ? 'Xtream · ' + pl.server + ' · ' + pl.username : pl.url));
        row.appendChild(info);
        row.appendChild(sButton(pl.id === state.activeId ? 'Recargar' : 'Usar', 'use:' + pl.id));
        row.appendChild(sButton(confirmDelete === pl.id ? '¿Seguro? OK = borrar' : 'Eliminar', 'del:' + pl.id, 'danger'));
        body.appendChild(row);
        settingsActions['use:' + pl.id] = function () {
          state.activeId = pl.id;
          state.loadedId = null; // forzar recarga
          saveState();
          closeSettings();
        };
        settingsActions['del:' + pl.id] = function () {
          if (confirmDelete !== pl.id) { confirmDelete = pl.id; renderSettings(msg); return; }
          confirmDelete = null;
          state.playlists = state.playlists.filter(function (p) { return p.id !== pl.id; });
          Store.remove('cache_' + pl.id);
          if (state.activeId === pl.id) {
            state.activeId = state.playlists.length ? state.playlists[0].id : null;
            state.loadedId = null;
            state.channels = [];
            state.playing = null;
          }
          saveState();
          toast('Lista eliminada');
          renderSettings();
        };
      })(state.playlists[i]);
    }

    body.appendChild(el('h2', null, 'Agregar lista M3U (la misma URL que usas en VLC)'));
    body.appendChild(sField('Nombre', sInput('m3u-name', 'Ej: Mi lista (opcional)')));
    body.appendChild(sField('Dirección URL', sInput('m3u-url', 'http://servidor.com/lista.m3u', 'url')));
    var r1 = el('div', 'srow');
    r1.appendChild(sButton('Guardar lista M3U', 'add-m3u'));
    body.appendChild(r1);
    settingsActions['add-m3u'] = function () {
      var url = $('m3u-url').value.replace(/^\s+|\s+$/g, '');
      if (!url) { toast('Escribe la dirección de la lista'); return; }
      if (!/^[a-z]+:\/\//i.test(url)) url = 'http://' + url;
      var pl = addPlaylist({ type: 'm3u', name: $('m3u-name').value.replace(/^\s+|\s+$/g, '') || 'Lista ' + (state.playlists.length + 1), url: url });
      afterAdd(pl);
    };

    body.appendChild(el('h2', null, 'Agregar cuenta Xtream Codes'));
    body.appendChild(sField('Nombre', sInput('xt-name', 'Ej: Mi proveedor (opcional)')));
    body.appendChild(sField('Servidor', sInput('xt-server', 'http://servidor.com:8080', 'url')));
    body.appendChild(sField('Usuario', sInput('xt-user', 'usuario')));
    body.appendChild(sField('Contraseña', sInput('xt-pass', 'contraseña')));
    var r2 = el('div', 'srow');
    r2.appendChild(sButton('Guardar cuenta Xtream', 'add-xt'));
    body.appendChild(r2);
    settingsActions['add-xt'] = function () {
      var server = M3U.normalizeServer($('xt-server').value);
      var user = $('xt-user').value.replace(/^\s+|\s+$/g, '');
      var pass = $('xt-pass').value.replace(/^\s+|\s+$/g, '');
      if (!server || !user || !pass) { toast('Completa servidor, usuario y contraseña'); return; }
      var pl = addPlaylist({ type: 'xtream', name: $('xt-name').value.replace(/^\s+|\s+$/g, '') || user + ' @ ' + server.replace(/^https?:\/\//, ''), server: server, username: user, password: pass });
      afterAdd(pl);
    };

    body.appendChild(el('h2', null, 'Opciones'));
    var r3 = el('div', 'srow');
    r3.appendChild(sButton('Al abrir, ver el último canal: ' + (state.settings.autoplay ? 'Sí' : 'No'), 'autoplay'));
    body.appendChild(r3);
    settingsActions.autoplay = function () {
      state.settings.autoplay = !state.settings.autoplay;
      saveState();
      renderSettings(msg);
    };
    var r4 = el('div', 'srow');
    r4.appendChild(sButton('Borrar favoritos', 'clear-favs', 'danger'));
    if (state.channels.length) r4.appendChild(sButton('← Volver a los canales', 'back'));
    body.appendChild(r4);
    settingsActions['clear-favs'] = function () { state.favs = {}; Store.set('favs', {}); toast('Favoritos borrados'); };
    settingsActions.back = closeSettings;

    for (var id in values) { if ($(id)) $(id).value = values[id]; }
    settingsMove(0);
  }

  function afterAdd(pl) {
    var inputs = $('settings-body').querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) inputs[i].value = '';
    if (pl.id === state.activeId) {
      toast('Lista guardada. Cargando canales…');
      state.loadedId = null;
      closeSettings();
    } else {
      toast('Lista guardada. Elige "Usar" para verla.');
      renderSettings();
    }
  }

  function focusables() { return $('settings-body').querySelectorAll('.focusable'); }

  function settingsMove(delta) {
    var items = focusables();
    if (!items.length) return;
    settingsFocus = clamp(settingsFocus + delta, 0, items.length - 1);
    for (var i = 0; i < items.length; i++) items[i].classList.remove('focused');
    var cur = items[settingsFocus];
    cur.classList.add('focused');
    // desplazar para que el elemento sea visible
    var body = $('settings-body');
    var top = cur.offsetTop;
    var bottom = top + cur.offsetHeight;
    var margin = body.clientHeight * 0.25;
    if (top - margin < body.scrollTop) body.scrollTop = Math.max(0, top - margin);
    else if (bottom + margin > body.scrollTop + body.clientHeight) body.scrollTop = bottom + margin - body.clientHeight;
  }

  function settingsActivate() {
    var cur = focusables()[settingsFocus];
    if (!cur) return;
    if (cur.tagName === 'INPUT') { cur.focus(); return; }
    var action = cur.getAttribute('data-action');
    if (action.indexOf('del:') !== 0) confirmDelete = null;
    if (settingsActions[action]) settingsActions[action]();
  }

  function handleSettings(k) {
    switch (k) {
      case KEY.UP: case KEY.LEFT: settingsMove(-1); return true;
      case KEY.DOWN: case KEY.RIGHT: settingsMove(1); return true;
      case KEY.ENTER: settingsActivate(); return true;
      case KEY.BACK:
        if (state.channels.length) closeSettings(); else askExit();
        return true;
    }
    return false;
  }

  /* ---------- teclado / control remoto ---------- */

  function onKeyDown(e) {
    var k = e.keyCode;
    var active = document.activeElement;
    var typing = active && active.tagName === 'INPUT';

    // En el navegador: Esc/Retroceso = Atrás; R G Y B = botones de colores; etc.
    if (!IS_TIZEN && !typing) {
      if (e.ctrlKey || e.altKey || e.metaKey) return; // no tapar atajos del navegador
      if (k >= 96 && k <= 105) k -= 48; // números del teclado numérico
      else if (PC_KEYS[k]) k = KEY[PC_KEYS[k]];
      if (Player.unmuteIfAuto()) toast('Sonido activado');
    }
    if (!IS_TIZEN && typing && k === KEY.ESC) k = KEY.IME_CANCEL;

    if (typing) {
      var isSearch = active.id === 'search-input';
      if (k === KEY.ENTER || k === KEY.IME_DONE) {
        e.preventDefault();
        if (isSearch) endSearch(true); else { active.blur(); settingsMove(1); }
      } else if (k === KEY.IME_CANCEL || k === KEY.BACK) {
        e.preventDefault();
        if (isSearch) endSearch(false); else active.blur();
      } else if (k === KEY.UP || k === KEY.DOWN) {
        e.preventDefault();
        if (isSearch) endSearch(k === KEY.DOWN);
        else { active.blur(); settingsMove(k === KEY.UP ? -1 : 1); }
      }
      return;
    }

    var handled = false;
    if (state.screen === 'settings') handled = handleSettings(k);
    else {
      if (state.screen === 'player') handled = handlePlayer(k);
      else handled = handleMain(k);
      if (!handled) handled = handleCommon(k);
    }
    if (handled) e.preventDefault();
  }

  function registerKeys() {
    if (!IS_TIZEN || !window.tizen.tvinputdevice) return;
    for (var i = 0; i < TV_KEYS.length; i++) {
      try { window.tizen.tvinputdevice.registerKey(TV_KEYS[i]); } catch (e) { /* tecla no disponible */ }
    }
    // usar los códigos reales que informa el televisor
    var map = { ChannelUp: 'CH_UP', ChannelDown: 'CH_DOWN', ColorF0Red: 'RED', ColorF1Green: 'GREEN',
      ColorF2Yellow: 'YELLOW', ColorF3Blue: 'BLUE', MediaPlayPause: 'PLAYPAUSE', MediaPlay: 'PLAY',
      MediaPause: 'PAUSE', MediaStop: 'STOP', Info: 'INFO', PreviousChannel: 'PRECH' };
    for (var name in map) {
      try { var kk = window.tizen.tvinputdevice.getKey(name); if (kk && kk.code) KEY[map[name]] = kk.code; } catch (e2) { /* nada */ }
    }
  }

  /* ---------- mouse (PC) ---------- */

  function setupMouse() {
    function wheelList(list, isGroups) {
      var acc = 0;
      list.ul.addEventListener('wheel', function (e) {
        e.preventDefault();
        if (state.screen !== 'main') return;
        acc += e.deltaY;
        var steps = Math.trunc(acc / 60);
        if (!steps) return;
        acc -= steps * 60;
        if (list.move(steps) && isGroups) onGroupChanged();
      }, { passive: false });
    }
    wheelList(groupList, true);
    wheelList(channelList, false);

    // Clic en la franja de categorías = volver a mostrarlas
    $('group-rail').addEventListener('click', function () { setFocus('groups'); });

    // Clic en la vista previa = pantalla completa
    $('preview').addEventListener('click', function (e) {
      e.stopPropagation(); // que el mismo clic no oculte la info de pantalla completa
      if (state.playing && !state.stopped) enterFullscreen();
    });

    // Pantalla completa: clic muestra/oculta la info, doble clic vuelve a la lista,
    // la rueda cambia el volumen y el cursor se esconde si no se mueve
    var app = $('app');
    app.addEventListener('click', function (e) {
      if (state.screen !== 'player') return;
      if (e.target.closest && e.target.closest('[data-pc-action]')) return;
      if ($('osd').classList.contains('hidden')) showOSD(); else hide($('osd'));
    });
    app.addEventListener('dblclick', function () {
      if (state.screen === 'player') exitFullscreen();
    });
    app.addEventListener('wheel', function (e) {
      if (state.screen !== 'player') return;
      e.preventDefault();
      var v = Player.changeVolume(e.deltaY < 0 ? 0.05 : -0.05);
      if (v !== null) toast('Volumen ' + v + '%', 1200);
    }, { passive: false });
    var lastMove = { x: -1, y: -1 };
    document.addEventListener('mousemove', function (e) {
      // algunos navegadores mandan mousemove sin movimiento real
      if (e.clientX === lastMove.x && e.clientY === lastMove.y) return;
      lastMove = { x: e.clientX, y: e.clientY };
      document.body.classList.remove('nocursor');
      if (state.screen === 'player') {
        showOSD();
        later('cursor', 3000, function () { if (state.screen === 'player') document.body.classList.add('nocursor'); });
      }
    });
    document.addEventListener('mousedown', function () {
      if (Player.unmuteIfAuto()) toast('Sonido activado');
    });

    // Botones del OSD (solo PC)
    var osdActions = {
      back: exitFullscreen,
      prev: function () { zap(-1); },
      next: function () { zap(1); },
      fav: function () { toggleFav(state.playing); },
      audio: function () { toast(Player.cycleAudioTrack() || 'Sin pistas de audio alternativas'); },
      image: function () { toast('Imagen: ' + Player.cycleDisplayMode()); },
      mute: function () { var m = Player.toggleMute(); toast(m ? 'Sonido silenciado' : 'Sonido activado', 1200); }
    };
    $('osd').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-pc-action]');
      if (!b) return;
      e.stopPropagation();
      var fn = osdActions[b.getAttribute('data-pc-action')];
      if (fn) fn();
      if (state.screen === 'player') showOSD();
    });

    // Ajustes: clic en botones y campos
    $('settings-body').addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('.focusable');
      if (!t) return;
      var items = focusables();
      for (var i = 0; i < items.length; i++) {
        if (items[i] === t) { settingsFocus = i; break; }
      }
      settingsMove(0);
      settingsActivate();
    });
    $('settings').addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-pc-action="close-settings"]') && state.channels.length) closeSettings();
    });
  }

  /* ---------- inicio ---------- */

  function init() {
    if (IS_TIZEN) document.documentElement.className += ' tizen';
    else document.documentElement.className += ' pc';
    scaleUI();
    registerKeys();

    groupList = new VList($('group-list'), {
      render: renderGroup,
      counter: $('group-counter'),
      onClick: function () { setFocus('groups'); onGroupChanged(); enterGroup(); }
    });
    channelList = new VList($('channel-list'), {
      render: renderChannel,
      counter: $('channel-counter'),
      onClick: function () { setFocus('channels'); enterChannel(); }
    });

    Player.init({
      buffering: function (pct) {
        if (state.stopped) return;
        setStatus(pct > 0 ? 'Cargando… ' + pct + '%' : 'Cargando…');
      },
      playing: function () { state.retries = 0; setStatus('● En vivo'); },
      autoplayMuted: function () { toast('El navegador silenció el sonido: haz clic o presiona una tecla para activarlo.', 5000); },
      error: onPlayerError,
      ended: function () { onPlayerError('la transmisión se cortó'); }
    });

    state.playlists = Store.get('playlists', []);
    state.activeId = Store.get('activeId', null);
    state.settings = Store.get('settings', { autoplay: true });
    state.favs = Store.get('favs', {});
    state.recent = Store.get('recent', []);

    if (!state.playlists.length && window.IPTV_DEFAULT_PLAYLISTS && window.IPTV_DEFAULT_PLAYLISTS.length) {
      for (var i = 0; i < window.IPTV_DEFAULT_PLAYLISTS.length; i++) {
        var d = window.IPTV_DEFAULT_PLAYLISTS[i];
        addPlaylist({
          type: d.type === 'xtream' ? 'xtream' : 'm3u',
          name: d.name || 'Lista ' + (i + 1),
          url: d.url, server: d.server ? M3U.normalizeServer(d.server) : undefined,
          username: d.username, password: d.password
        });
      }
    }

    document.addEventListener('keydown', onKeyDown);
    $('search-input').addEventListener('input', function () {
      var v = this.value;
      later('search', 350, function () { runSearch(v); });
    });

    // Cuando termina la animación de la vista previa, ajustar el video a su tamaño final
    $('preview').addEventListener('transitionend', function () { if (state.screen === 'main') placeVideo(); });
    $('side').addEventListener('transitionend', function () { if (state.screen === 'main') placeVideo(); });

    window.addEventListener('resize', function () {
      scaleUI();
      groupList.rowH = 0; channelList.rowH = 0;
      groupList.draw(); channelList.draw();
      if (state.playing && !state.stopped) placeVideo();
    });

    // Al salir de la app (botón Home) se detiene el video; al volver, se reanuda
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (state.playing && !state.stopped) { Player.stop(); state.resumeOnShow = true; }
      } else if (state.resumeOnShow) {
        state.resumeOnShow = false;
        replay();
      }
    });

    $('clock').textContent = timeStr();
    setInterval(function () { $('clock').textContent = timeStr(); }, 15000);

    groupList.setItems([], 0, '');
    channelList.setItems([], 0, '');

    if (IS_TIZEN) {
      loadActivePlaylist();
    } else {
      setupMouse();
      document.addEventListener('fullscreenchange', onBrowserFullscreenChange);
      document.addEventListener('webkitfullscreenchange', onBrowserFullscreenChange);
      // Primero ver si está el proxy local (node server.js) para usarlo con la lista
      Player.detectProxy(function (ok) {
        if (!ok && location.protocol === 'file:') {
          toast('Consejo: abre la app con "node server.js" para que funcionen más canales.', 6000);
        }
        loadActivePlaylist();
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
