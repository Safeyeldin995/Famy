import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MessageSquare, Phone } from "lucide-react";
import { PrimaryButton } from "@/components/famio/ui";
import { GeneralProblemForm } from "@/components/support/GeneralProblemForm";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { useSupportContact } from "@/lib/db/queries";
import { useProPath } from "@/lib/provider/useProPath";
import { v5Card } from "@/lib/web/v5Classes";

const ZONE_CHANGE_PREFILL_AR = "طلب تعديل مناطق الخدمة";
const ZONE_CHANGE_PREFILL_EN = "Request to change my service areas";

export const Route = createFileRoute("/pro/support")({
  validateSearch: (search: Record<string, unknown>) => ({
    subject: typeof search.subject === "string" ? search.subject : undefined,
  }),
  component: ProSupportRoute,
});

function digits(v: string) {
  return v.replace(/[^\d+]/g, "");
}

function ProSupportRoute() {
  const { t, i18n } = useTranslation();
  const proPath = useProPath();
  const { subject } = Route.useSearch();
  const contact = useSupportContact();
  const prefill =
    subject?.trim() ||
    (i18n.language.startsWith("ar") ? ZONE_CHANGE_PREFILL_AR : ZONE_CHANGE_PREFILL_EN);

  const openWhatsapp = () => {
    const base = `https://wa.me/${digits(contact.data?.whatsapp ?? "").replace("+", "")}`;
    window.open(`${base}?text=${encodeURIComponent(prefill)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <ProviderShell hideNav>
      <div className="flex min-h-dvh w-full min-w-0 flex-col bg-background">
        <div className="space-y-4 p-5">
          <p className="text-sm text-muted-foreground">{t("pro.support.body")}</p>
          <div className={`p-4 text-sm font-semibold ${v5Card}`}>{prefill}</div>
          <PrimaryButton className="w-full" onClick={openWhatsapp} disabled={contact.isLoading}>
            <MessageSquare className="me-2 inline h-4 w-4" />
            {t("pro.support.whatsapp")}
          </PrimaryButton>
          <a
            href={`tel:${digits(contact.data?.phone ?? "")}`}
            className={`flex min-h-11 items-center justify-center gap-2 text-sm font-bold ${v5Card}`}
          >
            <Phone className="h-4 w-4" />
            {t("pro.support.call")}
          </a>
          <GeneralProblemForm />
          <Link
            to={proPath("/pro/profile") as "/pro/profile"}
            className="block text-center text-sm font-bold text-brand"
          >
            {t("common.back")}
          </Link>
        </div>
      </div>
    </ProviderShell>
  );
}
