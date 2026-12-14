// Edge Function: borra un usuario por completo (cuenta de acceso + perfil).
//  - admin: borra cajeros y usuarios de consulta de su asociación.
//  - superadmin: borra administradores, cajeros y consultas de cualquier asociación.
// No borra usuarios que tengan cobros registrados (para no perder el historial): en ese caso hay que desactivarlos.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1. Quién llama.
    const caller = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: userErr } = await caller.auth.getUser();
    if (userErr || !user) return json({ error: "No autenticado." }, 401);

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: perfil } = await admin
      .from("usuarios").select("rol,activo,asociacion_id").eq("id", user.id).maybeSingle();
    if (!perfil || !perfil.activo || !["superadmin", "admin"].includes(perfil.rol)) {
      return json({ error: "No tienes permiso para borrar usuarios." }, 403);
    }

    // 2. A quién se borra.
    const { id } = await req.json();
    if (!id) return json({ error: "Falta el usuario a borrar." }, 400);
    if (id === user.id) return json({ error: "No puedes borrar tu propia cuenta." }, 400);

    const { data: objetivo } = await admin
      .from("usuarios").select("rol,asociacion_id,nombre").eq("id", id).maybeSingle();
    if (!objetivo) return json({ error: "El usuario no existe." }, 404);

    if (perfil.rol === "admin") {
      if (objetivo.asociacion_id !== perfil.asociacion_id) {
        return json({ error: "Ese usuario no pertenece a tu asociación." }, 403);
      }
      if (!["cajero", "consulta"].includes(objetivo.rol)) {
        return json({ error: "Solo puedes borrar cajeros o usuarios de consulta." }, 403);
      }
    } else {
      if (objetivo.rol === "superadmin") {
        return json({ error: "No se puede borrar al superadministrador." }, 403);
      }
    }

    // 3. No borrar si tiene cobros registrados (se pierde el historial).
    const { count, error: cuentaErr } = await admin
      .from("transacciones").select("id", { count: "exact", head: true }).eq("cajero_id", id);
    if (cuentaErr) return json({ error: cuentaErr.message }, 400);
    if ((count ?? 0) > 0) {
      return json({
        error: `${objetivo.nombre} tiene ${count} cobro(s) registrado(s). Para conservar el historial no se puede borrar; desactívalo en su lugar.`,
      }, 409);
    }

    // 4. Borrar la cuenta de acceso (el perfil se borra en cascada) y su firma.
    const { error: delErr } = await admin.auth.admin.deleteUser(id);
    if (delErr) return json({ error: delErr.message }, 400);
    await admin.from("usuarios").delete().eq("id", id);
    if (objetivo.asociacion_id) {
      await admin.storage.from("firmas").remove([`${objetivo.asociacion_id}/${id}.png`]);
    }

    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
