// Gemeinsamer Kern der All-Home-KI-Funktionen (butler-extract, -research, -med-explain,
// -translate). Wird jeder Funktion als eigene Datei mitgegeben.
// Wer darf (nur angemeldet, Limit je Person, Tages- und Monatsbudget aus public.ki_einstellungen), was kostet es (public.ai_calls,
// gemeinsam mit AllTracks tarif-extract), und die Anfrage an Claude mit Ersatzmodell.

export const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const SB_URL = Deno.env.get("SUPABASE_URL") || "";

/* ---------- Stufen und Preise (wie AllTrack) ---------- */
export type Stufe = "basic" | "advanced" | "max";
export type Level = { model: string; maxTokens: number; effort?: string };
// basic seit 30.10.2026: Haiku 5.5 (ein Zehntel des Preises von Haiku 4.5, denkt mit, effort steuert wie viel).
// Haiku 4.5 bleibt Rückfall, falls Haiku 5.5 eine Anfrage nicht annimmt.
const MODELLE: Record<Stufe, string> = { basic: "claude-haiku-5-5", advanced: "claude-sonnet-5-5", max: "claude-opus-5-5" };
const HAIKU_ALT = "claude-haiku-4-5";
// US-Dollar je 1 Mio. Tokens (Eingabe, Ausgabe); Websuche 10 $ je 1000 Suchen.
// Haiku 5.5 ab 100.000 Eingabe-Tokens je Anfrage: 0,50 / 2,50 (siehe protokoll)
const PREISE: Record<string, [number, number]> = { "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1, 5], "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20] };
const USD_JE_SUCHE = 0.01;
// Zwischenspeicher (prompt caching): Lesen kostet diesen Anteil des Eingabepreises, Schreiben (5 Min.) 1,25x
const CACHE_LESEN: Record<string, number> = { "claude-opus-5-5": 0.05, "claude-sonnet-5-5": 0.05, "claude-haiku-5-5": 0.1, "claude-haiku-4-5": 0.1 };
/* Fester Auftrag als system-Block, der 5 Minuten zwischengespeichert wird (gleiche Auftraege kurz nacheinander: 1/20 bis 1/10 des Preises) */
export function systemFest(text: string): { type: string; text: string; cache_control: { type: string } }[] {
  return [{ type: "text", text, cache_control: { type: "ephemeral" } }];
}
// Grenzen stellt der Superadmin in der Zentrale ein (public.ki_einstellungen, gilt auch für AllTrack).
// Nur wenn die Datenbank nicht antwortet, gelten diese Rückfallwerte.
const RUECKFALL = { limit: 60, tag: 5, monat: 50 };

export function stufe(v?: string): Stufe {
  if (v === "ultra") return "max";
  return v === "basic" || v === "advanced" || v === "max" ? v : "advanced";
}
/* tok: maximale Antwortlänge je Stufe (das Mitdenken zählt mit); effort: wie gründlich (Abschreiben: "low") */
export function level(st: Stufe, tok: Record<Stufe, number>, effort = "medium"): Level {
  return { model: MODELLE[st], maxTokens: tok[st], effort };
}

/* ---------- Antworten ---------- */
export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

/* ---------- Schlüssel ---------- */
function publicKey(): string | undefined {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}")["default"]; if (typeof k === "string" && k) return k; } catch (_) { /* Rückfall */ }
  return Deno.env.get("SUPABASE_ANON_KEY") || undefined;
}
function secretHeaders(): Record<string, string> | null {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["default"]; if (typeof k === "string" && k) return { apikey: k }; } catch (_) { /* Rückfall */ }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return legacy ? { apikey: legacy, authorization: "Bearer " + legacy } : null;
}

