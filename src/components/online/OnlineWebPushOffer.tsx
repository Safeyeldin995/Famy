import { useEffect, useState } from "react";
import { PushEnablePrompt } from "@/components/famio/PushEnablePrompt";
import { useMyPushSubscriptions } from "@/lib/db/queries";
import { shouldOfferPushPrompt, type PushPromptAudience } from "@/lib/push-prompt";

/**
 * Offers browser notifications on /online after a meaningful action, never on a
 * first visit (#728):
 * - customers: after sending a lesson request (the request form marks it pending);
 * - tutors: after accepting or declining a request (`armed`).
 * The shared prompt remembers "not now", and nothing shows when this browser
 * already has a subscription or the permission was decided.
 */
export function OnlineWebPushOffer({
  audience,
  armed = true,
}: {
  audience: PushPromptAudience;
  armed?: boolean;
}) {
  const devicesQ = useMyPushSubscriptions();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!armed || devicesQ.isLoading || devicesQ.isError) return;
    const hasDevice = (devicesQ.data ?? []).length > 0;
    if (shouldOfferPushPrompt(audience, { hasDeviceSubscription: hasDevice })) setOpen(true);
  }, [armed, audience, devicesQ.isLoading, devicesQ.isError, devicesQ.data]);

  return <PushEnablePrompt open={open} audience={audience} onOpenChange={setOpen} />;
}
