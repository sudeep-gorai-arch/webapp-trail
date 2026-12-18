import axios from "axios";

// Same-origin server proxy keeps the bearer credential out of browser JavaScript.
const API = axios.create({ baseURL: "/api/backend", timeout: 30000 });
const DIRECT_API = process.env.NEXT_PUBLIC_API_URL || "https://flexiwalls.onrender.com/api";
const direct = axios.create({ baseURL: DIRECT_API, timeout: 120000 });
export const guestAPI = direct;
API.interceptors.request.use(async config => {
  if (typeof window !== "undefined") {
    localStorage.removeItem("token"); // discard legacy browser-stored bearer
    const marker = localStorage.getItem("session");
    if (marker) config.headers["X-Session-Marker"] = marker;
  }
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
    // Vercel's serverless request body limit is smaller than wallpaper videos.
    // Authorize a path-bound, two-minute upload, never expose the session cookie.
    const path = config.url || "";
    const method = (config.method || "POST").toUpperCase();
    const { data } = await API.post("/auth/upload-grant", { path: "/api" + path, method });
    config.baseURL = DIRECT_API;
    config.headers.Authorization = "Upload " + data.data.grant;
    config.timeout = 120000;
  }
  return config;
});
API.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401 && typeof window !== "undefined") {
    const marker = error.config?.headers?.["X-Session-Marker"];
    if (marker && marker === localStorage.getItem("session")) {
      localStorage.removeItem("session");
      localStorage.removeItem("user");
      window.dispatchEvent(new Event("flexiwalls-settings"));
      if (window.location.pathname.startsWith("/admin")) window.location.replace("/login");
    }
  }
  return Promise.reject(error);
});
export default API;
