// Dashboard administrativo - Aplicación POS Asociación (APF C.E.B.G. de Finca 4)
// Modo demo si config.js no tiene SUPABASE_URL; si no, usa Supabase (Auth, vistas y Realtime).

const CFG = window.APP_CONFIG || {};
const DEMO = !CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("TU-PROYECTO");

const state = { feed: [], historial: [], arqueo: [], seguro: [], usuarios: [], precios: [], userId: null, sb: null, demoFull: [], demoCounter: 0 };
const SEL_TX = "id,fecha_hora,total,cajero_id,acudiente_id,anulada,motivo_anulacion,usuarios!cajero_id(nombre),acudientes(cedula,nombres,apellidos),detalles_transaccion(rubro_nombre,monto,estudiantes(nombres,apellidos))";

// ---------- utilidades ----------
const $ = (sel) => document.querySelector(sel);
const money = (n) => "$" + Number(n || 0).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const localDate = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const todayStr = () => localDate(new Date());
const fechaHora = (iso) => new Date(iso).toLocaleString("es-PA", { dateStyle: "short", timeStyle: "short" });
const show = (sel, on = true) => $(sel).classList.toggle("hidden", !on);

function edadDe(fecha) {
  if (!fecha) return "";
  const d = new Date(fecha + "T00:00:00");
  const n = new Date();
  let e = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) e--;
  return e;
}

function setLive(on, texto) {
  const p = $("#live-status");
  p.textContent = texto ?? (on ? "En vivo" : "Sin conexión en vivo");
  p.className = "pill " + (on ? "pill-on" : "pill-off");
}

// ---------- datos de demostración ----------
const DEMO_CAJEROS = [{ id: "c1", nombre: "María Pérez" }, { id: "c2", nombre: "Luis Gómez" }];
const DEMO_ACUDIENTES = ["Ana Rodríguez", "Carlos Vega", "Yesenia Mora", "Jorge Batista", "Dayana Ortiz", "Rigoberto Sánchez"];
const DEMO_ESTUDIANTES = [
  ["Kevin", "Vega", "Quinto A", "2013-03-15"],
  ["Sofía", "Rodríguez", "Séptimo B", "2011-07-02"],
  ["Mateo", "Mora", "Tercero C", "2016-01-20"],
  ["Valeria", "Batista", "Octavo A", "2010-11-09"],
  ["Daniel", "Ortiz", "Sexto B", "2012-05-30"],
  ["Lucía", "Sánchez", "Primero A", "2019-09-12"],
];

function makeDemoTx(i, fecha) {
  const cajero = DEMO_CAJEROS[i % 2];
  const detalles = [{ rubro_nombre: "Asociación", monto: 5, estudiante: null }];
  if (i % 3 === 0) detalles.push({ rubro_nombre: "Banda", monto: 1, estudiante: null });
  if (i % 4 === 0) detalles.push({ rubro_nombre: "Folclore", monto: 1, estudiante: null });
  if (i % 2 === 0) detalles.push({ rubro_nombre: "Basura", monto: 1, estudiante: null });
  if (i % 5 !== 1) {
    const n = 1 + (i % 2);
    for (let k = 0; k < n; k++) {
      const [nombres, apellidos, grado, nac] = DEMO_ESTUDIANTES[(i + k) % DEMO_ESTUDIANTES.length];
      detalles.push({
        rubro_nombre: "Seguro de vida",
        monto: 4.5,
        estudiante: { nombres, apellidos, cedula: `8-${700 + ((i + k) % 6)}-${1000 + i}`, grado, fecha_nacimiento: nac },
      });
    }
  }
  const total = detalles.reduce((s, d) => s + d.monto, 0);
  return { id: "demo-" + i, fecha_hora: fecha, total, cajero_id: cajero.id, cajero: cajero.nombre, acudiente: DEMO_ACUDIENTES[i % DEMO_ACUDIENTES.length], detalles };
}

// Replica en el cliente lo que hacen v_arqueo_caja y v_reporte_seguro.
function derivar(full) {
  const arq = new Map();
  const seguro = [];
  for (const t of full) {
    const fecha = localDate(t.fecha_hora);
    for (const d of t.detalles) {
      const key = `${t.cajero_id}|${fecha}|${d.rubro_nombre}`;
      const r = arq.get(key) || { cajero_id: t.cajero_id, cajero: t.cajero, fecha, rubro_nombre: d.rubro_nombre, total_rubro: 0, cantidad: 0 };
      r.total_rubro += d.monto;
      r.cantidad += 1;
      arq.set(key, r);
      if (d.estudiante && d.rubro_nombre === "Seguro de vida") {
        seguro.push({
          nombres: d.estudiante.nombres,
          apellidos: d.estudiante.apellidos,
          cedula: d.estudiante.cedula,
          grado: d.estudiante.grado,
          edad: edadDe(d.estudiante.fecha_nacimiento),
          fecha_hora: t.fecha_hora,
          monto: d.monto,
        });
      }
    }
  }
  return { arqueo: [...arq.values()], seguro };
}

function aplicarDemo() {
  const full = [...state.demoFull].sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora));
  state.feed = full.map((t) => ({
    id: t.id,
    fecha_hora: t.fecha_hora,
    total: t.total,
    cajero: t.cajero,
    cajero_id: t.cajero_id,
    acudiente: t.acudiente,
    cedula: "",
    detalles: t.detalles.map((d) => ({
      rubro_nombre: d.rubro_nombre,
      monto: d.monto,
      estudiante: d.estudiante ? `${d.estudiante.nombres} ${d.estudiante.apellidos}` : null,
    })),
  }));
  const d = derivar(full);
  state.arqueo = d.arqueo;
  state.seguro = d.seguro;
}

function iniciarDemo() {
  show("#demo-banner", true);
  show("#app", true);
  const ahora = Date.now();
  for (let i = 0; i < 24; i++) state.demoFull.push(makeDemoTx(i, new Date(ahora - i * 23 * 60000).toISOString()));
  state.demoCounter = 24;
  aplicarDemo();
  renderAll();
  setLive(true, "Demo (simulado)");
  // Simula un cobro nuevo cada 25 s para mostrar el efecto de tiempo real.
  setInterval(() => {
    state.demoFull.unshift(makeDemoTx(state.demoCounter++, new Date().toISOString()));
    aplicarDemo();
    renderAll(true);
  }, 25000);
}

// ---------- datos reales (Supabase) ----------
function mapTransaccion(t) {
  return {
    id: t.id,
    fecha_hora: t.fecha_hora,
    total: Number(t.total),
    anulada: !!t.anulada,
    acudiente_id: t.acudiente_id,
    motivo: t.motivo_anulacion ?? "",
    cajero: t.usuarios?.nombre ?? "—",
    cajero_id: t.cajero_id,
    acudiente: t.acudientes ? `${t.acudientes.nombres} ${t.acudientes.apellidos}` : "—",
    cedula: t.acudientes?.cedula ?? "",
    detalles: (t.detalles_transaccion || []).map((d) => ({
      rubro_nombre: d.rubro_nombre,
      monto: Number(d.monto),
      estudiante: d.estudiantes ? `${d.estudiantes.nombres} ${d.estudiantes.apellidos}` : null,
    })),
  };
}

async function cargarReal() {
  const sb = state.sb;
  const [tx, ar, se] = await Promise.all([
    sb.from("transacciones")
      .select(SEL_TX)
      .order("fecha_hora", { ascending: false })
      .limit(300),
    sb.from("v_arqueo_caja").select("*"),
    sb.from("v_reporte_seguro").select("*").order("fecha_hora", { ascending: false }),
  ]);
  for (const r of [tx, ar, se]) if (r.error) throw r.error;

  state.feed = tx.data.map(mapTransaccion);
  state.arqueo = ar.data.map((r) => ({ ...r, total_rubro: Number(r.total_rubro), cantidad: Number(r.cantidad) }));
  // Orden alfabético en español: por nombre y, si empatan, por apellido.
  const ordenEs = new Intl.Collator("es", { sensitivity: "base" });
  state.seguro = se.data
    .map((r) => ({ ...r, monto: Number(r.monto) }))
    .sort((x, y) => ordenEs.compare(x.nombres, y.nombres) || ordenEs.compare(x.apellidos, y.apellidos));
}

