// Recibo en Carta con dos copias (Padre de Familia y Archivo APF).
// Lo usa el dashboard para reimprimir facturas del monitor en vivo.
const _logos = new Map();

async function _cargarLogo(url) {
  if (!_logos.has(url)) {
    const blob = await (await fetch(url)).blob();
    _logos.set(url, await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(blob);
    }));
  }
  return _logos.get(url);
}

function _dibujarMitad(doc, r, logo, y0, copia, firma) {
  const L = 40, R = 572;
  doc.addImage(logo, "PNG", L, y0 + 14, 68, 68);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  const nombre = (r.asociacion?.nombre || "Asociación de Padres de Familia C.E.B.G. de Finca 4").toUpperCase();
  const lineas = doc.splitTextToSize(nombre, 400).slice(0, 2);
  lineas.forEach((t, i) => doc.text(t, 120, y0 + 30 + i * 14));
  const yCopia = y0 + 30 + lineas.length * 14 + 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(copia.toUpperCase(), 120, yCopia);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(`RECIBO Nº ${r.numero}`, R, y0 + 30, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text(`Fecha: ${r.fecha}`, R, y0 + 44, { align: "right" });
  doc.text(`Cajero: ${r.cajero || "—"}`, R, y0 + 58, { align: "right" });

  doc.setDrawColor(150);
  doc.line(L, y0 + 84, R, y0 + 84);
  doc.text(`Acudiente: ${r.acudiente}`, L, y0 + 102);
  doc.text(`Cédula: ${r.cedulaAcudiente || "—"}`, L, y0 + 116);

  // Estudiantes del acudiente (todos, pague o no el seguro): nombre (grado).
  // Con 5 o más se acomodan en columnas horizontales dentro de los márgenes de la hoja.
  let y = y0 + 130;
  const ests = r.estudiantes || [];
  if (ests.length) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Estudiantes:", L, y);
    doc.setFont("helvetica", "normal");
    const etiquetas = ests.map((e) => `${e.nombre} (${e.grado})`);
    if (ests.length < 5) {
      const lineas = doc.splitTextToSize(etiquetas.join("   ·   "), R - L);
      lineas.forEach((t, i) => doc.text(t, L, y + 13 + i * 12));
      y += 13 + lineas.length * 12 + 8;
    } else {
      const cols = 3;
      const colW = (R - L) / cols;
      doc.setFontSize(8.5);
      for (let i = 0; i < etiquetas.length; i += cols) {
        const grupo = etiquetas.slice(i, i + cols).map((t) => doc.splitTextToSize(t, colW - 8));
        const filaY = y + 13;
        const alto = Math.max(...grupo.map((c) => c.length)) * 11;
        grupo.forEach((lineas, j) => lineas.forEach((t, k) => doc.text(t, L + j * colW, filaY + k * 11)));
        y = filaY + alto + 4;
      }
      doc.setFontSize(9);
      y += 6;
    }
  } else {
    y = y0 + 140;
  }
  doc.setFont("helvetica", "bold");
  doc.text("Concepto", L, y);
  doc.text("Monto", R, y, { align: "right" });
  doc.line(L, y + 5, R, y + 5);
  y += 19;
  doc.setFont("helvetica", "normal");
  // Rubros por estudiante (ej. seguro): en una línea horizontal con los nombres y, al final, el monto bruto total.
  const grupos = [];
  const porRubro = new Map();
  for (const l of r.lineas) {
    if (l.persona) {
      if (!porRubro.has(l.rubro_nombre)) {
        const g = { nombre: l.rubro_nombre, personas: [], monto: 0 };
        porRubro.set(l.rubro_nombre, g);
        grupos.push(g);
      }
      const g = porRubro.get(l.rubro_nombre);
      g.personas.push(l.persona);
      g.monto += Number(l.monto);
    } else {
      grupos.push({ nombre: l.etiqueta, personas: [], monto: Number(l.monto) });
    }
  }
  for (const g of grupos) {
    const texto = g.personas.length ? `${g.nombre}: ${g.personas.join("  ·  ")}` : g.nombre;
    const lineas = doc.splitTextToSize(texto, 420);
    lineas.forEach((t, i) => doc.text(t, L, y + i * 13));
    doc.text(("$" + Number(g.monto).toFixed(2)), R, y + (lineas.length - 1) * 13, { align: "right" });
    y += lineas.length * 13 + 2;
  }
  doc.line(L, y, R, y);
  y += 17;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("TOTAL", L, y);
  doc.text("$" + Number(r.total).toFixed(2), R, y, { align: "right" });

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  if (firma) doc.addImage(firma, firma.startsWith("data:image/jpeg") ? "JPEG" : "PNG", L, y0 + 296, 160, 50);
  doc.line(L, y0 + 350, L + 200, y0 + 350);
  doc.text("Firma del cajero", L, y0 + 364);
}

window.generarReciboPdf = async function (r, logoUrl = "../assets/logo-apf-de-cobros.png") {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const logo = await _cargarLogo(r.asociacion?.logo_url || logoUrl);
  const firma = r.firma_url ? await _cargarLogo(r.firma_url) : null;
  _dibujarMitad(doc, r, logo, 0, "Copia Padre de Familia", firma);
  doc.setDrawColor(120);
  doc.setLineDashPattern([5, 4], 0);
  doc.line(30, 396, 582, 396);
  doc.setLineDashPattern([], 0);
  doc.setFontSize(7);
  doc.text("- - - - - - - - corte - - - - - - - -", 260, 392);
  _dibujarMitad(doc, r, logo, 396, "Copia Archivo APF", firma);
  return doc;
};
