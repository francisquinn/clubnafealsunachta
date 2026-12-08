// @vitest-environment node
import { describe, it, expect } from "vitest";
import { verifyPassword } from "./auth";

// #250: members who joined with Google have no password hash.
describe("verifyPassword with no password set", () => {
  it.each(["", "anything"])("never matches %j", async (password) => {
    expect(await verifyPassword(password, null)).toBe(false);
  });
});
