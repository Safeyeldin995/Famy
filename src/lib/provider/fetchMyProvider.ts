import { MY_PROVIDER_SELECT, type MyProvider } from "./myProviderSelect";

export type MyProviderQueryResult = {
  data: unknown;
  error: unknown;
};

export type MyProviderQueryDeps = {
  getUserId: () => Promise<string | null>;
  load: (userId: string, select: string) => PromiseLike<MyProviderQueryResult>;
};

export async function queryMyProvider<T = MyProvider | null>(
  deps: MyProviderQueryDeps,
  select: string = MY_PROVIDER_SELECT,
): Promise<T> {
  const userId = await deps.getUserId();
  if (!userId) return null as T;
  const { data, error } = await deps.load(userId, select);
  if (error) throw error;
  return data as T;
}