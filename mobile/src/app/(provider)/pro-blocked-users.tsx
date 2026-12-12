import BlockedUsersScreen from "../(customer)/blocked-users";
import { useMyProvider } from "@/lib/provider/queries";
import { providerSelfServiceBackTarget } from "@/lib/provider/providerAccountBack";

export default function ProBlockedUsersScreen() {
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const status = provider?.onboarding_status as string | undefined;
  return <BlockedUsersScreen backTo={providerSelfServiceBackTarget(!!provider, status)} />;
}