/* ---------- Wer ruft auf, darf er? ---------- */
export type Aufrufer = { id: string; email: string; hh: string | null; modus: string };
// verify_jwt prüft nur die Signatur – auch der öffentliche anon-Schlüssel der App ist ein
// gültiges JWT. Darum: Rolle prüfen und den Nutzer beim Auth-Dienst nachschlagen.
function rolleAngemeldet(auth: string): boolean {
  const teil = auth.replace(/^Bearer\s+/i, "").split(".")[1];
  if (!teil) return false;
  try {
    const p = JSON.parse(atob(teil.replace(/-/g, "+").replace(/_/g, "/")));
    return p.role === "authenticated" && typeof p.sub === "string" && p.sub.length > 0;
  } catch (_) { return false; }
}
async function rpc(name: string, headers: Record<string, string>, body: unknown): Promise<Response> {
  return await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
}
/* Abgewiesenen Aufruf ins Ereignisprotokoll der Zentrale (best effort) */
async function abgewiesen(wer: Aufrufer, grund: string): Promise<void> {
  const sh = secretHeaders();
  if (!sh || !SB_URL) return;
  try {
    const r = await rpc("ki_abgewiesen_melden", sh, { p_user: wer.id, p_email: wer.email, p_household: wer.hh, p_grund: grund, p_modus: wer.modus });
    if (!r.ok) console.error("ki_abgewiesen_melden:", r.status, await r.text());
  } catch (e) { console.error("ki_abgewiesen_melden:", String(e)); }
}
/* Liefert den Aufrufer – oder die fertige Ablehnung. hhWunsch zählt nur, wenn er Mitglied ist. modus: wofür (Protokoll) */
export async function pruefeAufruf(req: Request, hhWunsch: unknown, modus = ""): Promise<{ wer: Aufrufer } | { antwort: Response }> {
  const auth = req.headers.get("authorization") || "";
  const key = publicKey();
  if (!rolleAngemeldet(auth) || !key || !SB_URL) return { antwort: json({ error: "Bitte anmelden.", code: "login" }, 401) };
  let id = "", email = "";
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: key, authorization: auth } });
    if (r.ok) { const u = await r.json(); id = String(u?.id || ""); email = String(u?.email || ""); }
  } catch (_) { /* unten abgelehnt */ }
  if (!id) return { antwort: json({ error: "Bitte anmelden.", code: "login" }, 401) };
  const sh = secretHeaders();
  let hh: string | null = null;
  if (sh && typeof hhWunsch === "string" && /^[0-9a-f-]{36}$/i.test(hhWunsch)) {
    try {
      const r = await fetch(`${SB_URL}/rest/v1/household_members?select=user_id&household_id=eq.${hhWunsch}&user_id=eq.${encodeURIComponent(id)}`, { headers: sh });
      const rows = r.ok ? await r.json() : [];
      if (Array.isArray(rows) && rows.length) hh = hhWunsch;
    } catch (_) { /* ohne Haus protokollieren */ }
  }
  const wer: Aufrufer = { id, email, hh, modus: String(modus || "").slice(0, 40) };
  // Grenzen und bisherige Kosten aus der Datenbank (ein Aufruf)
  let g: { limit?: number; tag?: number; monat?: number; heute?: number; monat_kosten?: number } | null = null;
  if (sh) {
    try { const r = await rpc("ki_grenzen", sh, {}); if (r.ok) g = await r.json(); } catch (_) { /* Rückfall unten */ }
  }
  // Limit je Person (fail-open bei Technikfehlern, fail-closed beim echten Limit; gesperrte Konten: keine KI)
  try {
    const r = await rpc("ai_usage_bump", { apikey: key, authorization: auth }, { p_max: Number(g?.limit) || RUECKFALL.limit });
    if (!r.ok) {
      const t = await r.text();
      if (/nicht freigegeben/.test(t)) return { antwort: json({ error: "Dein Konto ist nicht freigegeben.", code: "gesperrt" }, 403) };
      if (/ai_quota_exceeded/.test(t)) { await abgewiesen(wer, "limit"); return { antwort: json({ error: "Tageslimit für KI-Auswertungen erreicht. Morgen geht es weiter.", code: "limit" }, 429) }; }
    }
  } catch (_) { /* Kontingent inaktiv */ }
  // Tages- und Monatsbudget aller Nutzer (beide Apps zusammen)
  if (g) {
    if (Number(g.heute) >= Number(g.tag ?? RUECKFALL.tag)) { await abgewiesen(wer, "budget"); return { antwort: json({ error: "Das KI-Tagesbudget ist ausgeschöpft. Morgen geht es weiter.", code: "budget" }, 429) }; }
    if (Number(g.monat_kosten) >= Number(g.monat ?? RUECKFALL.monat)) { await abgewiesen(wer, "budget_monat"); return { antwort: json({ error: "Das KI-Monatsbudget ist ausgeschöpft.", code: "budget" }, 429) }; }
  } else if (sh) {
    try {
      const r = await rpc("ai_cost_today", sh, {});
      if (r.ok && Number(await r.json()) >= RUECKFALL.tag) { await abgewiesen(wer, "budget"); return { antwort: json({ error: "Das KI-Tagesbudget ist ausgeschöpft. Morgen geht es weiter.", code: "budget" }, 429) }; }
    } catch (_) { /* weiter */ }
  }
  return { wer };
}

