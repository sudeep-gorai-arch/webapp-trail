import { NextRequest, NextResponse } from "next/server";

const production = process.env.NODE_ENV === "production";
const name = production ? "__Host-flexiwalls_session" : "flexiwalls_session";
const sections = new Set(["auth", "users", "wallpapers", "categories", "downloads", "favorites", "profile", "likes", "admin", "admin-wallpapers"]);
const wallpaperId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isRead = (method: string) => method === "GET" || method === "HEAD";

function freeWallpaper(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if ("wallpaper" in row) return freeWallpaper(row.wallpaper);
  return row.isPremium === false && row.is_premium !== true && row.premiumLocked !== true;
}

function freeData(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter(freeWallpaper);
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    if (Array.isArray(row.wallpapers)) return { ...row, wallpapers: row.wallpapers.filter(freeWallpaper) };
  }
  return freeWallpaper(value) ? value : null;
}

const fail = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const opts = { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/" };

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!path.length || !sections.has(path[0]) || path.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) return fail(404, "Not found.");
  const adminCatalog = path[0] === "admin-wallpapers" && req.method === "GET" && (path.length === 1 || (path.length === 2 && wallpaperId.test(path[1])));
  if (path[0] === "admin-wallpapers" && !adminCatalog) return fail(404, "Not found.");
  const route = adminCatalog ? ["/wallpapers", ...path.slice(1)].join("/") : "/" + path.join("/");
  const method = req.method;
  const lower = path.map(part => part.toLowerCase());
  if (lower[0] === "wallpapers" && lower[1] === "premium") return fail(404, "Not found.");
  const publicWallpaperRead = lower[0] === "wallpapers" && (lower.length <= 2 ||
    (lower.length === 3 && (lower[1] === "category" || lower[1] === "slug" || lower[2] === "related")));
  const filterCatalog = isRead(method) && (publicWallpaperRead ||
    (lower[0] === "favorites" && (lower.length === 1 || lower[1] === "live")) ||
    (lower[0] === "downloads" && lower.length === 1));
  if (filterCatalog && method === "HEAD") return new NextResponse(null, { status: 404 });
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
  if (isRead(method) && lower[0] === "wallpapers" && lower.length === 1) {
    target.searchParams.set("premium", "false");
  }
  const headers = new Headers();
  for (const key of ["content-type", "accept", "x-guest-id", "x-guest-credential"]) {
    const val = req.headers.get(key);
    if (val) headers.set(key, val);
  }
  const token = req.cookies.get(name)?.value;
  if (token && !login && !guest) headers.set("Authorization", "Bearer " + token);
  if (adminCatalog) {
    if (!token) return fail(401, "Sign in required.");
    try {
      const profile = new URL(base.pathname.replace(/\/$/, "") + "/users/me", base.origin);
      const check = await fetch(profile, {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10000),
      });
      if (!check.ok) return fail(403, "Admin access required.");
      const user = (await check.json()).data;
      const role = typeof user?.role === "string" ? user.role : user?.role?.name;
      if (role !== "ADMIN") return fail(403, "Admin access required.");
    } catch {
      return fail(503, "The FlexiWalls API is unavailable.");
    }
  }
  let body = isRead(method) ? undefined : req.body;
  const guardedDownload = method === "POST" && (
    ["/downloads", "/downloads/preflight", "/downloads/commit", "/downloads/public/preflight", "/downloads/public/commit"].includes("/" + lower.join("/")) ||
    (lower[0] === "wallpapers" && lower.length === 3 && lower[2] === "download"));
  if (guardedDownload) {
    let id = path[1];
    if (lower[0] === "downloads") {
      const reader = req.body?.getReader();
      if (!reader) return fail(400, "Invalid download request.");
      const decoder = new TextDecoder();
      let raw = "";
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 4096) {
            await reader.cancel();
            return fail(413, "Invalid download request.");
          }
          raw += decoder.decode(chunk.value, { stream: true });
        }
        raw += decoder.decode();
        id = JSON.parse(raw)?.wallpaperId;
      } catch {
        return fail(400, "Invalid download request.");
      }
      body = new Response(raw).body;
    }
    if (typeof id !== "string" || !wallpaperId.test(id)) return fail(400, "Invalid wallpaper.");
    const lookup = new URL(base.pathname.replace(/\/$/, "") + "/wallpapers/" + id, base.origin);
    try {
      const check = await fetch(lookup, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10000) });
      if (check.status === 404 || check.status === 403) return fail(404, "Wallpaper unavailable.");
      if (check.status === 429) {
        const response = fail(429, "Please retry the download later.");
        const retry = check.headers.get("retry-after");
        if (retry) response.headers.set("Retry-After", retry);
        return response;
      }
      if (!check.ok) return fail(check.status === 503 ? 503 : 502, "The FlexiWalls API is unavailable.");
      if (!freeWallpaper((await check.json()).data)) return fail(404, "Wallpaper unavailable.");
    } catch {
      return fail(503, "The FlexiWalls API is unavailable.");
    }
  }
  let upstream: Response;
  try {
    // Only configured API origin; never follow redirects with the credential.
    upstream = await fetch(target, {
      method, headers, redirect: "manual", cache: "no-store",
      body,
      ...(body ? { duplex: "half" } : {}),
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
  if (filterCatalog && upstream.ok) {
    try {
      const result = await upstream.json();
      const data = freeData(result.data);
      if (data === null) return fail(404, "Wallpaper unavailable.");
      return NextResponse.json({ ...result, data }, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
    } catch {
      return fail(502, "Invalid catalog response.");
    }
  }
  const response = new NextResponse(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
  if (logout) response.cookies.set(name, "", { ...opts, maxAge: 0 });
  return response;
}
export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
