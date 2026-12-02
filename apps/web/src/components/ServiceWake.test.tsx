import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceWake } from "./ServiceWake";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  refresh.mockReset();
});

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

describe("ServiceWake", () => {
  it("shows nothing and reloads nothing when the server answers", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    render(<ServiceWake />);
    await flush();

    expect(screen.queryByRole("status")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("explains the wait while the server is down, then reloads the page once it is up", async () => {
    fetchMock.mockRejectedValueOnce(new Error("asleep")).mockResolvedValueOnce(new Response("", { status: 502 }));
    render(<ServiceWake />);
    await flush();

    expect(screen.getByRole("status")).toHaveTextContent("The store’s server is starting up.");

    // Still down on the second try.
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await act(() => vi.advanceTimersByTimeAsync(4_000));

    expect(screen.queryByRole("status")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
