import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoAccess } from "./DemoAccess";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

const fetchMock = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  replace.mockReset();
  refresh.mockReset();
});

describe("DemoAccess", () => {
  it("signs the visitor in to the demo and opens the workspace", async () => {
    fetchMock.mockResolvedValue(
      json(200, { user: { id: "0198c1e0-0000-7000-8000-000000000001", email: "demo.viewer@commercehub.test", name: "Demo Viewer", role: "DEMO_VIEWER" } }),
    );
    render(<DemoAccess />);

    await userEvent.click(screen.getByRole("button", { name: "View the merchant demo" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/demo", expect.objectContaining({ method: "POST" }));
    expect(refresh).toHaveBeenCalled();
  });

  it("says why when the demo cannot be opened, and lets the visitor try again", async () => {
    fetchMock.mockResolvedValue(json(429, { error: { code: "RATE_LIMITED", message: "Too many attempts. Try again later." } }));
    render(<DemoAccess />);

    await userEvent.click(screen.getByRole("button", { name: "View the merchant demo" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts. Try again later.");
    expect(screen.getByRole("button", { name: "View the merchant demo" })).toBeEnabled();
    expect(replace).not.toHaveBeenCalled();
  });
});
