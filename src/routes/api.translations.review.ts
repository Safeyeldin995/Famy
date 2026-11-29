import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import { z } from "zod";
import { detectTextLang } from "@/lib/translation/textLanguage";
import { MAX_SOURCE_CHARS, sourceHash } from "@/lib/translation/translationPlan";

/**
 * «ترجم» on a customer review: translate one visible review into the reader's
 * language on demand. The result is cached (same source text is never
 * translated twice), so the cost per review is bounded no matter who taps.
 *
 * #600: signed-in readers only, with per-user and per-IP request limits and a
 * per-user daily character budget (reserve_review_translation_request), on top
 * of the global daily budget.
 */

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function clientIpHash(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update(`famy-review-translation:${ip}`).digest("hex");
}

const BodySchema = z.object({
  reviewId: z.string().uuid(),
  field: z.enum(["comment", "provider_reply"]),
  lang: z.enum(["ar", "en"]),
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

type Rpc = (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message?: string } | null }>;

export const Route = createFileRoute("/api/translations/review")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: z.infer<typeof BodySchema>;
        try {
          body = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }

        const token = bearerToken(request);
        if (!token) return json({ ok: false, error: "sign_in_required" }, 401);

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const rpc: Rpc = (fn, args) => (supabaseAdmin as unknown as { rpc: Rpc }).rpc(fn, args);

        const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
        const userId = userData?.user?.id;
        if (userError || !userId) return json({ ok: false, error: "sign_in_required" }, 401);
        const ipHash = clientIpHash(request);

        const reserve = async (chars: number) => {
          const res = await rpc("reserve_review_translation_request", {
            p_user_id: userId,
            p_ip_hash: ipHash,
            p_chars: chars,
          });
          if (res.error) return "server_error";
          return typeof res.data === "string" ? res.data : "server_error";
        };

        const gate = await reserve(0);
        if (gate === "server_error") return json({ ok: false, error: "server_error" }, 500);
        if (gate !== "ok") return json({ ok: false, error: "busy" }, 429);

        const source = await rpc("review_text_for_translation", {
          p_review_id: body.reviewId,
          p_field: body.field,
        });
        if (source.error) return json({ ok: false, error: "server_error" }, 500);
        const row = (Array.isArray(source.data) ? source.data[0] : null) as {
          source_text: string | null;
          existing_hashes: Record<string, string> | null;
        } | null;
        const text = row?.source_text?.trim() ?? "";
        if (!text) return json({ ok: false, error: "not_found" }, 404);

        const sourceLang = detectTextLang(text);
        if (!sourceLang || sourceLang === body.lang) {
          return json({ ok: true, text, translated: false });
        }

        const hash = await sourceHash(body.lang, text);
        if (row?.existing_hashes?.[body.lang] === hash) {
          const cached = await rpc("get_text_translations", {
            p_entity_type: "review",
            p_entity_ids: [body.reviewId],
            p_lang: body.lang,
          });
          const hit = (
            cached.data as Array<{ field: string; translated_text: string }> | null
          )?.find((r) => r.field === body.field);
          if (!cached.error && hit) {
            return json({ ok: true, text: hit.translated_text, translated: true });
          }
        }

        if (text.length > MAX_SOURCE_CHARS) return json({ ok: false, error: "too_long" }, 422);

        const { createGatewayTranslator, resolveGatewayToken, translationErrorLabel } =
          await import("@/lib/translation/translator.server");
        const gatewayToken = resolveGatewayToken(request);
        if (!gatewayToken) return json({ ok: false, error: "translation_unavailable" }, 503);

        const personal = await reserve(text.length);
        if (personal === "server_error") return json({ ok: false, error: "server_error" }, 500);
        if (personal !== "ok") return json({ ok: false, error: "busy" }, 429);

        const budget = await rpc("reserve_text_translation_budget", { p_chars: text.length });
        if (budget.error) return json({ ok: false, error: "server_error" }, 500);
        if (budget.data !== true) return json({ ok: false, error: "busy" }, 429);

        const translator = createGatewayTranslator(gatewayToken);
        try {
          const translated = await translator.translate(text, sourceLang, body.lang);
          const saved = await rpc("save_text_translation", {
            p_entity_type: "review",
            p_entity_id: body.reviewId,
            p_field: body.field,
            p_target_lang: body.lang,
            p_source_lang: sourceLang,
            p_source_hash: hash,
            p_translated_text: translated,
            p_model: translator.model,
          });
          if (saved.error) console.error("[api.translations.review] save failed");
          return json({ ok: true, text: translated, translated: true });
        } catch (error) {
          console.error("[api.translations.review] failed", translationErrorLabel(error));
          return json({ ok: false, error: "translation_failed" }, 502);
        }
      },
    },
  },
});
