import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const CONVERSATION = "11111111-1111-4111-8111-111111111111";
const BOOKING = "22222222-2222-4222-8222-222222222222";

const navigate = vi.fn();
const state = vi.hoisted(() => ({
  pathname: "/",
  roles: [] as string[],
  booking: {} as Record<string, unknown>,
  refetch: vi.fn(),
  /** Each component that calls useAuth runs its own role lookup; one entry per caller, by mount order. */
  loadingByCaller: [] as boolean[],
  callers: 0,
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: state.pathname } }),
}));
vi.mock("@/lib/auth/useAuth", async () => {
  const { useState } = await import("react");
  return {
    useAuth: () => {
      const [caller] = useState(() => state.callers++);
      const loading = state.loadingByCaller[caller] ?? false;
      return {
        loading: false,
        isAuthenticated: true,
        user: { id: "u1" },
        rolesError: false,
        rolesUserId: loading ? null : "u1",
        roles: loading ? [] : state.roles,
      };
    },
  };
});
vi.mock("@/lib/db/messaging", () => ({
  useConversationBooking: () => ({ ...state.booking, refetch: state.refetch }),
}));
vi.mock("@/components/famio/QueryError", () => ({
  QueryError: ({ onRetry }: { onRetry: () => void }) => <button onClick={onRetry}>retry</button>,
}));

async function open(pathname: string, roles: string[]) {
  state.pathname = pathname;
  state.roles = roles;
  const { CustomerAreaRoleGuard } = await import("../CustomerAreaRoleGuard");
  return render(
    <CustomerAreaRoleGuard>
      <p>customer page</p>
    </CustomerAreaRoleGuard>,
  );
}

describe("a provider opening a chat link (/messages/<id>)", () => {
  beforeEach(() => {
    navigate.mockClear();
    state.refetch.mockClear();
    state.booking = {};
    state.loadingByCaller = [];
    state.callers = 0;
  });
  afterEach(cleanup);

  it("lands on the chat of the online lesson, not on /pro", async () => {
    state.booking = { data: { bookingId: BOOKING, online: true } };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/online/lessons/$bookingId",
        params: { bookingId: BOOKING },
        hash: "chat",
        replace: true,
      }),
    );
    expect(screen.queryByText("customer page")).toBeNull();
  });

  it("lands on the chat of the home booking", async () => {
    state.booking = { data: { bookingId: BOOKING, online: false } };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: "/pro/booking/$id",
        params: { id: BOOKING },
        hash: "chat",
        replace: true,
      }),
    );
  });

  it("goes to /pro when the chat is not readable (hidden, or not theirs)", async () => {
    state.booking = { data: null };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/pro", replace: true }));
  });

  it("offers a retry when the lookup fails", async () => {
    state.booking = { isError: true };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(state.refetch).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("decides from one role lookup: a second one that answers first cannot send the tutor to /pro", async () => {
    state.booking = { data: { bookingId: BOOKING, online: true } };
    state.loadingByCaller = [true, false];
    const view = await open(`/messages/${CONVERSATION}`, ["provider"]);
    expect(screen.queryByText("customer page")).toBeNull();
    expect(navigate).not.toHaveBeenCalled();

    const { CustomerAreaRoleGuard } = await import("../CustomerAreaRoleGuard");
    state.loadingByCaller = [];
    view.rerender(
      <CustomerAreaRoleGuard>
        <p>customer page</p>
      </CustomerAreaRoleGuard>,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ hash: "chat" }));
  });

  it("shows a customer the chat as soon as the role is known, without waiting for a second lookup", async () => {
    state.loadingByCaller = [false, true];
    await open(`/messages/${CONVERSATION}`, ["customer"]);
    expect(screen.getByText("customer page")).toBeTruthy();
  });

  it("does not take an earlier «no chat» as the answer when the check fails or is still running", async () => {
    state.booking = { data: null, isError: true };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(state.refetch).toHaveBeenCalled();
    cleanup();
    state.booking = { data: null, isError: false, isFetching: true };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("uses a known booking even when its refresh failed", async () => {
    state.booking = { data: { bookingId: BOOKING, online: true }, isError: true };
    await open(`/messages/${CONVERSATION}`, ["provider"]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ hash: "chat" })));
    expect(screen.queryByRole("button", { name: "retry" })).toBeNull();
  });

  it("keeps everyone else as before", async () => {
    await open(`/messages/${CONVERSATION}`, ["customer"]);
    expect(screen.getByText("customer page")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    cleanup();
    await open(`/messages/${CONVERSATION}`, ["admin"]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/admin", replace: true }));
    cleanup();
    navigate.mockClear();
    await open("/messages", ["provider"]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/pro", replace: true }));
  });
});
