import { SegmentedControl } from "@/components/famio/ui";
import { useTranslation } from "react-i18next";
import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";

export function CategoryDeliveryModePicker({
  value,
  onChange,
}: {
  value: ServiceDeliveryMode;
  onChange: (mode: ServiceDeliveryMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="category-delivery-mode" className="mt-3">
      <p className="mb-2 text-pro-12 font-bold text-muted-foreground">
        {t("category.deliveryLabel")}
      </p>
      <SegmentedControl
        className="w-full"
        value={value}
        onChange={onChange}
        options={[
          { value: "in_person", label: t("search.deliveryInPerson") },
          { value: "online", label: t("search.deliveryOnline") },
        ]}
      />
    </div>
  );
}
