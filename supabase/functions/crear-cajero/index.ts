// Edge Function: crea un usuario (Auth + fila en usuarios) dentro de una asociación.
//  - superadmin: crea administradores o cajeros de cualquier asociación (asociacion_id obligatorio).
//  - admin: crea cajeros o usuarios de consulta de su propia asociación.
// La clave service_role la inyecta Supabase; nunca llega al navegador.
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

    // 2. Su perfil y rol.
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: perfil } = await admin
      .from("usuarios").select("rol,activo,asociacion_id").eq("id", user.id).maybeSingle();
    if (!perfil || !perfil.activo || !["superadmin", "admin"].includes(perfil.rol)) {
      return json({ error: "No tienes permiso para crear usuarios." }, 403);
    }

    // 3. Datos.
    const body = await req.json();
    const nombre = String(body.nombre ?? "").trim();
    const correo = String(body.email ?? "").trim().toLowerCase();
    const clave = String(body.password ?? "");
    if (!nombre) return json({ error: "El nombre es obligatorio." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return json({ error: "Correo no válido." }, 400);
    if (clave.length < 8) return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);

    // 4. Rol y asociación según quien llama.
    //  - superadmin: admin, cajero o consulta (de cualquier asociación).
    //  - admin: cajero o consulta (solo de su asociación).
    const pedido = String(body.rol ?? "cajero");
    let rol = "cajero";
    let asociacion: string | null = perfil.asociacion_id;
    if (perfil.rol === "superadmin") {
      if (!body.asociacion_id) return json({ error: "Elige la asociación." }, 400);
      if (!["admin", "cajero", "consulta"].includes(pedido)) return json({ error: "Rol no válido." }, 400);
      asociacion = String(body.asociacion_id);
      rol = pedido;
    } else {
      if (pedido === "admin") return json({ error: "Solo el superadministrador crea administradores." }, 403);
      if (!["cajero", "consulta"].includes(pedido)) return json({ error: "Rol no válido." }, 400);
      rol = pedido;
    }

    // 5. Cuenta de Auth (correo ya confirmado).
    const { data: creado, error: createErr } = await admin.auth.admin.createUser({
      email: correo, password: clave, email_confirm: true,
    });
    if (createErr || !creado.user) {
      return json({ error: createErr?.message ?? "No se pudo crear la cuenta." }, 400);
    }

    // 6. Perfil. Si falla, se deshace la cuenta para no dejar usuarios huérfanos.
    const { error: insErr } = await admin.from("usuarios").insert({
      id: creado.user.id, nombre, rol, activo: true, asociacion_id: asociacion,
    });
    if (insErr) {
      await admin.auth.admin.deleteUser(creado.user.id);
      return json({ error: insErr.message }, 400);
    }
    return json({ ok: true, id: creado.user.id, rol });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
