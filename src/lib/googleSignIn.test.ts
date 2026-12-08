// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  bySub: null as Record<string, unknown> | null,
  byEmail: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  updateCalls: [] as { method: string; args: unknown[] }[][],
}));

vi.mock("./supabase", async () => {
  const { stubFrom, stubQuery } = await import("../test/supabaseStub");
  return {
    supabaseAdmin: {
      from: stubFrom({
        members: () =>
          stubQuery((calls) => {
            const update = calls.find((c) => c.method === "update");
            if (update) {
              state.updates.push(update.args[0] as Record<string, unknown>);
              state.updateCalls.push([...calls]);
              return { data: [{ id: "m1" }], error: null };
            }
            const column = calls.find((c) => c.method === "eq")?.args[0];
            return { data: column === "google_sub" ? state.bySub : state.byEmail, error: null };
          }),
      }),
    },
  };
});

import { resolveGoogleSignIn } from "./googleSignIn";

const identity = { sub: "g1", email: "a@gmail.com", name: "A", authoritative: true };
const verified = { id: "m1", google_sub: null, email_verified_at: "2026-01-01" };

beforeEach(() => {
  state.bySub = null;
  state.byEmail = null;
  state.updates = [];
  state.updateCalls = [];
});

describe("resolveGoogleSignIn", () => {
  it("signs in a linked member", async () => {
    state.bySub = { id: "m1" };
    expect((await resolveGoogleSignIn(identity)).kind).toBe("session");
    expect(state.updates).toEqual([]);
  });

  it("asks a new person for a username", async () => {
    expect(await resolveGoogleSignIn(identity)).toEqual({ kind: "signup" });
  });

  it("links a confirmed account without touching its password", async () => {
    state.byEmail = verified;
    expect((await resolveGoogleSignIn(identity)).kind).toBe("session");
    expect(state.updates).toEqual([{ google_sub: "g1" }]);
  });

  it("only links the account whose email matched, and only if nobody linked it meanwhile", async () => {
    state.byEmail = verified;
    await resolveGoogleSignIn(identity);
    const guards = state.updateCalls[0]!.filter((c) => c.method === "eq" || c.method === "is").map((c) => [c.method, ...c.args]);
    expect(guards).toEqual(expect.arrayContaining([["eq", "id", "m1"], ["eq", "email", "a@gmail.com"], ["is", "google_sub", null]]));
  });

  it("drops the password and sessions of a never-confirmed account", async () => {
    state.byEmail = { ...verified, email_verified_at: null };
    await resolveGoogleSignIn(identity);
    expect(state.updates[0]).toMatchObject({ password_hash: null, sessions_valid_after: expect.any(String) });
  });

  it("asks for the password when Google doesn't run the address", async () => {
    state.byEmail = verified;
    expect(await resolveGoogleSignIn({ ...identity, authoritative: false })).toEqual({ kind: "link" });
    expect(state.updates).toEqual([]);
  });

  it("refuses an address linked to another Google account", async () => {
    state.byEmail = { ...verified, google_sub: "g2" };
    expect(await resolveGoogleSignIn(identity)).toEqual({ kind: "error", reason: "other-google" });
  });
});

describe("resolveGoogleSignIn, unconfirmed and not run by Google", () => {
  it("offers no link", async () => {
    state.byEmail = { ...verified, email_verified_at: null };
    expect(await resolveGoogleSignIn({ ...identity, authoritative: false })).toEqual({ kind: "error", reason: "unconfirmed" });
    expect(state.updates).toEqual([]);
  });
});
