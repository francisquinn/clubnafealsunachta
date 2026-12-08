import type { APIRoute } from "astro";
import { STATE_COOKIE, flowCookie, googleCredentials, redirectUri, startAuthorization } from "../../../../lib/googleAuth";

export const prerender = false;

export const GET: APIRoute = ({ url }) => {
  const credentials = googleCredentials();
  if (!credentials) {
    return new Response(null, { status: 302, headers: { Location: "/google-signin?error=failed" } });
  }
  const { url: location, stateToken } = startAuthorization(credentials.clientId, redirectUri(url));
  // Lax, not Strict: it has to come back on the redirect from Google.
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Set-Cookie": flowCookie(STATE_COOKIE, stateToken, "Lax"), "Cache-Control": "no-store" },
  });
};
