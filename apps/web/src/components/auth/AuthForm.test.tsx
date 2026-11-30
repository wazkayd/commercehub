import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "./AuthForm";

const navigation = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  next: null as string | null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, refresh: navigation.refresh }),
  useSearchParams: () => ({ get: (key: string) => (key === "next" ? navigation.next : null) }),
}));

const USER_ID = "0193a5b0-7c1e-7000-8000-000000000001";
const PASSWORD = "correct-horse-battery";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function userResponse(role: "CUSTOMER" | "ADMIN", status = 200): Response {
  return jsonResponse(status, { user: { id: USER_ID, email: "ada@example.com", name: "Ada Obi", role } });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  navigation.next = null;
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function fillSignIn(password = PASSWORD) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email address"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), password);
  return user;
}

describe("AuthForm sign-in", () => {
  it("posts credentials to the API proxy and sends a customer to their account", async () => {
    fetchMock.mockResolvedValue(userResponse("CUSTOMER"));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/account"));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/auth/login");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "ada@example.com", password: PASSWORD });
  });

  it("sends an administrator to the merchant workspace by default", async () => {
    fetchMock.mockResolvedValue(userResponse("ADMIN"));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/admin"));
  });

  it("returns the visitor to the page they came from", async () => {
    navigation.next = "/admin/orders";
    fetchMock.mockResolvedValue(userResponse("ADMIN"));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/admin/orders"));
  });

  it("refuses to redirect to another site named in the URL", async () => {
    navigation.next = "https://evil.example/phish";
    fetchMock.mockResolvedValue(userResponse("CUSTOMER"));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/account"));
  });

  it("shows the server's message when credentials are wrong and lets the user retry", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "Incorrect email or password" } }),
    );
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn("wrong-password-1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("explains a network failure instead of failing silently", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("could not reach the server");
  });

  it("validates before calling the API and ties each error to its field", async () => {
    render(<AuthForm mode="sign-in" />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in" }));

    const email = screen.getByLabelText("Email address");
    expect(email).toBeInvalid();
    expect(email).toHaveAccessibleDescription("Enter a valid email address");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Enter your password");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a second submit while the first is in flight", async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    render(<AuthForm mode="sign-in" />);

    const user = await fillSignIn();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
    await user.keyboard("{Enter}");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(userResponse("CUSTOMER"));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalled());
  });
});

describe("AuthForm register", () => {
  it("enforces the password rule locally", async () => {
    render(<AuthForm mode="register" />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Full name"), "Ada Obi");
    await user.type(screen.getByLabelText("Email address"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(/at least 10 characters/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a duplicate-email error on the email field", async () => {
    const message = "An account with this email already exists";
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: { code: "CONFLICT", message, issues: [{ path: "email", message }] } }),
    );
    render(<AuthForm mode="register" />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Full name"), "Ada Obi");
    await user.type(screen.getByLabelText("Email address"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(screen.getByLabelText("Email address")).toHaveAccessibleDescription(message));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
