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
            "حد شارك معاك مقدم خدمة على فامي. حمل التطبيق علشان تشوف البروفايل وتحجز.",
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
