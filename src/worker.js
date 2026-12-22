// Kairo Worker: 정적 화면은 그대로 내보내고, /api/agent만 맡는다.
// /api/agent: 로그인한 허용 사용자만 Claude(Messages API)를 부른다. API 키는 Cloudflare 비밀 값(ANTHROPIC_API_KEY)에만 둔다.
// 도구 실행(다이어리 기록)은 휴대폰 화면이 하고, 여기서는 한 번의 요청을 대신 보낼 뿐이다.
const MAX_BODY = 200_000; // 글자 수. 짧은 말 명령과 최근 대화 몇 개면 충분하다.
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8" } });

async function agent(req, env) {
  if (req.method !== "POST") return json({ error: { code: "method" } }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ error: { code: "no_key", message: "ANTHROPIC_API_KEY가 설정되지 않았어요" } }, 503);
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: { code: "login" } }, 401);
  // Supabase에 이 로그인 토큰이 누구 것인지 묻는다.
  const u = await fetch(env.SUPABASE_URL + "/auth/v1/user", { headers: { apikey: env.SUPABASE_KEY, authorization: auth } });
  if (!u.ok) return json({ error: { code: "login" } }, 401);
  const user = await u.json();
  const allowed = String(env.ALLOWED_EMAILS || "").split(/[,;\s]+/).map(s => s.replace(/["'<>]/g, "").trim().toLowerCase()).filter(Boolean);
  const me = String(user.email || "").toLowerCase();
  if (!allowed.length) return json({ error: { code: "no_allow", message: "ALLOWED_EMAILS 값이 서버에 없어요" } }, 403);
  if (!allowed.includes(me)) return json({ error: { code: "forbidden", message: "ALLOWED_EMAILS에 적힌 주소가 로그인한 " + me + " 와 달라요" } }, 403);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: { code: "too_large" } }, 413);
  let body; try { body = JSON.parse(raw) } catch { return json({ error: { code: "bad_json" } }, 400) }
  if (!Array.isArray(body.messages) || !body.messages.length) return json({ error: { code: "bad_request" } }, 400);
  const tools = Array.isArray(body.tools) ? body.tools.slice(0, 20).map(t => ({ name: String(t.name), description: String(t.description || ""), input_schema: t.input_schema || { type: "object", properties: {} } })) : undefined;

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": String(env.ANTHROPIC_API_KEY).replace(/["\s]/g, ""),
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
    },
    body: JSON.stringify({
      model: env.MODEL || "claude-opus-5-6",
      max_tokens: 8000,
      ...(typeof body.system === "string" ? { system: body.system } : {}),
      messages: body.messages,
      ...(tools && tools.length ? { tools } : {}),
      output_config: { effort: env.EFFORT || "low" }, // 짧은 다이어리 명령이라 빠르게
      fallbacks: "default",
    }),
  });
  return new Response(r.body, { status: r.status, headers: { "content-type": "application/json; charset=utf-8" } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api/agent") {
      try { return await agent(req, env) } catch (e) { return json({ error: { code: "worker", message: String(e && e.message || e) } }, 500) }
    }
    return env.ASSETS.fetch(req);
  },
};
