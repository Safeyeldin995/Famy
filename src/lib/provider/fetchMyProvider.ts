import { MY_PROVIDER_SELECT, type MyProvider } from "./myProviderSelect";

export type MyProviderSupabaseClient = {
  auth: {
    getSession: () => Promise<{ data: { session: { user: { id: string } } | null } }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: unknown,
      ) => {
        maybeSingle: () => Promise<{ data: unknown; error: unknown }>;
      };
    };
  };
};

export async function queryMyProvider(
  supabase: MyProviderSupabaseClient,
  select: string = MY_PROVIDER_SELECT,
): Promise<MyProvider | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return null;
  const { data, error } = await supabase
    .from("providers")
    .select(select)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (error) throw error;
  return data as MyProvider | null;
}
