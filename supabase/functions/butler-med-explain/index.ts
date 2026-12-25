// Supabase Edge Function: butler-med-explain - stillgelegt am 25.12.2026 (All-Home 1.40.0, Arztdokument erklaeren wurde nie genutzt).
// Antwortet nur noch „gibt es nicht mehr“: kein Schluessel, kein KI-Aufruf, keine Daten. Loeschen: Supabase-Dashboard > Edge Functions.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return new Response(JSON.stringify({ error: "Diese Funktion gibt es nicht mehr. Bitte All-Home neu laden.", code: "entfernt" }), { status: 410, headers: { ...cors, "content-type": "application/json" } });
});
