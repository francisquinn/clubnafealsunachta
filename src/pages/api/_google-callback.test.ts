// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// #250: the callback must not exchange a code it didn't ask for.
const exchange = vi.hoisted(() => vi.fn());
vi.mock("../../lib/googleAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/googleAuth")>()),
  exchangeCode: exchange,
}));

const resolve = vi.hoisted(() => vi.fn());
vi.mock("../../lib/googleSignIn", () => ({ resolveGoogleSignIn: resolve }));

import { GET } from "./auth/google/callback";
import { PENDING_COOKIE, STATE_COOKIE, startAuthorization } from "../../lib/googleAuth";

process.env.JWT_SECRET ??= "test-secret";

function callback(query: string, cookie?: string): Promise<Response> {
  const url = new URL(`http://localhost/api/auth/google/callback?${query}`);
  const request = new Request(url, { headers: cookie ? { cookie: `${STATE_COOKIE}=${cookie}` } : {} });
  return GET({ request, url } as Parameters<typeof GET>[0]) as Promise<Response>;
}

beforeEach(() => {
  exchange.mockReset().mockResolvedValue(null);
  resolve.mockReset();
});

describe("GET /api/auth/google/callback", () => {
  const started = () => {
    const { url, stateToken } = startAuthorization("client", "http://localhost/cb");
    return { state: new URL(url).searchParams.get("state")!, stateToken };
  };

  it("refuses a missing state cookie or a mismatched state", async () => {
    const { state, stateToken } = started();
    for (const res of [await callback(`code=c&state=${state}`), await callback("code=c&state=other", stateToken)]) {
      expect(await res.text()).toContain("/google-signin?error=failed");
      expect(res.headers.getSetCookie().join()).not.toContain("session=");
    }
    expect(exchange).not.toHaveBeenCalled();
  });

  it("exchanges the code when the state matches", async () => {
    const { state, stateToken } = started();
    await callback(`code=c&state=${state}`, stateToken);
    expect(exchange).toHaveBeenCalledWith("c", expect.any(String), expect.any(String), expect.any(String));
  });

  describe("once Google has vouched for the person", () => {
    const identity = { sub: "g1", email: "a@gmail.com", name: "Alice", authoritative: true };
    const member = { id: "m1", is_admin: false, username: "alice", full_name: null, display_full_name: false, avatar_url: null };
    const run = async () => {
      const { state, stateToken } = started();
      exchange.mockResolvedValue(identity);
      return callback(`code=c&state=${state}`, stateToken);
    };

    it("logs a known member in and sends them to their profile", async () => {
      resolve.mockResolvedValue({ kind: "session", member });
      const res = await run();
      expect(await res.text()).toContain("/profile");
      const cookies = res.headers.getSetCookie().join("\n");
      expect(cookies).toMatch(/session=[^;]+; HttpOnly/);
      expect(cookies).not.toContain(PENDING_COOKIE + "=");
    });

    it.each(["signup", "link"] as const)("sends a %s to its next step with a pending cookie and no session", async (kind) => {
      resolve.mockResolvedValue({ kind });
      const res = await run();
      expect(await res.text()).toContain(`/google-signin?step=${kind}`);
      const cookies = res.headers.getSetCookie().join("\n");
      expect(cookies).toContain(PENDING_COOKIE + "=");
      expect(cookies).not.toMatch(/(^|\n)session=/);
    });

    it("shows the reason when sign-in is refused", async () => {
      resolve.mockResolvedValue({ kind: "error", reason: "unconfirmed" });
      expect(await (await run()).text()).toContain("/google-signin?error=unconfirmed");
    });
  });
});
