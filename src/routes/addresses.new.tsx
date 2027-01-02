import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { QueryError } from "@/components/famio/QueryError";
import {
  AddressForm,
  addressFormValueToInput,
  emptyAddressFormValue,
} from "@/components/famio/AddressForm";
import { useAddresses, useCreateAddress } from "@/lib/db/queries";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { addressSaveErrorMessage } from "@/lib/addressErrors";

export const Route = createFileRoute("/addresses/new")({ component: NewAddress });

function NewAddress() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const createAddress = useCreateAddress();
  const addressesQ = useAddresses();
  const [value, setValue] = useState(emptyAddressFormValue());

  const submit = async () => {
    try {
      const isFirst = (addressesQ.data?.length ?? 0) === 0;
      await createAddress.mutateAsync({
        ...addressFormValueToInput(value),
        is_default: isFirst || value.isDefault,
      });
      toast.success(t("addresses.saved", "Address saved"));
      nav({ to: "/addresses" as "/addresses" });
    } catch (error) {
      toast.error(
        addressSaveErrorMessage(t, error, customerAreaLabel(value.area, t)),
      );
    }
  };

  return (
    <PhoneFrame bg="bg-background" wide="narrow">
      <CustomerPageHeader
        title={t("addresses.addAddress", "Add address")}
        subtitle={t("addresses.subtitle")}
        backTo="/addresses"
      />
      <div className="flex-1 px-5 pb-10 pt-4">
        {readFailed(addressesQ) ? (
          <QueryError onRetry={() => addressesQ.refetch()} />
        ) : (
          <AddressForm
            value={value}
            onChange={setValue}
            onSubmit={submit}
            submitting={createAddress.isPending}
            submitLabel={t("common.save")}
          />
        )}
      </div>
    </PhoneFrame>
  );
}
