/* Almacenamiento local con tolerancia a errores (cuota llena, modo privado, etc.) */
var Store = (function () {
  'use strict';
  var PREFIX = 'iptv_';

  function getRaw(key) {
    try { return window.localStorage.getItem(PREFIX + key); } catch (e) { return null; }
  }
  function setRaw(key, value) {
    try { window.localStorage.setItem(PREFIX + key, value); return true; } catch (e) { return false; }
  }
  function remove(key) {
    try { window.localStorage.removeItem(PREFIX + key); } catch (e) { /* nada */ }
  }
  function get(key, def) {
    var v = getRaw(key);
    if (v === null || v === undefined) return def;
    try { return JSON.parse(v); } catch (e) { return def; }
  }
  function set(key, value) {
    return setRaw(key, JSON.stringify(value));
  }

  return { get: get, set: set, getRaw: getRaw, setRaw: setRaw, remove: remove };
})();
