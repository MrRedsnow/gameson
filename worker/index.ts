/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import type { CatanLiveNamespace } from "../lib/catan-live-server";
import type { CoreBallLiveNamespace } from "../lib/core-ball-live-server";
import { routeBaintpallRoom, type BaintpallRoomNamespace } from "./baintpall-room";
export { BaintpallRoom } from "./baintpall-room";
export { CatanLobbyLive } from "./catan-lobby-live";
export { CoreBallLobbyLive } from "./core-ball-lobby-live";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  CATAN_LIVE: CatanLiveNamespace;
  CORE_BALL_LIVE: CoreBallLiveNamespace;
  BAINTPALL_ROOM: BaintpallRoomNamespace;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/baintpall/rooms" || url.pathname.startsWith("/api/baintpall/rooms/")) {
      try { return await routeBaintpallRoom(request, env.BAINTPALL_ROOM); }
      catch { return Response.json({ error: "Baintpall ist momentan nicht erreichbar." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
    }

    if (url.pathname === "/api/core-ball/live") {
      try {
        const { upgradeCoreBallLive } = await import("../lib/core-ball-live-server");
        return await upgradeCoreBallLive(request, env.CORE_BALL_LIVE);
      }
      catch { return Response.json({ error: "Die Live-Verbindung ist momentan nicht erreichbar." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
    }

    if (url.pathname === "/api/catan/live") {
      try {
        const { upgradeCatanLive } = await import("../lib/catan-live-server");
        return await upgradeCatanLive(request, env.CATAN_LIVE);
      }
      catch { return Response.json({ error: "Die Live-Verbindung ist momentan nicht erreichbar." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
