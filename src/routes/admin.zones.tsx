import { ConfirmCatalogButton, catalogName } from "@/components/admin/CatalogControls";
import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminSearchBar } from "@/components/admin/AdminSearchBar";
import {
  EditorCard,
  ListSkeleton,
  PageActions,
  StatusTabs,
  primaryButton,
  rowButton,
  rowDangerButton,
  sectionTitle,
  settingsCard,
  settingsScreen,
} from "@/components/admin/settings/ui";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import {
  useAdminZones,
  useCreateZone,
  useUpdateZone,
  useSetZoneActive,
  useCheckZoneOverlap,
  useTestPointInZone,
  useZoneServiceCoverage,
  useSetZoneService,
  useZoneProviderCoverage,
  useSetZoneProvider,
  useAdminPickerServices,
  useAdminServices,
  useAdminProviders,
  useAllZoneCombinations,
  useSyncZoneCombinations,
  type AdminZoneInput,
} from "@/lib/db/admin-queries";
import { combinationLabel, partnerZoneIdsFor } from "@/lib/geo/zoneCombinations";
import { LocationPicker, isValidLatLng } from "@/components/famio/LocationPicker";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { ZoneServiceMatrix } from "@/components/admin/ZoneServiceMatrix";
import { OnlineGovernoratesPanel } from "@/components/admin/OnlineGovernoratesPanel";
import {
  ZonePolygonEditor,
  type LatLng,
  type OtherZone,
} from "@/components/famio/ZonePolygonEditor";

export const Route = createFileRoute("/admin/zones")({ component: AdminZones });

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

type BoundaryType = "polygon" | "circle";

type ZoneForm = {
  name_en: string;
  name_ar: string;
  boundary_type: BoundaryType;
  polygon: LatLng[];
  center_lat: number | null;
  center_lng: number | null;
  radius_km: string;
  travel_fee: string;
  combinablePartnerIds: string[];
};

const EMPTY_FORM: ZoneForm = {
  name_en: "",
  name_ar: "",
  boundary_type: "polygon",
  polygon: [],
  center_lat: null,
  center_lng: null,
  radius_km: "5",
  travel_fee: "0",
  combinablePartnerIds: [],
};

function formFromZone(z: any, combinablePartnerIds: string[] = []): ZoneForm {
  return {
    name_en: z.name_en ?? "",
    name_ar: z.name_ar ?? "",
    boundary_type: z.boundary_type === "circle" ? "circle" : "polygon",
    polygon: Array.isArray(z.polygon) ? z.polygon : [],
    center_lat: z.center_lat ?? null,
    center_lng: z.center_lng ?? null,
    radius_km: String(z.radius_km ?? 5),
    travel_fee: String(z.travel_fee ?? 0),
    combinablePartnerIds,
  };
}

function toOtherZone(z: any): OtherZone | null {
  if (z.boundary_type === "polygon" && Array.isArray(z.polygon) && z.polygon.length >= 3) {
    return { id: z.id, label: z.name_en, boundary_type: "polygon", polygon: z.polygon };
  }
  if (
    z.boundary_type !== "polygon" &&
    isValidLatLng({ lat: z.center_lat, lng: z.center_lng }) &&
    z.radius_km
  ) {
    return {
      id: z.id,
      label: z.name_en,
      boundary_type: "circle",
      center: { lat: z.center_lat, lng: z.center_lng },
      radiusKm: Number(z.radius_km),
    };
  }
  return null;
}

function validate(f: ZoneForm, t: (key: string) => string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!f.name_en.trim()) errors.name_en = t("admin.cancellationReasons.nameEnRequired");
  if (!f.name_ar.trim()) errors.name_ar = t("admin.cancellationReasons.nameArRequired");
  const fee = Number(f.travel_fee);
  if (!Number.isFinite(fee) || fee < 0) errors.travel_fee = t("admin.services.mustBeZeroOrMore");
  if (f.boundary_type === "polygon") {
    if (f.polygon.length < 3) errors.polygon = t("admin.zones.polygonTooFewPoints");
  } else {
    if (!isValidLatLng({ lat: f.center_lat ?? NaN, lng: f.center_lng ?? NaN }))
      errors.center = t("admin.zones.setCenter");
    const radius = Number(f.radius_km);
    if (!Number.isFinite(radius) || radius <= 0)
      errors.radius_km = t("admin.services.mustBeGreaterThanZero");
  }
  return errors;
}

