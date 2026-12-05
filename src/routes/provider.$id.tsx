import { createFileRoute } from "@tanstack/react-router";
import { siteHead, siteLanguage } from "@/lib/site/seo";
import { ProviderProfile } from "@/pages/provider.id";

export const Route = createFileRoute("/provider/$id")({
  head: ({ matches, params }) =>
    siteHead(
      `/provider/${params.id}`,
      {
        ar: {
          title: "مقدم خدمة على فامي | Famy",
          description:
            "شارك معك أحدهم مقدم خدمة على فامي، نزل التطبيق لترى ملفه وتحجز",
        },
        en: {
          title: "Famy provider profile",
          description:
            "Someone shared a Famy provider with you. Get the app to view their profile and book.",
        },
      },
      siteLanguage(matches),
    ),
  component: ProviderProfile,
});
