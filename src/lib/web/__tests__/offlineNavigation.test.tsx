/** A tap on a page whose code is not downloaded yet, offline and after a new deploy. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";
import { OfflineNavigationGuard } from "@/lib/web/OfflineNavigationGuard";
import ar from "@/lib/i18n/locales/ar";

const t = (key: string) => (ar.common as Record<string, unknown>)[key.replace("common.", "")];
vi.mock("react-i18next", async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({ t }),
}));

/** The router marks a file here just before it reloads the page for it (jsdom cannot reload). */
const reloads = () =>
  Object.keys(sessionStorage).filter((key) => key.startsWith("tanstack_router_reload:")).length;
const importer = vi.fn();
let n = 0;

function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

async function openHome() {
  const root = createRootRoute({
    component: () => (
      <>
        <OfflineNavigationGuard />
        <Outlet />
        <Toaster />
      </>
    ),
  });
  const home = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <Link to={"/bookings" as "/"}>open bookings</Link>,
  });
  const bookings = createRoute({
    getParentRoute: () => root,
    path: "/bookings",
    component: lazyRouteComponent(importer),
    errorComponent: () => <p>crashed</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([home, bookings]),
    history: createBrowserHistory(),
  });
  await act(async () => {
    render(<RouterProvider router={router as never} />);
  });
  return router;
}

const tap = async (name: string | RegExp, role = "link") => {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
};
const missing = async () => {
  // A new message each time: the router reloads once per missing file.
  throw new TypeError(`Failed to fetch dynamically imported module: /assets/bookings-${n}.js`);
};

beforeEach(() => {
  n += 1;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  importer.mockReset();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("offline: keeps the current page with the offline message, and opens the page on reconnect", async () => {
  const router = await openHome();
  await act(async () => setOnline(false));
  importer.mockImplementation(missing);
  await tap("open bookings");
  expect(reloads()).toBe(0);
  expect(router.state.location.pathname).toBe("/");
  expect(screen.getByText("open bookings")).toBeTruthy();
  expect(screen.getByText(ar.common.offlineTitle)).toBeTruthy();

  await tap(ar.common.retry, "button");
  expect(router.state.location.pathname).toBe("/");
  expect(screen.getByText(ar.common.offlineTitle)).toBeTruthy();

  // Chrome would remember the failure, so nothing was asked for while offline.
  expect(importer).not.toHaveBeenCalled();
  importer.mockImplementation(async () => ({ default: () => <p>my bookings</p> }));
  await act(async () => {
    setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(screen.getByText("my bookings")).toBeTruthy();
  expect(reloads()).toBe(0);
});

it("offline: a page whose code is already here still opens", async () => {
  importer.mockImplementation(async () => ({ default: () => <p>my bookings</p> }));
  const router = await openHome();
  await tap("open bookings");
  await act(async () => {
    await router.navigate({ to: "/" as never });
    setOnline(false);
  });
  await tap("open bookings");
  expect(screen.getByText("my bookings")).toBeTruthy();
});

it("online: a file removed by a new deploy still reloads the page", async () => {
  await openHome();
  await act(async () => setOnline(false));
  await act(async () => setOnline(true));
  importer.mockImplementation(missing);
  await tap("open bookings");
  expect(reloads()).toBe(1);
});
