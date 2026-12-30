import { createFileRoute } from "@tanstack/react-router";
import { isLiveKitConfigured } from "@/lib/livekit/config.server";

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const Route = createFileRoute("/api/session/capabilities")({
  server: {
    handlers: {
      GET: async () => {
        const delayMs = Number(process.env.LOCAL_CI_CAPABILITIES_DELAY_MS);
        if (Number.isFinite(delayMs) && delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        return json({ onlineSessions: isLiveKitConfigured() });
      },
    },
  },
});