function toInput(f: ZoneForm, isActive: boolean): AdminZoneInput {
  const base = {
    name_en: f.name_en.trim(),
    name_ar: f.name_ar.trim(),
    travel_fee: Number(f.travel_fee),
    is_active: isActive,
  };
  if (f.boundary_type === "polygon") {
    return {
      ...base,
      boundary_type: "polygon",
      polygon: f.polygon,
      center_lat: null,
      center_lng: null,
      radius_km: null,
    };
  }
  return {
    ...base,
    boundary_type: "circle",
    polygon: null,
    center_lat: f.center_lat!,
    center_lng: f.center_lng!,
    radius_km: Number(f.radius_km),
  };
}

function dbErrorMessage(e: any, t: (key: string) => string): string {
  return e?.message ?? t("admin.cancellationReasons.genericError");
}

function OverlapWarning({ polygon, excludeZoneId }: { polygon: LatLng[]; excludeZoneId?: string }) {
  const { t, i18n } = useTranslation();
  const check = useCheckZoneOverlap();
  useEffect(() => {
    if (polygon.length < 3) return;
    check.mutate({ polygon, excludeZoneId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(polygon), excludeZoneId]);

  if (!check.data || check.data.length === 0) return null;
  const names = check.data.map((z: any) => z.name_en).join(", ");
  return (
    <p className="rounded-lg bg-amber-100 px-3 py-2 text-[13px] font-semibold text-amber-800">
      {t("admin.zones.overlapWarning", { names })}
    </p>
  );
}

function AddressTestTool({ zone }: { zone: any }) {
  const { t, i18n } = useTranslation();
  const [point, setPoint] = useState<LatLng | null>(null);
  const test = useTestPointInZone();

  const run = (pos: LatLng) => {
    setPoint(pos);
    test.mutate({ lat: pos.lat, lng: pos.lng });
  };

  const inside = test.data ? test.data.zone_id === zone.id : test.data === null ? false : null;

  return (
    <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
        {t("admin.zones.testAddress")}
      </h3>
      <div className="mt-2">
        <LocationPicker value={point} onChange={run} />
      </div>
      {point && test.isSuccess && (
        <p
          className={`mt-2 text-[13px] font-bold ${inside ? "text-emerald-600" : "text-brand-text"}`}
        >
          {inside ? t("admin.zones.testResultInside") : t("admin.zones.testResultOutside")}
        </p>
      )}
    </div>
  );
}

function ZoneCombinablePartnersField({
  zoneOptions,
  excludeZoneId,
  selected,
  onChange,
  disabled,
}: {
  zoneOptions: { id: string; name_en: string; name_ar: string; is_active: boolean }[];
  excludeZoneId?: string;
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const candidates = zoneOptions.filter((z) => z.is_active && z.id !== excludeZoneId);
  if (candidates.length === 0) return null;
  return (
    <div>
      <p className="text-[13px] font-semibold text-muted-foreground">
        {t("admin.zones.combinableWith")}
      </p>
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border/60 p-2">
        {candidates.map((z) => {
          const on = selected.includes(z.id);
          return (
            <li key={z.id}>
              <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-semibold hover:bg-surface-2">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={on}
                  onChange={() =>
                    onChange(on ? selected.filter((id) => id !== z.id) : [...selected, z.id])
                  }
                />
                {i18n.language.startsWith("ar") ? z.name_ar : z.name_en}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ZoneFormFields({
  form,
  setForm,
  errors,
  otherZones,
  excludeZoneId,
  zoneOptions,
}: {
  form: ZoneForm;
  setForm: (f: ZoneForm) => void;
  errors: Record<string, string>;
  otherZones: OtherZone[];
  excludeZoneId?: string;
  zoneOptions: { id: string; name_en: string; name_ar: string; is_active: boolean }[];
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-[13px] font-semibold text-muted-foreground">
            {t("admin.cancellationReasons.nameEn")}
          </span>
          <input
            dir="ltr"
            value={form.name_en}
            onChange={(e) => setForm({ ...form, name_en: e.target.value })}
            className="mt-1 h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
          />
          {errors.name_en && (
            <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.name_en}</p>
          )}
        </label>
        <label className="block">
          <span className="text-[13px] font-semibold text-muted-foreground">
            {t("admin.cancellationReasons.nameAr")}
          </span>
          <input
            value={form.name_ar}
            onChange={(e) => setForm({ ...form, name_ar: e.target.value })}
            dir="rtl"
            className="mt-1 h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
          />
          {errors.name_ar && (
            <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.name_ar}</p>
          )}
        </label>
      </div>

      <div>
        <span className="text-[13px] font-semibold text-muted-foreground">
          {t("admin.zones.boundaryType")}
        </span>
        <div className="mt-1 flex gap-1 rounded-xl border border-border bg-surface p-1">
          {(["polygon", "circle"] as const).map((bt) => (
            <button
              key={bt}
              type="button"
              onClick={() => setForm({ ...form, boundary_type: bt })}
              className={`focus-ring flex-1 rounded-lg px-3 py-1.5 text-[13px] font-bold ${form.boundary_type === bt ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
            >
              {bt === "polygon" ? t("admin.zones.polygonMode") : t("admin.zones.circleMode")}
            </button>
          ))}
        </div>
      </div>

      <label className="block max-w-[160px]">
        <span className="text-[13px] font-semibold text-muted-foreground">
          {t("admin.zones.travelFee")}
        </span>
        <input
          value={form.travel_fee}
          onChange={(e) => setForm({ ...form, travel_fee: e.target.value })}
          type="number"
          min={0}
          step={1}
          className="mt-1 h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
        />
        {errors.travel_fee && (
          <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.travel_fee}</p>
        )}
      </label>

      {form.boundary_type === "polygon" ? (
        <div>
          <ZonePolygonEditor
            polygon={form.polygon}
            onChange={(pts) => setForm({ ...form, polygon: pts })}
            otherZones={otherZones}
          />
          {errors.polygon && (
            <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.polygon}</p>
          )}
          <OverlapWarning polygon={form.polygon} excludeZoneId={excludeZoneId} />
        </div>
      ) : (
        <>
          <label className="block max-w-[160px]">
            <span className="text-[13px] font-semibold text-muted-foreground">
              {t("admin.zones.radiusKm")}
            </span>
            <input
              value={form.radius_km}
              onChange={(e) => setForm({ ...form, radius_km: e.target.value })}
              type="number"
              min={0.1}
              step={0.1}
              className="mt-1 h-9 w-full rounded-lg border border-border bg-surface px-2 text-sm"
            />
            {errors.radius_km && (
              <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.radius_km}</p>
            )}
          </label>
          <div>
            <span className="text-[13px] font-semibold text-muted-foreground">
              {t("admin.zones.zoneCenter")}
            </span>
            <div className="mt-1 rounded-lg border border-border bg-surface p-2">
              <LocationPicker
                value={
                  isValidLatLng({ lat: form.center_lat ?? NaN, lng: form.center_lng ?? NaN })
                    ? { lat: form.center_lat!, lng: form.center_lng! }
                    : null
                }
                onChange={(pos) => setForm({ ...form, center_lat: pos.lat, center_lng: pos.lng })}
              />
            </div>
            {errors.center && (
              <p className="mt-1 text-[13px] font-semibold text-brand-text">{errors.center}</p>
            )}
          </div>
        </>
      )}

      <ZoneCombinablePartnersField
        zoneOptions={zoneOptions}
        excludeZoneId={excludeZoneId}
        selected={form.combinablePartnerIds}
        onChange={(combinablePartnerIds) => setForm({ ...form, combinablePartnerIds })}
      />
    </div>
  );
}

function ZoneCombinationsSummary({
  zoneId,
  combinations,
  zones,
}: {
  zoneId: string;
  combinations: { zone_a: string; zone_b: string }[];
  zones: { id: string; name_en: string; name_ar: string }[];
}) {
  const { t, i18n } = useTranslation();
  const nameFor = (id: string) => {
    const z = zones.find((row) => row.id === id);
    return z ? (i18n.language.startsWith("ar") ? z.name_ar : z.name_en) : undefined;
  };
  const label = combinationLabel(zoneId, combinations, nameFor);
  if (!label) return null;
  return (
    <p className="text-[13px] text-muted-foreground">
      {t("admin.zones.combinableSummary", { names: label })}
    </p>
  );
}

function CoveragePanel({ zoneId }: { zoneId: string }) {
  const { t, i18n } = useTranslation();
  const servicesQ = useAdminPickerServices();
  const [providerSearch, setProviderSearch] = useState("");
  const debouncedProviderSearch = useDebounced(providerSearch, 300);
  const providerListLimit = debouncedProviderSearch.trim() ? 50 : 300;
  const providersQ = useAdminProviders(
    "verified",
    undefined,
    debouncedProviderSearch,
    0,
    providerListLimit,
  );
  const zoneServicesQ = useZoneServiceCoverage(zoneId);
  const zoneProvidersQ = useZoneProviderCoverage(zoneId);
  const setService = useSetZoneService();
  const setProvider = useSetZoneProvider();

  const enabledServices = zoneServicesQ.data ?? new Set<string>();
  const coveredProviders = zoneProvidersQ.data ?? new Set<string>();

  if ([servicesQ, providersQ, zoneServicesQ, zoneProvidersQ].some((q) => q.isError))
    return (
      <AdminQueryError
        message={t("admin.zones.loadError")}
        onRetry={() => {
          void servicesQ.refetch();
          void providersQ.refetch();
          void zoneServicesQ.refetch();
          void zoneProvidersQ.refetch();
        }}
      />
    );
  if ([servicesQ, providersQ, zoneServicesQ, zoneProvidersQ].some((q) => q.isLoading))
    return <p>{t("common.loading")}</p>;
  return (
    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border pt-4">
      <div>
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
          {t("admin.zones.servicesInZone")}
        </h3>
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
          {(servicesQ.data ?? []).map((s: any) => (
            <li key={s.id}>
              <label className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={enabledServices.has(s.id)}
                  disabled={setService.isPending}
                  onChange={(e) =>
                    setService.mutate(
                      { zoneId, serviceId: s.id, enabled: e.target.checked },
                      { onError: (e2: any) => toast.error(dbErrorMessage(e2, t)) },
                    )
                  }
                />
                {catalogName(s, i18n.language)}
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
          {t("adminCatalog.linkProvider")}
        </h3>
        <input
          aria-label={t("adminCatalog.providerSearch")}
          placeholder={t("adminCatalog.providerSearch")}
          value={providerSearch}
          onChange={(e) => setProviderSearch(e.target.value)}
          className="mt-2 min-h-11 w-full rounded-xl border px-3"
        />
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
          {((providersQ.data?.items ?? []) as any[]).map((p: any) => (
            <li key={p.id}>
              <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={coveredProviders.has(p.id)}
                  disabled={setProvider.isPending}
                  onChange={(e) =>
                    setProvider.mutate(
                      { zoneId, providerId: p.id, enabled: e.target.checked },
                      { onError: (e2: any) => toast.error(dbErrorMessage(e2, t)) },
                    )
                  }
                />
                {p.profile?.full_name || t("adminCatalog.unnamedProvider")}
              </label>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ZoneServicesWarning({ zoneId }: { zoneId: string }) {
  const { t, i18n } = useTranslation();
  const servicesQ = useAdminServices();
  const coverageQ = useZoneServiceCoverage(zoneId);
  if (!servicesQ.isSuccess || !coverageQ.isSuccess) return null;
  if (servicesQ.data.some((service) => service.is_active && coverageQ.data.has(service.id)))
    return null;
  return (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[13px] font-bold text-amber-800">
      {t("admin.zones.noServicesEnabled")}
    </span>
  );
}

function ZoneCoverageSummary({ zoneId }: { zoneId: string }) {
  const { t, i18n } = useTranslation();
  const providers = useZoneProviderCoverage(zoneId);
  const services = useZoneServiceCoverage(zoneId);
  const catalog = useAdminServices();
  if ([providers, services, catalog].some((q) => q.isError))
    return <p>{t("adminCatalog.coverageError")}</p>;
  if ([providers, services, catalog].some((q) => q.isLoading)) return <p>{t("common.loading")}</p>;
  const names = (catalog.data ?? [])
    .filter((s: any) => services.data?.has(s.id))
    .map((s: any) => catalogName(s, i18n.language));
  return (
    <p className="mt-2 text-[13px] text-muted-foreground">
      {t("adminCatalog.providerCount", { total: providers.data?.size ?? 0 })} ·{" "}
      {names.join("، ") || t("adminCatalog.noCoverage")}
    </p>
  );
}

function AdminZones() {
  const { t, i18n } = useTranslation();
  const q = useAdminZones();
  const combinationsQ = useAllZoneCombinations();
  const create = useCreateZone();
  const update = useUpdateZone();
  const setActive = useSetZoneActive();
  const syncCombinations = useSyncZoneCombinations();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState<ZoneForm>(EMPTY_FORM);
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<ZoneForm>(EMPTY_FORM);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [coverageZoneId, setCoverageZoneId] = useState<string | null>(null);

  const zones = q.data ?? [];
  const allOtherZones = useMemo(
    () => zones.map(toOtherZone).filter((z): z is OtherZone => z != null),
    [zones],
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return zones.filter((z: any) => {
      if (statusFilter === "active" && !z.is_active) return false;
      if (statusFilter === "inactive" && z.is_active) return false;
      if (!needle) return true;
      return (
        String(z.name_en ?? "")
          .toLowerCase()
          .includes(needle) ||
        String(z.name_ar ?? "")
          .toLowerCase()
          .includes(needle)
      );
    });
  }, [zones, query, statusFilter]);

  const startCreate = () => {
    setEditingId(null);
    setCreateErrors({});
    setCreateForm(EMPTY_FORM);
    setCreating(true);
  };

  const persistCombinations = async (zoneId: string, partnerIds: string[]) => {
    await syncCombinations.mutateAsync({ zoneId, partnerIds });
  };

  const submitCreate = () => {
    const errors = validate(createForm, t);
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;
    create.mutate(toInput(createForm, true), {
      onSuccess: async (row) => {
        try {
          await persistCombinations(row.id, createForm.combinablePartnerIds);
          setCreating(false);
          toast.success(t("admin.zones.created"));
        } catch (e: any) {
          toast.error(dbErrorMessage(e, t));
        }
      },
      onError: (e: any) => toast.error(dbErrorMessage(e, t)),
    });
  };

  const startEdit = (z: any) => {
    setCreating(false);
    setEditErrors({});
    const partners = partnerZoneIdsFor(z.id, combinationsQ.data ?? []);
    setEditForm(formFromZone(z, partners));
    setEditingId(z.id);
  };

  const submitEdit = (z: any) => {
    const errors = validate(editForm, t);
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;
    update.mutate(
      { id: z.id, ...toInput(editForm, z.is_active) },
      {
        onSuccess: async () => {
          try {
            await persistCombinations(z.id, editForm.combinablePartnerIds);
            setEditingId(null);
            toast.success(t("admin.zones.updated"));
          } catch (e: any) {
            toast.error(dbErrorMessage(e, t));
          }
        },
        onError: (e: any) => toast.error(dbErrorMessage(e, t)),
      },
    );
  };

  const editing = zones.find((z: any) => z.id === editingId) ?? null;
  const coverageZone = zones.find((z: any) => z.id === coverageZoneId) ?? null;

  return (
    <div className={settingsScreen}>
      <PageActions>
        <button onClick={startCreate} className={primaryButton}>
          <Plus className="h-4 w-4" aria-hidden="true" /> {t("admin.zones.newZone")}
        </button>
      </PageActions>

      <StatusTabs value={statusFilter} onChange={setStatusFilter} rows={zones} />
      <AdminSearchBar
        value={query}
        onChange={setQuery}
        placeholder={t("admin.zones.searchPlaceholder")}
      />

      {creating && (
        <EditorCard title={t("admin.zones.newZoneTitle")}>
          <ZoneFormFields
            form={createForm}
            setForm={setCreateForm}
            errors={createErrors}
            otherZones={allOtherZones}
            zoneOptions={zones}
          />
          <div className="flex gap-2">
            <button onClick={submitCreate} disabled={create.isPending} className={primaryButton}>
              {create.isPending
                ? t("admin.cancellationReasons.creating")
                : t("admin.zones.createZone")}
            </button>
            <button onClick={() => setCreating(false)} className={rowButton}>
              {t("common.cancel")}
            </button>
          </div>
        </EditorCard>
      )}

      {editing && (
        <EditorCard key={editing.id} title={catalogName(editing, i18n.language)}>
          <ZoneFormFields
            form={editForm}
            setForm={setEditForm}
            errors={editErrors}
            otherZones={allOtherZones.filter((o) => o.id !== editing.id)}
            excludeZoneId={editing.id}
            zoneOptions={zones}
          />
          <div className="flex gap-2">
            <button
              onClick={() => submitEdit(editing)}
              disabled={update.isPending}
              className={primaryButton}
            >
              {update.isPending ? t("admin.cancellationReasons.saving") : t("common.save")}
            </button>
            <button onClick={() => setEditingId(null)} className={rowButton}>
              {t("common.cancel")}
            </button>
          </div>
        </EditorCard>
      )}

      {coverageZone && !creating && !editingId && (
        <EditorCard key={coverageZone.id} title={catalogName(coverageZone, i18n.language)}>
          <CoveragePanel zoneId={coverageZone.id} />
          <AddressTestTool zone={coverageZone} />
          <button onClick={() => setCoverageZoneId(null)} className={rowButton}>
            {t("admin.zones.hideCoverage")}
          </button>
        </EditorCard>
      )}

      {q.isLoading ? (
        <ListSkeleton />
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.zones.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <AdminEmptyState title={t("admin.zones.noResults")} />
      ) : (
        <div className={settingsCard}>
          <AdminResponsiveTable
            rows={rows}
            rowKey={(z: any) => z.id}
            columns={[
              {
                key: "name",
                primary: true,
                header: t("adminSettingsUi.name"),
                cell: (z: any) => (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span>{catalogName(z, i18n.language)}</span>
                    {z.is_active && <ZoneServicesWarning zoneId={z.id} />}
                  </span>
                ),
              },
              {
                key: "status",
                badge: true,
                header: t("adminSettingsUi.status"),
                nowrap: true,
                cell: (z: any) => (
                  <AdminStatusBadge tone={z.is_active ? "success" : "neutral"}>
                    {z.is_active
                      ? t("admin.customers.filterActive")
                      : t("admin.cancellationReasons.inactive")}
                  </AdminStatusBadge>
                ),
              },
              {
                key: "coverage",
                header: t("admin.zones.coverage"),
                cell: (z: any) => (
                  <>
                    <ZoneCoverageSummary zoneId={z.id} />
                    {combinationsQ.isSuccess ? (
                      <ZoneCombinationsSummary
                        zoneId={z.id}
                        combinations={combinationsQ.data ?? []}
                        zones={zones}
                      />
                    ) : null}
                  </>
                ),
              },
              {
                key: "boundary",
                header: t("adminSettingsUi.boundary"),
                cell: (z: any) =>
                  z.boundary_type === "polygon"
                    ? t("admin.zones.polygonMode")
                    : t("admin.zones.radiusAndFee", { radius: z.radius_km, fee: z.travel_fee }),
              },
            ]}
            actions={(z: any) => (
              <>
                <button
                  onClick={() => setCoverageZoneId(coverageZoneId === z.id ? null : z.id)}
                  aria-pressed={coverageZoneId === z.id}
                  className={rowButton}
                >
                  {coverageZoneId === z.id
                    ? t("admin.zones.hideCoverage")
                    : t("admin.zones.coverage")}
                </button>
                <button onClick={() => startEdit(z)} className={rowButton}>
                  {t("common.edit")}
                </button>
                <ConfirmCatalogButton
                  description={t("adminCatalog.zoneImpact")}
                  disabled={setActive.isPending}
                  onConfirm={() =>
                    setActive.mutate(
                      { id: z.id, active: !z.is_active },
                      { onError: (e: any) => toast.error(dbErrorMessage(e, t)) },
                    )
                  }
                  className={z.is_active ? rowDangerButton : rowButton}
                >
                  {z.is_active
                    ? t("admin.cancellationReasons.deactivate")
                    : t("admin.cancellationReasons.activate")}
                </ConfirmCatalogButton>
              </>
            )}
          />
        </div>
      )}
      {!creating && !editingId && (
        <>
          <ZoneServiceMatrix />
          <OnlineGovernoratesPanel />
        </>
      )}
      {!creating && !editingId && allOtherZones.length > 0 && (
        <section className={settingsCard}>
          <h2 className={sectionTitle}>{t("admin.zones.overviewTitle")}</h2>
          <div className="mt-3">
            <ZonePolygonEditor polygon={[]} onChange={() => {}} otherZones={allOtherZones} />
          </div>
        </section>
      )}
    </div>
  );
}
