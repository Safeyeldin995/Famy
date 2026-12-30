import { readFailed } from "@/lib/query/readPolicy";
import { useNavigate, getRouteApi } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { PhoneFrame, ErrorState } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { QueryError } from "@/components/famio/QueryError";
import {
  AddressForm,
  addressFormValueToInput,
  addressRowToFormValue,
  emptyAddressFormValue,
  type AddressFormValue,
} from "@/components/famio/AddressForm";
import { useAddress, useUpdateAddress } from "@/lib/db/queries";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { addressSaveErrorMessage } from "@/lib/addressErrors";

const routeApi = getRouteApi("/addresses/$id");
export function EditAddress({ id }: { id: string }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const addressQ = useAddress(id);
  const updateAddress = useUpdateAddress();
  const [value, setValue] = useState<AddressFormValue>(emptyAddressFormValue());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (addressQ.data && !loaded) {
      setValue(addressRowToFormValue(addressQ.data));
      setLoaded(true);
    }
  }, [addressQ.data, loaded]);

  const submit = async () => {
    try {
      await updateAddress.mutateAsync({ id, ...addressFormValueToInput(value) });
      toast.success(t("addresses.saved", "Address saved"));
      nav({ to: "/addresses" as "/addresses" });
    } catch (error) {
      toast.error(
        addressSaveErrorMessage(t, error, customerAreaLabel(value.area, t)),
      );
    }
  };

  if (addressQ.isLoading) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader
          title={t("common.edit")}
          subtitle={t("addresses.subtitle")}
          backTo="/addresses"
        />
        <div className="grid flex-1 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand-text" />
        </div>
      </PhoneFrame>
    );
  }
  if (readFailed(addressQ)) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader
          title={t("common.edit")}
          subtitle={t("addresses.subtitle")}
          backTo="/addresses"
        />
        <QueryError onRetry={() => addressQ.refetch()} />
      </PhoneFrame>
    );
  }
  if (!addressQ.data) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader
          title={t("common.edit")}
          subtitle={t("addresses.subtitle")}
          backTo="/addresses"
        />
        <ErrorState title={t("addresses.notFound", "Address not found")} />
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame bg="bg-background" wide="narrow">
      <CustomerPageHeader
        title={t("common.edit")}
        subtitle={t("addresses.subtitle")}
        backTo="/addresses"
      />
      <div className="flex-1 px-5 pb-10 pt-4">
        <AddressForm
          value={value}
          onChange={setValue}
          onSubmit={submit}
          submitting={updateAddress.isPending}
          submitLabel={t("common.save")}
        />
      </div>
    </PhoneFrame>
  );
}

export function EditAddressRoute() {
  const { id } = routeApi.useParams();
  return <EditAddress id={id} />;
}
