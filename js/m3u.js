/* Lector de listas M3U / M3U8 (formato extendido usado por proveedores IPTV y VLC) */
var M3U = (function () {
  'use strict';

  var ATTR_RE = /([a-zA-Z0-9_\-]+)\s*=\s*"([^"]*)"/g;

  function parseAttrs(str) {
    var attrs = {};
    var m;
    ATTR_RE.lastIndex = 0;
    while ((m = ATTR_RE.exec(str)) !== null) {
      attrs[m[1].toLowerCase()] = m[2];
    }
    return attrs;
  }

  // El nombre va después de la primera coma que NO esté dentro de comillas.
  function nameComma(line) {
    var inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') inQuotes = !inQuotes;
      else if (c === ',' && !inQuotes) return i;
    }
    return -1;
  }

  // Cabeceras estilo Kodi: http://url|User-Agent=xxx&Referer=yyy
  function splitPipeHeaders(url, ch) {
    var p = url.indexOf('|');
    if (p < 0) return url;
    var headers = url.substring(p + 1).split('&');
    for (var i = 0; i < headers.length; i++) {
      var eq = headers[i].indexOf('=');
      if (eq < 0) continue;
      var k = headers[i].substring(0, eq).toLowerCase();
      var v = headers[i].substring(eq + 1);
      try { v = decodeURIComponent(v); } catch (e) { /* se deja tal cual */ }
      if (k === 'user-agent') ch.userAgent = v;
      else if (k === 'referer' || k === 'referrer') ch.referrer = v;
    }
    return url.substring(0, p);
  }

  function parse(text) {
    var channels = [];
    if (!text) return channels;
    if (text.charCodeAt(0) === 0xFEFF) text = text.substring(1);

    var lines = text.split(/\r\n|\r|\n/);
    var cur = null;
    var opts = {};
    var extgrp = null;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^\s+|\s+$/g, '');
      if (!line) continue;

      if (line.charAt(0) === '#') {
        var upper = line.substring(0, 12).toUpperCase();
        if (upper.indexOf('#EXTINF') === 0) {
          var idx = nameComma(line);
          var meta = idx >= 0 ? line.substring(0, idx) : line;
          var name = idx >= 0 ? line.substring(idx + 1).replace(/^\s+|\s+$/g, '') : '';
          var a = parseAttrs(meta);
          cur = {
            name: name || a['tvg-name'] || '',
            logo: a['tvg-logo'] || a['logo'] || '',
            group: a['group-title'] || '',
            tvgId: a['tvg-id'] || '',
            chno: a['tvg-chno'] || a['channel-number'] || ''
          };
          if (a['user-agent']) opts.userAgent = a['user-agent'];
        } else if (upper.indexOf('#EXTGRP:') === 0) {
          extgrp = line.substring(8).replace(/^\s+|\s+$/g, '');
        } else if (upper.indexOf('#EXTVLCOPT:') === 0) {
          var kv = line.substring(11);
          var eq = kv.indexOf('=');
          if (eq > 0) {
            var key = kv.substring(0, eq).replace(/\s+/g, '').toLowerCase();
            var val = kv.substring(eq + 1).replace(/^\s+|\s+$/g, '');
            if (key === 'http-user-agent') opts.userAgent = val;
            else if (key === 'http-referrer' || key === 'http-referer') opts.referrer = val;
          }
        }
        continue;
      }

      // Línea sin '#': es la URL del canal
      var ch = cur || { name: '', logo: '', group: '', tvgId: '', chno: '' };
      if (!ch.group && extgrp) ch.group = extgrp;
      if (!ch.group) ch.group = 'Sin categoría';
      if (opts.userAgent) ch.userAgent = opts.userAgent;
      if (opts.referrer) ch.referrer = opts.referrer;
      ch.url = splitPipeHeaders(line, ch);
      if (!ch.name) ch.name = ch.url.replace(/^.*\//, '') || 'Canal ' + (channels.length + 1);

      channels.push(ch);
      cur = null;
      opts = {};
      extgrp = null;
    }
    return channels;
  }

  function normalizeServer(server) {
    server = (server || '').replace(/^\s+|\s+$/g, '').replace(/\/+$/, '');
    if (server && !/^https?:\/\//i.test(server)) server = 'http://' + server;
    return server;
  }

  // Las cuentas Xtream Codes exponen su lista completa como M3U en get.php
  function xtreamUrl(server, username, password) {
    return normalizeServer(server) + '/get.php?username=' + encodeURIComponent(username) +
      '&password=' + encodeURIComponent(password) + '&type=m3u_plus&output=ts';
  }

  return { parse: parse, xtreamUrl: xtreamUrl, normalizeServer: normalizeServer };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = M3U;
