import API, { guestAPI } from "./api";
import { ApiResponse, Download } from "@/types/wallpaper";

const pending = new Map<string, Promise<{ downloadUrl: string }>>();
const guestHeaders = async () => {
    let id = localStorage.getItem("guest-id");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("guest-id", id); }
    const { data } = await guestAPI.post<ApiResponse<{ credential: string }>>("/downloads/guest-session", {}, { headers: { "x-guest-id": id } });
    return { "x-guest-id": id, "x-guest-credential": data.data.credential };
};
export const addDownload = (wallpaperId: string): Promise<{ downloadUrl: string }> => {
    const session = localStorage.getItem("session");
    const owner = session || "guest";
    const key = "download-retry:" + owner + ":" + wallpaperId;
    const existing = pending.get(key);
    if (existing) return existing;
    const promise = (async () => {
        const base = session ? "/downloads" : "/downloads/public";
        const client = session ? API : guestAPI;
        const headers = session ? {} : await guestHeaders();
        let id = localStorage.getItem(key);
        if (!id) {
            await client.post(base + "/preflight", { wallpaperId }, { headers });
            id = crypto.randomUUID();
            localStorage.setItem(key, id);
        }
        if (localStorage.getItem("session") !== session) throw new Error("Account changed. Retry the download.");
        const commit = () => client.post<ApiResponse<{ downloadUrl: string }>>(base + "/commit", { wallpaperId, clientRequestId: id }, { headers });
        let response;
        try { response = await commit(); }
        catch (error: any) {
            if (error?.response?.status !== 409) throw error;
            id = crypto.randomUUID();
            localStorage.setItem(key, id);
            response = await commit();
        }
        const url = new URL(response.data.data.downloadUrl);
        const origin = new URL(process.env.NEXT_PUBLIC_API_URL || "https://flexiwalls.onrender.com/api").origin;
        if (url.origin !== origin || url.protocol !== "https:" || !url.pathname.startsWith("/api/media/") || url.username || url.password)
            throw new Error("Invalid protected media URL.");
        localStorage.removeItem(key);
        return { downloadUrl: url.href };
    })().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
};
export const startProtectedDownload = async (id: string) => {
    const { downloadUrl } = await addDownload(id);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.rel = "noopener noreferrer";
    link.referrerPolicy = "no-referrer";
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
};
export const downloadError = (error: any) => error?.response?.data?.message || error?.message || "Download failed. Please retry.";

export const getDownloads = async (
    limit = 20,
    offset = 0,
) => {
    const response = await API.get<ApiResponse<Download[]>>(
        "/downloads",
        {
            params: {
                limit,
                offset,
            },
        },
    );

    return response.data;
};
