// Supabase Edge Function: allhome-sicherung (v2, 25.12.2026: Teil "aufbau")
// Nur-Lese-Export fuer die lokale Monatssicherung von All-Home und AllTrack
// (Skript werkzeug/sicherung/sichern.js auf dem PC des Superadmins, geplante Aufgabe ab dem 5. um 19 Uhr).
// Zugang: eigener Schluessel im Header x-sicherung, in der DB nur als SHA-256 (public.sicherung_zugang).
// Kann nichts aendern oder loeschen. Liefert:
//   teil "inhalt"  – Tabellen mit Zeilenzahl, Dateien, Konten (ohne Passwoerter); steht in der Zentrale unter Ereignisse
//   teil "tabelle" – eine Seite Zeilen einer Tabelle
//   teil "aufbau"  – Aufbau der Datenbank als SQL (Tabellen, Regeln, Funktionen, Ausloeser) und alle Migrationen, ohne Zeilen
//   teil "links"   – kurzlebige Download-Links (10 Minuten) fuer Dateien eines Buckets
// Datenbankzugriff nur ueber eigene Funktionen, die allein service_role ausfuehren darf. Ohne Anmeldung (verify_jwt aus),
// weil das Skript kein Nutzerkonto hat – der Schluessel ersetzt die Anmeldung.

const SB_URL = Deno.env.get("SUPABASE_URL") || "";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/* Geheimer Schluessel (umgeht RLS) – neuer secret key, sonst der alte service_role */
function secretHeaders(): Record<string, string> | null {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["default"]; if (typeof k === "string" && k) return { apikey: k }; } catch (_) { /* Rueckfall */ }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return legacy ? { apikey: legacy, authorization: "Bearer " + legacy } : null;
}

async function rpc(name: string, body: unknown): Promise<{ ok: boolean; data: unknown }> {
  const sh = secretHeaders();
  if (!sh) return { ok: false, data: null };
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...sh, "content-type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { console.error(name, r.status, t.slice(0, 300)); return { ok: false, data: null }; }
  try { return { ok: true, data: JSON.parse(t) }; } catch (_) { return { ok: false, data: null }; }
}

async function sha256Hex(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Nur POST." }, 405);
  const sh = secretHeaders();
  if (!SB_URL || !sh) return json({ error: "Server nicht vollstaendig eingerichtet." }, 500);

  const schluessel = req.headers.get("x-sicherung") || "";
  if (schluessel.length < 40 || schluessel.length > 100) return json({ error: "Kein Zugang." }, 401);
  const zugang = await rpc("sicherung_pruefen", { p_hash: await sha256Hex(schluessel) });
  if (!zugang.ok || zugang.data !== true) return json({ error: "Kein Zugang." }, 401);

  let p: { teil?: string; schema?: string; tabelle?: string; ab?: number; anzahl?: number; bucket?: string; pfade?: unknown };
  try { p = await req.json(); } catch (_) { return json({ error: "Ungueltige Anfrage." }, 400); }

  if (p.teil === "inhalt") {
    const r = await rpc("sicherung_inhalt", {});
    return r.ok ? json(r.data) : json({ error: "Inhaltsverzeichnis nicht lesbar." }, 500);
  }

  if (p.teil === "tabelle") {
    const name = /^[a-z_][a-z0-9_]{0,62}$/;
    if (typeof p.schema !== "string" || !name.test(p.schema) || typeof p.tabelle !== "string" || !name.test(p.tabelle)) return json({ error: "Ungueltige Tabelle." }, 400);
    const ab = Number.isFinite(p.ab) ? Math.max(0, Math.floor(p.ab as number)) : 0;
    const anzahl = Number.isFinite(p.anzahl) ? Math.min(1000, Math.max(1, Math.floor(p.anzahl as number))) : 500;
    const r = await rpc("sicherung_tabelle", { p_schema: p.schema, p_tabelle: p.tabelle, p_ab: ab, p_anzahl: anzahl });
    return r.ok ? json({ zeilen: r.data }) : json({ error: "Tabelle nicht lesbar." }, 400);
  }

  if (p.teil === "aufbau") {
    const r = await rpc("sicherung_aufbau", {});
    return r.ok ? json(r.data) : json({ error: "Aufbau nicht lesbar." }, 500);
  }

  if (p.teil === "links") {
    if (typeof p.bucket !== "string" || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(p.bucket)) return json({ error: "Ungueltiger Bucket." }, 400);
    const pfade = Array.isArray(p.pfade) ? p.pfade.filter((x) => typeof x === "string" && x.length > 0 && x.length <= 1024) as string[] : [];
    if (!pfade.length || pfade.length > 50) return json({ error: "1 bis 50 Pfade je Aufruf." }, 400);
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${p.bucket}`, {
      method: "POST",
      headers: { ...sh, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: 600, paths: pfade }),
    });
    const t = await r.text();
    if (!r.ok) { console.error("sign", r.status, t.slice(0, 300)); return json({ error: "Links nicht erstellt (" + r.status + ")." }, 502); }
    let liste: { path?: string; signedURL?: string; error?: string | null }[] = [];
    try { liste = JSON.parse(t); } catch (_) { return json({ error: "Antwort des Speichers unlesbar." }, 502); }
    return json({
      links: liste.map((x) => ({ pfad: x.path || "", url: x.signedURL ? `${SB_URL}/storage/v1${x.signedURL}` : null, fehler: x.error || null })),
    });
  }

  return json({ error: "Unbekannter Teil." }, 400);
});
