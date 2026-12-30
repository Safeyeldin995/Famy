import "./customerForms.css";
import { customerAreaLabel } from "./customerAreaLabel";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Home, Briefcase, Users, MapPin, Star, AlertTriangle, Loader2 } from "lucide-react";
import { PrimaryButton, Card } from "@/components/famio/ui";
import { LocationPicker, isValidLatLng } from "@/components/famio/LocationPicker";
import { useServiceAreasSettings } from "@/lib/db/settings-queries";
import type { AddressInput, AddressLabel } from "@/lib/db/queries";
import { useActiveServiceZones } from "@/lib/geo/activeServiceZones";
import {
  addressPinAreaIssue,
  applyChosenAreaToAddressFields,
  applyPinToAddressFields,
} from "@/lib/geo/addressPinArea";

const FIXED_CITY = "Giza";

const LABELS: { key: AddressLabel; icon: typeof Home }[] = [
  { key: "home", icon: Home },
  { key: "work", icon: Briefcase },
  { key: "family", icon: Users },
  { key: "other", icon: MapPin },
];

export type AddressFormValue = {
  label: AddressLabel;
  customLabel: string;
  area: string;
  street: string;
  building: string;
  floor: string;
  apartment: string;
  compound: string;
  landmark: string;
  accessNotes: string;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
};

export function emptyAddressFormValue(): AddressFormValue {
  return {
    label: "home",
    customLabel: "",
    area: "",
    street: "",
    building: "",
    floor: "",
    apartment: "",
    compound: "",
    landmark: "",
    accessNotes: "",
    lat: null,
    lng: null,
    isDefault: false,
  };
}

