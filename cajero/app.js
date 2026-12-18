// Terminal de cobro - Aplicación POS Asociación (APF C.E.B.G. de Finca 4)
// Offline-first: el catálogo se guarda en el equipo, los cobros se encolan
// localmente y se envían a Supabase cuando hay conexión.

const CFG = window.APP_CONFIG || {};
const CONFIGURADO = !!CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes("TU-PROYECTO");
const GRADOS = ["Preescolar", ...Array.from({ length: 12 }, (_, i) => `${i + 1}°`)];
// Solo se usa si nunca se pudo descargar la lista de precios (mismos valores del esquema).
const PRECIOS_BASE = [
  { rubro_nombre: "Asociación", monto: 5, tipo: "Familiar" },
  { rubro_nombre: "Banda", monto: 1, tipo: "Familiar" },
  { rubro_nombre: "Folclore", monto: 1, tipo: "Familiar" },
  { rubro_nombre: "Basura", monto: 1, tipo: "Familiar" },
  { rubro_nombre: "Seguro de vida", monto: 4.5, tipo: "Estudiante" },
];
const K = { cat: "apf.catalogo", cola: "apf.cola", ids: "apf.idmap", fall: "apf.fallidas", perfil: "apf.perfil", asoc: "apf.asociacion" };
const LOGO_DEFECTO = "logo-login.png";
const NOMBRE_DEFECTO = "Terminal de cobro";

const S = {
  sb: null, user: null, perfil: null,
  cat: { precios: [], acudientes: [], estudiantes: [] },
  cola: [], fallidas: [], ids: {},
  acudiente: null, rubros: new Set(), seguro: new Set(),
  ultimo: null, pdf: null, syncing: false,
};

// ---------- utilidades ----------
const $ = (s) => document.querySelector(s);
const show = (s, on = true) => $(s).classList.toggle("hidden", !on);
const money = (n) => "$" + Number(n || 0).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uuid = () => crypto.randomUUID();
const load = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const guardarCatalogo = () => save(K.cat, S.cat);

function edadDe(fecha) {
  if (!fecha) return "";
  const d = new Date(fecha + "T00:00:00");
  const n = new Date();
  let e = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) e--;
  return e;
}

function aviso(texto, err = false) {
  const b = $("#msg");
  b.textContent = texto;
  b.style.background = err ? "#fbe3e3" : "#dff3e4";
  b.style.color = err ? "#7a1c1c" : "#1d4d2a";
  show("#msg", true);
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => show("#msg", false), 6000);
}

function irA(paso) {
  ["paso-acudiente", "paso-estudiantes", "paso-cobro", "paso-listo"].forEach((p) => show("#" + p, p === paso));
  window.scrollTo(0, 0);
}

// ---------- estado de conexión y cola ----------
function renderEstado() {
  const on = navigator.onLine;
  const e = $("#estado");
  e.textContent = on ? (S.syncing ? "Sincronizando…" : "En línea") : "Sin conexión";
  e.className = "pill " + (on ? "pill-on" : "pill-off");
  const pend = S.cola.length + S.fallidas.length;
  const p = $("#pendientes");
  p.className = "pill pill-off";
  p.textContent = S.fallidas.length ? `Con error: ${S.fallidas.length}` : `Pendientes: ${S.cola.length}`;
  show("#pendientes", pend > 0);
}

function encolar(tipo, data) {
  S.cola.push({ tipo, data });
  save(K.cola, S.cola);
  renderEstado();
}

// Une el catálogo del servidor con registros locales aún no sincronizados.
function fusionar(base, extra) {
  const m = new Map(base.map((x) => [x.id, x]));
  for (const x of extra) {
    const mismaCedula = x.cedula && [...m.values()].some((y) => y.cedula === x.cedula);
    if (!mismaCedula) m.set(x.id, x);
  }
  return [...m.values()];
}

async function refrescarCatalogo() {
  if (!S.sb || !navigator.onLine) return;
  try {
    const [p, a, e] = await Promise.all([
      S.sb.from("configuracion_precios").select("rubro_nombre,monto,tipo,orden").eq("activo", true),
      S.sb.from("acudientes").select("id,cedula,nombres,apellidos"),
      S.sb.from("estudiantes").select("id,cedula,nombres,apellidos,fecha_nacimiento,grado,acudiente_id"),
    ]);
    const err = p.error || a.error || e.error;
    if (err) throw err;
    S.cat.precios = p.data.map((x) => ({ ...x, monto: Number(x.monto) }));
    const borrados = new Set(S.cola.filter((o) => o.tipo.startsWith("borrar_")).map((o) => o.data.id));
    S.cat.acudientes = fusionar(a.data.filter((x) => !borrados.has(x.id)), S.cola.filter((o) => o.tipo === "acudiente").map((o) => o.data));
    S.cat.estudiantes = fusionar(e.data.filter((x) => !borrados.has(x.id)), S.cola.filter((o) => o.tipo === "estudiante").map((o) => o.data));
    guardarCatalogo();
  } catch (err) {
    console.warn("Catálogo no actualizado:", err);
  }
}

const mapId = (id) => (id ? (S.ids[id] ?? id) : null);

