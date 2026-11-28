import Anthropic from "@anthropic-ai/sdk";
import type { TextLang } from "./textLanguage";
import {
  DEFAULT_TRANSLATION_MODEL,
  TRANSLATION_SYSTEM_PROMPT,
  TranslationRejected,
  buildTranslationUserMessage,
  cleanTranslation,
  maxTokensFor,
} from "./translatorPrompt";

const AI_GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh";

export interface Translator {
  model: string;
  translate(text: string, sourceLang: TextLang, targetLang: TextLang): Promise<string>;
}

/**
 * Credential for the Vercel AI Gateway. On Vercel, every function request
 * carries a short-lived OIDC token (x-vercel-oidc-token), so no secret needs
 * to be stored. AI_GATEWAY_API_KEY is an optional override.
 */
export function resolveGatewayToken(request?: Request): string | null {
  const fromEnvKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (fromEnvKey) return fromEnvKey;
  const fromHeader = request?.headers.get("x-vercel-oidc-token")?.trim();
  if (fromHeader) return fromHeader;
  const fromEnvOidc = process.env.VERCEL_OIDC_TOKEN?.trim();
  return fromEnvOidc || null;
}

export function translationModel(): string {
  return process.env.TRANSLATION_MODEL?.trim() || DEFAULT_TRANSLATION_MODEL;
}

export function createGatewayTranslator(token: string): Translator {
  const client = new Anthropic({
    apiKey: token,
    baseURL: AI_GATEWAY_BASE_URL,
    timeout: 25_000,
    maxRetries: 1,
  });
  const model = translationModel();

  return {
    model,
    async translate(text, sourceLang, targetLang) {
      const response = await client.messages.create({
        model,
        max_tokens: maxTokensFor(text),
        // A plain translation needs no reasoning; keep every token for the output.
        thinking: { type: "disabled" },
        system: TRANSLATION_SYSTEM_PROMPT,
        messages: [
          { role: "user", content: buildTranslationUserMessage(text, sourceLang, targetLang) },
        ],
      });

      if (response.stop_reason === "refusal") throw new TranslationRejected("refusal");
      if (response.stop_reason === "max_tokens") throw new TranslationRejected("max_tokens");

      const output = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("")
        .trim();
      return cleanTranslation(output, text, targetLang);
    },
  };
}

/** Short, non-sensitive error label for logs and the job table. */
export function translationErrorLabel(error: unknown): string {
  if (error instanceof TranslationRejected) return `rejected:${error.message}`;
  if (error instanceof Anthropic.APIError) return `api_${error.status ?? "error"}`;
  if (error instanceof Error) return error.name.slice(0, 60);
  return "unknown";
}
