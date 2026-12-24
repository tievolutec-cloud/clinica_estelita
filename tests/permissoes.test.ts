import { expect, test } from "vitest";
import { DEFAULT_PROFILES, PERMISSIONS, toggle } from "@/lib/permissoes";
import { canSee } from "@/lib/regras";

test("marcar uma ação marca o ver, e tirar o ver tira as ações", () => {
  expect(toggle([], ["caixa.receber"], true)).toEqual(["caixa.ver", "caixa.receber"]);
  expect(toggle([], ["prontuario.editar"], true)).toEqual(["pacientes.ver", "prontuario.ver", "prontuario.editar"]);
  expect(toggle(PERMISSIONS, ["pacientes.ver"], false).filter((p) => /^(pacientes|prontuario)/.test(p))).toEqual([]);
  expect(toggle(["caixa.ver", "caixa.receber"], ["caixa.receber"], false)).toEqual(["caixa.ver"]);
  expect(toggle([], ["config.precos"], true)).toEqual(["config.precos"]);
});
test("perfis iniciais já vêm completos e abrem só as suas telas", () => {
  for (const p of DEFAULT_PROFILES) expect(toggle([], p.permissions, true)).toEqual(p.permissions);
  const [admin, front, dentist] = DEFAULT_PROFILES;
  expect([canSee(admin, "configuracoes"), canSee(front, "configuracoes"), canSee(front, "caixa"), canSee(dentist, "caixa"), canSee(dentist, "inicio")]).toEqual([true, false, true, false, true]);
});