/* ---------- Datenbank-Funktionen mit dem Dienstschlüssel (z. B. KI-Regeln) ---------- */
export async function dienst(name: string, body: unknown = {}): Promise<unknown> {
  const sh = secretHeaders();
  if (!sh || !SB_URL) return null;
  try {
    const r = await rpc(name, sh, body);
    if (!r.ok) { console.error(name + ":", r.status, (await r.text()).slice(0, 300)); return null; }
    return await r.json();
  } catch (e) { console.error(name + ":", String(e)); return null; }
}
/* Datei aus dem Speicher (Dienstschlüssel) – für den Prüflauf */
export async function datei(bucket: string, pfad: string): Promise<Uint8Array | null> {
  const sh = secretHeaders();
  if (!sh || !SB_URL || !pfad) return null;
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/${bucket}/${pfad.split("/").map(encodeURIComponent).join("/")}`,
      { headers: sh });
    if (!r.ok) { console.error("datei:", r.status); return null; }
    return new Uint8Array(await r.arrayBuffer());
  } catch (e) { console.error("datei:", String(e)); return null; }
}
/* Ist der Aufrufer Superadmin? (mit seinem eigenen Zugang gefragt) */
export async function istSuperadmin(req: Request): Promise<boolean> {
  const key = publicKey();
  if (!key || !SB_URL) return false;
  try {
    const r = await rpc("ist_superadmin", { apikey: key, authorization: req.headers.get("authorization") || "" }, {});
    return r.ok && (await r.json()) === true;
  } catch (_) { return false; }
}

/* ---------- Kosten protokollieren (lesen dürfen nur Admins des Hauses) ---------- */
export async function protokoll(wer: Aufrufer, mode: string, st: Stufe, modell: string,
  usage: Record<string, unknown> | undefined, ok: boolean, stopReason?: string): Promise<number> {
  // input_tokens ist nur der nicht zwischengespeicherte Rest; geschrieben kostet 1,25x, gelesen 0,05x (Opus/Sonnet 5.5) bzw. 0,1x
  const frisch = Number(usage?.input_tokens) || 0, out = Number(usage?.output_tokens) || 0;
  const schreib = Number(usage?.cache_creation_input_tokens) || 0, lese = Number(usage?.cache_read_input_tokens) || 0;
  const inp = frisch + schreib + lese;
  const suchen = Number((usage?.server_tool_use as Record<string, unknown> | undefined)?.web_search_requests) || 0;
  const preisKey = Object.keys(PREISE).find((k) => modell.indexOf(k) === 0) || "";
  let p = PREISE[preisKey] || [0, 0];
  if (preisKey === "claude-haiku-5-5" && inp > 100000) p = [0.5, 2.5];
  const leseFaktor = CACHE_LESEN[preisKey] ?? 0.1;
  const eingabe = (frisch + schreib * 1.25 + lese * leseFaktor) * p[0];
  const usd = Math.round(((eingabe + out * p[1]) / 1e6 + suchen * USD_JE_SUCHE) * 1e6) / 1e6;
  const sh = secretHeaders();
  if (sh && SB_URL) {
    try {
      const r = await fetch(`${SB_URL}/rest/v1/ai_calls`, {
        method: "POST", headers: { ...sh, "content-type": "application/json", prefer: "return=minimal" },
        body: JSON.stringify({ household_id: wer.hh, user_id: wer.id, user_email: wer.email, env: "live", mode, level: st, model: modell, input_tokens: inp, output_tokens: out, cost_usd: usd, ok,
          cache_read_tokens: lese, cache_write_tokens: schreib, stop_reason: stopReason || null }),
      });
      if (!r.ok) console.error("ai_calls:", r.status, await r.text());
    } catch (e) { console.error("ai_calls:", String(e)); }
  }
  return usd;
}

/* ---------- Claude ---------- */
// Anfrage an Claude.
// - Opus/Sonnet: lehnen die Sicherheitsfilter ab (stop_reason "refusal"), rechnet der Server mit einem passenden
//   Ersatzmodell weiter (fallbacks "default"); kennt der Server den Parameter nicht, ohne ihn wiederholen.
// - Haiku 5.5 hat keinen Server-Ersatz: bei Ablehnung einmal mit Sonnet 5.5; nimmt es eine Anfrage nicht an
//   (400/404, z. B. Werkzeug), wie bisher mit Haiku 4.5.
// - Ist Opus nicht verfügbar: Sonnet 5.5 (effort low).
export async function claude(lv: Level, body: Record<string, unknown>): Promise<{ resp: Response; lv: Level }> {
  const serverErsatz = (m: string) => m === MODELLE.max || m === MODELLE.advanced;
  const senden = (l: Level, ersatz: boolean) => {
    const b: Record<string, unknown> = { ...body, model: l.model, max_tokens: l.maxTokens };
    // effort zum output_config der Anfrage dazu (z. B. format = festes JSON-Schema); Haiku 4.5 kennt kein effort
    const oc = { ...((body.output_config as Record<string, unknown>) || {}) };
    if (l.effort && l.model !== HAIKU_ALT) oc.effort = l.effort;
    if (Object.keys(oc).length) b.output_config = oc; else delete b.output_config;
    const headers: Record<string, string> = { "content-type": "application/json", "x-api-key": ANTHROPIC_API_KEY as string, "anthropic-version": "2023-06-01" };
    if (ersatz && serverErsatz(l.model)) { headers["anthropic-beta"] = "server-side-fallback-2026-07-01"; b.fallbacks = "default"; }
    return fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(b) });
  };
  let mitErsatz = true;
  let resp = await senden(lv, mitErsatz);
  if (resp.status === 400 && serverErsatz(lv.model)) {
    const peek = await resp.clone().text();
    if (/fallback/i.test(peek)) { mitErsatz = false; resp = await senden(lv, false); }
  }
  if (resp.status === 404 || resp.status === 400) {
    const peek = await resp.clone().text();
    if (lv.model === MODELLE.basic) {
      console.warn("Haiku 5.5 nimmt die Anfrage nicht an (" + resp.status + "), Rueckfall Haiku 4.5:", peek.slice(0, 300));
      lv = { model: HAIKU_ALT, maxTokens: lv.maxTokens };
      resp = await senden(lv, false);
    } else if (lv.model !== MODELLE.advanced && /model/i.test(peek) && /not_found|not found|invalid|unknown|deprecated/i.test(peek)) {
      console.warn("Modell nicht verfuegbar, nutze Ersatz:", lv.model);
      lv = { model: MODELLE.advanced, maxTokens: lv.maxTokens, effort: "low" };
      resp = await senden(lv, mitErsatz);
    }
  }
  if (resp.ok && lv.model === MODELLE.basic) {
    try {
      const d = await resp.clone().json();
      if (d && d.stop_reason === "refusal") {
        console.warn("Haiku 5.5 lehnt ab, einmal mit Sonnet 5.5");
        lv = { model: MODELLE.advanced, maxTokens: lv.maxTokens, effort: "low" };
        resp = await senden(lv, mitErsatz);
      }
    } catch (_) { /* Antwort unten normal lesen */ }
  }
  return { resp, lv };
}
/* Fehlerantwort von Claude in eine klare Meldung übersetzen; Guthaben/Limit bei Anthropic → Ereignisprotokoll */
export async function claudeFehler(resp: Response, was: string, wer?: Aufrufer): Promise<Response> {
  const detail = await resp.text();
  const d = detail.toLowerCase();
  if (resp.status === 402 || /credit balance|insufficient|billing|payment required|quota|out of credits/.test(d)) {
    if (wer) await abgewiesen(wer, "ki_guthaben");
    return json({ error: "Das KI-Guthaben ist aufgebraucht. Bitte spaeter erneut versuchen.", code: "ki_guthaben" }, 402);
  }
  if (resp.status === 429) { if (wer) await abgewiesen(wer, "ki_limit"); return json({ error: "KI-Limit erreicht (429). Bitte spaeter erneut versuchen.", code: "limit" }, 429); }
  if (resp.status === 401) return json({ error: "KI-Schluessel ungueltig (401)." }, 502);
  console.error(was, resp.status, detail.slice(0, 500));
  return json({ error: was + " fehlgeschlagen (" + resp.status + ")." }, 502);
}
/* Text aller Textblöcke einer Claude-Antwort */
export function antwortText(data: { content?: { type: string; text?: string }[] }): string {
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("\n");
}

/* ---------- JSON aus der Antwort, auch abgeschnitten ---------- */
export function repairJson(text: string): Record<string, unknown> | null {
  if (!text) return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const tryParse = (s: string) => { try { const r = JSON.parse(s); return r && typeof r === "object" ? r : null; } catch (_) { return null; } };
  let r = tryParse(t);
  if (r) return r;
  const s = t.indexOf("{");
  if (s < 0) return null;
  t = t.slice(s);
  const e = t.lastIndexOf("}");
  if (e > 0) { r = tryParse(t.slice(0, e + 1)); if (r) return r; }
  // abgeschnitten: letzten halben Eintrag weg, offene Strings/Klammern schliessen
  let depth = 0, inStr = false, esc = false, lastGood = -1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (esc) { esc = false; continue; }
    if (c === "\\") { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { depth--; if (depth === 0) lastGood = i; }
    else if (c === "," && depth >= 1) lastGood = i;
  }
  if (lastGood <= 0) return null;
  let frag = t.slice(0, lastGood).replace(/,\s*$/, "");
  const offen: string[] = [];
  inStr = false; esc = false;
  for (let i = 0; i < frag.length; i++) {
    const c = frag[i];
    if (esc) { esc = false; continue; }
    if (c === "\\") { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === "{" || c === "[") offen.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") offen.pop();
  }
  if (inStr) frag += '"';
  while (offen.length) frag += offen.pop();
  return tryParse(frag);
}