export function AddressForm({
  value,
  onChange,
  onSubmit,
  submitting,
  submitLabel,
  showDefaultToggle = true,
}: {
  value: AddressFormValue;
  onChange: (v: AddressFormValue) => void;
  onSubmit: () => void;
  submitting: boolean;
  submitLabel: string;
  showDefaultToggle?: boolean;
}) {
  const { t } = useTranslation();
  const areasQ = useServiceAreasSettings();
  const zonesQ = useActiveServiceZones();
  const areaOptions = (areasQ.data ?? []).filter((a) => a.enabled).map((a) => a.name);
  const [touched, setTouched] = useState(false);
  const zones = zonesQ.data ?? [];
  const pin = isValidLatLng({ lat: value.lat ?? NaN, lng: value.lng ?? NaN })
    ? { lat: value.lat!, lng: value.lng! }
    : null;
  const pinAreaIssue = zones.length && value.area.trim() ? addressPinAreaIssue(value, zones) : null;
  const pinOutsideChosen = pinAreaIssue === "pin_outside_chosen_area";

  const set = <K extends keyof AddressFormValue>(k: K, v: AddressFormValue[K]) =>
    onChange({ ...value, [k]: v });
  const chooseArea = (area: string) => {
    onChange(
      zones.length
        ? (applyChosenAreaToAddressFields(value, area, zones) as AddressFormValue)
        : { ...value, area },
    );
  };

  const valid =
    value.street.trim().length > 1 &&
    value.area.trim().length > 0 &&
    isValidLatLng({ lat: value.lat ?? NaN, lng: value.lng ?? NaN }) &&
    (value.label !== "other" || value.customLabel.trim().length > 0) &&
    !pinOutsideChosen;

  const submit = () => {
    setTouched(true);
    if (!valid || submitting || zonesQ.isLoading) return;
    if (pinOutsideChosen) return;
    onSubmit();
  };

  return (
    <div className="space-y-5">
      <div>
        <label className="block text-pro-12 font-bold uppercase tracking-wide text-muted-foreground">
          {t("addresses.labelField", "Label")}
        </label>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {LABELS.map(({ key, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => set("label", key)}
              className={`flex flex-col items-center gap-1.5 rounded-[1.25rem] border py-3 text-pro-12 font-bold transition-all ${
                value.label === key
                  ? "border-brand bg-brand/5 text-brand-text"
                  : "border-border/80 bg-surface text-muted-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t(`addresses.label.${key}`)}
            </button>
          ))}
        </div>
        {value.label === "other" && (
          <input
            value={value.customLabel}
            onChange={(e) => set("customLabel", e.target.value)}
            placeholder={t("addresses.customLabelPlaceholder", "Name this address")}
            className="mt-2 h-12 w-full rounded-2xl border border-border/80 bg-surface px-4 text-pro-14 font-medium outline-none focus:border-brand"
          />
        )}
        {touched && value.label === "other" && value.customLabel.trim().length === 0 && (
          <p className="mt-1 text-pro-12 font-semibold text-brand-text">
            {t("validation.required")}
          </p>
        )}
      </div>

      <div>
        <label className="block text-pro-12 font-bold uppercase tracking-wide text-muted-foreground">
          {t("setup.area")}
        </label>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {areaOptions.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => chooseArea(a)}
              className={`h-14 rounded-2xl border text-pro-14 font-semibold transition-all ${
                value.area === a
                  ? "border-brand bg-brand/5 text-brand-text"
                  : "border-border/80 bg-surface text-muted-foreground"
              }`}
            >
              {customerAreaLabel(a, t)}
            </button>
          ))}
        </div>
        {touched && !value.area && (
          <p className="mt-1 text-pro-12 font-semibold text-brand-text">
            {t("validation.required")}
          </p>
        )}
      </div>

      <Field
        label={t("setup.address")}
        value={value.street}
        onChange={(v) => set("street", v)}
        placeholder={t("setup.addressPlaceholder")}
      />
      {touched && value.street.trim().length < 2 && (
        <p className="-mt-3 text-pro-12 font-semibold text-brand-text">
          {t("validation.required")}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t("setup.compound")}
          value={value.compound}
          onChange={(v) => set("compound", v)}
          placeholder={t("setup.compoundPlaceholder")}
        />
        <Field
          label={t("setup.building")}
          value={value.building}
          onChange={(v) => set("building", v)}
          placeholder={t("setup.buildingPlaceholder")}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t("addresses.floor", "Floor")}
          value={value.floor}
          onChange={(v) => set("floor", v)}
          placeholder={t("addresses.floorPlaceholder", "Floor number")}
        />
        <Field
          label={t("setup.apartment")}
          value={value.apartment}
          onChange={(v) => set("apartment", v)}
          placeholder={t("setup.apartmentPlaceholder")}
        />
      </div>
      <details className="rounded-2xl border border-border/60 p-4">
        <summary className="focus-ring flex min-h-11 cursor-pointer items-center text-pro-14 font-bold">
          {t("customerSetup.arrivalDetails")}
        </summary>
        <Field
          label={t("addresses.landmark", "Nearby landmark")}
          value={value.landmark}
          onChange={(v) => set("landmark", v)}
          placeholder={t("addresses.landmarkPlaceholder", "Optional")}
        />

        <div>
          <label className="block text-pro-12 font-bold uppercase tracking-wide text-muted-foreground">
            {t("setup.notes")}
          </label>
          <textarea
            rows={2}
            placeholder={t("setup.notesPlaceholder")}
            value={value.accessNotes}
            onChange={(e) => set("accessNotes", e.target.value)}
            className="mt-2 w-full resize-none rounded-2xl border border-border/80 bg-surface px-4 py-3 text-pro-14 outline-none focus:border-brand"
          />
        </div>
      </details>
      <div>
        <label className="block text-pro-12 font-bold uppercase tracking-wide text-muted-foreground">
          {t("addresses.location", "Location on map")}
        </label>
        <Card className="mt-2 p-3">
          <LocationPicker
            className="customer-location-picker"
            value={pin}
            onChange={(pos) =>
              onChange(
                zones.length
                  ? (applyPinToAddressFields(value, pos, zones, areaOptions) as AddressFormValue)
                  : { ...value, lat: pos.lat, lng: pos.lng },
              )
            }
          />
        </Card>
        {!pin && (
          <p className="mt-2 flex items-start gap-1.5 text-pro-12 font-semibold text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-brand-text" />
            {t("addresses.noCoordsWarning")}
          </p>
        )}
        {pinOutsideChosen && value.area && (
          <p className="mt-2 text-pro-12 font-semibold text-brand-text">
            {t("addresses.pinOutsideChosenArea", {
              area: customerAreaLabel(value.area, t),
            })}
          </p>
        )}
        {pin && !pinAreaIssue && value.area ? (
          <p className="mt-2 text-pro-12 font-medium text-muted-foreground">
            {t("addresses.pinInArea", { area: customerAreaLabel(value.area, t) })}
          </p>
        ) : null}
      </div>

      {showDefaultToggle && (
        <button
          type="button"
          onClick={() => set("isDefault", !value.isDefault)}
          className="flex w-full items-center justify-between rounded-2xl bg-surface px-4 py-3.5 shadow-soft"
        >
          <span className="flex items-center gap-2 text-pro-14 font-bold">
            <Star
              className={`h-4 w-4 ${value.isDefault ? "fill-brand text-brand-text" : "text-muted-foreground"}`}
            />
            {t("addresses.setAsDefault", "Set as default address")}
          </span>
          <span
            className={`grid h-6 w-11 items-center rounded-full px-0.5 transition-all ${value.isDefault ? "justify-end bg-brand" : "justify-start bg-border"}`}
          >
            <span className="h-5 w-5 rounded-full bg-white shadow" />
          </span>
        </button>
      )}

      <PrimaryButton onClick={submit} disabled={submitting || zonesQ.isLoading}>
        {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : submitLabel}
      </PrimaryButton>
    </div>
  );
}

export function addressFormValueToInput(v: AddressFormValue): AddressInput {
  return {
    label: v.label,
    custom_label: v.label === "other" ? v.customLabel.trim() : null,
    city: FIXED_CITY,
    area: v.area || null,
    street: v.street.trim(),
    building: v.building.trim() || null,
    floor: v.floor.trim() || null,
    apartment: v.apartment.trim() || null,
    compound: v.compound.trim() || null,
    landmark: v.landmark.trim() || null,
    access_notes: v.accessNotes.trim() || null,
    lat: v.lat,
    lng: v.lng,
    is_default: v.isDefault,
  };
}

export function addressRowToFormValue(row: any): AddressFormValue {
  return {
    label: (row.label ?? "other") as AddressLabel,
    customLabel: row.custom_label ?? "",
    area: row.area ?? "",
    street: row.street ?? row.line1 ?? "",
    building: row.building ?? "",
    floor: row.floor ?? "",
    apartment: row.apartment ?? "",
    compound: row.compound ?? "",
    landmark: row.landmark ?? "",
    accessNotes: row.access_notes ?? "",
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    isDefault: !!row.is_default,
  };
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
      <label className="block text-pro-12 font-bold uppercase tracking-wide text-muted-foreground">
        {label}
      </label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2 h-14 w-full rounded-2xl border border-border/80 bg-surface px-4 text-pro-14 font-medium outline-none focus:border-brand"
      />
    </div>
  );
}
