/** Issue #70 harness: block TanStack Start server entry points in the browser bundle. */
export function createServerFn() {
  return () => {
    throw new Error("issue70-host: createServerFn is not available in the mocked browser harness");
  };
}

export function createMiddleware() {
  return () => undefined;
}

export function createStart() {
  return {};
}

/**
 * The Start compiler rewrites createIsomorphicFn() chains so a client bundle
 * keeps only the .client() implementation. This harness has no Start plugin,
 * so the stub does the same at runtime: the .server() branch never runs here.
 */
export function createIsomorphicFn() {
  const chain = (clientImpl: (...args: unknown[]) => unknown = () => undefined) =>
    Object.assign((...args: unknown[]) => clientImpl(...args), {
      server: () => chain(clientImpl),
      client: (impl: (...args: unknown[]) => unknown) => chain(impl),
    });
  return chain();
}
