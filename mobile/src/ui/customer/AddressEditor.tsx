import { isValidLatLng } from "@shared/geo/latLng";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  useActiveZones,
  useBookingConfig,
  useCreateAddress,
  useUpdateAddress,
  type AddressInput,
} from "@/lib/bookingQueries";
import { useAddresses, useMyProfile } from "@/lib/queries";
import { useSaveCustomerName, useSaveCustomerSetup } from "@/lib/customerSetup";
import { canSaveNameOnly } from "@/lib/setupNameOnly";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { Page, QueryState, Choices, Field, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { LocationPicker } from "./LocationPicker";
import { AreaComingSoonCard } from "./AreaComingSoonCard";
import { egyptMobileE164 } from "@shared/otp/normalizePhone";
import { contactPhoneErrorKey } from "@shared/auth/oauthShared";
import { addressPinAreaIssue } from "@shared/geo/addressPinArea";
import {
  areaNameForZone,
  zoneCenter,
  zoneForAreaName,
  zoneForPoint,
} from "@shared/geo/serviceZones";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/ui/Toast";
import { space } from "@/ui/theme";
import { PhoneField } from "@/ui/PhoneField";
import { ProfileGenderField } from "@/ui/auth/ProfileGenderField";
import { customerAreaLabel } from "../../../../src/components/famio/customerAreaLabel";
export function AddressEditor({
  addressId,
  setup = false,
  onSaved,
  onClose,
}: {
  addressId?: string;
  setup?: boolean;
  onSaved?: (id: string) => void;
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const areas = useBookingConfig<{ areas: { name: string; enabled: boolean }[] }>("service_areas");
  const zones = useActiveZones();
  const save = useCreateAddress();
  const updateAddress = useUpdateAddress();
  const saveSetup = useSaveCustomerSetup();
  const saveName = useSaveCustomerName();
  const addresses = useAddresses();
  const profile = useMyProfile();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // A saved name means the customer is editing from the profile, not setting up for the first time.
  const editingProfile = setup && !!profile.data?.full_name?.trim();
  const needsPhone = setup && !!profile.data && !profile.data.phone;
  const phoneE164 = egyptMobileE164(phone);
  const initialized = useRef(false);
  const existing = setup
    ? (addresses.data?.find((a) => a.is_default) ?? addresses.data?.[0])
    : addresses.data?.find((a) => a.id === addressId);
  useEffect(() => {
    if (initialized.current || !addresses.isSuccess || (setup && !profile.isSuccess)) return;
    initialized.current = true;
    setName(profile.data?.full_name ?? "");
    if (existing)
      setValue({
        ...existing,
        label: existing.label as AddressInput["label"],
        street: existing.street ?? existing.line1 ?? "",
      });
  }, [addresses.isSuccess, profile.isSuccess, profile.data, setup, existing]);
  const [value, setValue] = useState<AddressInput>({
    label: "home",
    city: "Giza",
    street: "",
    area: "",
    lat: null,
    lng: null,
  });
  const [error, setError] = useState("");
  const [details, setDetails] = useState(false);
  const set = (key: keyof AddressInput, v: AddressInput[keyof AddressInput]) =>
    setValue((s) => ({ ...s, [key]: v }));
  const areaNames = (areas.data?.areas ?? []).filter((a) => a.enabled).map((a) => a.name);
  const areaLabel = (name: string) => customerAreaLabel(name, t);
  const pin = isValidLatLng({ lat: value.lat ?? NaN, lng: value.lng ?? NaN })
    ? { lat: value.lat!, lng: value.lng! }
    : null;
  const pinZone = pin && zones.data ? zoneForPoint(pin, zones.data) : null;
  const pinOutside = !!pin && !!zones.data && !pinZone;
  const pinAreaIssue =
    pin && zones.data && value.area?.trim()
      ? addressPinAreaIssue({ area: value.area, lat: value.lat, lng: value.lng }, zones.data)
      : null;
  const chosenZone = value.area && zones.data ? zoneForAreaName(value.area, zones.data) : null;
  const mapFocus = chosenZone ? zoneCenter(chosenZone) : null;
  // The pin decides the area: moving it into another zone switches the area.
  const setPin = (pos: { lat: number; lng: number }) => {
    const zone = zones.data ? zoneForPoint(pos, zones.data) : null;
    const area = zone ? areaNameForZone(zone, areaNames) : null;
    setValue((v) => ({ ...v, ...pos, area: area ?? v.area }));
  };
  // Picking an area moves the map there; a pin left in another area is cleared.
  const chooseArea = (area: string) => {
    const zone = zones.data ? zoneForAreaName(area, zones.data) : null;
    setValue((v) => {
      const keepPin =
        !zone ||
        !isValidLatLng({ lat: v.lat ?? NaN, lng: v.lng ?? NaN }) ||
        zoneForPoint({ lat: v.lat!, lng: v.lng! }, zones.data ?? [])?.id === zone.id;
      return keepPin ? { ...v, area } : { ...v, area, lat: null, lng: null };
    });
  };
  const leaveAfterSave = (message = "addresses.saved") => {
    toast.show(t(message));
    if (editingProfile) {
      if (router.canGoBack()) router.back();
      else router.replace("/profile");
    } else router.replace(setup ? "/home" : "/addresses");
  };
  async function submit() {
    if (
      canSaveNameOnly({ editingProfile, value, saved: existing }) &&
      !needsPhone &&
      name.trim().length >= 2 &&
      name.trim().length <= 200
    ) {
      setError("");
      try {
        await saveName.mutateAsync(name);
        if (onSaved && existing) onSaved(existing.id);
        else leaveAfterSave("profile.nameSaved");
      } catch {
        setError(t("common.somethingWentWrong"));
      }
      return;
    }
    const valid =
      value.street.trim().length > 2 &&
      !!value.area?.trim() &&
      isValidLatLng({ lat: value.lat ?? NaN, lng: value.lng ?? NaN }) &&
      (value.label !== "other" || !!value.custom_label?.trim());
    if (
      !valid ||
      (setup && name.trim().length < 2) ||
      (needsPhone && !phoneE164) ||
      (addressId && !existing)
    ) {
      setError(t("mobileBooking.addressRequired"));
      return;
    }
    if (pinAreaIssue === "pin_outside_chosen_area" && value.area) {
      setError(t("addresses.pinOutsideChosenArea", { area: areaLabel(value.area) }));
      return;
    }
    if (pinOutside) {
      setError(t("addresses.outsideServiceArea"));
      return;
    }
    setError("");
    try {
      let savedId: string;
      if (setup)
        savedId = await saveSetup.mutateAsync({
          name,
          address: value,
          addressId: existing?.id,
          contactPhone: needsPhone ? (phoneE164 ?? undefined) : undefined,
        });
      else if (existing)
        savedId = (await updateAddress.mutateAsync({ ...value, id: existing.id })).id;
      else
        savedId = (
          await save.mutateAsync({
            ...value,
            is_default: !addresses.data?.length || value.is_default,
          })
        ).id;
      if (onSaved) onSaved(savedId);
      else {
        leaveAfterSave();
      }
    } catch (error) {
      const message =
        error && typeof error === "object" && "message" in error ? String(error.message) : "";
      setError(
        t(/PHONE_/.test(message) ? contactPhoneErrorKey(message) : "common.somethingWentWrong"),
      );
    }
  }
  const mapPinFeedback = () => {
    if (pinAreaIssue === "pin_outside_chosen_area" && value.area && !pinOutside) {
      return (
        <Text size="xs" tone="danger">
          {t("addresses.pinOutsideChosenArea", { area: areaLabel(value.area) })}
        </Text>
      );
    }
    if (pinOutside && pin) {
      return (
        <>
          <Text size="xs" tone="danger">
            {t("addresses.outsideServiceArea")}
          </Text>
          <AreaComingSoonCard pin={pin} />
        </>
      );
    }
    if (pinZone && value.area) {
      return (
        <Text size="xs" tone="muted">
          {t("addresses.pinInArea", { area: areaLabel(value.area) })}
        </Text>
      );
    }
    return null;
  };
  return (
    <Page
      title={t(
        setup ? "setup.title" : addressId ? "addresses.editAddress" : "addresses.addAddress",
      )}
      header={
        <CustomerPageHeader
          title={t(
            setup ? "setup.title" : addressId ? "addresses.editAddress" : "addresses.addAddress",
          )}
          backTo={setup ? "/profile" : "/addresses"}
          onBack={onClose}
        />
      }
      queries={[areas, zones, addresses, profile]}
      contentStyle={{
        paddingHorizontal: space.xxl,
        paddingTop: setup ? space.sm : space.lg,
        gap: space.xl,
      }}
      footer={
        <View style={{ gap: space.sm }}>
          <Button
            label={t(setup ? "common.continue" : "common.save")}
            loading={
              save.isPending || updateAddress.isPending || saveSetup.isPending || saveName.isPending
            }
            disabled={
              areas.isLoading ||
              areas.isError ||
              zones.isLoading ||
              zones.isError ||
              addresses.isLoading ||
              addresses.isError ||
              profile.isLoading ||
              profile.isError ||
              (!!addressId && !existing)
            }
            onPress={() => void submit()}
          />
          {setup && !editingProfile && !addresses.data?.length ? (
            <Button
              variant="secondary"
              label={t("setup.addressLater")}
              disabled={
                saveName.isPending || name.trim().length < 2 || (needsPhone && !phoneE164)
              }
              loading={saveName.isPending}
              onPress={() => {
                if (name.trim().length < 2) {
                  setError(t("mobileBooking.addressRequired"));
                  return;
                }
                if (needsPhone && !phoneE164) {
                  setError(t("mobileBooking.addressRequired"));
                  return;
                }
                void (async () => {
                  setError("");
                  try {
                    if (needsPhone && phoneE164) {
                      const { error: phoneError } = await supabase.rpc("set_my_contact_phone", {
                        p_phone: phoneE164,
                      });
                      if (phoneError) throw phoneError;
                    }
                    await saveName.mutateAsync(name);
                    router.replace("/home");
                  } catch (error) {
                    const message =
                      error && typeof error === "object" && "message" in error
                        ? String(error.message)
                        : "";
                    setError(
                      t(
                        /PHONE_/.test(message)
                          ? contactPhoneErrorKey(message)
                          : "common.somethingWentWrong",
                      ),
                    );
                  }
                })();
              }}
            />
          ) : null}
        </View>
      }
    >
      <QueryState query={areas} />
      <QueryState query={addresses} />
      {setup ? (
        <Field
          label={t("setup.name")}
          placeholder={t("setup.namePlaceholder")}
          value={name}
          onChangeText={setName}
        />
      ) : null}
      {setup ? <ProfileGenderField saved={profile.data?.avatar_style} /> : null}
      {needsPhone && (
        <View style={{ gap: space.sm }}>
          <PhoneField label={t("oauth.phoneLabel")} value={phone} onChangeText={setPhone} />
          <Text size="xs" tone="muted">
            {t("oauth.phoneHint")}
          </Text>
        </View>
      )}
      {!setup && (
        <Choices
          label={t("addresses.labelField")}
          value={value.label}
          onChange={(v) => set("label", v)}
          options={["home", "work", "family", "other"].map((v) => ({
            value: v,
            label: t(`addresses.label.${v}`),
          }))}
        />
      )}
      {value.label === "other" && (
        <Field
          label={t("addresses.customLabelPlaceholder")}
          value={value.custom_label || ""}
          onChangeText={(v) => set("custom_label", v)}
        />
      )}
      <Choices
        layout="grid"
        label={t("setup.area")}
        value={value.area || ""}
        onChange={chooseArea}
        options={areaNames.map((name) => ({ value: name, label: areaLabel(name) }))}
      />
      {areas.isSuccess && areaNames.length === 0 ? (
        <Text size="sm" tone="muted" testID="address-no-areas">
          {t("setup.noAreasYet")}
        </Text>
      ) : null}
      <Field
        label={t("setup.address")}
        placeholder={t("setup.addressPlaceholder")}
        value={value.street}
        onChangeText={(v) => set("street", v)}
        multiline={setup}
      />
      {setup ? (
        <View style={{ gap: space.sm }}>
          <Text size="xs" weight="bold" tone="muted">
            {t("addresses.location")}
          </Text>
          <LocationPicker value={pin} focus={mapFocus} zones={zones.data} onChange={setPin} />
          {mapPinFeedback()}
        </View>
      ) : null}
      <View style={{ flexDirection: setup ? "column" : "row", flexWrap: "wrap", gap: space.md }}>
        {(setup
          ? (["building", "floor", "apartment"] as const)
          : (["compound", "building", "floor", "apartment"] as const)
        ).map((key) => (
          <View key={key} style={setup ? undefined : { flexBasis: "47%", flexGrow: 1 }}>
            <Field
              label={t(key === "floor" ? "addresses.floor" : `setup.${key}`)}
              placeholder={t(
                key === "floor" ? "addresses.floorPlaceholder" : `setup.${key}Placeholder`,
              )}
              value={value[key] || ""}
              onChangeText={(v) => set(key, v)}
            />
          </View>
        ))}
      </View>
      {!setup ? (
        <View style={{ gap: space.sm }}>
          <Text size="xs" weight="bold" tone="muted">
            {t("addresses.location")}
          </Text>
          <LocationPicker value={pin} focus={mapFocus} zones={zones.data} onChange={setPin} />
          {mapPinFeedback()}
        </View>
      ) : null}
      {!setup && (
        <>
          <Button
            variant="secondary"
            label={t("customerSetup.arrivalDetails")}
            onPress={() => setDetails(!details)}
          />
          {details && (
            <>
              <Field
                label={t("addresses.landmark")}
                value={value.landmark || ""}
                onChangeText={(v) => set("landmark", v)}
              />
              <Field
                label={t("setup.notes")}
                value={value.access_notes || ""}
                onChangeText={(v) => set("access_notes", v)}
                multiline
              />
            </>
          )}
          <Choices
            label={t("mobile.defaultAddress")}
            value={value.is_default ? "yes" : "no"}
            onChange={(v) => set("is_default", v === "yes")}
            options={[
              { value: "yes", label: t("mobileBooking.yes") },
              { value: "no", label: t("mobileBooking.no") },
            ]}
          />
        </>
      )}
      {error && <Text tone="danger">{error}</Text>}
    </Page>
  );
}
