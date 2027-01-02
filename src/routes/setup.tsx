import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame, PrimaryButton } from "@/components/famio/ui";
import { useActiveServiceZones } from "@/lib/geo/activeServiceZones";
import {
  addressPinAreaIssue,
  applyChosenAreaToAddressFields,
  applyPinToAddressFields,
} from "@/lib/geo/addressPinArea";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { QueryError } from "@/components/famio/QueryError";
import { useApp } from "@/lib/store";
import {
  useUpdateProfile,
  useCreateAddress,
  useUpdateAddress,
  useAddresses,
  useMyProfile,
} from "@/lib/db/queries";
import { useServiceAreasSettings } from "@/lib/db/settings-queries";
import { addressSaveErrorMessage } from "@/lib/addressErrors";
import { AuthGate } from "@/components/famio/AuthGate";
import { LocationPicker, isValidLatLng } from "@/components/famio/LocationPicker";
import { Card } from "@/components/famio/ui";
import { AlertTriangle, MapPin, Loader2 } from "lucide-react";
import { isVerifiedContactPhone } from "@/lib/auth/oauthProfileCompletion";
import { v5Card, v5Selection } from "@/lib/web/v5Classes";

export const Route = createFileRoute("/setup")({ component: SetupRoute });

function SetupRoute() {
  return (
    <AuthGate>
      <Setup />
    </AuthGate>
  );
}

const FIXED_CITY = "Giza";

