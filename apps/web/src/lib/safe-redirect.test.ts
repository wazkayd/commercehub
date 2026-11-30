import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "./safe-redirect";

describe("safeRedirectPath", () => {
  it("keeps a path on this site, including its query and hash", () => {
    expect(safeRedirectPath("/admin/orders?status=paid#top", "/account")).toBe("/admin/orders?status=paid#top");
  });

  it("uses the fallback when there is no target", () => {
    expect(safeRedirectPath(null, "/account")).toBe("/account");
    expect(safeRedirectPath("", "/account")).toBe("/account");
  });

  it.each([
    ["an absolute URL", "https://evil.example/phish"],
    ["a protocol-relative URL", "//evil.example/phish"],
    ["a backslash variant browsers treat as protocol-relative", "/\\evil.example"],
    ["a script URL", "javascript:alert(1)"],
    ["a relative path", "admin"],
    ["a path hiding a second slash behind a tab", "/\t/evil.example"],
  ])("rejects %s", (_label, target) => {
    expect(safeRedirectPath(target, "/account")).toBe("/account");
  });
});
