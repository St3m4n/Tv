# IPTV Libre 📺

App gratuita y sin suscripción para ver IPTV en televisores **Samsung Smart TV (Tizen)**.
Si tus canales funcionan en VLC, deberían funcionar aquí: usa el reproductor nativo del
televisor (AVPlay), que reproduce HLS (`.m3u8`), MPEG-TS (`.ts`), DASH y RTSP.

## Funciones

- Listas **M3U / M3U8** por URL (la misma que usas en VLC).
- Cuentas **Xtream Codes** (servidor + usuario + contraseña).
- Varias listas guardadas; eliges cuál usar.
- Categorías (`group-title`), logos (`tvg-logo`) y números de canal (`tvg-chno`).
- Vista previa en pequeño y **pantalla completa**.
- **Favoritos** (botón ROJO), **búsqueda** (botón AZUL) y **Recientes** (últimos 20 canales vistos).
- Al entrar a los canales, las categorías se ocultan y la vista previa se agranda (◀ para volver).
- Cambio de canal con **CH +/-** o **▲▼**, y con los **números** del control.
- Botón **PRE-CH** para volver al canal anterior.
- Cambio de **pista de audio** (botón VERDE) y de **formato de imagen** (botón AMARILLO).
- Respeta `#EXTVLCOPT:http-user-agent` y `url|User-Agent=...`.
- Recuerda el último canal y la última categoría. Reintenta solo si el canal se corta.
- Guarda una copia de la lista por si el servidor no responde.
- Listas grandes (miles de canales): solo se dibujan las filas visibles.

## Controles

| Botón | Lista de canales | Pantalla completa |
|---|---|---|
| ▲ ▼ | Moverse | Canal siguiente / anterior |
| ◀ ▶ | Cambiar entre categorías y canales | Mostrar información |
| OK | Ver en la vista previa · OK otra vez: pantalla completa | Mostrar / ocultar información |
| Atrás | Volver a categorías · dos veces: salir | Volver a la lista |
| CH + / CH − | Cambiar canal | Cambiar canal |
| 0-9 | Ir al número de canal | Ir al número de canal |
| 🔴 Rojo | Favorito | Favorito |
| 🟢 Verde | Pista de audio | Pista de audio |
| 🟡 Amarillo | Formato de imagen (original / estirar / zoom) | Igual |
| 🔵 Azul | Buscar | — |
| ⏹ / ⏯ | Detener / reanudar | Igual |

---

## Instalación en el televisor

Samsung no permite instalar apps fuera de su tienda sin el **modo desarrollador**.
Es gratis: solo hace falta un PC (Windows, Mac o Linux) en **la misma red WiFi** que el TV.

### 1. (Opcional) Pon tu lista antes de instalar

