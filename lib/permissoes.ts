import type { AccessProfile } from "./types";

/**
 * Tudo o que um perfil pode ver ou fazer. A tela de Perfis é montada a partir daqui e o banco valida a mesma lista
 * (known_permissions na migração 014): um teste avisa se as duas ficarem diferentes.
 */
export const PERMISSION_GROUPS = [
  { title: "Agenda", items: [["agenda.ver", "Ver a agenda"], ["agenda.editar", "Marcar, remarcar, cancelar e bloquear horários"], ["agenda.lancar", "Lançar o que foi feito no paciente", "Quem atende. O valor vai para a cobrança."]] },
  { title: "Pacientes", items: [["pacientes.ver", "Ver a ficha e o cadastro"], ["pacientes.editar", "Cadastrar e alterar pacientes"], ["prontuario.ver", "Ver o prontuário", "Evoluções, odontograma, anamnese, imagens e documentos."], ["prontuario.editar", "Escrever no prontuário e fazer documentos"]] },
  { title: "Próteses", items: [["proteses.ver", "Ver os pedidos ao laboratório"], ["proteses.editar", "Criar e acompanhar pedidos"]] },
  { title: "Contatos do dia", items: [["contatos.ver", "Ver confirmações, retornos e aniversários"], ["contatos.espera", "Usar a lista de espera"]] },
  { title: "Orçamentos", items: [["orcamentos.ver", "Ver orçamentos"], ["orcamentos.editar", "Fazer e alterar orçamentos", "Inclui dar desconto no orçamento."], ["orcamentos.aprovar", "Aprovar e parcelar"]] },
  { title: "Caixa", items: [["caixa.ver", "Ver o caixa e os fechamentos"], ["caixa.abrir", "Abrir e fechar o caixa"], ["caixa.receber", "Receber pagamentos"], ["caixa.desconto", "Parcelar ou dar desconto na cobrança"], ["caixa.retirar", "Retirar ou reforçar o dinheiro da gaveta"], ["caixa.estornar", "Estornar recebimentos e cancelar cobranças"]] },
  { title: "Convênios", items: [["convenios.ver", "Ver associados, mensalidades e guias"], ["convenios.associados", "Cadastrar e cancelar associados"], ["convenios.mensalidades", "Gerar mensalidades e boletos"], ["convenios.guias", "Enviar guias às empresas"], ["convenios.receber", "Registrar o pagamento das empresas"]] },
  { title: "Notas fiscais", items: [["notas.ver", "Ver as notas"], ["notas.editar", "Registrar e cancelar notas"]] },
  { title: "Contas", items: [["contas.ver", "Ver contas a pagar, a receber e comissões"], ["contas.editar", "Lançar e pagar contas"], ["contas.comissoes", "Fechar a comissão dos dentistas"]] },
  { title: "Estoque", items: [["estoque.ver", "Ver insumos e patrimônio"], ["estoque.usar", "Registrar o que usou no consultório"], ["estoque.editar", "Cadastrar insumos, dar entrada, transferir e corrigir"], ["estoque.patrimonio", "Cuidar do patrimônio e dos locais", "Inclui a baixa de instrumentais e equipamentos."]] },
  { title: "Relatórios", items: [["relatorios.ver", "Ver os relatórios"]] },
  { title: "Configurações", items: [["config.precos", "Mudar procedimentos e preços"], ["config.profissionais", "Cadastrar profissionais"], ["config.comissoes", "Mudar as regras de comissão"], ["config.clinica", "Mudar dados da clínica, cartões, convênios, boletos e nota fiscal", "Inclui a chave PIX que recebe as mensalidades. Marque só para quem é de confiança."]] },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]["items"][number][0];
export const PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i[0] as Permission));
export type Access = Pick<AccessProfile, "full_access" | "permissions">;

/** Vale se o perfil tem qualquer uma das permissões pedidas. */
export const allows = (p: Access, ...any: Permission[]) => p.full_access || any.some((x) => p.permissions.includes(x));

/** Para alterar é preciso ver; para abrir o prontuário é preciso abrir a ficha. */
const needs = (p: Permission): Permission | undefined => {
  if (p === "prontuario.ver") return "pacientes.ver";
  const see = `${p.split(".")[0]}.ver` as Permission;
  return p !== see && PERMISSIONS.includes(see) ? see : undefined;
};
const chain = (p: Permission): Permission[] => { const n = needs(p); return n ? [p, ...chain(n)] : [p]; };
/** Marca ou desmarca uma caixinha levando junto o que depende dela. */
export function toggle(list: Permission[], items: Permission[], on: boolean): Permission[] {
  const next = new Set(list);
  for (const p of items) if (on) chain(p).forEach((x) => next.add(x)); else PERMISSIONS.filter((x) => chain(x).includes(p)).forEach((x) => next.delete(x));
  return PERMISSIONS.filter((p) => next.has(p));
}

/** Perfis com que toda clínica começa. Os mesmos da migração 014. */
export const DEFAULT_PROFILES: Pick<AccessProfile, "name" | "description" | "full_access" | "permissions">[] = [
  { name: "Administração", description: "Vê e altera tudo, inclusive perfis e usuários.", full_access: true, permissions: [] },
  { name: "Recepção", description: "Agenda, pacientes, caixa, convênios e estoque. Não abre o prontuário.", full_access: false, permissions: ["agenda.ver", "agenda.editar", "pacientes.ver", "pacientes.editar", "proteses.ver", "proteses.editar", "contatos.ver", "contatos.espera", "orcamentos.ver", "orcamentos.editar", "orcamentos.aprovar", "caixa.ver", "caixa.abrir", "caixa.receber", "caixa.desconto", "caixa.retirar", "convenios.ver", "convenios.associados", "convenios.mensalidades", "convenios.guias", "notas.ver", "notas.editar", "estoque.ver", "estoque.editar"] },
  { name: "Dentista", description: "Agenda, fichas, prontuário e lançamento do atendimento. Não abre o caixa.", full_access: false, permissions: ["agenda.ver", "agenda.editar", "agenda.lancar", "pacientes.ver", "pacientes.editar", "prontuario.ver", "prontuario.editar", "proteses.ver", "proteses.editar", "orcamentos.ver", "orcamentos.editar", "estoque.ver", "estoque.usar"] },
  { name: "Financeiro", description: "Caixa, contas, notas, convênios e relatórios.", full_access: false, permissions: ["pacientes.ver", "caixa.ver", "caixa.abrir", "caixa.receber", "caixa.desconto", "caixa.retirar", "caixa.estornar", "convenios.ver", "convenios.mensalidades", "convenios.guias", "convenios.receber", "notas.ver", "notas.editar", "contas.ver", "contas.editar", "contas.comissoes", "relatorios.ver"] },
  { name: "Gestão", description: "Consulta agenda, dinheiro e relatórios, sem lançar.", full_access: false, permissions: ["agenda.ver", "pacientes.ver", "proteses.ver", "contatos.ver", "orcamentos.ver", "caixa.ver", "convenios.ver", "notas.ver", "contas.ver", "estoque.ver", "relatorios.ver"] },
];
