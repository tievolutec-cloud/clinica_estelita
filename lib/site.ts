/** Endereço público usado em convites e no aviso do banco. Em produção vale o domínio oficial do projeto. */
export function siteUrl(origin: string, env: Record<string, string | undefined> = process.env) {
  const official = env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
  const set = env.NEXT_PUBLIC_APP_URL && !/\/\/(localhost|127\.)/.test(env.NEXT_PUBLIC_APP_URL) ? env.NEXT_PUBLIC_APP_URL : "";
  return (official || set || origin).replace(/\/$/, "");
}

/** Evita que a chave pública seja colada no lugar da secreta: com ela o sistema falharia sem explicar. */
export function isServiceKey(key: string) {
  if (key.startsWith("sb_secret_")) return true;
  try { return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "service_role"; } catch { return false; }
}