// Envía una operación a Supabase. Idempotente: si ya existe, no duplica.
async function procesarOp(op) {
  const sb = S.sb;
  const d = op.data;

  if (op.tipo === "acudiente") {
    const { data: existe, error: e1 } = await sb.from("acudientes").select("id").eq("cedula", d.cedula).maybeSingle();
    if (e1) throw e1;
    if (existe) { S.ids[d.id] = existe.id; return; }
    const { error } = await sb.from("acudientes").insert({ id: d.id, cedula: d.cedula, nombres: d.nombres, apellidos: d.apellidos });
    if (error) throw error;
    S.ids[d.id] = d.id;
  }

  else if (op.tipo === "estudiante") {
    if (d.cedula) {
      const { data: existe, error: e1 } = await sb.from("estudiantes").select("id").eq("cedula", d.cedula).maybeSingle();
      if (e1) throw e1;
      if (existe) { S.ids[d.id] = existe.id; return; }
    }
    const { error } = await sb.from("estudiantes").insert({
      id: d.id, cedula: d.cedula || null, nombres: d.nombres, apellidos: d.apellidos,
      fecha_nacimiento: d.fecha_nacimiento || null, grado: d.grado, acudiente_id: mapId(d.acudiente_id),
    });
    if (error) throw error;
    S.ids[d.id] = d.id;
  }

  else if (op.tipo === "borrar_estudiante" || op.tipo === "borrar_acudiente") {
    const tabla = op.tipo === "borrar_estudiante" ? "estudiantes" : "acudientes";
    const { error } = await sb.from(tabla).delete().eq("id", mapId(d.id));
    if (error) throw error;
  }

  else if (op.tipo === "transaccion") {
    const { error } = await sb.from("transacciones").insert({
      id: d.id, cajero_id: d.cajero_id, acudiente_id: mapId(d.acudiente_id),
      fecha_hora: d.fecha_hora, total: d.total,
    });
    if (error && error.code !== "23505") throw error; // 23505 = ya enviada antes
    const { error: e2 } = await sb.from("detalles_transaccion").insert(
      d.detalles.map((x) => ({
        id: x.id, transaccion_id: d.id, rubro_nombre: x.rubro_nombre, monto: x.monto,
        estudiante_id: x.estudiante_id ? mapId(x.estudiante_id) : null,
      }))
    );
    if (e2 && e2.code !== "23505") throw e2;
  }
}

async function sincronizar() {
  if (S.syncing || !S.sb || !navigator.onLine || !S.cola.length) return;
  S.syncing = true;
  renderEstado();
  try {
    while (S.cola.length) {
      const op = S.cola[0];
      try {
        await procesarOp(op);
      } catch (err) {
        // Error de base de datos (datos rechazados): no reintentar para no bloquear la cola.
        // Error de red (sin código): detener y reintentar luego.
        if (err && err.code && op.tipo.startsWith("borrar_") && err.code === "23503") {
          // El registro tiene cobros: la base lo conserva. Se avisa y no queda como error.
          aviso("No se pudo borrar: tiene cobros registrados. Sigue en la base.", true);
        } else if (err && err.code) {
          S.fallidas.push({ ...op, error: err.message });
          save(K.fall, S.fallidas);
        } else {
          throw err;
        }
      }
      S.cola.shift();
      save(K.cola, S.cola);
      save(K.ids, S.ids);
    }
    await refrescarCatalogo();
    if (S.fallidas.length) aviso(`${S.fallidas.length} registro(s) no se pudieron guardar. Avisa al administrador.`, true);
  } catch (err) {
    console.warn(err);
    aviso("Sin conexión estable. Se reintentará automáticamente.", true);
  } finally {
    S.syncing = false;
    renderEstado();
  }
}

// ---------- autenticación ----------
function mostrarLogin(texto = "") {
  show("#login", true);
  show("#app", false);
  show("#btn-salir", false);
  show("#btn-sync", false);
  $("#login-msg").textContent = texto;
}

// Datos de la asociación del cajero (nombre y logo para la pantalla y los recibos).
async function cargarAsociacion() {
  const id = S.perfil?.asociacion_id;
  // Si el equipo cambia de asociación, no se mezcla el catálogo de la anterior.
  const duenoCatalogo = localStorage.getItem("apf.catalogo.asoc");
  if (id && duenoCatalogo && duenoCatalogo !== id) {
    if (S.cola.length) {
      aviso("Hay cobros pendientes de otra asociación. Sincroniza antes de cambiar de usuario.", true);
    } else {
      S.cat = { precios: [], acudientes: [], estudiantes: [] };
      S.ids = {};
      guardarCatalogo();
      save(K.ids, S.ids);
    }
  }
  if (id) localStorage.setItem("apf.catalogo.asoc", id);
  if (navigator.onLine && S.sb && id) {
    const { data } = await S.sb.from("asociaciones").select("id,nombre,logo_url").eq("id", id).maybeSingle();
    if (data) save(K.asoc, data);
  }
  S.asociacion = load(K.asoc, null);
  pintarAsociacion();
}

function pintarAsociacion() {
  const a = S.asociacion;
  const nombre = a?.nombre || NOMBRE_DEFECTO;
  $("#nombre-asoc").textContent = nombre;
  $("#logo-asoc").src = a?.logo_url || LOGO_DEFECTO;
  document.title = nombre;
}

function mostrarApp() {
  show("#login", false);
  show("#app", true);
  show("#btn-salir", true);
  show("#btn-sync", true);
  $("#usuario").textContent = S.perfil?.nombre ?? S.user?.email ?? "";
  renderEstado();
  irA("paso-acudiente");
}

async function validarPerfil(user) {
  const { data, error } = await S.sb.from("usuarios").select("nombre,rol,activo,asociacion_id,firma_url").eq("id", user.id).maybeSingle();
  if (error) throw error; // fallo de conexión: no es un rechazo de la cuenta
  if (!data || !data.activo || !["cajero", "admin"].includes(data.rol)) return null;
  save(K.perfil, data);
  return data;
}

async function onLogin(e) {
  e.preventDefault();
  if (!navigator.onLine) return mostrarLogin("Necesitas internet para iniciar sesión.");
  const { error } = await S.sb.auth.signInWithPassword({
    email: $("#cj-email").value.trim(),
    password: $("#cj-pass").value,
  });
  if (error) return mostrarLogin(`No se pudo iniciar sesión: ${error.message}`);
  const { data: { user } } = await S.sb.auth.getUser();
  let perfil;
  try {
    perfil = await validarPerfil(user);
  } catch (err) {
    console.warn(err);
    return mostrarLogin("No se pudo verificar la cuenta por un problema de conexión. Intenta de nuevo.");
  }
  if (!perfil) {
    await S.sb.auth.signOut();
    return mostrarLogin("Esta cuenta no tiene acceso de cajero.");
  }
  S.user = user;
  S.perfil = perfil;
  await cargarAsociacion();
  mostrarApp();
  await refrescarCatalogo();
  await sincronizar();
}