// ---------- render ----------
function renderAll(flash = false) {
  renderStats();
  renderFeed(flash);
  renderArqueo();
  renderDesglose();
  renderSeguro();
  renderInforme();
}

function renderStats() {
  const hoy = todayStr();
  const delHoy = state.feed.filter((t) => localDate(t.fecha_hora) === hoy && !t.anulada);
  $("#st-total").textContent = money(delHoy.reduce((s, t) => s + t.total, 0));
  $("#st-count").textContent = delHoy.length;
  $("#st-cajeros").textContent = new Set(delHoy.map((t) => t.cajero_id)).size;
}

function renderFeed(flash) {
  $("#feed").innerHTML = state.feed.slice(0, 100).map((t, i) => `
    <tr class="${flash && i === 0 ? "flash" : ""} ${t.anulada ? "anulada" : ""}">
      <td>${fechaHora(t.fecha_hora)}</td>
      <td>${esc(t.cajero)}</td>
      <td>${esc(t.acudiente)}</td>
      <td>${[...new Set(t.detalles.map((d) => d.rubro_nombre))].map((r) => `<span class="chip">${esc(r)}</span>`).join("")}</td>
      <td class="num">${money(t.total)}</td>
      <td class="num">
        ${t.anulada ? `<span class="badge-anulada" title="${esc(t.motivo)}">ANULADA</span>` : ""}
        ${t.anulada ? "" : `<button class="btn ghost" data-imprimir="${esc(t.id)}">Imprimir</button>`}
        ${t.anulada && !DEMO ? `<button class="btn ghost" data-borrar-acud="${esc(t.acudiente_id)}" data-nombre="${esc(t.acudiente)}">Borrar acudiente</button>` : ""}
        ${t.anulada || DEMO ? "" : `<button class="btn ghost" data-anular="${esc(t.id)}">Anular</button>`}
      </td>
    </tr>`).join("") || `<tr><td colspan="6" class="muted">Sin transacciones todavía.</td></tr>`;
}

async function borrarAcudienteAnulado(idAcudiente, nombre) {
  if (!confirm(`¿Borrar a ${nombre} y todos sus estudiantes de la base?\nSe borran también sus cobros anulados. No se puede deshacer.`)) return;
  const { error } = await state.sb.rpc("borrar_acudiente_sin_cobros", { p_acudiente: idAcudiente });
  if (error) return alert("No se pudo borrar: " + error.message);
  await cargarReal();
  renderAll();
  alert("Acudiente borrado. La terminal lo dejará de mostrar al sincronizar.");
}

async function anularCobro(id) {
  const t = state.feed.find((x) => x.id === id);
  if (!t || t.anulada) return;
  const motivo = prompt(`Anular el cobro de ${t.acudiente} por ${money(t.total)}.\nEscribe el motivo (el cobro queda registrado como anulado):`);
  if (motivo === null) return;
  if (motivo.trim().length < 3) return alert("Escribe un motivo de al menos 3 caracteres.");
  const { error } = await state.sb.rpc("anular_cobro", { p_id: id, p_motivo: motivo });
  if (error) return alert("No se pudo anular: " + error.message);
  await cargarReal();
  renderAll();
  if (t.acudiente_id && confirm(`¿Borrar también al acudiente ${t.acudiente} y sus estudiantes de la base?\nSolo se hace si no tienen otros cobros válidos. Los cobros anulados se eliminan junto con ellos.`)) {
    const { error: e2 } = await state.sb.rpc("borrar_acudiente_sin_cobros", { p_acudiente: t.acudiente_id });
    if (e2) return alert("No se pudo borrar: " + e2.message);
    await cargarReal();
    renderAll();
    alert("Acudiente y estudiantes borrados. La terminal dejará de mostrarlos al sincronizar.");
  }
}

function reciboDeTransaccion(t) {
  const cajero = state.usuarios.find((u) => u.id === t.cajero_id);
  return {
    numero: t.id.slice(0, 8).toUpperCase(),
    fecha: new Date(t.fecha_hora).toLocaleString("es-PA"),
    cajero: t.cajero,
    firma_url: cajero?.firma_url || null,
    acudiente: t.acudiente,
    cedulaAcudiente: t.cedula,
    asociacion: state.asociacion ? { nombre: state.asociacion.nombre, logo_url: state.asociacion.logo_url } : null,
    lineas: t.detalles.map((d) => ({
      rubro_nombre: d.rubro_nombre,
      persona: d.estudiante || null,
      etiqueta: d.estudiante ? `${d.rubro_nombre} – ${d.estudiante}` : d.rubro_nombre,
      monto: d.monto,
    })),
    total: t.total,
  };
}

// Todos los estudiantes del acudiente (pague o no el seguro), con grado.
async function estudiantesDeAcudiente(idAcudiente) {
  if (!idAcudiente || DEMO) return [];
  const { data, error } = await state.sb.from("estudiantes")
    .select("nombres,apellidos,grado").eq("acudiente_id", idAcudiente).order("nombres");
  if (error) throw error;
  return data.map((e) => ({ nombre: `${e.nombres} ${e.apellidos}`, grado: e.grado }));
}

async function imprimirFactura(id) {
  const t = state.feed.find((x) => x.id === id) || state.historial.find((x) => x.id === id);
  if (!t || t.anulada) return;
  // Se abre la pestaña antes de generar el PDF para que el navegador no la bloquee.
  const ventana = window.open("", "_blank");
  try {
    const recibo = reciboDeTransaccion(t);
    recibo.estudiantes = await estudiantesDeAcudiente(t.acudiente_id);
    const doc = await window.generarReciboPdf(recibo);
    ventana.location = doc.output("bloburl");
  } catch (err) {
    console.error(err);
    ventana?.close();
    alert("No se pudo generar la factura: " + err.message);
  }
}

// Suma por rubro (en el orden configurado por la asociación).
function agruparRubros(filas) {
  // Nombres de rubros: los configurados (en su orden) más cualquiera que aparezca en los cobros.
  // Rubros activos siempre; desactivados solo si tienen cobros en el período (para que los totales cuadren).
  const configurados = [...state.precios]
    .filter((p) => p.activo !== false)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
    .map((p) => p.rubro_nombre);
  const nombres = [...new Set([...configurados, ...filas.map((r) => r.rubro_nombre)])];
  return nombres.map((nombre) => {
    const xs = filas.filter((r) => r.rubro_nombre === nombre);
    return {
      nombre,
      cantidad: xs.reduce((s, r) => s + Number(r.cantidad), 0),
      total: xs.reduce((s, r) => s + Number(r.total_rubro), 0),
    };
  });
}

const filasRubro = (rs) => rs.map((r) => `<tr><td>${esc(r.nombre)}</td><td class="num">${r.cantidad}</td><td class="num">${money(r.total)}</td></tr>`).join("");

