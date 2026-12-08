// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// #250: copying a new Google member's photo into our own storage.
const state = vi.hoisted(() => ({
  uploads: [] as { key: string; contentType: string }[],
  updates: [] as unknown[],
  removed: [] as string[][],
  uploadError: null as { message: string } | null,
  updateError: null as { message: string } | null,
}));

vi.mock("./supabase", () => ({
  supabaseAdmin: {
    storage: {
      from: () => ({
        upload: async (key: string, _body: unknown, options: { contentType: string }) => {
          state.uploads.push({ key, contentType: options.contentType });
          return { error: state.uploadError };
        },
        getPublicUrl: (key: string) => ({ data: { publicUrl: `http://local/avatars/${key}` } }),
        remove: async (keys: string[]) => {
          state.removed.push(keys);
          return { error: null };
        },
      }),
    },
    from: () => ({
      update: (change: unknown) => {
        state.updates.push(change);
        return { eq: async () => ({ error: state.updateError }) };
      },
    }),
  },
}));

import { copyGoogleAvatar, googlePhotoUrl } from "./googleAvatar";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const photo = "https://lh3.googleusercontent.com/a/abc123=s96-c";

describe("googlePhotoUrl", () => {
  it("asks Google for the size we store", () => {
    expect(googlePhotoUrl(photo)).toBe("https://lh3.googleusercontent.com/a/abc123=s400-c");
  });

  it.each([
    ["nothing", undefined],
    ["not a URL", "nope"],
    ["plain http", "http://lh3.googleusercontent.com/a/x=s96-c"],
    ["another host", "https://evil.example/a/x=s96-c"],
    ["a lookalike host", "https://lh3.googleusercontent.com.evil.example/a/x"],
  ])("ignores %s", (_label, picture) => {
    expect(googlePhotoUrl(picture)).toBeNull();
  });
});

describe("copyGoogleAvatar", () => {
  beforeEach(() => {
    state.uploads = [];
    state.updates = [];
    state.uploadError = null;
    state.updateError = null;
    state.removed = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stores the photo under the member id and saves its URL", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PNG)));
    expect(await copyGoogleAvatar("m1", photo)).toBe("http://local/avatars/m1");
    expect(state.uploads).toEqual([{ key: "m1", contentType: "image/png" }]);
    expect(state.updates).toEqual([{ avatar_url: "http://local/avatars/m1" }]);
  });

  it("refuses redirects and sets a short timeout, since it runs inside the sign-up request", async () => {
    const fetchMock = vi.fn(async () => new Response(PNG));
    vi.stubGlobal("fetch", fetchMock);
    await copyGoogleAvatar("m1", photo);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses a photo over 5MB, whether it says so up front or not", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PNG, { headers: { "content-length": String(big.length) } })));
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(big)));
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
    expect(state.uploads).toEqual([]);
  });

  it("takes the stored file back out if saving its URL fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PNG)));
    state.updateError = { message: "boom" };
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
    expect(state.removed).toEqual([["m1"]]);
  });

  it("does nothing without a photo or for a foreign host, and never fetches", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await copyGoogleAvatar("m1", undefined)).toBeNull();
    expect(await copyGoogleAvatar("m1", "https://evil.example/x.png")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a failed download", () => new Response("no", { status: 404 })],
    ["something that isn't an image", () => new Response("<html>")],
    ["an empty body", () => new Response(new Uint8Array())],
  ])("returns null for %s", async (_label, respond) => {
    vi.stubGlobal("fetch", vi.fn(async () => respond()));
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
    expect(state.updates).toEqual([]);
  });

  it("returns null if the upload or the fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PNG)));
    state.uploadError = { message: "boom" };
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await copyGoogleAvatar("m1", photo)).toBeNull();
  });
});
