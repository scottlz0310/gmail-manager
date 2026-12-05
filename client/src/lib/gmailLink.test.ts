import { describe, expect, it } from "vitest";
import { gmailMessageUrl } from "./gmailLink";

describe("gmailMessageUrl", () => {
  it.each([
    ["user@example.com", "18c2f0a1b2", "authuser=user%40example.com#all/18c2f0a1b2"],
    ["user+tag@example.com", "abc", "authuser=user%2Btag%40example.com#all/abc"],
  ])("%s / %s", (email, id, expected) => {
    expect(gmailMessageUrl(id, email)).toBe(`https://mail.google.com/mail/?${expected}`);
  });
});
