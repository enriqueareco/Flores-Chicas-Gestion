// Función "cabana-registro": crea el usuario de una persona invitada a la cabaña, o le cambia la contraseña si ya tenía.
// Hacen falta el correo autorizado y el código de la invitación. Usa la clave de servicio, que nunca sale de Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://enriqueareco.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const NO = "Ese correo y ese código no coinciden con una invitación vigente. Fijate que el correo sea el mismo que le pasaste a quien te invitó.";
const DEBIL = "La contraseña es muy fácil. Usá 8 caracteres o más, con letras y números.";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "No permitido" }, 405);
  try {
    const crudo = await req.text();
    if (crudo.length > 2000) return json({ error: NO }, 400);
    let d: Record<string, unknown>;
    try { d = JSON.parse(crudo) ?? {}; } catch { return json({ error: NO }, 400); }
    const correo = String(d.correo ?? "").trim().toLowerCase();
    const codigo = String(d.codigo ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const clave = String(d.clave ?? "");
    const nombre = String(d.nombre ?? "").trim().slice(0, 80);
    if (!correo.includes("@") || codigo.length !== 10) return json({ error: NO }, 400);
    const bytes = new TextEncoder().encode(clave).length;
    const local = correo.split("@")[0];
    if (clave.length < 8 || !/\p{L}/u.test(clave) || !/\d/.test(clave) || (local.length >= 4 && clave.toLowerCase().includes(local))) return json({ error: DEBIL }, 400);
    if (bytes > 72) return json({ error: "La contraseña es demasiado larga." }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
    const v = await sb.rpc("cabana_ver_invitacion", { p_correo: correo, p_codigo: codigo });
    if (v.error) throw v.error;
    if (!v.data) return json({ error: NO }, 400);
    if (v.data.user_id && !v.data.propio) return json({ error: "Ese correo ya tiene usuario. Ingresá con tu contraseña de siempre." }, 409);

    let id: string | undefined = v.data.user_id ?? undefined, nuevo = false;
    if (id) {
      const u = await sb.auth.admin.updateUserById(id, { password: clave });
      if (u.error) { if (/password|weak/i.test(u.error.message)) return json({ error: DEBIL }, 400); throw u.error; }
    } else {
      // "solo_cabana" lo deja afuera de la app del campo. La persona no lo puede cambiar.
      const u = await sb.auth.admin.createUser({ email: correo, password: clave, email_confirm: true, app_metadata: { solo_cabana: "si" }, user_metadata: nombre ? { nombre } : {} });
      if (u.error) { if (/password|weak/i.test(u.error.message)) return json({ error: DEBIL }, 400); throw u.error; }
      id = u.data.user!.id; nuevo = true;
    }
    const a = await sb.rpc("cabana_alta", { p_correo: correo, p_codigo: codigo, p_user: id, p_nombre: nombre });
    if (a.error || !a.data) {
      if (nuevo) await sb.auth.admin.deleteUser(id!);
      if (a.error) throw a.error;
      return json({ error: NO }, 400);
    }
    return json({ ok: true });
  } catch (e) {
    console.error("cabana-registro", (e as Error)?.message ?? e);
    return json({ error: "No se pudo completar el registro. Probá de nuevo en un rato." }, 500);
  }
});
