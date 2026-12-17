<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**Gestor independiente de seguidos y analítica diaria de vistas para X (Twitter)**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX es una extensión ligera (Manifest V3) compatible con Chrome, Edge, Brave, Arc, Opera y Firefox 128+ (Escritorio y Android), enfocada en la privacidad para gestionar tus seguidos en X y medir las impresiones diarias de tus publicaciones y respuestas — **100% local, sin servidores externos y sin recopilación de datos**.

> **Aviso legal:** OrbitX es una herramienta independiente y no está afiliada ni respaldada por X Corp.

## Funcionalidades

- **Detección de bajas (Unfollowers)**: Guarda tu base local de mutuos y detecta quién dejó de seguirte, separando cuentas restringidas o con 0 seguidos.
- **Orden por antigüedad de seguimiento**: Ordena cuentas que no te siguen desde las más antiguas a las más recientes o por seguidores.
- **Auditoría de cuentas sin Blue**: Lista todas las cuentas no verificadas que sigues con etiquetas de mutuo/no-mutuo y limpieza por lotes.
- **Seguimiento de inactivos sin riesgo**: Registra instantáneas locales sin peticiones extra para detectar cuentas con 0 posts o inactivas durante semanas.
- **Vistas diarias (Posts y Respuestas)**: Calcula impresiones por separado desde las 00:00 UTC o en las últimas 24 horas, ordenadas de mayor a menor.
- **Borradores de respuesta con IA opcional (v1.1.0)**: Añade un botón dividido `✦ AI | ▾` junto al botón Responder (`Alt+G` y `↻` para regenerar). Solo redacta el borrador y **nunca publica automáticamente**. Permite alternar entre **Google Gemini API** y el puente local **Antigravity CLI (`agy`)** con sesión persistente, eligiendo modelo, nivel de razonamiento y estilo.
- **Limpieza segura y exportación CSV**: Pausas aleatorias de 3–7 s con detención automática ante errores consecutivos y exportación CSV en todas las pestañas.
- **7 idiomas**: Detección automática del navegador o cambio instantáneo desde el panel.

## Instalación y empaquetado

### Chrome / Edge / Brave / Arc / Opera

1. Clona o descarga este repositorio.
2. Abre `chrome://extensions/` en Chrome (o Edge / Brave / Arc).
3. Activa el **Modo de desarrollador** arriba a la derecha.
4. Haz clic en **Cargar descomprimida** y selecciona la carpeta `orbitx`.
5. Recarga `https://x.com` y abre OrbitX desde el botón flotante derecho.

### Firefox 128+ (Escritorio y Android)

1. Genera los paquetes con Node.js (usa `manifest.firefox.json` sin afectar a Chrome):
   ```bash
   node scripts/build.mjs
   ```
   Crea `orbitx-chrome-v1.1.0.zip` y `orbitx-firefox-v1.1.0.zip` en la carpeta superior.
2. **Prueba temporal**: Abre `about:debugging#/runtime/this-firefox` → **Cargar complemento temporal…** → selecciona `orbitx-firefox-v1.1.0.zip`.
3. **Instalación permanente / Android**: Sube `orbitx-firefox-v1.1.0.zip` a [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/) (gratis).

## Privacidad

Todos los datos de seguidos y vistas se guardan localmente mediante `chrome.storage.local`. Solo cuando activas y autorizas la función opcional de IA se envía el texto de la publicación elegida a tu endpoint de Google Gemini API o puente local `127.0.0.1`. Consulta [PRIVACY_POLICY.md](../PRIVACY_POLICY.md).