// ---------- paso 1: acudiente ----------
function buscarAcudiente(valor) {
  const ced = String(valor).trim();
  if (!ced) return aviso("Escribe o escanea la cédula.", true);
  const a = S.cat.acudientes.find((x) => x.cedula === ced);
  if (a) {
    S.acudiente = a;
    return irAEstudiantes();
  }
  $("#ac-cedula").value = ced;
  show("#ac-nuevo", true);
  aviso("Acudiente no encontrado. Registra sus datos.");
}

function crearAcudiente() {
  const cedula = $("#ac-cedula").value.trim();
  const nombres = $("#ac-nombres").value.trim();
  const apellidos = $("#ac-apellidos").value.trim();
  if (!cedula || !nombres || !apellidos) return aviso("Completa cédula, nombres y apellidos.", true);
  if (S.cat.acudientes.some((a) => a.cedula === cedula)) return aviso("Esa cédula ya está registrada.", true);
  const a = { id: uuid(), cedula, nombres, apellidos };
  S.cat.acudientes.push(a);
  guardarCatalogo();
  encolar("acudiente", a);
  S.acudiente = a;
  irAEstudiantes();
  sincronizar();
}

// ---------- eliminar acudientes y estudiantes ----------
// Si el registro aún no llegó al servidor se quita de la cola; si ya está en el servidor
// se encola un borrado. La base impide borrar a quien tenga cobros registrados.
function eliminarRegistro(tipo, id) {
  const lista = tipo === "acudiente" ? S.cat.acudientes : S.cat.estudiantes;
  const idx = lista.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  const enUso = S.cola.some((o) => o.tipo === "transaccion" &&
    (o.data.acudiente_id === id || o.data.detalles.some((d) => d.estudiante_id === id)));
  if (enUso) {
    aviso("Hay cobros pendientes de enviar con este registro. Sincroniza primero.", true);
    return false;
  }
  lista.splice(idx, 1);
  guardarCatalogo();
  const pendiente = S.cola.findIndex((o) => o.tipo === tipo && o.data.id === id);
  if (pendiente >= 0) {
    S.cola.splice(pendiente, 1);
    save(K.cola, S.cola);
  } else {
    encolar("borrar_" + tipo, { id });
  }
  renderEstado();
  sincronizar();
  return true;
}

function borrarEstudiante(id) {
  const e = S.cat.estudiantes.find((x) => x.id === id);
  if (!e || !confirm(`¿Eliminar a ${e.nombres} ${e.apellidos}? Después podrás volver a agregarlo.`)) return;
  if (eliminarRegistro("estudiante", id)) {
    renderEstudiantes();
    aviso("Estudiante eliminado.");
  }
}

function borrarAcudiente() {
  if (estudiantesDelAcudiente().length) return aviso("Elimina primero los estudiantes de este acudiente.", true);
  if (!confirm(`¿Eliminar al acudiente ${S.acudiente.nombres} ${S.acudiente.apellidos}?`)) return;
  if (eliminarRegistro("acudiente", S.acudiente.id)) {
    S.acudiente = null;
    $("#ac-cedula").value = "";
    irA("paso-acudiente");
    aviso("Acudiente eliminado.");
  }
}

// ---------- paso 2: estudiantes ----------
const estudiantesDelAcudiente = () => S.cat.estudiantes.filter((e) => e.acudiente_id === S.acudiente.id);

function irAEstudiantes() {
  S.rubros = new Set();
  S.seguro = new Set();
  show("#ac-nuevo", false);
  show("#est-form", false);
  renderEstudiantes();
  irA("paso-estudiantes");
}

function renderEstudiantes() {
  $("#ac-resumen").textContent = `${S.acudiente.nombres} ${S.acudiente.apellidos} · Cédula ${S.acudiente.cedula}`;
  const ests = estudiantesDelAcudiente();
  $("#est-lista").innerHTML = ests.map((e) => `
    <div class="item">
      <strong>${esc(e.nombres)} ${esc(e.apellidos)}</strong><br>
      <span class="muted">${esc(e.grado)}${e.fecha_nacimiento ? " · " + edadDe(e.fecha_nacimiento) + " años" : ""}${e.cedula ? " · " + esc(e.cedula) : ""}</span>
      <div class="fila"><button class="btn ghost" data-del-est="${esc(e.id)}">Eliminar</button></div>
    </div>`).join("")
    || `<p class="muted">Sin estudiantes registrados. Agrega los que vayan a pagar el seguro.</p>`;
}

function abrirFormEstudiante(datos = {}) {
  show("#est-form", true);
  $("#est-cedula").value = datos.cedula ?? "";
  $("#est-nombres").value = datos.nombres ?? "";
  $("#est-apellidos").value = datos.apellidos ?? "";
  $("#est-nac").value = datos.fecha_nacimiento ?? "";
  $("#est-msg").textContent = "";
}

function setEstMsg(t, err = false) {
  const p = $("#est-msg");
  p.textContent = t;
  p.style.color = err ? "#a33" : "#1d6b32";
}

// Estudiante ya registrado en la asociación con otro acudiente: se ofrece moverlo a este.
async function ofrecerMoverEstudiante(est) {
  if (est.acudiente_id === S.acudiente.id) return setEstMsg("Este estudiante ya está registrado con este acudiente.", true);
  if (S.cola.some((o) => o.data?.id === est.id)) return setEstMsg("Sincroniza primero: este estudiante aún no llega a la base.", true);
  if (!navigator.onLine) return setEstMsg("Para mover un estudiante necesitas conexión.", true);
  const nombre = `${est.nombres} ${est.apellidos}`;
  if (!confirm(`${nombre} (${est.cedula}) ya está registrado con otro acudiente.\n¿Moverlo a ${S.acudiente.nombres} ${S.acudiente.apellidos}?\nSolo se mueve si no tiene cobros válidos.`)) return;
  const { error } = await S.sb.rpc("reasignar_estudiante", { p_estudiante: est.id, p_acudiente: S.acudiente.id });
  if (error) return setEstMsg("No se pudo mover: " + error.message, true);
  est.acudiente_id = S.acudiente.id;
  guardarCatalogo();
  show("#est-form", false);
  renderEstudiantes();
  aviso(`${nombre} quedó registrado con este acudiente.`);
  await refrescarCatalogo();
  renderEstudiantes();
}

