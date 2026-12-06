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
}
main();