function renderArqueo() {
  const fInput = $("#arq-fecha");
  if (!fInput.value) fInput.value = todayStr();
  const sel = $("#arq-cajero");
  const actual = sel.value;
  const cajeros = [...new Map(state.arqueo.map((r) => [r.cajero_id, r.cajero])).entries()];
  sel.innerHTML = `<option value="">Todos los cajeros</option>` + cajeros.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join("");
  sel.value = actual;

  const fecha = fInput.value;
  const cid = sel.value;
  const filas = state.arqueo.filter((r) => r.fecha === fecha && (!cid || r.cajero_id === cid));
  const porRubro = agruparRubros(filas);
  $("#arq-rubros").innerHTML = filasRubro(porRubro);
  $("#arq-total").textContent = money(porRubro.reduce((s, r) => s + r.total, 0));

  const porCajero = new Map();
  for (const r of filas) {
    const c = porCajero.get(r.cajero_id) || { nombre: r.cajero, cantidad: 0, total: 0 };
    c.cantidad += Number(r.cantidad);
    c.total += Number(r.total_rubro);
    porCajero.set(r.cajero_id, c);
  }
  $("#arq-cajeros").innerHTML = [...porCajero.values()]
    .map((c) => `<tr><td>${esc(c.nombre)}</td><td class="num">${c.cantidad}</td><td class="num">${money(c.total)}</td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">Sin cobros en esta fecha.</td></tr>`;
}

function renderDesglose() {
  const d = $("#des-desde");
  const h = $("#des-hasta");
  if (!d.value) { const n = new Date(); d.value = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-01`; }
  if (!h.value) h.value = todayStr();
  const filas = state.arqueo.filter((r) => r.fecha >= d.value && r.fecha <= h.value);
  const porRubro = agruparRubros(filas);
  $("#des-cards").innerHTML = porRubro.map((r) =>
    `<div class="card rubro"><span>${esc(r.nombre)}</span><strong>${money(r.total)}</strong><small>${r.cantidad} cobros</small></div>`).join("");
  $("#des-tabla").innerHTML = filasRubro(porRubro);
  $("#des-total").textContent = money(porRubro.reduce((s, r) => s + r.total, 0));
}

function segFiltrados() {
  const termino = ($("#seg-buscar")?.value || "").trim().toLowerCase();
  if (!termino) return state.seguro;
  const palabras = termino.split(/\s+/);
  return state.seguro.filter((x) => {
    const texto = `${x.nombres} ${x.apellidos} ${x.cedula ?? ""} ${x.grado ?? ""}`.toLowerCase();
    return palabras.every((p) => texto.includes(p));
  });
}

function renderSeguro() {
  const filtrados = segFiltrados();
  $("#seg-count").textContent = filtrados.length === state.seguro.length
    ? `${state.seguro.length} pagos de seguro de vida`
    : `${filtrados.length} de ${state.seguro.length} pagos`;
  $("#seg-tabla").innerHTML = filtrados.map((s) => `
    <tr>
      <td>${esc(s.nombres)}</td>
      <td>${esc(s.apellidos)}</td>
      <td>${esc(s.cedula)}</td>
      <td>${esc(s.grado)}</td>
      <td class="num">${esc(s.edad)}</td>
      <td>${s.fecha_nacimiento ? esc(s.fecha_nacimiento) : ""}</td>
      <td>${fechaHora(s.fecha_hora)}</td>
      <td class="num">${money(s.monto)}</td>
    </tr>`).join("") || `<tr><td colspan="8" class="muted">Sin resultados.</td></tr>`;
}

// Excel y PDF: solo datos del estudiante (sin fecha de pago ni monto); respetan la búsqueda.
function exportarSeguroExcel() {
  const cab = ["Nombres", "Apellidos", "Cédula", "Grado", "Fecha de nacimiento", "Edad"];
  const filas = segFiltrados().map((s) => [s.nombres, s.apellidos, s.cedula ?? "", s.grado, s.fecha_nacimiento ?? "", s.edad ?? ""]);
  const hoja = XLSX.utils.aoa_to_sheet([cab, ...filas]);
  hoja["!cols"] = [{ wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 8 }];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, "Seguro de vida");
  XLSX.writeFile(libro, `seguro-vida-${todayStr()}.xlsx`);
}

function exportarSeguroPdf() {
  const { jsPDF } = window.jspdf;
  const filtrados = segFiltrados();
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(47, 93, 58);
  doc.text("Reporte de seguro de vida", 40, 40);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(`${state.asociacion?.nombre || "Asociación"} · Generado ${new Date().toLocaleString("es-PA")} · ${filtrados.length} estudiantes`, 40, 58);
  doc.autoTable({
    startY: 70,
    head: [["Nombres", "Apellidos", "Cédula", "Grado", "Fecha de nacimiento", "Edad"]],
    body: filtrados.map((s) => [s.nombres, s.apellidos, s.cedula ?? "", s.grado, s.fecha_nacimiento ?? "", s.edad ?? ""]),
    headStyles: { fillColor: [47, 93, 58] },
    styles: { fontSize: 9 },
  });
  doc.save(`seguro-vida-${todayStr()}.pdf`);
}

// ---------- historial de cobros (búsqueda en la base) ----------
async function buscarHistorial() {
  const termino = ($("#hist-buscar").value || "").trim();
  if (!termino) {
    state.historial = [];
    $("#hist-count").textContent = "Escribe un nombre o una cédula del acudiente para buscar.";
    return renderHistorial();
  }
  if (DEMO) return;
  let q = state.sb.from("transacciones").select(SEL_TX.replace("acudientes(", "acudientes!inner("));
  for (const palabra of termino.replace(/[,()*%]/g, " ").split(/\s+/).filter(Boolean)) {
    q = q.or(`cedula.ilike.*${palabra}*,nombres.ilike.*${palabra}*,apellidos.ilike.*${palabra}*`, { foreignTable: "acudientes" });
  }
  const { data, error } = await q.order("fecha_hora", { ascending: false }).limit(100);
  if (error) return setMsg("#hist-count", "No se pudo buscar: " + error.message, true);
  state.historial = data.map(mapTransaccion);
  renderHistorial();
}

function renderHistorial() {
  $("#hist-tabla").innerHTML = state.historial.map((t) => `
    <tr class="${t.anulada ? "anulada" : ""}">
      <td>${fechaHora(t.fecha_hora)}</td>
      <td>${esc(t.cajero)}</td>
      <td>${esc(t.acudiente)}</td>
      <td>${esc(t.cedula)}</td>
      <td>${[...new Set(t.detalles.map((d) => d.rubro_nombre))].map((r) => `<span class="chip">${esc(r)}</span>`).join("")}</td>
      <td class="num">${money(t.total)}</td>
      <td class="num">
        ${t.anulada ? `<span class="badge-anulada" title="${esc(t.motivo)}">ANULADA</span>` : `<button class="btn ghost" data-imprimir="${esc(t.id)}">Imprimir</button>`}
      </td>
    </tr>`).join("");
  if (state.historial.length) $("#hist-count").textContent = `${state.historial.length} cobros encontrados`;
  else if ($("#hist-buscar").value.trim()) $("#hist-count").textContent = "No se encontraron cobros con esa búsqueda.";
}

// ---------- informe general ----------
function renderInforme() {
  const porRubro = agruparRubros(state.arqueo);
  $("#inf-tabla").innerHTML = filasRubro(porRubro) || `<tr><td colspan="3" class="muted">Sin cobros registrados.</td></tr>`;
  $("#inf-cantidad").textContent = porRubro.reduce((s, r) => s + r.cantidad, 0);
  $("#inf-total").textContent = money(porRubro.reduce((s, r) => s + r.total, 0));
  pintarQR();
}

// Enlace público del informe: el mismo dominio desde el que se abre el dashboard.
// Solo en localhost (pruebas) se usa el dominio público fijo, porque los padres no pueden abrir localhost.
const URL_PUBLICA_PRUEBAS = "https://primal-aqua-chinchilla-23.hostingersite.com";
function urlInformePublico() {
  const base = location.hostname === "localhost" ? URL_PUBLICA_PRUEBAS : location.origin;
  return `${base}/informe/?t=${state.asociacion?.token_informe}`;
}

function pintarQR() {
  if (DEMO || !state.asociacion?.token_informe || !window.QRCode) return;
  const url = urlInformePublico();
  QRCode.toCanvas($("#qr-canvas"), url, { width: 200, margin: 1 }, (err) => {
    if (err) console.error(err);
  });
  $("#qr-link").href = url;
  $("#qr-link").textContent = url;
}

// QR en alta resolución (para imprimir o enviar)
async function qrPng() {
  return QRCode.toDataURL(urlInformePublico(), { width: 600, margin: 2 });
}

async function descargarQR() {
  if (!window.QRCode) return setMsg("#inf-msg", "El generador de QR no cargó. Revisa la conexión.", true);
  const a = document.createElement("a");
  a.href = await qrPng();
  a.download = `qr-informe-${state.asociacion?.nombre ? state.asociacion.nombre.replace(/\s+/g, "-").slice(0, 40) : "asociacion"}.png`;
  a.click();
}

// En el celular comparte la imagen del QR con WhatsApp; en la computadora descarga el PNG y abre WhatsApp con el enlace.
async function enviarQRWhatsapp() {
  if (!window.QRCode) return setMsg("#inf-msg", "El generador de QR no cargó. Revisa la conexión.", true);
  const url = urlInformePublico();
  const texto = `Informe general de recaudación de ${state.asociacion?.nombre || "la asociación"}: ${url}`;
  const blob = await (await fetch(await qrPng())).blob();
  const archivo = new File([blob], "qr-informe.png", { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], text: texto, title: "Informe general" });
      return;
    } catch (err) {
      if (err.name === "AbortError") return;
    }
  }
  await descargarQR();
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank");
  setMsg("#inf-msg", "Se descargó el QR. Adjúntalo en WhatsApp junto con el enlace que se abrió.");
}

async function regenerarEnlace() {
  if (!confirm("¿Cambiar el enlace? El QR anterior dejará de funcionar y tendrás que compartir el nuevo.")) return;
  const { error } = await state.sb.from("asociaciones").update({ token_informe: crypto.randomUUID() }).eq("id", state.asociacionId);
  if (error) return setMsg("#inf-msg", "No se pudo cambiar: " + error.message, true);
  await cargarAsociacion();
  setMsg("#inf-msg", "Enlace cambiado. Imprime o comparte el QR nuevo.");
}

// PDF del informe general (solo dashboard del administrador): logo, datos y firmas del presidente y tesorero.
async function construirInformePdf() {
  const { jsPDF } = window.jspdf;
  const a = state.asociacion || {};
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const porRubro = agruparRubros(state.arqueo);
  const total = porRubro.reduce((s, r) => s + r.total, 0);

  try {
    const logo = await _cargarLogo(a.logo_url || LOGO_DEFECTO);
    doc.addImage(logo, "PNG", 40, 30, 70, 70);
  } catch (err) { console.warn("logo no disponible", err); }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(47, 93, 58);
  doc.text((a.nombre || NOMBRE_DEFECTO).toUpperCase(), 124, 52, { maxWidth: 440 });
  doc.setFontSize(11);
  doc.text("Informe general de recaudación", 124, 72);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(`Todas las fechas · Generado ${new Date().toLocaleString("es-PA")} · Cobros anulados excluidos`, 124, 88);

  doc.autoTable({
    startY: 120,
    head: [[{ content: "Rubro", styles: { halign: "left" } }, { content: "Cobros", styles: { halign: "right" } }, { content: "Monto bruto", styles: { halign: "right" } }]],
    body: porRubro.map((r) => [r.nombre, String(r.cantidad), money(r.total)]),
    foot: [[{ content: "Total recaudado", colSpan: 2, styles: { halign: "left" } }, { content: money(total), styles: { halign: "right" } }]],
    headStyles: { fillColor: [47, 93, 58] },
    footStyles: { fillColor: [240, 236, 220], textColor: [47, 93, 58], fontStyle: "bold" },
    styles: { fontSize: 10 },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
  });

  // Firmas al pie de la página
  const y = 560;
  const firmar = async (url, nombre, cargo, x) => {
    if (url) {
      try {
        const img = await _cargarLogo(url);
        doc.addImage(img, img.startsWith("data:image/jpeg") ? "JPEG" : "PNG", x + 20, y - 62, 170, 56);
      } catch (err) { console.warn("firma no disponible", err); }
    }
    doc.setDrawColor(90);
    doc.line(x, y, x + 210, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(40);
    doc.text(nombre || "________________________", x + 105, y + 16, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(cargo, x + 105, y + 30, { align: "center" });
  };
  await firmar(a.presidente_firma_url, a.presidente_nombre, "Presidente(a) de la Asociación", 60);
  await firmar(a.tesorero_firma_url, a.tesorero_nombre, "Tesorero(a) de la Asociación", 340);

  return doc;
}

async function descargarInformePdf() {
  const doc = await construirInformePdf();
  doc.save(`informe-general-${todayStr()}.pdf`);
}

// Cuenta de consulta: solo vista previa del PDF (sin tabla ni QR).
async function mostrarVistaPreviaInforme() {
  try {
    const doc = await construirInformePdf();
    $("#inf-preview").src = doc.output("bloburl");
    show("#inf-vista", true);
  } catch (err) {
    console.error(err);
    setMsg("#inf-msg", "No se pudo generar la vista previa: " + err.message, true);
  }
}

// PDF del arqueo de caja (solo dashboard del administrador): fecha y cajero del filtro actual, con la firma del cajero.
async function descargarArqueoPdf() {
  const { jsPDF } = window.jspdf;
  const fecha = $("#arq-fecha").value || todayStr();
  const cid = $("#arq-cajero").value;
  const filas = state.arqueo.filter((r) => r.fecha === fecha && (!cid || r.cajero_id === cid));
  if (!filas.length) return setMsg("#arq-msg", "No hay cobros para esa fecha y cajero.", true);

  const porRubro = agruparRubros(filas);
  const total = porRubro.reduce((s, r) => s + r.total, 0);
  const cajero = state.usuarios.find((u) => u.id === cid);
  const a = state.asociacion || {};
  const [anio, mes, dia] = fecha.split("-");
  const doc = new jsPDF({ unit: "pt", format: "letter" });

  try {
    const logo = await _cargarLogo(a.logo_url || LOGO_DEFECTO);
    doc.addImage(logo, "PNG", 40, 30, 70, 70);
  } catch (err) { console.warn("logo no disponible", err); }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(47, 93, 58);
  doc.text((a.nombre || NOMBRE_DEFECTO).toUpperCase(), 124, 52, { maxWidth: 440 });
  doc.setFontSize(11);
  doc.text("Arqueo de caja", 124, 72);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(`Fecha: ${dia}/${mes}/${anio} · Cajero: ${cajero ? cajero.nombre : "Todos los cajeros"} · Generado ${new Date().toLocaleString("es-PA")}`, 124, 88);

  doc.autoTable({
    startY: 120,
    head: [[{ content: "Rubro", styles: { halign: "left" } }, { content: "Cobros", styles: { halign: "right" } }, { content: "Monto", styles: { halign: "right" } }]],
    body: porRubro.map((r) => [r.nombre, String(r.cantidad), money(r.total)]),
    foot: [[{ content: "Efectivo a entregar", colSpan: 2, styles: { halign: "left" } }, { content: money(total), styles: { halign: "right" } }]],
    headStyles: { fillColor: [47, 93, 58] },
    footStyles: { fillColor: [240, 236, 220], textColor: [47, 93, 58], fontStyle: "bold" },
    styles: { fontSize: 10 },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
  });

  // Firma del cajero al pie
  const y = 560;
  const x = 60;
  let aviso = "";
  if (!cajero) {
    aviso = "PDF sin firma: elige un cajero en el filtro para incluir su firma.";
  } else if (!cajero.firma_url) {
    aviso = `PDF sin firma: ${cajero.nombre} no tiene firma cargada. Súbela en la pestaña Cajeros.`;
  } else {
    try {
      const img = await _cargarLogo(cajero.firma_url);
      doc.addImage(img, img.startsWith("data:image/jpeg") ? "JPEG" : "PNG", x + 20, y - 62, 170, 56);
    } catch (err) {
      console.warn("firma no disponible", err);
      aviso = "No se pudo cargar la firma del cajero. Revisa la conexión y vuelve a intentar.";
    }
  }
  doc.setDrawColor(90);
  doc.line(x, y, x + 210, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(40);
  doc.text(cajero ? cajero.nombre : "________________________", x + 105, y + 16, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Firma del cajero", x + 105, y + 30, { align: "center" });

  doc.save(`arqueo-${fecha}${cajero ? "-" + cajero.nombre.replace(/\s+/g, "-") : ""}.pdf`);
  if (aviso) setMsg("#arq-msg", aviso, true);
  else setMsg("#arq-msg", "PDF generado con la firma del cajero.");
}

// Nombres y firmas del presidente y tesorero (los carga el administrador de la asociación)
async function subirFirmaDirectiva(archivo, cargo) {
  const ruta = `${state.asociacionId}/${cargo}.png`;
  const { error } = await state.sb.storage.from("firmas").upload(ruta, archivo, { upsert: true, contentType: archivo.type });
  if (error) throw error;
  return `${state.sb.storage.from("firmas").getPublicUrl(ruta).data.publicUrl}?v=${Date.now()}`;
}

async function guardarFirmasAsociacion(e) {
  e.preventDefault();
  try {
    const cambios = {
      presidente_nombre: $("#ma-pres-nombre").value.trim() || null,
      tesorero_nombre: $("#ma-tes-nombre").value.trim() || null,
    };
    const fp = $("#ma-pres-firma").files[0];
    const ft = $("#ma-tes-firma").files[0];
    if (fp) cambios.presidente_firma_url = await subirFirmaDirectiva(fp, "presidente");
    if (ft) cambios.tesorero_firma_url = await subirFirmaDirectiva(ft, "tesorero");
    const { error } = await state.sb.from("asociaciones").update(cambios).eq("id", state.asociacionId);
    if (error) throw error;
    await cargarAsociacion();
    setMsg("#ma-msg", "Firmas guardadas. Aparecerán en el informe general en PDF.");
  } catch (err) {
    setMsg("#ma-msg", "No se pudieron guardar las firmas: " + (err.message || err), true);
  }
}

// ---------- precios y rubros de la asociación ----------
async function cargarPrecios() {
  if (DEMO) return;
  const { data, error } = await state.sb.from("configuracion_precios")
    .select("id,rubro_nombre,monto,tipo,activo,orden").order("orden").order("rubro_nombre");
  if (error) throw error;
  state.precios = data.map((p) => ({ ...p, monto: Number(p.monto) }));
  renderPrecios();
  // Arqueo y desglose usan la lista de rubros: se actualizan al cambiarla.
  renderArqueo();
  renderDesglose();
}

function renderPrecios() {
  $("#pr-tabla").innerHTML = state.precios.map((p) => `
    <tr class="${p.activo ? "" : "anulada"}" data-id="${esc(p.id)}">
      <td>${esc(p.rubro_nombre)}</td>
      <td class="num"><input type="number" step="0.01" min="0" data-f="monto" value="${p.monto}" style="width:110px"></td>
      <td><select data-f="tipo"><option ${p.tipo === "Familiar" ? "selected" : ""}>Familiar</option><option ${p.tipo === "Estudiante" ? "selected" : ""}>Estudiante</option></select></td>
      <td class="num"><input type="number" data-f="orden" value="${p.orden ?? 0}" style="width:70px"></td>
      <td>${p.activo ? "Activo" : "Inactivo"}</td>
      <td class="num">
        <button class="btn primary" data-guardar="${esc(p.id)}">Guardar</button>
        <button class="btn ghost" data-activo="${esc(p.id)}" data-valor="${p.activo}">${p.activo ? "Desactivar" : "Activar"}</button>
      </td>
    </tr>`).join("") || `<tr><td colspan="6" class="muted">Sin rubros configurados.</td></tr>`;
}

async function guardarFila(tr) {
  const monto = Number(tr.querySelector('[data-f="monto"]').value);
  const tipo = tr.querySelector('[data-f="tipo"]').value;
  const orden = Number(tr.querySelector('[data-f="orden"]').value || 0);
  if (!(monto >= 0)) return setMsg("#pr-msg", "El monto no puede ser negativo.", true);
  const { error } = await state.sb.from("configuracion_precios").update({ monto, tipo, orden }).eq("id", tr.dataset.id);
  if (error) return setMsg("#pr-msg", "No se pudo guardar: " + error.message, true);
  setMsg("#pr-msg", "Cambios guardados. Los cobros nuevos usarán estos valores.");
  await cargarPrecios();
}

async function cambiarActivo(id, activoActual) {
  const { error } = await state.sb.from("configuracion_precios").update({ activo: !activoActual }).eq("id", id);
  if (error) return setMsg("#pr-msg", "No se pudo cambiar: " + error.message, true);
  await cargarPrecios();
}

async function crearPrecio(e) {
  e.preventDefault();
  const nombre = $("#pr-nombre").value.trim();
  const monto = Number($("#pr-monto").value);
  if (!nombre) return setMsg("#pr-msg", "Escribe el nombre del rubro.", true);
  if (!(monto >= 0)) return setMsg("#pr-msg", "Escribe un monto válido.", true);
  const { error } = await state.sb.from("configuracion_precios").insert({
    rubro_nombre: nombre, monto, tipo: $("#pr-tipo").value, orden: Number($("#pr-orden").value || 0), activo: true,
  });
  if (error) return setMsg("#pr-msg", error.code === "23505" ? "Ya existe un rubro con ese nombre." : "No se pudo agregar: " + error.message, true);
  e.target.reset();
  $("#pr-orden").value = "10";
  setMsg("#pr-msg", `Rubro "${nombre}" agregado.`);
  await cargarPrecios();
}

// ---------- asociaciones (multi-asociación) ----------
const LOGO_DEFECTO = "../assets/logo-apf-de-cobros.png";
const NOMBRE_DEFECTO = "Aplicación POS Asociación";

function pintarAsociacion() {
  const a = state.asociacion;
  $("#nombre-asoc").textContent = a?.nombre || NOMBRE_DEFECTO;
  $("#logo-asoc").src = a?.logo_url || LOGO_DEFECTO;
  if (a) {
    $("#ma-nombre").value = a.nombre;
    $("#ma-pres-nombre").value = a.presidente_nombre || "";
    $("#ma-tes-nombre").value = a.tesorero_nombre || "";
  }
  pintarQR();
}

async function cargarAsociacion() {
  if (!state.asociacionId) return;
  const { data, error } = await state.sb.from("asociaciones")
    .select("id,nombre,logo_url,token_informe,presidente_nombre,presidente_firma_url,tesorero_nombre,tesorero_firma_url")
    .eq("id", state.asociacionId).maybeSingle();
  if (!error && data) state.asociacion = data;
  pintarAsociacion();
}

async function cargarAsociaciones() {
  const { data, error } = await state.sb.from("asociaciones").select("id,nombre,activa").order("nombre");
  if (error) throw error;
  state.asociaciones = data;
  $("#asoc-tabla").innerHTML = data.map((a) => `<tr>
      <td>${a.logo_url ? `<img src="${esc(a.logo_url)}" alt="" style="height:32px;vertical-align:middle;margin-right:8px">` : ""}${esc(a.nombre)}</td>
      <td>${a.activa ? "Activa" : "Inactiva"}</td>
      <td class="num">
        <input type="file" accept="image/png,image/jpeg" data-logo-de="${esc(a.id)}" style="min-width:0;width:200px">
        <button class="btn ghost" data-subir-logo="${esc(a.id)}">Subir logo</button>
      </td>
    </tr>`).join("")
    || `<tr><td colspan="3" class="muted">Sin asociaciones.</td></tr>`;
  $("#aa-asoc").innerHTML = data.map((a) => `<option value="${esc(a.id)}">${esc(a.nombre)}</option>`).join("");
}

// Sube el logo al bucket "logos" en la carpeta de la asociación y devuelve su URL pública.
async function subirLogo(file, asociacionId) {
  const ruta = `${asociacionId}/logo.png`;
  const { error } = await state.sb.storage.from("logos").upload(ruta, file, { upsert: true, contentType: file.type });
  if (error) throw error;
  const { data } = state.sb.storage.from("logos").getPublicUrl(ruta);
  return `${data.publicUrl}?v=${Date.now()}`;
}

function setMsg(sel, texto, err = false) {
  const p = $(sel);
  p.textContent = texto;
  p.style.color = err ? "#a33" : "#1d6b32";
}

async function guardarMiAsociacion(e) {
  e.preventDefault();
  const nombre = $("#ma-nombre").value.trim();
  const archivo = $("#ma-logo").files[0];
  if (!nombre) return setMsg("#ma-msg", "Escribe el nombre.", true);
  try {
    const cambios = { nombre };
    if (archivo) cambios.logo_url = await subirLogo(archivo, state.asociacionId);
    const { error } = await state.sb.from("asociaciones").update(cambios).eq("id", state.asociacionId);
    if (error) throw error;
    await cargarAsociacion();
    setMsg("#ma-msg", "Asociación actualizada. Las facturas nuevas usarán estos datos.");
  } catch (err) {
    setMsg("#ma-msg", "No se pudo guardar: " + err.message, true);
  }
}

async function crearAsociacion(e) {
  e.preventDefault();
  const nombre = $("#asoc-nombre").value.trim();
  const archivo = $("#asoc-logo").files[0];
  if (!nombre) return setMsg("#asoc-msg", "Escribe el nombre.", true);
  try {
    const slug = nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Date.now().toString(36);
    const { data, error } = await state.sb.from("asociaciones").insert({ nombre, slug }).select("id").single();
    if (error) throw error;
    if (archivo) {
      const url = await subirLogo(archivo, data.id);
      const { error: e2 } = await state.sb.from("asociaciones").update({ logo_url: url }).eq("id", data.id);
      if (e2) throw e2;
    }
    e.target.reset();
    await cargarAsociaciones();
    setMsg("#asoc-msg", "Asociación creada con precios por defecto. Ahora crea su administrador.");
  } catch (err) {
    setMsg("#asoc-msg", "No se pudo crear: " + err.message, true);
  }
}

async function crearAdminAsociacion(e) {
  e.preventDefault();
  setMsg("#aa-msg", "Creando administrador…");
  const { error } = await state.sb.functions.invoke("crear-cajero", {
    body: {
      rol: "admin",
      asociacion_id: $("#aa-asoc").value,
      nombre: $("#aa-nombre").value,
      email: $("#aa-email").value,
      password: $("#aa-pass").value,
    },
  });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
    return setMsg("#aa-msg", "No se pudo crear: " + msg, true);
  }
  e.target.reset();
  setMsg("#aa-msg", "Administrador creado. Ya puede entrar al dashboard de su asociación.");
}

// ---------- autenticación y tiempo real (modo Supabase) ----------
function mostrarLogin(msg = "") {
  show("#login", true);
  show("#app", false);
  show("#logout", false);
  $("#login-msg").textContent = msg;
}

async function entrar(user) {
  const { data, error } = await state.sb.from("usuarios").select("rol,activo,asociacion_id").eq("id", user.id).maybeSingle();
  // Un fallo de conexión no es un rechazo: se conserva la sesión y se pide reintentar.
  if (error) return mostrarLogin("No se pudo verificar la cuenta por un problema de conexión. Recarga la página; tu sesión sigue guardada.");
  if (!data || !["admin", "superadmin", "consulta"].includes(data.rol) || !data.activo) {
    await state.sb.auth.signOut();
    return mostrarLogin("Esta cuenta no tiene permisos de administrador.");
  }
  show("#login", false);
  show("#app", true);
  show("#logout", true);
  state.userId = user.id;
  state.esSuperadmin = data.rol === "superadmin";
  state.asociacionId = data.asociacion_id;

  if (data.rol === "consulta") {
    // Consulta (administración del plantel): solo lectura de seguro, informe, padres y búsqueda.
    const visibles = ["seguro", "informe", "padres", "buscar"];
    document.querySelectorAll("#app .tab").forEach((b) => b.classList.toggle("hidden", !visibles.includes(b.dataset.tab)));
    document.querySelectorAll("#app .tabpanel").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-seguro"));
    document.querySelectorAll("#app .tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === "seguro"));
    show(".stats", false);
    show("#live-status", false);
    document.body.classList.add("modo-consulta");
    await cargarAsociacion();
    await cargarPrecios();
    await cargarReal();
    renderAll();
    await mostrarVistaPreviaInforme();
    return;
  }

  if (state.esSuperadmin) {
    // Superadministrador: solo gestiona asociaciones y sus administradores.
    document.querySelectorAll("#app .tab").forEach((b) => b.classList.toggle("hidden", b.dataset.tab !== "asociaciones"));
    document.querySelectorAll("#app .tabpanel").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-asociaciones"));
    document.querySelectorAll("#app .tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === "asociaciones"));
    show(".stats", false);
    show("#live-status", false); // no hay monitoreo en vivo para el superadministrador
    await cargarAsociacion();
    await cargarAsociaciones();
    return;
  }

  show("#tab-btn-asoc", false);
  show("#tab-btn-cajeros", true);
  show("#tab-btn-precios", true);
  show("#mi-asoc-card", true);
  await cargarAsociacion();
  await cargarPrecios();
  await cargarReal();
  await cargarUsuarios();
  renderAll();
  renderCajeros();
  state.sb.channel("transacciones-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "transacciones" }, async () => {
      await cargarReal();
      renderAll(true);
    })
    .subscribe((status) => setLive(status === "SUBSCRIBED"));
}

async function onLogin(e) {
  e.preventDefault();
  const { error } = await state.sb.auth.signInWithPassword({
    email: $("#email").value.trim(),
    password: $("#password").value,
  });
  if (error) return mostrarLogin(`No se pudo iniciar sesión: ${error.message}`);
  const { data: { user } } = await state.sb.auth.getUser();
  await entrar(user);
}

async function iniciarReal() {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  state.sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  $("#login-form").addEventListener("submit", onLogin);
  $("#logout").addEventListener("click", async () => {
    await state.sb.auth.signOut();
    location.reload();
  });
  const { data } = await state.sb.auth.getSession();
  if (data.session) await entrar(data.session.user);
  else mostrarLogin();
}

// ---------- gestión de cajeros ----------
async function cargarUsuarios() {
  const { data, error } = await state.sb.from("usuarios").select("id,nombre,rol,activo,firma_url").order("nombre");
  if (error) throw error;
  state.usuarios = data;
}

function setCajMsg(texto, err = false) {
  const p = $("#caj-msg");
  p.textContent = texto;
  p.style.color = err ? "#a33" : "#1d6b32";
}

function renderCajeros() {
  const tb = $("#caj-tabla");
  if (DEMO) {
    tb.innerHTML = `<tr><td colspan="5" class="muted">Disponible cuando el dashboard esté conectado a Supabase.</td></tr>`;
    return;
  }
  tb.innerHTML = state.usuarios.map((u) => {
    const accion = u.id === state.userId
      ? `<span class="muted">Tú</span>`
      : `<button class="btn ghost" data-toggle="${esc(u.id)}" data-activo="${u.activo}">${u.activo ? "Desactivar" : "Activar"}</button>
         <button class="btn ghost" data-borrar="${esc(u.id)}" data-nombre="${esc(u.nombre)}" style="color:#8a1c1c">Borrar</button>`;
    const firma = u.rol !== "cajero"
      ? `<span class="muted">—</span>`
      : `${u.firma_url ? `<img src="${esc(u.firma_url)}" alt="Firma" style="height:36px;vertical-align:middle;margin-right:6px">` : `<span class="muted">Sin firma</span>`}
         <input type="file" accept="image/png,image/jpeg" data-firma-input="${esc(u.id)}" style="width:150px;min-width:0">
         <button class="btn ghost" data-firma-de="${esc(u.id)}">Subir firma</button>`;
    return `<tr>
      <td>${esc(u.nombre)}</td>
      <td>${esc(u.rol)}</td>
      <td>${u.activo ? "Activo" : "Inactivo"}</td>
      <td>${firma}</td>
      <td class="num">${accion}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="5" class="muted">Sin usuarios.</td></tr>`;
}

async function crearCajero(e) {
  e.preventDefault();
  if (DEMO) return setCajMsg("Conecta el dashboard a Supabase para crear cajeros.", true);
  setCajMsg("Creando cajero…");
  const { error } = await state.sb.functions.invoke("crear-cajero", {
    body: {
      nombre: $("#caj-nombre").value,
      email: $("#caj-email").value,
      password: $("#caj-pass").value,
      rol: $("#caj-rol").value,
    },
  });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
    return setCajMsg("No se pudo crear: " + msg, true);
  }
  e.target.reset();
  setCajMsg("Cajero creado. Entrégale el correo y la contraseña temporal.");
  await cargarUsuarios();
  renderCajeros();
}

// ---------- arranque ----------
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tabpanel").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-" + b.dataset.tab));
}));
["#arq-fecha", "#arq-cajero"].forEach((s) => $(s).addEventListener("input", renderArqueo));
["#des-desde", "#des-hasta"].forEach((s) => $(s).addEventListener("input", renderDesglose));
$("#seg-excel").addEventListener("click", exportarSeguroExcel);
$("#seg-pdf").addEventListener("click", exportarSeguroPdf);
$("#feed").addEventListener("click", (e) => {
  const b = e.target.closest("[data-imprimir]");
  if (b) imprimirFactura(b.dataset.imprimir);
  const a = e.target.closest("[data-anular]");
  if (a) anularCobro(a.dataset.anular);
  const ba = e.target.closest("[data-borrar-acud]");
  if (ba) borrarAcudienteAnulado(ba.dataset.borrarAcud, ba.dataset.nombre);
});
$("#cajero-form").addEventListener("submit", crearCajero);
$("#mi-asoc-form").addEventListener("submit", guardarMiAsociacion);
$("#pr-form").addEventListener("submit", crearPrecio);
$("#asoc-tabla").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-subir-logo]");
  if (!b) return;
  const id = b.dataset.subirLogo;
  const archivo = document.querySelector(`[data-logo-de="${id}"]`)?.files[0];
  if (!archivo) return setMsg("#asoc-msg", "Elige primero una imagen para esa asociación.", true);
  try {
    const url = await subirLogo(archivo, id);
    const { error } = await state.sb.from("asociaciones").update({ logo_url: url }).eq("id", id);
    if (error) throw error;
    await cargarAsociaciones();
    setMsg("#asoc-msg", "Logo actualizado.");
  } catch (err) {
    setMsg("#asoc-msg", "No se pudo subir el logo: " + (err.message || err), true);
  }
});
$("#pr-tabla").addEventListener("click", (e) => {
  const g = e.target.closest("[data-guardar]");
  if (g) guardarFila(g.closest("tr"));
  const a = e.target.closest("[data-activo]");
  if (a) cambiarActivo(a.dataset.activo, a.dataset.valor === "true");
});
$("#asoc-form").addEventListener("submit", crearAsociacion);
$("#admin-asoc-form").addEventListener("submit", crearAdminAsociacion);
$("#caj-tabla").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-toggle]");
  if (!btn) return;
  const { error } = await state.sb.from("usuarios")
    .update({ activo: btn.dataset.activo !== "true" })
    .eq("id", btn.dataset.toggle);
  if (error) return setCajMsg("No se pudo cambiar el estado: " + error.message, true);
  await cargarUsuarios();
  renderCajeros();
});
renderCajeros();

if (DEMO) {
  iniciarDemo();
} else {
  iniciarReal().catch((err) => {
    console.error(err);
    mostrarLogin("No se pudo conectar con Supabase: " + (err?.message || err) + ". Revisa dashboard/config.js.");
  });
}

// ---------- listado de padres que pagaron la cuota de la asociación ----------
// Padres = acudientes con al menos un cobro (no anulado) del rubro "Asociación".
const RUBRO_CUOTA = "Asociación";
state.padres = [];

async function buscarPadres() {
  if (DEMO) return setMsg("#pad-msg", "Disponible cuando el dashboard esté conectado a Supabase.", true);
  setMsg("#pad-msg", "Cargando…");
  try {
    const filas = [];
    for (let inicio = 0; ; inicio += 1000) {
      const { data, error } = await state.sb.from("detalles_transaccion")
        .select("transacciones!inner(anulada,acudientes(id,cedula,nombres,apellidos))")
        .eq("rubro_nombre", RUBRO_CUOTA)
        .eq("transacciones.anulada", false)
        .range(inicio, inicio + 999);
      if (error) throw error;
      filas.push(...data);
      if (data.length < 1000) break;
    }
    const porPadre = new Map();
    for (const f of filas) {
      const a = f.transacciones?.acudientes;
      if (a && !porPadre.has(a.id)) porPadre.set(a.id, { cedula: a.cedula, nombres: a.nombres, apellidos: a.apellidos });
    }
    // Orden alfabético en español: por nombre y, si empatan, por apellido.
    const collator = new Intl.Collator("es", { sensitivity: "base" });
    state.padres = [...porPadre.values()].sort((x, y) =>
      collator.compare(x.nombres, y.nombres) || collator.compare(x.apellidos, y.apellidos));
    renderPadres();
    setMsg("#pad-msg", "");
  } catch (err) {
    setMsg("#pad-msg", "No se pudo cargar: " + (err.message || err), true);
  }
}

// Filtra por nombre o cédula (todas las palabras deben coincidir).
function padresFiltrados() {
  const termino = ($("#pad-buscar-txt").value || "").trim().toLowerCase();
  if (!termino) return state.padres;
  const palabras = termino.split(/\s+/);
  return state.padres.filter((p) => {
    const texto = `${p.nombres} ${p.apellidos} ${p.cedula ?? ""}`.toLowerCase();
    return palabras.every((w) => texto.includes(w));
  });
}

function renderPadres() {
  const lista = padresFiltrados();
  $("#pad-tabla").innerHTML = lista.map((p) => `
    <tr>
      <td>${esc(p.nombres)}</td>
      <td>${esc(p.apellidos)}</td>
      <td>${esc(p.cedula)}</td>
    </tr>`).join("") || `<tr><td colspan="3" class="muted">${state.padres.length ? "Ningún padre coincide con la búsqueda." : "Aún no hay padres con pago de la cuota."}</td></tr>`;
  $("#pad-count").textContent = lista.length === state.padres.length
    ? `${state.padres.length} padres`
    : `${lista.length} de ${state.padres.length} padres`;
}

async function descargarPadresPdf() {
  if (!state.padres.length) await buscarPadres();
  if (!state.padres.length) return setMsg("#pad-msg", "No hay padres para incluir en el listado.", true);
  const { jsPDF } = window.jspdf;
  const a = state.asociacion || {};
  const doc = new jsPDF({ unit: "pt", format: "letter" });

  try {
    const logo = await _cargarLogo(a.logo_url || LOGO_DEFECTO);
    doc.addImage(logo, "PNG", 40, 30, 70, 70);
  } catch (err) { console.warn("logo no disponible", err); }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(47, 93, 58);
  doc.text((a.nombre || NOMBRE_DEFECTO).toUpperCase(), 124, 52, { maxWidth: 440 });
  doc.setFontSize(11);
  doc.text("Listado de padres que realizaron el pago de la asociación", 124, 72);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(`Generado ${new Date().toLocaleString("es-PA")} · Cobros anulados excluidos`, 124, 88);

  doc.autoTable({
    startY: 120,
    head: [["#", "Nombres", "Apellidos", "Cédula"]],
    body: state.padres.map((p, i) => [String(i + 1), p.nombres, p.apellidos, p.cedula]),
    foot: [[{ content: `Total: ${state.padres.length} padres`, colSpan: 4, styles: { halign: "left" } }]],
    headStyles: { fillColor: [47, 93, 58] },
    footStyles: { fillColor: [240, 236, 220], textColor: [47, 93, 58], fontStyle: "bold" },
    styles: { fontSize: 10 },
    columnStyles: { 0: { halign: "right", cellWidth: 30 } },
  });

  doc.save(`padres-cuota-asociacion-${todayStr()}.pdf`);
}

$("#pad-buscar-txt").addEventListener("input", renderPadres);
$("#pad-pdf").addEventListener("click", () => descargarPadresPdf().catch((err) => setMsg("#pad-msg", "No se pudo generar el PDF: " + err.message, true)));
document.querySelector('[data-tab="padres"]')?.addEventListener("click", buscarPadres);

// ---------- eventos: búsquedas, historial, informe y firmas ----------
$("#seg-buscar").addEventListener("input", renderSeguro);
$("#arq-pdf").addEventListener("click", () => descargarArqueoPdf().catch((err) => setMsg("#arq-msg", "No se pudo generar el PDF: " + err.message, true)));
$("#inf-pdf").addEventListener("click", () => descargarInformePdf().catch((err) => setMsg("#inf-msg", "No se pudo generar el PDF: " + err.message, true)));
$("#qr-regen").addEventListener("click", regenerarEnlace);
$("#qr-descargar").addEventListener("click", descargarQR);
$("#qr-whatsapp").addEventListener("click", enviarQRWhatsapp);
$("#ma-firmas-form").addEventListener("submit", guardarFirmasAsociacion);

let _tempHistorial = null;
$("#hist-buscar").addEventListener("input", () => {
  clearTimeout(_tempHistorial);
  _tempHistorial = setTimeout(buscarHistorial, 350);
});
$("#hist-tabla").addEventListener("click", (e) => {
  const b = e.target.closest("[data-imprimir]");
  if (b) imprimirFactura(b.dataset.imprimir);
});

// Firma del cajero: la sube el administrador y sale en las facturas que imprime ese cajero.
async function subirFirma(idCajero) {
  const archivo = document.querySelector(`[data-firma-input="${idCajero}"]`)?.files[0];
  if (!archivo) return setCajMsg("Elige primero la imagen de la firma.", true);
  try {
    const ruta = `${state.asociacionId}/${idCajero}.png`;
    const { error: e1 } = await state.sb.storage.from("firmas").upload(ruta, archivo, { upsert: true, contentType: archivo.type });
    if (e1) throw e1;
    const { data } = state.sb.storage.from("firmas").getPublicUrl(ruta);
    const { error: e2 } = await state.sb.from("usuarios").update({ firma_url: `${data.publicUrl}?v=${Date.now()}` }).eq("id", idCajero);
    if (e2) throw e2;
    await cargarUsuarios();
    renderCajeros();
    setCajMsg("Firma guardada. Las facturas nuevas de este cajero la mostrarán.");
  } catch (err) {
    setCajMsg("No se pudo subir la firma: " + (err.message || err), true);
  }
}
$("#caj-tabla").addEventListener("click", (e) => {
  const b = e.target.closest("[data-firma-de]");
  if (b) subirFirma(b.dataset.firmaDe);
  const d = e.target.closest("[data-borrar]");
  if (d) borrarUsuario(d.dataset.borrar, d.dataset.nombre);
});

// Borra la cuenta por completo (acceso, perfil y firma). Si tiene cobros, la función lo rechaza.
async function borrarUsuario(id, nombre) {
  if (!confirm(`¿Borrar por completo a ${nombre}?\nSe elimina su acceso y no podrá volver a entrar. Esta acción no se puede deshacer.`)) return;
  const { error } = await state.sb.functions.invoke("borrar-usuario", { body: { id } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
    return setCajMsg("No se pudo borrar: " + msg, true);
  }
  setCajMsg(`${nombre} fue borrado.`);
  await cargarUsuarios();
  renderCajeros();
}

// ---------- buscar estudiantes y padres (solo lectura) ----------
let _tempBusqueda = null;
async function buscarPersonas() {
  if (DEMO) return setMsg("#bus-msg", "Disponible cuando el dashboard esté conectado a Supabase.", true);
  const termino = ($("#bus-txt").value || "").trim();
  if (!termino) {
    $("#bus-tabla").innerHTML = "";
    $("#bus-count").textContent = "";
    return setMsg("#bus-msg", "");
  }
  const palabras = termino.replace(/[,()*%]/g, " ").split(/\s+/).filter(Boolean);
  try {
    let qe = state.sb.from("estudiantes")
      .select("nombres,apellidos,cedula,grado,acudientes(nombres,apellidos,cedula)");
    let qa = state.sb.from("acudientes")
      .select("nombres,apellidos,cedula,estudiantes(nombres,apellidos,grado)");
    for (const w of palabras) {
      qe = qe.or(`nombres.ilike.*${w}*,apellidos.ilike.*${w}*,cedula.ilike.*${w}*`);
      qa = qa.or(`nombres.ilike.*${w}*,apellidos.ilike.*${w}*,cedula.ilike.*${w}*`);
    }
    const [e, a] = await Promise.all([qe.order("nombres").limit(100), qa.order("nombres").limit(100)]);
    if (e.error) throw e.error;
    if (a.error) throw a.error;

    const filas = [
      ...e.data.map((x) => ({
        tipo: "Estudiante", nombres: x.nombres, apellidos: x.apellidos, cedula: x.cedula ?? "—", grado: x.grado,
        padre: x.acudientes ? `${x.acudientes.nombres} ${x.acudientes.apellidos} (${x.acudientes.cedula})` : "—",
        hijos: "",
      })),
      ...a.data.map((x) => ({
        tipo: "Padre / acudiente", nombres: x.nombres, apellidos: x.apellidos, cedula: x.cedula, grado: "",
        padre: "",
        hijos: (x.estudiantes || []).map((h) => `${h.nombres} ${h.apellidos} (${h.grado})`).join(" · "),
      })),
    ];
    $("#bus-tabla").innerHTML = filas.map((f) => `
      <tr>
        <td>${esc(f.tipo)}</td>
        <td>${esc(f.nombres)}</td>
        <td>${esc(f.apellidos)}</td>
        <td>${esc(f.cedula)}</td>
        <td>${esc(f.grado)}</td>
        <td>${esc(f.padre)}</td>
        <td>${esc(f.hijos)}</td>
      </tr>`).join("") || `<tr><td colspan="7" class="muted">No se encontraron resultados.</td></tr>`;
    $("#bus-count").textContent = `${filas.length} resultados`;
    setMsg("#bus-msg", "");
  } catch (err) {
    setMsg("#bus-msg", "No se pudo buscar: " + (err.message || err), true);
  }
}

$("#bus-txt").addEventListener("input", () => {
  clearTimeout(_tempBusqueda);
  _tempBusqueda = setTimeout(buscarPersonas, 350);
});