function guardarEstudiante() {
  const d = {
    cedula: $("#est-cedula").value.trim() || null,
    nombres: $("#est-nombres").value.trim(),
    apellidos: $("#est-apellidos").value.trim(),
    fecha_nacimiento: $("#est-nac").value || null,
    grado: $("#est-grado").value,
  };
  if (!d.nombres || !d.apellidos) return setEstMsg("Nombres y apellidos son obligatorios.", true);
  const existente = d.cedula ? S.cat.estudiantes.find((e) => e.cedula === d.cedula) : null;
  if (existente) return ofrecerMoverEstudiante(existente);
  const e = { id: uuid(), ...d, acudiente_id: S.acudiente.id };
  S.cat.estudiantes.push(e);
  guardarCatalogo();
  encolar("estudiante", e);
  show("#est-form", false);
  renderEstudiantes();
  aviso("Estudiante guardado.");
  sincronizar();
}

// ---------- escaneo PDF417 de la cédula ----------
// Heurística: el formato exacto del PDF417 panameño debe validarse con una cédula real.
// Por eso el resultado siempre se muestra en formularios editables antes de guardar.
// Lee la zona MRZ (formato ICAO TD1, 3 líneas de 30 caracteres) impresa en el reverso
// de la cédula adulta y juvenil. Ejemplo verificado:
//   IDPANA019889825<<<...           documento
//   8401049M4002172PAN<<<...<2      nacimiento 840104, sexo M, vence 400217, PAN
//   CANO<RODRIGUEZ<<EGNIS<MIGUEL<<  apellidos << nombres
function parsearMRZ(texto) {
  let l1, l2, l3;
  const lineas = String(texto).toUpperCase().split(/\r?\n|\x1d|\x1e/).map((s) => s.replace(/\s+/g, "")).filter(Boolean);
  const idx = lineas.findIndex((l) => /^ID[A-Z<]{3}/.test(l));
  if (idx >= 0 && lineas.length >= idx + 3) {
    [l1, l2, l3] = lineas.slice(idx, idx + 3).map((l) => l.padEnd(30, "<").slice(0, 30));
  } else {
    const t = String(texto).toUpperCase().replace(/\s+/g, "");
    const i = t.search(/ID[A-Z<]{3}/);
    if (i < 0 || t.length < i + 90) return null;
    [l1, l2, l3] = [t.substr(i, 30), t.substr(i + 30, 30), t.substr(i + 60, 30)];
  }

  // Solo se extrae lo que sale en facturas e informes: nombres, apellidos y fecha de nacimiento.
  const cy = new Date().getFullYear() % 100;
  const yy = Number(l2.slice(0, 2));
  const fecha = `${yy > cy ? 1900 + yy : 2000 + yy}-${l2.slice(2, 4)}-${l2.slice(4, 6)}`;

  const [sup = "", giv = ""] = l3.split("<<");
  return {
    fecha,
    apellidos: sup.split("<").filter(Boolean).join(" "),
    nombres: giv.split("<").filter(Boolean).join(" "),
  };
}

// Solo se conserva lo que sale en facturas e informes: primer nombre, primer apellido,
// cédula y fecha de nacimiento (para la edad del seguro). El resto se descarta.
function reducirNombre(nombres, apellidos) {
  const n = String(nombres || "").trim().split(/\s+/).filter(Boolean);
  const a = String(apellidos || "").trim().split(/\s+/).filter(Boolean);
  return { nombres: n[0] || "", apellidos: a[0] || "" };
}

// Código QR del reverso: "cedula|nombres|apellidos||sexo|lugar|AAAAMMDD|nacionalidad|expedida|expira|documento"
function parsearQR(raw) {
  const campos = String(raw).split("|");
  const cedula = (campos[0] || "").trim();
  if (!/^\d{1,2}-\d{1,4}-\d{1,6}$/.test(cedula) || campos.length < 3) return null;
  // La fecha de nacimiento (AAAAMMDD) no está siempre en el QR: si no aparece, queda vacía.
  const f = campos.map((c) => c.trim()).find((c) => /^\d{8}$/.test(c)) || "";
  const fecha = f ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : "";
  return { cedula, fecha, ...reducirNombre(campos[1], campos[2]) };
}

