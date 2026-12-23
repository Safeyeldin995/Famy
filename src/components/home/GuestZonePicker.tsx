import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { useTranslation } from "react-i18next";
import { useActiveZones } from "@/lib/provider/onboarding-queries";
import { v5Card } from "@/lib/web/v5Classes";

/** Signed-out visitors choose an area to see the providers who serve it. */
export function GuestZonePicker({
  zoneId,
  title,
  onChange,
}: {
  zoneId: string | null;
  /** Why the area is asked for; the default suits a list of providers. */
  title?: string;
  onChange: (id: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const zonesQ = useActiveZones();
  const ar = (i18n.language ?? "ar").startsWith("ar");
  if (readFailed(zonesQ)) {
    return (
      <div className="mt-4">
        <QueryError compact onRetry={() => void zonesQ.refetch()} />
      </div>
    );
  }
  return (
    <div className={`mt-4 p-4 ${v5Card}`} data-testid="guest-zone-picker">
      {!zoneId ? (
        <p className="mb-3 text-pro-14 font-extrabold text-foreground">
          {title ?? t("customerRound2.guestAreaTitle")}
        </p>
      ) : null}
      <label className="block text-pro-12 font-bold text-muted-foreground" htmlFor="guest-zone">
        {t("customerRound2.guestAreaLabel")}
      </label>
      <select
        id="guest-zone"
        value={zoneId ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        disabled={zonesQ.isLoading}
        className="focus-ring mt-1 h-12 w-full rounded-2xl border border-[var(--site-line)] bg-white px-3 text-pro-14 font-bold text-foreground"
      >
        <option value="">{t("customerRound2.guestAreaPlaceholder")}</option>
        {(zonesQ.data ?? []).map((z) => (
          <option key={z.id} value={z.id}>
            {ar ? z.name_ar || z.name_en : z.name_en || z.name_ar}
          </option>
        ))}
      </select>
    </div>
  );
}
