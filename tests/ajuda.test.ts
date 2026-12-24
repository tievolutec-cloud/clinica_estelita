import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { does, searchTopics, TOPICS, topicsFor } from "@/lib/ajuda";
import { canSee, type Screen } from "@/lib/regras";
import { DEFAULT_PROFILES } from "@/lib/permissoes";

const files = [...readdirSync("components/telas").map((f) => `components/telas/${f}`), "components/sistema.tsx", "components/login-form.tsx"];
const code = files.map((f) => readFileSync(f, "utf8")).join("\n");

describe("menu Ajuda", () => {
  it("só cita botões e telas que existem com esse nome", () => {
    const missing = TOPICS.flatMap((t) => [t.intro, ...t.steps, ...(t.notes ?? [])].flatMap((s) => [...s.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]))
      .filter((label) => !new RegExp(`[>"'\`}] ?${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(code)).map((label) => `${t.id}: ${label}`));
    expect(missing).toEqual([]);
  });
  it("não repete tópico e só relaciona tópicos que existem", () => {
    const ids = TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TOPICS.flatMap((t) => t.more ?? []).filter((id) => !ids.includes(id))).toEqual([]);
  });
  it("quem executa a função enxerga a tela dela", () => {
    expect(TOPICS.flatMap((t) => (t.needs ? DEFAULT_PROFILES.filter((p) => does(p, t) && !canSee(p, t.screen)).map((p) => `${t.id}: ${p.name}`) : []))).toEqual([]);
  });
  it("toda tela do menu tem ajuda", () => {
    const screens: Screen[] = ["inicio", "agenda", "pacientes", "proteses", "contatos", "orcamentos", "caixa", "convenios", "notas", "financeiro", "estoque", "relatorios", "configuracoes"];
    expect(screens.filter((s) => !TOPICS.some((t) => t.screen === s))).toEqual([]);
  });
  it("não mostra ao perfil o que ele não acessa", () => {
    for (const p of DEFAULT_PROFILES) expect(topicsFor(p).every((t) => canSee(p, t.screen))).toBe(true);
    expect(topicsFor(DEFAULT_PROFILES[2]).some((t) => t.id === "abrir-caixa")).toBe(false);
  });
  it.each([["como abrir o caixa?", "abrir-caixa"], ["abertura do caixa", "abrir-caixa"], ["sangria", "retirar"], ["fechamento", "fechar-caixa"], ["esqueci a senha", "senha"], ["raio x", "imagens"], ["ATESTADO", "documentos"], ["paciente faltou", "remarcar"], ["comissao", "comissoes"], ["estorno", "estornar"], ["marcar consulta", "agendar"], ["dar baixa instrumental", "patrimonio"], ["novo funcionario", "usuarios"], ["permissão da recepção", "editar-perfis"], ["boleto", "boletos"], ["nota fiscal", "notas"], ["mudar preço", "procedimentos"]])("busca %s", (q, id) => {
    expect(searchTopics(TOPICS, q).slice(0, 3).map((t) => t.id)).toContain(id);
  });
  it("busca sem sentido não traz nada", () => expect(searchTopics(TOPICS, "xyzabc")).toEqual([]));
});
