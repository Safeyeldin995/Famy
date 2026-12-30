/** Scalar names from a Supabase select string (ignores relation embeds). */
export function scalarColumnsFromSelect(select: string): string[] {
  const beforeRelations = select.split(/\bprofile:/)[0] ?? select;
  return beforeRelations
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function createMyProviderSupabaseFake(fullRow: Record<string, unknown>): {
  lastSelect: () => string;
  client: {
    auth: { getSession: () => Promise<{ data: { session: { user: { id: string } } } }> };
    from: (table: string) => {
      select: (select: string) => {
        eq: () => {
          maybeSingle: () => Promise<{ data: Record<string, unknown>; error: null }>;
        };
      };
    };
  };
} {
  let lastSelect = "";
  return {
    lastSelect: () => lastSelect,
    client: {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: "user-1" } } },
        }),
      },
      from: (_table: string) => ({
        select: (select: string) => {
          lastSelect = select;
          return {
            eq: () => ({
              maybeSingle: async () => {
                const keys = scalarColumnsFromSelect(select);
                const data = Object.fromEntries(keys.map((key) => [key, fullRow[key]]));
                return { data, error: null };
              },
            }),
          };
        },
      }),
    },
  };
}
