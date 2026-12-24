import { describe, expect, it } from "vitest";
import { isServiceKey, siteUrl } from "../lib/site";

const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;
describe("servidor", () => {
  it("usa o domínio oficial em produção e nunca localhost", () => {
    expect(siteUrl("https://a.app", { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "oficial.app", NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe("https://oficial.app");
    expect(siteUrl("https://a.app", { NEXT_PUBLIC_APP_URL: "http://localhost:3000" })).toBe("https://a.app");
    expect(siteUrl("https://a.app", { NEXT_PUBLIC_APP_URL: "https://b.app/" })).toBe("https://b.app");
  });
  it("só aceita a chave secreta do Supabase", () => {
    expect([isServiceKey("sb_secret_abc"), isServiceKey(jwt("service_role"))]).toEqual([true, true]);
    expect([isServiceKey("sb_publishable_abc"), isServiceKey(jwt("anon")), isServiceKey("qualquer")]).toEqual([false, false, false]);
  });
});
