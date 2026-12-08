// @vitest-environment node
import { describe, it, expect } from "vitest";
import jwt from "jsonwebtoken";
import { readIdToken, readPending, createPending, suggestUsername } from "./googleAuth";

process.env.JWT_SECRET ??= "test-secret";

const claims = (over: object = {}) => ({
  iss: "https://accounts.google.com",
  aud: "client",
  nonce: "n1",
  exp: Math.floor(Date.now() / 1000) + 60,
  sub: "g1",
  email: "Alice@Gmail.com",
  email_verified: true,
  ...over,
});
const read = (over?: object) => readIdToken(jwt.sign(claims(over), "any"), "client", "n1");

describe("readIdToken", () => {
  it("returns the identity, trusting Gmail and Workspace addresses", () => {
    expect(read()).toMatchObject({ sub: "g1", email: "alice@gmail.com", authoritative: true });
    expect(read({ email: "a@corp.ie", hd: "corp.ie" })?.authoritative).toBe(true);
    expect(read({ email: "a@corp.ie" })?.authoritative).toBe(false);
  });

  it("keeps the profile photo URL, if it's a string", () => {
    expect(read({ picture: "https://lh3.googleusercontent.com/a/x=s96-c" })?.picture).toBe("https://lh3.googleusercontent.com/a/x=s96-c");
    expect(read()?.picture).toBeUndefined();
    expect(read({ picture: 42 })?.picture).toBeUndefined();
  });

  it.each([
    ["issuer", { iss: "https://evil.example" }],
    ["audience", { aud: "someone-else" }],
    ["nonce", { nonce: "n2" }],
    ["expiry", { exp: 1 }],
    ["unverified email", { email_verified: false }],
  ])("rejects a wrong %s", (_label, over) => {
    expect(read(over)).toBeNull();
  });
});

describe("pending tokens", () => {
  it("can't be used for the other step", () => {
    const token = createPending("signup", read()!);
    expect(readPending("signup", token)?.sub).toBe("g1");
    expect(readPending("link", token)).toBeNull();
  });

  it("carries the photo URL to the username step", () => {
    const token = createPending("signup", read({ picture: "https://lh3.googleusercontent.com/a/x=s96-c" })!);
    expect(readPending("signup", token)?.picture).toBe("https://lh3.googleusercontent.com/a/x=s96-c");
  });
});

describe("suggestUsername", () => {
  it("takes the first name, unaccented, or nothing if too short", () => {
    expect(suggestUsername("Seán Ó Briain")).toBe("Sean");
    expect(suggestUsername("Jo Bloggs")).toBe("");
  });
});
