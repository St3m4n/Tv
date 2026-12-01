/*
 * Servidor local para usar IPTV Libre en el PC.
 *
 *   node server.js            ->  http://localhost:8000
 *   node server.js 9000       ->  otro puerto
 *
 * Además de servir la app, hace de proxy para los canales y listas que el
 * navegador bloquea (CORS) y para los que necesitan User-Agent o Referer.
 * No necesita instalar nada: solo Node.js 18 o superior.
 */
'use strict';

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var urlMod = require('url');

var PORT = parseInt(process.argv[2] || process.env.PORT || '8000', 10);
var ROOT = __dirname;
var DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

var MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml',
  '.ico': 'image/x-icon', '.m3u': 'audio/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl'
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');
}

/* ---------- archivos de la app ---------- */

function serveStatic(req, res, pathname) {
  var rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  var file = path.normalize(path.join(ROOT, rel));
  if (file.indexOf(ROOT) !== 0) { res.writeHead(403); res.end(); return; }
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404); res.end('No encontrado'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- proxy ---------- */

function proxyLink(target, ua, ref) {
  var q = '/proxy?url=' + encodeURIComponent(target);
  if (ua) q += '&ua=' + encodeURIComponent(ua);
  if (ref) q += '&ref=' + encodeURIComponent(ref);
  return q;
}

function isPlaylist(target, contentType, firstBytes) {
  if (/mpegurl/i.test(contentType || '')) return true;
  if (/\.m3u8?(\?|$)/i.test(target)) return true;
  return firstBytes && firstBytes.indexOf('#EXTM3U') === 0;
}

// Reescribe las URLs dentro de una lista HLS para que también pasen por el proxy
function rewritePlaylist(text, base, ua, ref) {
  function abs(u) { try { return new urlMod.URL(u, base).href; } catch (e) { return u; } }
  // Solo las listas HLS (#EXT-X-...) se reescriben; las listas de canales M3U se dejan igual
  if (text.indexOf('#EXT-X-') < 0) return text;
  return text.split(/\r?\n/).map(function (line) {
    var t = line.trim();
    if (!t) return line;
    if (t.charAt(0) === '#') {
      return line.replace(/URI="([^"]+)"/g, function (m, u) {
        return 'URI="' + proxyLink(abs(u), ua, ref) + '"';
      });
    }
    return proxyLink(abs(t), ua, ref);
  }).join('\n');
}

function proxy(req, res, query) {
  var target = query.url;
  if (!target || !/^https?:\/\//i.test(target)) { cors(res); res.writeHead(400); res.end('url inválida'); return; }
  var ua = query.ua || '';
  var ref = query.ref || '';
  var redirects = 0;

  function go(u) {
    var parsed;
    try { parsed = new urlMod.URL(u); } catch (e) { cors(res); res.writeHead(400); res.end('url inválida'); return; }
    var lib = parsed.protocol === 'https:' ? https : http;
    var headers = { 'User-Agent': ua || DEFAULT_UA, 'Accept': '*/*' };
    if (ref) { headers.Referer = ref; try { headers.Origin = new urlMod.URL(ref).origin; } catch (e) { /* nada */ } }
    if (req.headers.range) headers.Range = req.headers.range;

    var up = lib.request(parsed, { method: 'GET', headers: headers, rejectUnauthorized: false, timeout: 20000 }, function (upRes) {
      if (upRes.statusCode >= 300 && upRes.statusCode < 400 && upRes.headers.location && redirects < 5) {
        redirects++;
        upRes.resume();
        go(new urlMod.URL(upRes.headers.location, u).href);
        return;
      }
      cors(res);
      var ct = upRes.headers['content-type'] || '';
      var maybeList = /mpegurl|text|octet-stream/i.test(ct) || /\.m3u8?(\?|$)/i.test(u) || !ct;
      var len = parseInt(upRes.headers['content-length'] || '0', 10);
      if (maybeList && (!len || len < 5000000) && !/video\/|audio\/(?!x-mpegurl|mpegurl)/i.test(ct)) {
        // leer el comienzo para saber si es una lista
        var chunks = [];
        var size = 0;
        var decided = false;
        upRes.on('data', function (c) {
          if (decided) { res.write(c); return; }
          chunks.push(c); size += c.length;
          var head = Buffer.concat(chunks).toString('utf8', 0, Math.min(size, 16)).replace(/^﻿/, '').trim();
          if (size >= 16 && !isPlaylist(u, ct, head)) {
            decided = true;
            pipeHeaders(upRes, res);
            res.write(Buffer.concat(chunks));
          }
        });
        upRes.on('end', function () {
          if (decided) { res.end(); return; }
          var body = Buffer.concat(chunks);
          var text = body.toString('utf8');
          if (isPlaylist(u, ct, text.replace(/^﻿/, '').trim())) {
            var out = rewritePlaylist(text, u, ua, ref);
            res.writeHead(upRes.statusCode, { 'Content-Type': ct || 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
            res.end(out);
          } else {
            pipeHeaders(upRes, res);
            res.end(body);
          }
        });
        upRes.on('error', function () { res.end(); });
        return;
      }
      pipeHeaders(upRes, res);
      upRes.pipe(res);
    });
    up.on('timeout', function () { up.destroy(new Error('timeout')); });
    up.on('error', function (e) {
      if (res.headersSent) { res.end(); return; }
      cors(res);
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error del proxy: ' + e.message);
    });
    req.on('close', function () { up.destroy(); });
    up.end();
  }

  go(target);
}

function pipeHeaders(upRes, res) {
  var h = {};
  ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control'].forEach(function (k) {
    if (upRes.headers[k]) h[k] = upRes.headers[k];
  });
  res.writeHead(upRes.statusCode, h);
}

/* ---------- servidor ---------- */

var server = http.createServer(function (req, res) {
  var u = urlMod.parse(req.url, true);
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return; }
  if (u.pathname === '/proxy/ping') { cors(res); res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (u.pathname === '/proxy') { proxy(req, res, u.query); return; }
  serveStatic(req, res, u.pathname);
});

server.listen(PORT, function () {
  console.log('IPTV Libre listo en http://localhost:' + PORT);
  console.log('Abre esa dirección en Chrome o Edge. Ctrl+C para cerrar.');
});
