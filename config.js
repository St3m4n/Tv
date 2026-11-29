/*
 * Configuración inicial opcional.
 *
 * Escribir una URL larga con el control remoto es incómodo. Si quieres, pon
 * aquí tu lista ANTES de instalar la app en el televisor, y aparecerá cargada
 * la primera vez que la abras. Después puedes agregar o borrar listas desde
 * "Ajustes" dentro de la app.
 *
 * Ejemplos:
 *
 *   { name: 'Mi lista', url: 'http://servidor.com/lista.m3u' }
 *
 *   { name: 'Mi proveedor', type: 'xtream',
 *     server: 'http://servidor.com:8080', username: 'usuario', password: 'clave' }
 */
window.IPTV_DEFAULT_PLAYLISTS = [
  // Canales abiertos de Chile recopilados por https://github.com/iptv-org/iptv
  { name: 'Chile (iptv-org)', url: 'https://iptv-org.github.io/iptv/countries/cl.m3u' }
];
