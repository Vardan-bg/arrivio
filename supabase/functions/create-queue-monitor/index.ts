import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req: Request) => {
  const { queue_id, password } = await req.json();
  if (!queue_id || !password) {
    return new Response(JSON.stringify({ error: "queue_id and password required" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const email = `qm-${queue_id.slice(0, 8)}@arrivio.app`;

  const { data: user, error: createErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createErr) {
    return new Response(JSON.stringify({ error: createErr.message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  const { error: insertErr } = await supabase.from("queue_monitors").insert({
    queue_id,
    email,
    password,
  });

  if (insertErr) {
    await supabase.auth.admin.deleteUser(user.user.id);
    return new Response(JSON.stringify({ error: insertErr.message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  return new Response(JSON.stringify({ email, password }), { status: 200, headers: { "Content-Type": "application/json" } });
});