function Setup() {
  const { profile, setProfile } = useApp();
  const nav = useNavigate();
  const { t } = useTranslation();
  const [form, setForm] = useState({ ...profile, area: "", floor: "" });
  const [existingAddressId, setExistingAddressId] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const updateProfile = useUpdateProfile();
  const createAddress = useCreateAddress();
  const updateAddress = useUpdateAddress();
  const existingAddresses = useAddresses();
  const areasQ = useServiceAreasSettings();
  const zonesQ = useActiveServiceZones();
  const areaOptions = (areasQ.data ?? []).filter((a) => a.enabled).map((a) => a.name);
  const zones = zonesQ.data ?? [];
  const myProfile = useMyProfile();
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!myProfile.data) return;
    if (
      !isVerifiedContactPhone({
        profilePhone: myProfile.data.phone,
        profilePhoneVerified: myProfile.data.phone_verified,
      })
    ) {
      nav({ to: "/auth/phone", replace: true });
    }
  }, [myProfile.data, nav]);

  useEffect(() => {
    if (myProfile.data?.full_name) {
      setForm((f) => ({ ...f, name: myProfile.data!.full_name! }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myProfile.data?.full_name]);

  useEffect(() => {
    const list = existingAddresses.data;
    if (!list || list.length === 0) return;
    const def = list.find((a) => a.is_default) ?? list[0];
    setExistingAddressId(def.id);
    setForm((f) => ({
      ...f,
      area: def.area ?? "",
      address: def.street ?? def.line1 ?? "",
      compound: def.compound ?? "",
      building: def.building ?? "",
      floor: def.floor ?? "",
      apartment: def.apartment ?? "",
      notes: def.access_notes ?? "",
    }));
    if (isValidLatLng({ lat: def.lat ?? NaN, lng: def.lng ?? NaN })) {
      setCoords({ lat: def.lat as number, lng: def.lng as number });
    }
  }, [existingAddresses.data]);

  const update = (k: keyof typeof form, v: string) => setForm({ ...form, [k]: v });
  const chooseArea = (area: string) => {
    if (!zones.length) {
      setForm((f) => ({ ...f, area }));
      return;
    }
    const next = applyChosenAreaToAddressFields(
      { area: form.area, lat: coords?.lat ?? null, lng: coords?.lng ?? null },
      area,
      zones,
    );
    setForm((f) => ({ ...f, area: next.area ?? area }));
    if (next.lat == null || next.lng == null) setCoords(null);
    else setCoords({ lat: next.lat!, lng: next.lng! });
  };
  const pinAreaIssue =
    zones.length && form.area.trim() && coords
      ? addressPinAreaIssue({ area: form.area, lat: coords.lat, lng: coords.lng }, zones)
      : null;
  const pinOutsideChosen = pinAreaIssue === "pin_outside_chosen_area";
  const addressValid =
    form.address.trim().length > 2 &&
    form.area.trim().length > 0 &&
    isValidLatLng(coords) &&
    !pinOutsideChosen;
  const nameValid = form.name.trim().length > 1;
  const saving = updateProfile.isPending || createAddress.isPending || updateAddress.isPending;

  if (myProfile.isLoading || existingAddresses.isLoading || areasQ.isLoading) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader title={t("setup.title")} backTo="/profile" />
        <div className="grid flex-1 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand-text" />
        </div>
      </PhoneFrame>
    );
  }

  if (readFailed(myProfile)) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader title={t("setup.title")} backTo="/profile" />
        <QueryError onRetry={() => myProfile.refetch()} />
      </PhoneFrame>
    );
  }

  if (readFailed(existingAddresses)) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader title={t("setup.title")} backTo="/profile" />
        <QueryError onRetry={() => existingAddresses.refetch()} />
      </PhoneFrame>
    );
  }

  const saveNameOnly = async () => {
    if (!nameValid || saving) return;
    setFormError("");
    try {
      await updateProfile.mutateAsync({ full_name: form.name.trim() });
      setProfile(form);
      nav({ to: "/home" });
    } catch {
      toast.error(t("setup.saveFailed"));
    }
  };

  const submit = async () => {
    if (!addressValid || !nameValid || saving) return;
    if (pinOutsideChosen) {
      setFormError(
        t("addresses.pinOutsideChosenArea", {
          area: customerAreaLabel(form.area, t),
        }),
      );
      return;
    }
    setFormError("");
    if (existingAddresses.isLoading) {
      await existingAddresses.refetch();
    }
    try {
      await updateProfile.mutateAsync({ full_name: form.name.trim() });

      if (existingAddressId) {
        await updateAddress.mutateAsync({
          id: existingAddressId,
          label: "home",
          street: form.address.trim(),
          compound: form.compound || undefined,
          building: form.building || undefined,
          floor: form.floor || undefined,
          apartment: form.apartment || undefined,
          access_notes: form.notes || undefined,
          area: form.area,
          city: FIXED_CITY,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
        });
      } else {
        const isFirstAddress = (existingAddresses.data?.length ?? 0) === 0;
        await createAddress.mutateAsync({
          label: "home",
          street: form.address.trim(),
          compound: form.compound || undefined,
          building: form.building || undefined,
          floor: form.floor || undefined,
          apartment: form.apartment || undefined,
          access_notes: form.notes || undefined,
          area: form.area,
          city: FIXED_CITY,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          is_default: isFirstAddress,
        });
      }

      setProfile(form);
      nav({ to: "/home" });
    } catch (error) {
      const message = addressSaveErrorMessage(t, error, customerAreaLabel(form.area, t));
      setFormError(message);
      toast.error(message);
    }
  };

  const hasSavedAddress = (existingAddresses.data?.length ?? 0) > 0;

  return (
    <PhoneFrame bg="bg-background" wide="narrow">
      <CustomerPageHeader title={t("setup.title")} backTo="/profile" />
      <div className="flex-1 space-y-5 px-6 pb-32 pt-2">
        <Field
          label={t("setup.name")}
          value={form.name}
          onChange={(v) => update("name", v)}
          placeholder={t("setup.namePlaceholder")}
        />

        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t("setup.area")}
          </label>
          {readFailed(areasQ) ? (
            <div className="mt-2">
              <QueryError compact onRetry={() => areasQ.refetch()} />
            </div>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-3">
              {areaOptions.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => chooseArea(a)}
                  className={`focus-ring tap-scale h-14 rounded-[1.25rem] text-sm font-extrabold transition-all ${v5Selection(form.area === a)}`}
                >
                  {customerAreaLabel(a, t)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t("setup.address")}
          </label>
          <div
            className={`mt-2 flex items-start gap-3 px-4 py-3 focus-within:ring-2 focus-within:ring-brand/30 ${v5Card}`}
          >
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brand-text" />
            <textarea
              rows={2}
              placeholder={t("setup.addressPlaceholder")}
              value={form.address}
              onChange={(e) => update("address", e.target.value)}
              className="min-w-0 flex-1 resize-none bg-transparent text-pro-14 font-medium outline-none placeholder:text-muted-foreground/60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t("addresses.location", "Location on map")}
          </label>
          <Card className="mt-2 p-3">
            <LocationPicker
              value={coords}
              onChange={(pos) => {
                setCoords(pos);
                if (zones.length) {
                  const next = applyPinToAddressFields(
                    { ...form, lat: pos.lat, lng: pos.lng },
                    pos,
                    zones,
                    areaOptions,
                  );
                  setForm((f) => ({ ...f, area: next.area ?? f.area }));
                }
              }}
            />
          </Card>
          {!isValidLatLng(coords) && (
            <p className="mt-2 flex items-start gap-1.5 text-pro-12 font-semibold text-muted-foreground">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-brand-text" />
              {t("addresses.noCoordsWarning")}
            </p>
          )}
          {pinOutsideChosen && form.area && (
            <p className="mt-2 text-pro-12 font-semibold text-brand-text">
              {t("addresses.pinOutsideChosenArea", {
                area: customerAreaLabel(form.area, t),
              })}
            </p>
          )}
        </div>

        {formError ? (
          <p className="text-pro-12 font-semibold text-brand-text">{formError}</p>
        ) : null}

        <Field
          label={t("setup.building")}
          value={form.building}
          onChange={(v) => update("building", v)}
          placeholder={t("setup.buildingPlaceholder")}
        />
        <Field
          label={t("addresses.floor")}
          value={form.floor}
          onChange={(v) => update("floor", v)}
          placeholder={t("addresses.floorPlaceholder")}
        />
        <Field
          label={t("setup.apartment")}
          value={form.apartment}
          onChange={(v) => update("apartment", v)}
          placeholder={t("setup.apartmentPlaceholder")}
        />
      </div>
      <div className="action-bar safe-bottom space-y-3 px-6 pt-4">
        <PrimaryButton onClick={submit} disabled={!addressValid || !nameValid || saving}>
          {saving ? t("common.saving", "Saving…") : t("common.continue")}
        </PrimaryButton>
        {!hasSavedAddress ? (
          <>
            <button
              type="button"
              onClick={() => void saveNameOnly()}
              disabled={!nameValid || saving}
              className="focus-ring tap-scale flex min-h-12 w-full items-center justify-center rounded-[1.25rem] text-pro-14 font-extrabold text-brand-text"
            >
              {t("setup.addressLater")}
            </button>
            <p className="text-center text-pro-12 font-medium text-muted-foreground">
              {t("setup.addressLaterHint")}
            </p>
          </>
        ) : null}
      </div>
    </PhoneFrame>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {label}
      </label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2 h-14 w-full rounded-[1.25rem] border border-[var(--site-line)] bg-white px-4 text-pro-14 font-semibold outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
      />
    </div>
  );
}
