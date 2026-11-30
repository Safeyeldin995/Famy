import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { BellRing, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { useServiceAreasSettings } from "@/lib/db/settings-queries";
import { currentLang } from "@/lib/i18n";
import { isValidEgyptMobile } from "@/lib/otp/normalizePhone";

export type LeadDoor = "babysitting" | "music" | "quran" | "languages" | "tutoring";

type Status = "idle" | "sending" | "done";

/**
 * «بلغني» (#727): at-home services are booked in the app, which isn't on the
 * stores yet. Visitors leave a mobile number instead of meeting a dead end.
 */
export function AppLaunchLeadForm({
  doors,
  door,
  onDoorChange,
}: {
  doors: { key: LeadDoor; title: string }[];
  door: LeadDoor;
  onDoorChange: (door: LeadDoor) => void;
}) {
  const { t } = useTranslation();
  const areasQ = useServiceAreasSettings();
  const areas = (areasQ.data ?? []).filter((a) => a.enabled);
  const [area, setArea] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (status === "done") setStatus("idle");
    // A different service is a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [door]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!isValidEgyptMobile(phone)) {
      setError(t("site.notifyMe.errorPhone"));
      return;
    }
    if (!area) {
      setError(t("site.notifyMe.errorArea"));
      return;
    }
    setStatus("sending");
    const { error: rpcError } = await supabase.rpc(
      "submit_app_launch_lead" as never,
      {
        p_phone: phone,
        p_area: area,
        p_door: door,
        p_name: name.trim() || null,
        p_locale: currentLang() === "en" ? "en" : "ar",
      } as never,
    );
    if (rpcError) {
      setStatus("idle");
      const message = rpcError.message ?? "";
      setError(
        message.includes("LEAD_INVALID_PHONE")
          ? t("site.notifyMe.errorPhone")
          : message.includes("LEAD_INVALID_AREA")
            ? t("site.notifyMe.errorArea")
            : t("site.notifyMe.errorGeneric"),
      );
      return;
    }
    setStatus("done");
  };

  const field =
    "focus-ring min-h-12 w-full rounded-2xl border border-border bg-white px-4 text-pro-15 text-foreground";

  if (status === "done") {
    return (
      <div className="flex items-start gap-3 rounded-3xl bg-white p-5 shadow-sm" role="status">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden="true" />
        <p className="text-pro-15 font-bold text-foreground">{t("site.notifyMe.success")}</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="space-y-4 rounded-3xl bg-white p-5 shadow-sm sm:p-6"
      noValidate
    >
      <div className="flex items-center gap-2">
        <BellRing className="h-5 w-5 text-brand" aria-hidden="true" />
        <h3 className="text-pro-18 font-extrabold">{t("site.notifyMe.title")}</h3>
      </div>
      <p className="text-pro-14 leading-relaxed text-muted-foreground">{t("site.notifyMe.body")}</p>

      <fieldset className="space-y-2">
        <legend className="text-pro-13 font-bold text-foreground">
          {t("site.notifyMe.service")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {doors.map((d) => (
            <button
              key={d.key}
              type="button"
              aria-pressed={door === d.key}
              onClick={() => onDoorChange(d.key)}
              className={`focus-ring min-h-11 rounded-full border px-4 text-pro-13 font-bold ${
                door === d.key
                  ? "border-brand bg-brand text-white"
                  : "border-border bg-white text-foreground"
              }`}
            >
              {d.title}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-pro-13 font-bold text-foreground">{t("site.notifyMe.area")}</span>
          <select className={field} value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="" disabled>
              {t("site.notifyMe.area")}
            </option>
            {areas.map((a) => (
              <option key={a.name} value={a.name}>
                {customerAreaLabel(a.name, t)}
              </option>
            ))}
            <option value="other">{t("site.notifyMe.areaOther")}</option>
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-pro-13 font-bold text-foreground">{t("site.notifyMe.phone")}</span>
          <input
            className={field}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
      </div>
      <label className="block space-y-1.5">
        <span className="text-pro-13 font-bold text-foreground">{t("site.notifyMe.name")}</span>
        <input
          className={field}
          type="text"
          autoComplete="name"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      {error ? (
        <p className="text-pro-13 font-bold text-coral" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={status === "sending"}
        className="focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-brand px-6 text-pro-15 font-extrabold text-white disabled:opacity-60 sm:w-auto"
      >
        {status === "sending" ? t("site.notifyMe.sending") : t("site.notifyMe.submit")}
      </button>
      <p className="text-pro-12 text-muted-foreground">{t("site.notifyMe.privacy")}</p>
    </form>
  );
}
