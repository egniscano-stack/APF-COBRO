// Informe general público: los padres lo ven con el enlace o el QR.
// Solo muestra totales por rubro; se actualiza cada 10 segundos.
const CFG = window.APP_CONFIG || {};
const params = new URLSearchParams(location.search);
const token = params.get("t");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + Number(n || 0).toFixed(2);
const $ = (s) => document.querySelector(s);

function pintar(d) {
  $("#nombre").textContent = d.asociacion;
  if (d.logo_url) $("#logo").src = d.logo_url;
  $("#total").textContent = money(d.total_general);
  $("#total2").textContent = money(d.total_general);
  $("#cobros").textContent = d.total_cobros;
  $("#tabla").innerHTML = (d.rubros || []).map((r) =>
    `<tr><td>${esc(r.nombre)}</td><td class="num">${r.cobros}</td><td class="num">${money(r.total)}</td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">Aún no hay cobros registrados.</td></tr>`;
}

async function main() {
  if (!token) return ($("#estado").textContent = "Enlace incompleto. Pide el código QR a la asociación.");
  if (!CFG.SUPABASE_URL) return ($("#estado").textContent = "Informe no disponible en este momento.");
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

  async function actualizar() {
    const { data, error } = await sb.rpc("informe_publico", { p_token: token });
    if (error) return ($("#estado").textContent = "No se pudo cargar el informe. Reintentando…");
    if (!data) return ($("#estado").textContent = "Este enlace ya no está activo.");
    pintar(data);
    $("#estado").textContent = `Actualizado: ${new Date().toLocaleTimeString("es-PA")} · se actualiza solo`;
  }
  await actualizar();
  setInterval(actualizar, 10000);

  // Consulta de seguro por cédula: solo muestra nombre y estado.
  $("#buscar-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const cedula = $("#cedula").value.trim();
    const cont = $("#resultado");
    if (!cedula) return;
    cont.innerHTML = `<p class="muted">Buscando…</p>`;
    const { data, error } = await sb.rpc("estado_seguro_publico", { p_token: token, p_cedula: cedula });
    if (error) return (cont.innerHTML = `<p class="muted">No se pudo consultar. Intenta de nuevo.</p>`);
    if (!data) return (cont.innerHTML = `<p class="muted">Este enlace ya no está activo.</p>`);
    if (!data.encontrado) {
      return (cont.innerHTML = `<div class="resultado neutro"><div class="icono">🔎</div><div class="estado-txt">No encontrado</div><div>No hay un estudiante registrado con esa cédula. Revisa el número o consulta en la asociación.</div></div>`);
    }
    if (data.asegurado) {
      cont.innerHTML = `<div class="resultado asegurado"><div class="icono">✅</div><div class="estado-txt">ASEGURADO</div><div class="nombre">${esc(data.nombre)}</div><div class="muted">Seguro de vida pagado este año</div></div>`;
    } else {
      cont.innerHTML = `<div class="resultado no-asegurado"><div class="icono">❌</div><div class="estado-txt">NO ASEGURADO</div><div class="nombre">${esc(data.nombre)}</div><div>No tiene el seguro de vida pagado este año. Acércate a la asociación.</div></div>`;
    }
  });
}
main();