**Ya viene configurada la lista de canales abiertos de Chile** del proyecto
[iptv-org](https://github.com/iptv-org/iptv) (`https://iptv-org.github.io/iptv/countries/cl.m3u`),
así que al abrir la app por primera vez se carga sola. Para otro país, cambia `cl` por el código
del país (por ejemplo `ar`, `pe`, `mx`, `es`). Los canales de iptv-org son señales públicas que
mantiene la comunidad: algunos pueden estar caídos o cambiar con el tiempo.

Si quieres usar otra lista:

Escribir una URL larga con el control es incómodo. Abre `config.js` y escribe tu lista:

```js
window.IPTV_DEFAULT_PLAYLISTS = [
  { name: 'Mi lista', url: 'http://servidor.com/lista.m3u' }
];
```

O, para Xtream Codes:

```js
window.IPTV_DEFAULT_PLAYLISTS = [
  { name: 'Mi proveedor', type: 'xtream', server: 'http://servidor.com:8080',
    username: 'usuario', password: 'clave' }
];
```

También puedes agregar listas después desde **⚙ Ajustes** dentro de la app.
Para escribir, sirve un **teclado USB** conectado al TV o la app **SmartThings** del celular.

### 2. Activa el modo desarrollador en el TV

1. En el PC, averigua su IP local (Windows: `ipconfig`; Mac/Linux: `ifconfig` o `ip a`).
2. En el TV abre **Apps** (Aplicaciones).
3. Con el panel de Apps abierto, escribe **1 2 3 4 5** con el control (en controles sin números,
   usa el teclado numérico en pantalla).
4. Activa **Developer mode = ON**, escribe la IP de tu PC y presiona **OK**.
5. **Reinicia el TV**. Para reiniciar de verdad, mantén presionado el botón de encendido hasta
   que aparezca el logo de Samsung.

### 3. Instala Tizen Studio en el PC

1. Descarga **Tizen Studio** (la versión con IDE) desde
   <https://developer.tizen.org/development/tizen-studio/download>.
2. Abre el **Package Manager** de Tizen Studio e instala:
   - En *Main SDK*: **Tizen SDK tools**.
   - En *Extension SDK*: **TV Extensions** (la más reciente) y **Samsung Certificate Extension**.

### 4. Conecta el PC al televisor

1. En el TV busca su IP: **Configuración → General → Red → Estado de la red → Configuración IP**.
2. En Tizen Studio abre **Tools → Device Manager**.
3. Pulsa **Remote Device Manager** → **+**, pon un nombre y la **IP del TV** (puerto 26101) → **Add**.
4. Activa el interruptor de **Connection**. El TV aparecerá en la lista de dispositivos.

### 5. Crea un certificado Samsung (una sola vez)

1. En Tizen Studio: **Tools → Certificate Manager → +**.
2. Elige **Samsung** → **TV** → crea un perfil nuevo (cualquier nombre).
3. Crea un certificado de autor: nombre y contraseña. Te pedirá iniciar sesión con una
   **cuenta Samsung** (gratis).
4. En el certificado de distribuidor elige **Privilege: Public** y asegúrate de que aparezca
   el **DUID de tu TV** (se detecta solo si el TV está conectado en el paso 4).
5. Termina el asistente y deja ese perfil como **activo**.

### 6. Instala la app

1. Descarga este proyecto (botón **Code → Download ZIP** en GitHub) y descomprímelo.
2. En Tizen Studio: **File → Import → Tizen → Tizen Project**, elige la carpeta del proyecto.
   (Si te pide el perfil, elige **TV-Samsung**, versión 6.0 o la que tengas.)
3. Clic derecho en el proyecto → **Run As → Tizen Web Application**.
4. La app se instala y se abre en el TV. Desde entonces aparece en **Apps** como **IPTV Libre**.

> **Nota:** las apps instaladas en modo desarrollador pueden borrarse si el TV se restablece.
> En algunos modelos el certificado vence; basta con repetir el paso 6.

### Instalación por línea de comandos (alternativa)

Con Tizen Studio instalado y el perfil de certificado creado (aquí llamado `MiPerfil`):

```bash
# conectar al TV
sdb connect 192.168.1.50
# empaquetar (en la carpeta del proyecto)
tizen package -t wgt -s MiPerfil -- .
# instalar
tizen install -n "IPTV Libre.wgt" -t <nombre-del-tv-que-muestra "sdb devices">
```

---

## Usar en el PC

La app también funciona en el navegador del PC (Chrome, Edge o Firefox), con teclado y mouse.

1. Instala **Node.js** 18 o superior desde <https://nodejs.org> (una sola vez).
2. Descarga el proyecto y, en Windows, haz doble clic en **`iniciar-pc.bat`**.
   En cualquier sistema también sirve: en la carpeta ejecuta `npm start` (o `node server.js`)
   y entra a <http://localhost:8000>.

`server.js` sirve la app y hace de **proxy local**: muchos canales no dejan que una página web
los reproduzca (CORS) o piden un User-Agent/Referer que el navegador no puede enviar. Cuando un
canal falla directo, la app lo reintenta por el proxy. No instala nada ni usa servicios externos.

También puedes abrir `index.html` con doble clic, pero así funcionan menos canales.

En el PC los videos HLS (`.m3u8`) se reproducen con hls.js; el TV usa su reproductor nativo.
Los canales caídos o bloqueados por país fallan igual en el PC, el TV y VLC.

### Controles en el PC

| Acción | Teclado | Mouse |
|---|---|---|
| Moverse por las listas | Flechas | Rueda |
| Ver canal · pantalla completa | Enter (dos veces) · **F** | Clic (dos veces) · clic en la vista previa |
| Volver | **Esc** o Retroceso | Doble clic / botón **← Lista** |
| Cambiar canal | **RePág / AvPág**, ▲▼ en pantalla completa | Botones **▲/▼ Canal** |
| Volumen · silenciar | **+ / −** · **M** | Rueda en pantalla completa · **Silenciar** |
| Favorito · audio · imagen · buscar | **R · G · Y · B** | Botones en pantalla completa |
| Pausa · detener | **Espacio** · **S** | — |
| Ir al canal · canal anterior | **0-9** · **P** | — |

Chrome no deja empezar con sonido antes del primer clic: si el canal arranca silenciado,
haz clic o presiona una tecla.

Pruebas del lector M3U: `npm test` (o `node test/m3u.test.js`)

## Problemas frecuentes

- **"No se pudo descargar la lista"**: revisa la URL (pruébala en el navegador del PC).
  Algunos proveedores bloquean por IP o por número de dispositivos conectados.
- **Un canal no se ve pero en VLC sí**: algunos canales usan códecs que el TV no soporta
  (por ejemplo ciertos audios). Prueba el botón VERDE para cambiar de pista de audio.
- **La lista tarda mucho**: las listas con decenas de miles de canales (con películas y series)
  tardan más en descargar. Si tu proveedor lo permite, pide una lista solo de TV en vivo.

## Estructura

```
config.xml      Manifiesto de la app Tizen
config.js       Listas iniciales opcionales
index.html      Interfaz
css/style.css   Estilos (diseñados para 1920x1080)
js/m3u.js       Lector de listas M3U y Xtream
js/player.js    Reproductor (AVPlay en el TV, <video> en el PC)
js/store.js     Almacenamiento local
js/app.js       Navegación, favoritos, búsqueda, ajustes
server.js       Servidor local + proxy para usar la app en el PC
iniciar-pc.bat  Abre la app en el PC con doble clic (Windows)
```
