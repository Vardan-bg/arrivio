import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req: Request) => {
  const { queue_id, new_password } = await req.json();
  if (!queue_id || !new_password) {
    return new Response(JSON.stringify({ error: "queue_id and new_password required" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: monitor, error: fetchErr } = await supabase
    .from("queue_monitors")
    .select("email")
    .eq("queue_id", queue_id)
    .single();

  if (fetchErr || !monitor) {
    return new Response(JSON.stringify({ error: "Monitor not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
  }

  const { data: users, error: listErr } = await supabase.auth.admin.listUsers();
  if (listErr) {
    return new Response(JSON.stringify({ error: listErr.message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  const authUser = users.users.find((u) => u.email === monitor.email);
  if (!authUser) {
    return new Response(JSON.stringify({ error: "Auth user not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
  }

  const { error: updateErr } = await supabase.auth.admin.updateUserById(authUser.id, { password: new_password });
  if (updateErr) {
    return new Response(JSON.stringify({ error: updateErr.message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  const { error: dbErr } = await supabase
    .from("queue_monitors")
    .update({ password: new_password })
    .eq("queue_id", queue_id);

  if (dbErr) {
    return new Response(JSON.stringify({ error: dbErr.message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  return new Response(JSON.stringify({ email: monitor.email, password: new_password }), { status: 200, headers: { "Content-Type": "application/json" } });
});
