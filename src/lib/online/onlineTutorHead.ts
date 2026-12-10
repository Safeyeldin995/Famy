import { supabase } from "@/integrations/supabase/client";

const HEAD_LOOKUP_TIMEOUT_MS = 2000;

type HeadCopy = Record<"ar" | "en", { title: string; description: string }>;

/**
 * The tutor's public name for the page title, from the same anon-safe RPC the
 * guest profile card reads. Null when the tutor is not listed, on error, or when
 * the lookup is slow (the page then keeps the generic title).
 */
export async function fetchOnlineTutorHeadName(providerId: string): Promise<string | null> {
  // Only the server render needs the name for crawlers; client navigations
  // keep the page fast and set no lookup.
  if (typeof window !== "undefined") return null;
  const lookup = (async () => {
    const { data, error } = await supabase.rpc("guest_search_online_tutors" as never);
    if (error || !Array.isArray(data)) return null;
    const row = (data as { id?: string; full_name?: string | null }[]).find(
      (r) => r.id === providerId,
    );
    const name = row?.full_name?.trim();
    return name ? name : null;
  })().catch(() => null);
  const timeout = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), HEAD_LOOKUP_TIMEOUT_MS),
  );
  return Promise.race([lookup, timeout]);
}

export function onlineTutorHeadCopy(name: string | null | undefined): HeadCopy {
  if (!name) {
    return {
      ar: {
        title: "مدرس أونلاين | محفظ قرآن ومدرس لغات | فامي",
        description:
          "اطلع على بيانات المدرس والمواد والأسعار واحجز حصة تحفيظ قرآن أو لغة أونلاين على فامي",
      },
      en: {
        title: "Online tutor | Quran and languages | Famy",
        description:
          "View this tutor's subjects and prices and book Quran memorization or language lessons online on Famy.",
      },
    };
  }
  return {
    ar: {
      title: `${name} | مدرس أونلاين على فامي`,
      description: `اطلع على بيانات ${name} والمواد والأسعار، واحجز حصة تحفيظ قرآن أو لغة أونلاين على فامي`,
    },
    en: {
      title: `${name} | Online tutor on Famy`,
      description: `View ${name}'s subjects and prices and book Quran memorization or language lessons online on Famy.`,
    },
  };
}
