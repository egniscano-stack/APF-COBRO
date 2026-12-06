// Servidor estático para Hostinger (Node.js). Sirve la raíz del proyecto:
// / (inicio), /dashboard/, /cajero/, /informe/ y /assets/.
// No tiene dependencias externas.
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = process.env.PORT || 3000;

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function responder(res, codigo, texto) {
  res.writeHead(codigo, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(texto);
}

http
  .createServer((req, res) => {
    let ruta;
    try {
      ruta = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      return responder(res, 400, "Solicitud no válida");
    }

    // Nunca servir archivos ocultos (.git, .env, etc.)
    if (ruta.split("/").some((parte) => parte.startsWith("."))) {
      return responder(res, 404, "No encontrado");
    }

    let archivo = path.normalize(path.join(ROOT, ruta));
    if (!archivo.startsWith(ROOT)) {
      return responder(res, 403, "Prohibido");
    }

    fs.stat(archivo, (err, info) => {
      if (!err && info.isDirectory()) archivo = path.join(archivo, "index.html");
      fs.readFile(archivo, (err2, datos) => {
        if (err2) return responder(res, 404, "No encontrado");
        res.writeHead(200, {
          "Content-Type": TIPOS[path.extname(archivo).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-cache",
        });
        res.end(datos);
      });
    });
  })
  .listen(PORT, () => {
    console.log(`APF Cobros sirviendo en el puerto ${PORT}`);
  });
