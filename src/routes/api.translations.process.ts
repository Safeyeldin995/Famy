import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import type { TextLang } from "@/lib/translation/textLanguage";
import type { TranslationJob } from "@/lib/translation/translationPlan";

/**
 * Called every minute by the database (pg_cron + pg_net) while provider text
 * waits for translation. Authenticated by a single-use ticket created by the
 * database (claim_text_translation_ticket), so no shared secret is needed.
 */

const BodySchema = z.object({ ticket: z.string().uuid() });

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

export const Route = createFileRoute("/api/translations/process")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const rpc: Rpc = (fn, args) => (supabaseAdmin as unknown as { rpc: Rpc }).rpc(fn, args);

        const claim = await rpc("claim_text_translation_ticket", { p_ticket: parsed.ticket });
        if (claim.error) return json({ ok: false, error: "server_error" }, 500);
        if (claim.data !== true) return json({ ok: false, error: "unauthorized" }, 401);

        const { createGatewayTranslator, resolveGatewayToken, translationErrorLabel } =
          await import("@/lib/translation/translator.server");
        const token = resolveGatewayToken(request);
        if (!token) return json({ ok: false, error: "translation_unavailable" }, 503);

        const translator = createGatewayTranslator(token);
        const { runTranslationWorker } = await import("@/lib/translation/worker");

        try {
          const result = await runTranslationWorker(
            {
              claimJobs: async (limit) => {
                const { data, error } = await rpc("claim_text_translation_jobs", {
                  p_limit: limit,
                });
                if (error) throw new Error("claim_failed");
                return (data ?? []) as TranslationJob[];
              },
              reserveBudget: async (chars) => {
                const { data, error } = await rpc("reserve_text_translation_budget", {
                  p_chars: chars,
                });
                if (error) throw new Error("budget_failed");
                return data === true;
              },
              translate: (text, sourceLang, targetLang) =>
                translator.translate(text, sourceLang, targetLang),
              saveTranslation: async (input) => {
                const { error } = await rpc("save_text_translation", {
                  p_entity_type: input.entityType,
                  p_entity_id: input.entityId,
                  p_field: input.field,
                  p_target_lang: input.targetLang,
                  p_source_lang: input.sourceLang,
                  p_source_hash: input.sourceHash,
                  p_translated_text: input.text,
                  p_model: translator.model,
                });
                if (error) throw new Error("save_failed");
              },
              finishJob: async (input) => {
                const { error } = await rpc("finish_text_translation_job", {
                  p_entity_type: input.entityType,
                  p_entity_id: input.entityId,
                  p_field: input.field,
                  p_version: input.version,
                  p_ok: input.ok,
                  p_error: input.error,
                  p_keep_langs: input.keepLangs as TextLang[],
                });
                if (error) throw new Error("finish_failed");
              },
              errorLabel: translationErrorLabel,
              // Stay well inside the function time limit; leftovers run next minute.
              deadlineMs: 25_000,
            },
            10,
          );
          return json({ ok: true, ...result });
        } catch (error) {
          const name = error instanceof Error ? error.name : "unknown";
          const message = error instanceof Error ? error.message.slice(0, 200) : "";
          console.error("[api.translations.process] failed", name, message);
          return json({ ok: false, error: "server_error" }, 500);
        }
      },
    },
  },
});