function parsearCedula(raw) {
  const texto = String(raw);

  const qr = parsearQR(texto);
  if (qr) return { ...qr, nombreCompleto: `${qr.nombres} ${qr.apellidos}`.trim() };

  const cedula = (texto.match(/\b\d{1,2}-\d{1,4}-\d{1,6}\b/) || [""])[0];
  const mrz = parsearMRZ(texto);
  if (mrz) {
    const r = reducirNombre(mrz.nombres, mrz.apellidos);
    return { cedula, fecha: mrz.fecha, ...r, nombreCompleto: `${r.nombres} ${r.apellidos}`.trim() };
  }

  // Respaldo para textos no reconocidos: heurística, revisar siempre en pantalla.
  const partes = texto.split(/[@\x1d\x1e\x1f\r\n]+/).map((s) => s.trim()).filter(Boolean);
  const plano = partes.join(" ");
  let fecha = "";
  const iso = plano.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const dmy = plano.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (iso) fecha = iso[0];
  else if (dmy) fecha = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const nombreCompleto = partes
    .filter((p) => /^[\p{L} .'-]+$/u.test(p))
    .join(" ").replace(/\s+/g, " ").trim();
  return { cedula, fecha, nombres: nombreCompleto, apellidos: "", nombreCompleto };
}

function usarLecturaAcudiente(entrada) {
  const p = typeof entrada === "string" ? parsearCedula(entrada) : entrada;
  if (p.cedula) {
    $("#ac-cedula").value = p.cedula;
    if (S.cat.acudientes.some((a) => a.cedula === p.cedula)) return buscarAcudiente(p.cedula);
  }
  $("#ac-nombres").value = p.nombres || p.nombreCompleto || "";
  $("#ac-apellidos").value = p.apellidos || "";
  show("#ac-nuevo", true);
  const sinNombres = !p.nombres && !p.apellidos;
  if (!p.cedula) {
    aviso("Esta lectura no trae la cédula. Escríbela arriba, pulsa Buscar y revisa los nombres.", true);
  } else if (sinNombres) {
    aviso("La lectura trae la cédula pero no los nombres. Escríbelos a mano.", true);
  } else {
    aviso("Revisa nombres y apellidos antes de guardar.");
  }
}

// ---------- paso 3: cobro ----------
const ordenPrecios = () => {
  const lista = S.cat.precios.length ? S.cat.precios : PRECIOS_BASE;
  return [...lista].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.rubro_nombre.localeCompare(b.rubro_nombre));
};

function irACobro() {
  S.rubros = new Set();
  S.seguro = new Set();
  renderCobro();
  irA("paso-cobro");
}

function renderCobro() {
  $("#cobro-acudiente").textContent = `${S.acudiente.nombres} ${S.acudiente.apellidos} · ${S.acudiente.cedula}`;
  $("#cobro-rubros").innerHTML = ordenPrecios().map((p) => `
    <label>
      <input type="checkbox" data-rubro="${esc(p.rubro_nombre)}" ${S.rubros.has(p.rubro_nombre) ? "checked" : ""}>
      <span>${esc(p.rubro_nombre)} — ${money(p.monto)} ${p.tipo === "Estudiante" ? "por estudiante" : "por acudiente"}</span>
    </label>`).join("");
  renderSeguro();
  renderTotal();
}

function renderSeguro() {
  // Se muestran los estudiantes si hay algún rubro que se cobra por estudiante.
  const porEstudiante = ordenPrecios().some((p) => p.tipo === "Estudiante" && S.rubros.has(p.rubro_nombre));
  show("#cobro-seguro-wrap", porEstudiante);
  $("#cobro-seguro").innerHTML = estudiantesDelAcudiente().map((e) => `
    <label>
      <input type="checkbox" data-est="${esc(e.id)}" ${S.seguro.has(e.id) ? "checked" : ""}>
      <span>${esc(e.nombres)} ${esc(e.apellidos)} · ${esc(e.grado)}</span>
    </label>`).join("")
    || `<p class="muted">Este acudiente no tiene estudiantes registrados.</p>`;
}

function lineasCobro() {
  const lineas = [];
  for (const p of ordenPrecios()) {
    if (!S.rubros.has(p.rubro_nombre)) continue;
    if (p.tipo === "Familiar") {
      lineas.push({ rubro_nombre: p.rubro_nombre, monto: p.monto, estudiante_id: null, etiqueta: p.rubro_nombre });
    } else {
      for (const e of estudiantesDelAcudiente()) {
        if (S.seguro.has(e.id)) {
          lineas.push({ rubro_nombre: p.rubro_nombre, monto: p.monto, estudiante_id: e.id, persona: `${e.nombres} ${e.apellidos}`, etiqueta: `${p.rubro_nombre} – ${e.nombres} ${e.apellidos}` });
        }
      }
    }
  }
  return lineas;
}

function renderTotal() {
  const total = lineasCobro().reduce((s, l) => s + l.monto, 0);
  $("#cobro-total").textContent = money(total);
}

function abrirPreview() {
  const ls = lineasCobro();
  if (!ls.length) return aviso("Selecciona al menos un rubro.", true);
  const total = ls.reduce((s, l) => s + l.monto, 0);
  $("#preview-body").innerHTML = `
    <p><strong>Acudiente:</strong> ${esc(S.acudiente.nombres)} ${esc(S.acudiente.apellidos)} (${esc(S.acudiente.cedula)})</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Concepto</th><th class="num">Monto</th></tr></thead>
      <tbody>${ls.map((l) => `<tr><td>${esc(l.etiqueta)}</td><td class="num">${money(l.monto)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th>Total</th><th class="num">${money(total)}</th></tr></tfoot>
    </table></div>`;
  show("#modal-preview", true);
}

function confirmarCobro() {
  const ls = lineasCobro();
  if (!ls.length) return;
  const a = S.acudiente;
  const total = Number(ls.reduce((s, l) => s + l.monto, 0).toFixed(2));
  const t = {
    id: uuid(),
    cajero_id: S.user.id,
    acudiente_id: a.id,
    fecha_hora: new Date().toISOString(),
    total,
    detalles: ls.map((l) => ({ id: uuid(), rubro_nombre: l.rubro_nombre, monto: l.monto, estudiante_id: l.estudiante_id })),
  };
  encolar("transaccion", t);

  S.ultimo = {
    estudiantes: estudiantesDelAcudiente().map((e) => ({ nombre: `${e.nombres} ${e.apellidos}`, grado: e.grado })),
    firma_url: S.perfil?.firma_url || null,
    asociacion: S.asociacion ? { nombre: S.asociacion.nombre, logo_url: S.asociacion.logo_url } : null,
    numero: t.id.slice(0, 8).toUpperCase(),
    fecha: new Date(t.fecha_hora).toLocaleString("es-PA"),
    cajero: S.perfil?.nombre ?? S.user?.email ?? "",
    acudiente: `${a.nombres} ${a.apellidos}`,
    cedulaAcudiente: a.cedula,
    lineas: ls,
    total,
  };
  S.pdf = null;
  generarPdf(S.ultimo)
    .then((doc) => { S.pdf = doc; })
    .catch((err) => { console.error(err); aviso("No se pudo generar el PDF.", true); });

  show("#modal-preview", false);
  $("#listo-resumen").textContent =
    `Recibo Nº ${S.ultimo.numero} por ${money(total)}. ` +
    (navigator.onLine ? "Enviando a la base de datos…" : "Sin internet: se enviará automáticamente al recuperar conexión.");
  irA("paso-listo");
  sincronizar();
}

// ---------- recibo PDF en Carta con dos copias ----------
const LOGOS = new Map();
async function logoDataUrl(url = LOGO_DEFECTO) {
  if (!LOGOS.has(url)) {
    const blob = await (await fetch(url)).blob();
    LOGOS.set(url, await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(blob);
    }));
  }
  return LOGOS.get(url);
}

function dibujarMitad(doc, r, logo, y0, copia, firma) {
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
  doc.text(`Cajero: ${r.cajero}`, R, y0 + 58, { align: "right" });

  doc.setDrawColor(150);
  doc.line(L, y0 + 84, R, y0 + 84);
  doc.text(`Acudiente: ${r.acudiente}`, L, y0 + 102);
  doc.text(`Cédula: ${r.cedulaAcudiente}`, L, y0 + 116);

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
    doc.text(money(g.monto), R, y + (lineas.length - 1) * 13, { align: "right" });
    y += lineas.length * 13 + 2;
  }
  doc.line(L, y, R, y);
  y += 17;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("TOTAL", L, y);
  doc.text(money(r.total), R, y, { align: "right" });

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  if (firma) doc.addImage(firma, firma.startsWith("data:image/jpeg") ? "JPEG" : "PNG", L, y0 + 296, 160, 50);
  doc.line(L, y0 + 350, L + 200, y0 + 350);
  doc.text("Firma del cajero", L, y0 + 364);
}

async function generarPdf(r) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" }); // 612 x 792 pt
  const logo = await logoDataUrl(r.asociacion?.logo_url || LOGO_DEFECTO);
  const firma = r.firma_url ? await logoDataUrl(r.firma_url) : null;
  dibujarMitad(doc, r, logo, 0, "Copia Padre de Familia", firma);
  doc.setDrawColor(120);
  doc.setLineDashPattern([5, 4], 0);
  doc.line(30, 396, 582, 396);
  doc.setLineDashPattern([], 0);
  doc.setFontSize(7);
  doc.text("- - - - - - - - corte - - - - - - - -", 260, 392);
  dibujarMitad(doc, r, logo, 396, "Copia Archivo APF", firma);
  return doc;
}

// ---------- escáner de cámara ----------
const scan = { stream: null, timer: null, cb: null, ocupado: false };

// Lector de QR/PDF417 con zxing (corre en el navegador, también en Chrome de Mac,
// que no tiene BarcodeDetector). Se carga la primera vez desde el CDN.
let zx = null;
async function cargarLector() {
  if (zx) return zx;
  const base = "https://cdn.jsdelivr.net/npm/zxing-wasm@2.2.4/dist/";
  zx = await import(base + "es/reader/index.js");
  zx.prepareZXingModule({ overrides: { locateFile: (f) => base + "reader/" + f } });
  return zx;
}

async function abrirEscaner(cb) {
  scan.cb = cb;
  $("#escaner-titulo").textContent = "Escanea el reverso de la cédula";
  show("#modal-escaner", true);
  let lector;
  try {
    lector = await cargarLector();
    scan.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch (err) {
    cerrarEscaner();
    return aviso("No se pudo abrir la cámara o cargar el lector: " + err.message, true);
  }
  const video = $("#video");
  video.srcObject = scan.stream;
  await video.play();

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  scan.timer = setInterval(async () => {
    if (scan.ocupado || video.readyState < 2) return;
    scan.ocupado = true;
    try {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      const imagen = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = await lector.readBarcodes(imagen, { formats: ["QRCode", "PDF417"], tryHarder: true });
      const ok = res.find((r) => r.text);
      if (ok) {
        cerrarEscaner();
        scan.cb(ok.text);
      }
    } catch (err) {
      console.warn(err);
    } finally {
      scan.ocupado = false;
    }
  }, 400);
}

function cerrarEscaner() {
  clearInterval(scan.timer);
  scan.stream?.getTracks().forEach((t) => t.stop());
  scan.stream = null;
  show("#modal-escaner", false);
}

// ---------- captura por foto: frente y reverso ----------
// La cámara muestra una guía con proporción de carnet. La zona de la guía se recorta,
// se lee el QR/PDF417 (zxing) y el texto del frente (OCR). Todo corre en el celular o navegador.
const captura = { stream: null, cb: null, onCancel: null };
const MESES = { ene: "01", feb: "02", mar: "03", abr: "04", may: "05", jun: "06", jul: "07", ago: "08", sep: "09", oct: "10", nov: "11", dic: "12" };

async function abrirCaptura(titulo, cb, onCancel = null) {
  captura.cb = cb;
  captura.onCancel = onCancel;
  $("#captura-titulo").textContent = titulo;
  show("#modal-captura", true);
  try {
    captura.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch (err) {
    cerrarCaptura();
    return aviso("No se pudo abrir la cámara: " + err.message, true);
  }
  const v = $("#captura-video");
  v.srcObject = captura.stream;
  await v.play();
}

function cerrarCaptura() {
  captura.stream?.getTracks().forEach((t) => t.stop());
  captura.stream = null;
  show("#modal-captura", false);
}

// Recorta la zona de la guía (86% del ancho, proporción 1.6) desde la imagen completa de la cámara.
function recortarGuia() {
  const v = $("#captura-video");
  const cont = v.parentElement;
  const ew = cont.clientWidth, eh = cont.clientHeight;
  const vw = v.videoWidth, vh = v.videoHeight;
  const escala = Math.max(ew / vw, eh / vh);
  const offX = (ew - vw * escala) / 2, offY = (eh - vh * escala) / 2;
  const gw = ew * 0.86, gh = gw / 1.6;
  const gx = (ew - gw) / 2, gy = (eh - gh) / 2;
  const c = document.createElement("canvas");
  c.width = Math.round(gw / escala);
  c.height = Math.round(gh / escala);
  c.getContext("2d").drawImage(v, (gx - offX) / escala, (gy - offY) / escala, gw / escala, gh / escala, 0, 0, c.width, c.height);
  return c;
}

function tomarFoto() {
  const canvas = recortarGuia();
  const cb = captura.cb;
  cerrarCaptura();
  cb(canvas);
}

function medianBlur5(src, w, h) {
  const out = new Uint8Array(src.length);
  const buf = new Uint8Array(25);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -2; dx <= 2; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          buf[n++] = src[yy * w + xx];
        }
      }
      buf.sort();
      out[y * w + x] = buf[12];
    }
  }
  return out;
}

// Prepara la imagen para OCR: gris, suavizado (quita la textura del carnet) y umbral de Otsu.
function prepararParaOCR(canvas) {
  const W = 2000;
  const w = W, h = Math.round(canvas.height * (W / canvas.width));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gris = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    gris[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  }
  const med = medianBlur5(gris, w, h);
  const hist = new Array(256).fill(0);
  for (const v of med) hist[v]++;
  const total = med.length;
  let suma = 0;
  for (let t = 0; t < 256; t++) suma += t * hist[t];
  let sumaB = 0, pesoB = 0, mejor = 0, umbral = 127;
  for (let t = 0; t < 256; t++) {
    pesoB += hist[t];
    if (!pesoB) continue;
    const pesoF = total - pesoB;
    if (!pesoF) break;
    sumaB += t * hist[t];
    const mB = sumaB / pesoB, mF = (suma - sumaB) / pesoF;
    const entre = pesoB * pesoF * (mB - mF) ** 2;
    if (entre > mejor) { mejor = entre; umbral = t; }
  }
  for (let j = 0; j < med.length; j++) {
    const v = med[j] > umbral ? 255 : 0;
    d[j * 4] = d[j * 4 + 1] = d[j * 4 + 2] = v;
    d[j * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

let ocr = null;
async function leerTexto(canvas) {
  if (!window.Tesseract) throw new Error("el OCR no está cargado (requiere internet la primera vez)");
  if (!ocr) {
    ocr = await Tesseract.createWorker("spa");
    await ocr.setParameters({ tessedit_pageseg_mode: "3" });
  }
  const { data } = await ocr.recognize(canvas);
  return data.text;
}

async function leerCodigo(canvas) {
  const lector = await cargarLector();
  const k = Math.min(1, 1600 / canvas.width);
  const pequeno = document.createElement("canvas");
  pequeno.width = Math.round(canvas.width * k);
  pequeno.height = Math.round(canvas.height * k);
  const ctx = pequeno.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, pequeno.width, pequeno.height);
  const res = await lector.readBarcodes(ctx.getImageData(0, 0, pequeno.width, pequeno.height), { formats: ["QRCode", "PDF417"], tryHarder: true });
  const ok = res.find((r) => r.text);
  return ok ? ok.text : null;
}

// Extrae del texto del frente: fecha de nacimiento, y (solo en el carnet de adulto) cédula y nombres.
function parsearFrenteOCR(texto) {
  const t = String(texto);
  // Se ignoran las líneas de "PADRES" (cédulas de los padres en el carnet de menor).
  const sinPadres = t.split("\n").filter((l) => !/PADRES|\//.test(l)).join("\n");
  const cedula = (sinPadres.match(/\b\d{1,2}\s?-\s?\d{3,4}\s?-\s?\d{3,4}\b/) || [""])[0].replace(/\s/g, "");

  let fecha = "";
  const f = t.match(/NACIMIENTO\s*:?\s*(\d{1,2})\s*-?\s*([a-zA-Z]{3})[a-zA-Z]*\s*-?\s*(\d{4})/i);
  if (f && MESES[f[2].toLowerCase()]) fecha = `${f[3]}-${MESES[f[2].toLowerCase()]}-${f[1].padStart(2, "0")}`;

  // Nombres: líneas solo con letras antes de "NOMBRE USUAL" o "FECHA DE NACIMIENTO".
  const rotulos = /REP[ÚU]BLICA|DOCUMENTO|IDENTIDAD|C[ÉE]DULA|USUAL|FECHA|LUGAR|NACIMIENTO|SEXO|SANGRE|EXPED|EXPIR|PANAM|JUVENIL|TRIBUNAL|ELECTORAL|DIRECCI|PADRES|TIPO/i;
  const nombres = [];
  for (const raw of t.split("\n")) {
    const l = raw.replace(/[|]/g, " ").trim();
    if (!l) continue;
    if (/NOMBRE USUAL|NACIMIENTO|LUGAR/i.test(l)) break;
    if (rotulos.test(l)) continue;
    if (/^[A-Za-zÁÉÍÓÚáéíóúÑñ][A-Za-zÁÉÍÓÚáéíóúÑñ .'-]{2,}$/.test(l)) nombres.push(l);
  }
  const r = reducirNombre(nombres[0] || "", nombres[1] || "");
  return { cedula, fecha, nombres: r.nombres, apellidos: r.apellidos };
}

function fotoAcudiente() {
  abrirCaptura("Foto del frente de la cédula del acudiente", async (canvas) => {
    aviso("Leyendo la foto… puede tardar unos segundos.");
    try {
      const qr = await leerCodigo(canvas).catch(() => null);
      const ocr = parsearFrenteOCR(await leerTexto(prepararParaOCR(canvas)));
      const d = qr ? parsearCedula(qr) : {};
      usarLecturaAcudiente({
        cedula: d.cedula || ocr.cedula,
        nombres: d.nombres || ocr.nombres,
        apellidos: d.apellidos || ocr.apellidos,
      });
    } catch (err) {
      console.error(err);
      aviso("No se pudo leer la foto (" + err.message + "). Escribe los datos.", true);
    }
  });
}

function fotosEstudiante() {
  let qr = null;
  const finalizar = (ocr) => {
    const datos = {
      cedula: qr?.cedula || "",
      nombres: qr?.nombres || "",
      apellidos: qr?.apellidos || "",
      fecha_nacimiento: qr?.fecha || ocr?.fecha || "",
    };
    abrirFormEstudiante(datos);
    const falta = [];
    if (!datos.cedula) falta.push("cédula");
    if (!datos.fecha_nacimiento) falta.push("fecha de nacimiento");
    setEstMsg(falta.length ? `No se leyó: ${falta.join(", ")}. Escríbelo a mano.` : "Revisa los datos antes de guardar.");
  };

  abrirCaptura("Foto del REVERSO (código QR)", async (reverso) => {
    aviso("Leyendo el reverso…");
    try {
      const texto = await leerCodigo(reverso);
      qr = texto ? parsearCedula(texto) : null;
    } catch (err) {
      console.error(err);
    }
    abrirCaptura("Foto del FRENTE (fecha de nacimiento)", async (frente) => {
      aviso("Leyendo el frente… puede tardar unos segundos.");
      let ocr = null;
      try {
        ocr = parsearFrenteOCR(await leerTexto(prepararParaOCR(frente)));
      } catch (err) {
        console.error(err);
      }
      finalizar(ocr);
    }, () => finalizar(null));
  }, () => finalizar(null));
}

// ---------- arranque ----------
function wire() {
  $("#login-form").addEventListener("submit", onLogin);
  $("#btn-salir").addEventListener("click", async () => {
    if (S.cola.length && !confirm("Hay cobros pendientes de enviar. Se guardan en este equipo. ¿Salir de todos modos?")) return;
    await S.sb.auth.signOut();
    location.reload();
  });
  $("#btn-sync").addEventListener("click", sincronizar);

  $("#ac-buscar").addEventListener("click", () => buscarAcudiente($("#ac-cedula").value));
  $("#ac-cedula").addEventListener("keydown", (e) => { if (e.key === "Enter") buscarAcudiente(e.target.value); });
  $("#ac-escanear").addEventListener("click", () => abrirEscaner(usarLecturaAcudiente));
  $("#ac-crear").addEventListener("click", crearAcudiente);

  $("#est-lista").addEventListener("click", (e) => {
    const b = e.target.closest("[data-del-est]");
    if (b) borrarEstudiante(b.dataset.delEst);
  });
  $("#ac-eliminar").addEventListener("click", borrarAcudiente);
  $("#est-nuevo-btn").addEventListener("click", () => abrirFormEstudiante());
  $("#est-escanear").addEventListener("click", () => abrirEscaner((raw) => {
    const p = parsearCedula(raw);
    abrirFormEstudiante({ cedula: p.cedula, nombres: p.nombres || p.nombreCompleto, apellidos: p.apellidos, fecha_nacimiento: p.fecha });
    setEstMsg(p.cedula ? "Revisa los datos antes de guardar." : "Esta lectura no trae la cédula: escríbela si la tienes.");
  }));
  $("#est-guardar").addEventListener("click", guardarEstudiante);
  $("#est-cancelar").addEventListener("click", () => show("#est-form", false));
  $("#est-volver").addEventListener("click", () => irA("paso-acudiente"));
  $("#est-continuar").addEventListener("click", irACobro);

  $("#cobro-rubros").addEventListener("change", (e) => {
    const r = e.target.dataset.rubro;
    if (!r) return;
    if (e.target.checked) S.rubros.add(r); else S.rubros.delete(r);
    renderSeguro();
    renderTotal();
  });
  $("#cobro-seguro").addEventListener("change", (e) => {
    const id = e.target.dataset.est;
    if (!id) return;
    if (e.target.checked) S.seguro.add(id); else S.seguro.delete(id);
    renderTotal();
  });
  $("#cobro-volver").addEventListener("click", () => irA("paso-estudiantes"));
  $("#cobro-preview").addEventListener("click", abrirPreview);
  $("#preview-cancelar").addEventListener("click", () => show("#modal-preview", false));
  $("#preview-confirmar").addEventListener("click", confirmarCobro);

  $("#pdf-descargar").addEventListener("click", () => {
    if (!S.pdf) return aviso("El PDF aún se está generando.", true);
    S.pdf.save(`recibo-${S.ultimo.numero}.pdf`);
  });
  $("#pdf-abrir").addEventListener("click", () => {
    if (!S.pdf) return aviso("El PDF aún se está generando.", true);
    window.open(S.pdf.output("bloburl"), "_blank");
  });
  $("#nuevo-cobro").addEventListener("click", () => {
    S.acudiente = null;
    $("#ac-cedula").value = "";
    show("#ac-nuevo", false);
    irA("paso-acudiente");
    $("#ac-cedula").focus();
  });
  $("#escaner-cerrar").addEventListener("click", cerrarEscaner);

  $("#est-grado").innerHTML = GRADOS.map((g) => `<option>${g}</option>`).join("");

  $("#ac-foto").addEventListener("click", fotoAcudiente);
  $("#est-foto").addEventListener("click", fotosEstudiante);
  $("#captura-tomar").addEventListener("click", tomarFoto);
  $("#captura-cancelar").addEventListener("click", () => {
    const cancelar = captura.onCancel;
    cerrarCaptura();
    cancelar?.();
  });

  window.addEventListener("online", async () => {
    renderEstado();
    await refrescarCatalogo();
    sincronizar();
  });
  window.addEventListener("offline", renderEstado);
  // Cada 30 s: envía cobros pendientes y recibe rubros, precios y acudientes nuevos.
  setInterval(async () => {
    await sincronizar();
    if (navigator.onLine && !S.syncing) await refrescarCatalogo();
  }, 30000);
}

async function iniciar() {
  S.cat = load(K.cat, S.cat);
  S.cola = load(K.cola, []);
  S.fallidas = load(K.fall, []);
  S.ids = load(K.ids, {});
  wire();

  if (!CONFIGURADO) return mostrarLogin("Falta configurar dashboard/config.js con la URL de Supabase.");

  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    S.sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  } catch (err) {
    console.warn(err);
    return mostrarLogin("No se pudo cargar la aplicación. Conéctate a internet una vez para instalarla.");
  }

  const { data } = await S.sb.auth.getSession();
  if (!data.session) return mostrarLogin();

  S.user = data.session.user;
  if (navigator.onLine) {
    let perfil;
    try {
      perfil = await validarPerfil(S.user);
    } catch (err) {
      // Sin conexión estable: se usa el perfil guardado y la sesión se conserva.
      console.warn(err);
      perfil = load(K.perfil, null);
      if (!perfil) return mostrarLogin("No se pudo verificar la cuenta. Revisa la conexión e intenta de nuevo.");
    }
    if (!perfil) {
      await S.sb.auth.signOut();
      return mostrarLogin("Esta cuenta no tiene acceso de cajero.");
    }
    S.perfil = perfil;
  } else {
    S.perfil = load(K.perfil, null);
  }
  await cargarAsociacion();
  mostrarApp();
  if (navigator.onLine) {
    await refrescarCatalogo();
    await sincronizar();
  }
}

iniciar();
