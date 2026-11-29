// Ejecutar con: node test/m3u.test.js
var assert = require('assert');
var M3U = require('../js/m3u.js');

var sample = [
  '﻿#EXTM3U x-tvg-url="http://epg"',
  '#EXTINF:-1 tvg-id="c1" tvg-name="Canal Uno" tvg-logo="http://logo/1.png" group-title="Noticias",Canal Uno HD',
  'http://srv/live/1.ts',
  '#EXTINF:-1 tvg-name="a,b" group-title="Deportes, Fútbol",Nombre, con coma',
  '#EXTVLCOPT:http-user-agent=MiAgente/1.0',
  '#EXTVLCOPT:http-referrer=http://ref/',
  'http://srv/live/2.m3u8',
  '#EXTINF:-1,Sin grupo',
  '#EXTGRP:Películas',
  'http://srv/3.ts|User-Agent=Kodi%2F19&Referer=http://x/',
  '',
  'http://srv/solo-url.ts',
  '#EXTINF:-1 tvg-chno="105" group-title="Noticias",Con número',
  'http://srv/5.ts'
].join('\r\n');

var ch = M3U.parse(sample);
assert.strictEqual(ch.length, 5);
assert.strictEqual(ch[0].name, 'Canal Uno HD');
assert.strictEqual(ch[0].logo, 'http://logo/1.png');
assert.strictEqual(ch[0].group, 'Noticias');
assert.strictEqual(ch[0].url, 'http://srv/live/1.ts');
assert.strictEqual(ch[1].name, 'Nombre, con coma');
assert.strictEqual(ch[1].group, 'Deportes, Fútbol');
assert.strictEqual(ch[1].userAgent, 'MiAgente/1.0');
assert.strictEqual(ch[1].referrer, 'http://ref/');
assert.strictEqual(ch[2].group, 'Películas');
assert.strictEqual(ch[2].url, 'http://srv/3.ts');
assert.strictEqual(ch[2].userAgent, 'Kodi/19');
assert.strictEqual(ch[3].name, 'solo-url.ts');
assert.strictEqual(ch[3].group, 'Sin categoría');
assert.strictEqual(ch[4].chno, '105');

assert.strictEqual(
  M3U.xtreamUrl('srv.com:8080/', 'us er', 'p&ss'),
  'http://srv.com:8080/get.php?username=us%20er&password=p%26ss&type=m3u_plus&output=ts'
);
assert.strictEqual(M3U.parse('').length, 0);
console.log('OK - todas las pruebas del lector M3U pasaron');
