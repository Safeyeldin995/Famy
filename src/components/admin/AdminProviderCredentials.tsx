import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAdminProviderCredentials, useReviewCertificate } from "@/lib/db/credential-queries";
import {
  credentialErrorKey,
  signedCredentialUrl,
  yearRange,
  type CertificateRow,
} from "@/lib/provider/credentials";
import { AdminQueryError } from "./AdminQueryError";
import { ReviewCard, ReviewItem } from "./providers/ReviewItem";

/**
 * Education, experience and certificates on the admin provider page.
 * Informational for approval (no new requirement); certificates are accepted or rejected.
 */
export function AdminProviderCredentials({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const q = useAdminProviderCredentials(providerId);
  const review = useReviewCertificate(providerId);
  const present = t("providerCredentials.present");

  const openFile = async (path: string) => {
    try {
      const url = await signedCredentialUrl(supabase, path);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(t(credentialErrorKey(e)));
    }
  };

  const decide = async (
    row: CertificateRow,
    status: "verified" | "rejected" | "pending",
    reason?: string,
    done?: () => void,
  ) => {
    try {
      await review.mutateAsync({ id: row.id, status, note: reason ?? null });
      done?.();
      if (status === "verified") toast.success(t("providerCredentials.admin.verified"));
      if (status === "rejected") toast.success(t("providerCredentials.admin.rejected"));
    } catch (e) {
      toast.error(t(credentialErrorKey(e)));
    }
  };

  if (q.isError)
    return (
      <AdminQueryError
        compact
        message={t("admin.providers.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  if (!q.data) return null;
  const { certificates, education, experience } = q.data;
  if (!certificates.length && !education.length && !experience.length) return null;

  return (
    <ReviewCard
      id="admin-provider-credentials"
      labelled="admin-provider-credentials-title"
      title={t("providerCredentials.admin.title")}
    >
      <ul className="divide-y divide-border/60">
        {certificates.map((c) => (
          <ReviewItem
            key={c.id}
            id={c.id}
            title={c.title}
            meta={[
              c.issuer,
              c.issued_year,
              t(`providerCredentials.certificates.status.${c.status}`),
            ]
              .filter(Boolean)
              .join(" · ")}
            reason={c.review_note}
            decision={
              c.status === "verified"
                ? "approved"
                : c.status === "rejected"
                  ? "rejected"
                  : "pending"
            }
            canDecide
            busy={review.isPending}
            minReason={3}
            onAccept={() => void decide(c, "verified")}
            onReject={(reason, done) => void decide(c, "rejected", reason, done)}
            actions={
              <>
                {c.status !== "pending" ? (
                  <button
                    type="button"
                    disabled={review.isPending}
                    className="focus-ring min-h-11 rounded-lg px-2 text-[13px] font-semibold text-muted-foreground disabled:opacity-50"
                    onClick={() => void decide(c, "pending")}
                  >
                    {t("providerCredentials.admin.reset")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="focus-ring min-h-11 rounded-lg px-2 text-[13px] font-bold text-brand-text"
                  onClick={() => void openFile(c.file_path)}
                >
                  {t("providerCredentials.admin.openFile")}
                </button>
              </>
            }
          />
        ))}
        {education.map((e) => (
          <li key={e.id} className="py-3">
            <p className="break-words font-bold">
              {e.degree}
              {e.field_of_study ? ` · ${e.field_of_study}` : ""}
            </p>
            <p className="break-words text-[13px] text-muted-foreground">
              {[e.institution, yearRange(e.start_year, e.end_year, false, present)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
        {experience.map((w) => (
          <li key={w.id} className="py-3">
            <p className="break-words font-bold">{w.role_title}</p>
            <p className="break-words text-[13px] text-muted-foreground">
              {[w.place, yearRange(w.start_year, w.end_year, w.is_current, present)]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {w.description ? (
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{w.description}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </ReviewCard>
  );
}
