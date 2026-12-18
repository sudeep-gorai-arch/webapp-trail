import { NextRequest, NextResponse } from "next/server";

const production = process.env.NODE_ENV === "production";
const name = production ? "__Host-flexiwalls_session" : "flexiwalls_session";
const sections = new Set(["auth", "users", "wallpapers", "categories", "downloads", "favorites", "subscriptions", "profile", "likes", "admin"]);
const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const opts = { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/" };

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!path.length || !sections.has(path[0]) || path.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) return fail(404, "Not found.");
  const route = "/" + path.join("/");
  const method = req.method;
  // Cookies are automatically attached: require same-origin on every mutation.
  if (method !== "GET" && method !== "HEAD") {
    const rawOrigin = req.headers.get("origin");
    let origin: URL;
    try { origin = new URL(rawOrigin || ""); } catch { return fail(403, "Cross-origin request blocked."); }
    // Next may normalize nextUrl's hostname to localhost. Compare the actual
    // browser Host (not client-supplied forwarded-host) or an explicit origin.
    const configured = process.env.WEB_APP_ORIGIN;
    const loopback = origin.hostname === "localhost" || origin.hostname === "127.0.0.1";
    if (origin.origin !== rawOrigin || origin.username || origin.password ||
        (production && origin.protocol !== "https:" && !loopback) ||
        (origin.protocol !== "https:" && origin.protocol !== "http:") ||
        (configured ? origin.origin !== new URL(configured).origin : origin.host !== req.headers.get("host"))) {
      return fail(403, "Cross-origin request blocked.");
    }
  }
  const login = method === "POST" && (route === "/auth/google" || route === "/auth/login");
  const logout = method === "POST" && route === "/auth/logout";
  const guest = route.startsWith("/downloads/public/") || route === "/downloads/guest-session";
  const base = new URL(process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL || "https://flexiwalls.onrender.com/api");
  const target = new URL(base.pathname.replace(/\/$/, "") + route, base.origin);
  target.search = req.nextUrl.search;
  const headers = new Headers();
  for (const key of ["content-type", "accept", "x-guest-id", "x-guest-credential"]) {
    const val = req.headers.get(key);
    if (val) headers.set(key, val);
  }
  const token = req.cookies.get(name)?.value;
  if (token && !login && !guest) headers.set("Authorization", "Bearer " + token);
  let upstream: Response;
  try {
    // Only configured API origin; never follow redirects with the credential.
    upstream = await fetch(target, {
      method, headers, redirect: "manual", cache: "no-store",
      body: method === "GET" || method === "HEAD" ? undefined : req.body,
      ...(req.body ? { duplex: "half" } : {}),
      signal: AbortSignal.timeout(60_000),
    } as RequestInit);
  } catch {
    const response = fail(503, "The FlexiWalls API is unavailable.");
    if (logout) response.cookies.set(name, "", { ...opts, maxAge: 0 });
    return response;
  }
  if (upstream.status >= 300 && upstream.status < 400) return fail(502, "Unexpected API redirect.");
  if (login && upstream.ok) {
    const result = await upstream.json();
    const token = result?.data?.token;
    if (typeof token !== "string" || !token) return fail(502, "Invalid login response.");
    delete result.data.token;
    const response = NextResponse.json(result, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
    response.cookies.set(name, token, { ...opts, maxAge: 7 * 24 * 60 * 60 });
    return response;
  }
  const response = new NextResponse(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
  if (logout) response.cookies.set(name, "", { ...opts, maxAge: 0 });
  return response;
}
export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
