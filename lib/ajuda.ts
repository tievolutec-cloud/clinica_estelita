import { canSee, type Screen } from "./regras";
import { plain } from "./format";
import type { Role } from "./types";

/**
 * Textos do menu Ajuda. Entre **asteriscos** vão os nomes exatos que aparecem na tela:
 * o teste em tests/ajuda.test.ts avisa quando um botão muda de nome e a ajuda fica para trás.
 */
export type Topic = {
  id: string; group: string; title: string;
  /** Outras palavras que a pessoa pode digitar na busca. */
  keys: string;
  screen: Screen; to?: string;
  /** Quem executa. Sem lista, todos que veem a tela. */
  who?: Role[];
  intro: string; steps: string[]; notes?: string[]; more?: string[];
};

const FRONT: Role[] = ["admin", "recepcao", "dentista"], CASH: Role[] = ["admin", "recepcao", "financeiro"], CLINICAL: Role[] = ["admin", "dentista"], FINANCE: Role[] = ["admin", "financeiro"], DESK: Role[] = ["admin", "recepcao"], ADMIN: Role[] = ["admin"];

export const TOPICS: Topic[] = [
  // Primeiros passos
  { id: "comecar", group: "Primeiros passos", title: "Como o dia funciona no sistema", keys: "começo inicio passo a passo fluxo rotina visão geral tutorial", screen: "inicio", intro: "O caminho de um paciente, da marcação ao pagamento.",
    steps: ["A recepção marca o horário na **Agenda**.", "Quando o paciente chega, a recepção toca em **Chegou**.", "O dentista toca em **Iniciar** e, no fim, em **Lançar atendimento**.", "O valor aparece para a recepção em **Para cobrar agora**.", "A recepção recebe e, no fim do dia, fecha o **Caixa**."], more: ["agendar", "lancar", "cobrar", "fechar-caixa"] },
  { id: "preparar", group: "Primeiros passos", title: "Preparar o sistema para começar a usar", keys: "implantar configurar primeira vez instalar cadastrar tudo", screen: "configuracoes", who: ADMIN, intro: "Faça uma vez, nesta ordem, na tela **Configurações**.",
    steps: ["Preencha **Dados da clínica**. Eles saem nos recibos e receitas.", "Em **Profissionais**, cadastre quem atende.", "Em **Procedimentos e preços**, cadastre os serviços e os valores.", "Em **Usuários**, crie o acesso de cada pessoa.", "Se for usar, ajuste **Comissões**, **Cartões**, **Convênios**, **Boletos** e **Nota fiscal**.", "Em **Estoque**, cadastre os insumos e os bens."], more: ["profissionais", "procedimentos", "usuarios"] },
  { id: "inicio", group: "Primeiros passos", title: "Entender a tela Início", keys: "resumo painel dashboard hoje", screen: "inicio", intro: "Mostra o que precisa de atenção hoje. Cada perfil vê só o que usa.",
    steps: ["No alto ficam quem está na recepção, quem falta confirmar e quantos já foram atendidos.", "Em **Agenda de hoje**, toque no nome para abrir a ficha ou no botão ao lado para avançar o atendimento.", "Ao lado aparecem os avisos: **Para cobrar agora**, **Parcelas vencidas**, **A pagar nos próximos 7 dias** e **Estoque baixo**."] },
  { id: "buscar", group: "Primeiros passos", title: "Encontrar um paciente rápido", keys: "pesquisar procurar busca localizar nome cpf telefone atalho", screen: "pacientes", intro: "A busca do alto funciona em qualquer tela.",
    steps: ["Digite parte do nome, do CPF ou do telefone.", "Toque no paciente para abrir a ficha."], notes: ["No computador, Ctrl e K juntos levam direto para a busca."] },
  { id: "perfis", group: "Primeiros passos", title: "O que cada perfil pode fazer", keys: "permissão acesso não aparece menu sumiu bloqueado função recepção dentista financeiro gestão administração", screen: "inicio", intro: "O menu muda conforme o perfil. Se falta uma tela para você, é por isso.",
    steps: ["Administração: vê e altera tudo.", "Recepção: agenda, pacientes, caixa, convênios, notas e estoque. Não abre o prontuário.", "Dentista: agenda, fichas, prontuário, próteses e o uso de insumos. Não abre o caixa.", "Financeiro: caixa, contas, notas, convênios e relatórios.", "Gestão: consulta, sem lançar."], notes: ["Precisa de outro acesso? Peça à administração."] },
  { id: "senha", group: "Primeiros passos", title: "Trocar ou recuperar a senha", keys: "esqueci minha senha login entrar não consigo acessar nova senha", screen: "inicio", intro: "Cada pessoa cria a própria senha.",
    steps: ["Saia do sistema pelo ícone ao lado do seu nome, no fim do menu.", "Na tela de entrada, digite seu e-mail e toque em **Esqueci minha senha**.", "Abra o link que chegar no e-mail e crie a senha nova."], notes: ["Se o e-mail não chegar, olhe o spam ou peça à administração um **Novo link de senha**."] },

  // Agenda
  { id: "agendar", group: "Agenda", title: "Marcar um horário", keys: "agendar consulta marcação novo agendamento encaixe", screen: "agenda", who: FRONT, intro: "Dá para marcar pela Agenda, pelo Início ou pela ficha do paciente.",
    steps: ["Na **Agenda**, toque em **Agendar** ou direto no horário vazio.", "Busque o paciente. Se for novo, toque em **Cadastrar novo paciente**.", "Escolha procedimento, profissional, dia, hora e duração.", "Toque em **Agendar**."], notes: ["Se o horário já estiver ocupado, o sistema avisa e o botão vira **Encaixar mesmo assim**."], more: ["confirmar", "espera", "remarcar"] },
  { id: "remarcar", group: "Agenda", title: "Remarcar, cancelar ou registrar falta", keys: "paciente consulta mudar horário desmarcar cancelamento faltou não veio", screen: "agenda", who: FRONT, intro: "Tudo é feito abrindo o próprio horário.",
    steps: ["Na **Agenda**, toque no atendimento.", "Para remarcar, mude o dia ou a hora e toque em **Salvar**.", "Para cancelar ou registrar falta, toque em **Cancelado** ou **Faltou**."], notes: ["Ao cancelar um horário futuro, o sistema avisa se há alguém na lista de espera."], more: ["espera"] },
  { id: "chegada", group: "Agenda", title: "Avisar que o paciente chegou", keys: "recepção chegada sala de espera iniciar atendimento situação status", screen: "agenda", who: FRONT, intro: "Um botão ao lado do nome leva o atendimento para a próxima etapa.",
    steps: ["Quando o paciente confirmar, toque em **Confirmar**.", "Quando ele chegar, toque em **Chegou**. O dentista vê na hora.", "Quando ele entrar na sala, toque em **Iniciar**."], notes: ["Tocou errado? Abra o atendimento e escolha a situação certa."], more: ["lancar"] },
  { id: "bloquear", group: "Agenda", title: "Bloquear um horário", keys: "folga almoço férias reunião fechar agenda feriado", screen: "agenda", who: FRONT, intro: "Para almoço, folga, reunião ou feriado.",
    steps: ["Na **Agenda**, toque em **Bloquear horário**.", "Escolha o profissional ou deixe **Clínica inteira**.", "Informe dia, início, fim e motivo, e salve."], notes: ["Para mudar um bloqueio, toque nele na agenda."] },
  { id: "confirmar", group: "Agenda", title: "Confirmar consultas pelo WhatsApp", keys: "mensagem confirmação lembrete whatsapp contatos", screen: "contatos", who: DESK, intro: "A mensagem abre pronta. Você só confere e envia.",
    steps: ["Abra **Contatos do dia**. A primeira lista mostra quem falta confirmar nos próximos três dias.", "Toque em **WhatsApp** ao lado do nome e envie.", "Quando o paciente responder, toque em **Confirmar**."], notes: ["O sistema não envia nada sozinho."], more: ["retornos"] },
  { id: "retornos", group: "Agenda", title: "Chamar pacientes sumidos e aniversariantes", keys: "retorno reativar aniversário parabéns recall", screen: "contatos", intro: "Boas razões para falar com o paciente, com a mensagem pronta.",
    steps: ["Abra **Contatos do dia**.", "Escolha a lista de retornos e diga há quantos meses a pessoa não vem.", "Ou escolha a lista de aniversários.", "Toque em **WhatsApp** e envie."] },
  { id: "espera", group: "Agenda", title: "Usar a lista de espera", keys: "encaixe vaga horário livre desistência fila", screen: "contatos", to: "contatos/espera", who: DESK, intro: "Guarda quem aceita vir antes, se abrir um horário.",
    steps: ["Em **Contatos do dia**, abra a lista de espera.", "Toque em **Adicionar paciente** e diga quando ele pode vir.", "Quando abrir uma vaga, toque em **WhatsApp** para oferecer.", "Se ele aceitar, toque em **Agendar**. Ele sai da lista sozinho."] },

  // Pacientes
  { id: "novo-paciente", group: "Pacientes", title: "Cadastrar um paciente", keys: "novo cadastro ficha incluir pessoa", screen: "pacientes", who: FRONT, intro: "Só o nome é obrigatório, mas CPF e endereço são necessários para boleto e nota.",
    steps: ["Em **Pacientes**, toque em **Novo paciente**.", "Preencha nome e WhatsApp. Para menor de idade, informe o responsável.", "Se houver alergia ou outro risco, escreva em **Alerta para a equipe**.", "Salve."], notes: ["O alerta aparece em vermelho na agenda e na ficha.", "O sistema avisa se o CPF já estiver cadastrado."] },
  { id: "ficha", group: "Pacientes", title: "Entender a ficha do paciente", keys: "prontuário abas resumo editar cadastro histórico", screen: "pacientes", intro: "Tudo de um paciente em um só lugar, dividido em abas.",
    steps: ["Em **Pacientes**, toque no nome.", "**Resumo** mostra o próximo horário, o que falta fazer e o cadastro.", "As outras abas mostram dentes, evoluções, imagens, orçamentos, pagamentos e documentos.", "Para corrigir o cadastro, toque em **Editar**."], notes: ["As abas do prontuário só aparecem para dentista e administração.", "Paciente que não vem mais: em **Editar**, desmarque **Cadastro ativo**. O histórico continua."] },
  { id: "anamnese", group: "Pacientes", title: "Preencher a anamnese", keys: "saúde alergia medicamento doença questionário", screen: "pacientes", who: CLINICAL, intro: "Registre antes do primeiro procedimento.",
    steps: ["Na ficha, abra **Anamnese**.", "Toque em **Preencher** ou **Atualizar**.", "Responda e salve."], notes: ["Cada atualização guarda a versão anterior."] },
  { id: "odontograma", group: "Pacientes", title: "Registrar no odontograma", keys: "dente cárie restauração canal mapa dentição leite", screen: "pacientes", who: CLINICAL, intro: "O mapa dos dentes, com o que há em cada um e o histórico.",
    steps: ["Na ficha, abra **Odontograma**.", "Toque no dente. Para criança, escolha **De leite**.", "Marque as faces, o que foi visto e a situação.", "Toque em **Registrar**."], notes: ["Sem marcar nenhuma face, o registro vale para o dente inteiro."] },
  { id: "evolucao", group: "Pacientes", title: "Escrever uma evolução no prontuário", keys: "anotação clínica prontuário registro", screen: "pacientes", who: CLINICAL, intro: "Se o paciente acabou de ser atendido, use **Lançar atendimento**: a evolução já vai junto.",
    steps: ["Na ficha, abra **Evoluções**.", "Toque em **Nova evolução**.", "Escreva, escolha o profissional e salve."], notes: ["Depois de salva, não pode ser alterada. Uma correção entra como novo registro."], more: ["lancar"] },
  { id: "imagens", group: "Pacientes", title: "Guardar radiografias, fotos e laudos", keys: "raio x imagem foto pdf anexar arquivo upload exame", screen: "pacientes", who: CLINICAL, intro: "Aceita JPG, PNG, WebP e PDF, de até 20 MB cada.",
    steps: ["Na ficha, abra **Imagens**.", "Toque em **Adicionar** e escolha os arquivos.", "Informe o tipo, a data e, se quiser, o dente.", "Toque em **Guardar na ficha**."], notes: ["Uma imagem errada pode ser arquivada, com motivo. Ela não é apagada."] },
  { id: "documentos", group: "Pacientes", title: "Imprimir atestado, receita ou declaração", keys: "documento comparecimento pedido de exame termo consentimento orientações imprimir pdf", screen: "pacientes", who: CLINICAL, intro: "Os modelos já vêm com os dados do paciente.",
    steps: ["Na ficha, abra **Documentos**.", "Em **Novo documento**, escolha o modelo.", "Revise o texto e escolha quem assina.", "Toque em **Salvar e imprimir**."], notes: ["O texto é um ponto de partida. Quem assina deve revisar.", "Para gerar PDF, escolha salvar como PDF na janela de impressão."] },
  { id: "proteses", group: "Pacientes", title: "Acompanhar uma prótese no laboratório", keys: "coroa placa laboratório pedido enviar ajuste entrega atrasada custo", screen: "proteses", who: FRONT, intro: "Do pedido até a instalação, com aviso de atraso.",
    steps: ["Em **Próteses**, toque em **Novo pedido** e preencha.", "Ao mandar, toque em **Enviar** e informe a entrega prevista.", "Quando voltar, toque em **Chegou** e informe o custo.", "Se precisar de ajuste, abra o pedido e toque em **Devolver para ajuste**.", "Depois de colocar no paciente, toque em **Instalar**."], notes: ["Ao registrar a chegada, marque **Lançar em Contas a pagar** para não esquecer de pagar o laboratório.", "O sistema avisa quando a consulta cai antes da entrega."] },

  // Atendimento
  { id: "lancar", group: "Atendimento", title: "Lançar o que foi feito no paciente", keys: "dentista concluir finalizar atendimento procedimento enviar recepção cobrar", screen: "agenda", who: CLINICAL, intro: "O dentista registra e a recepção já vê o que cobrar.",
    steps: ["Com o paciente em atendimento, toque em **Lançar atendimento**. O botão também fica na ficha.", "Marque o que era do orçamento aprovado.", "Em **Adicionar procedimento**, inclua o que foi feito além disso, com dente e quantidade.", "Escreva a evolução para o prontuário.", "Conclua. O valor vai para a recepção."], notes: ["O preço vem da tabela da clínica.", "O que já estava em orçamento aprovado não é cobrado de novo.", "A recepção vê os procedimentos e o valor, mas não o texto do prontuário."], more: ["cobrar", "orcamento"] },
  { id: "cobrar", group: "Atendimento", title: "Cobrar o paciente que saiu da consulta", keys: "para cobrar agora recepção receber parcelar desconto valor", screen: "caixa", who: CASH, intro: "Assim que o dentista conclui, o paciente aparece em **Para cobrar agora**, no Início e no Caixa.",
    steps: ["Confira os procedimentos e o valor.", "Para receber já, toque em **Receber**.", "Para dividir ou dar desconto, toque em **Parcelar ou dar desconto**, ajuste e confirme."], notes: ["Lançamento errado? A administração ou o financeiro pode cancelar a cobrança. O prontuário continua."], more: ["receber", "abrir-caixa"] },

  // Caixa
  { id: "abrir-caixa", group: "Caixa", title: "Abrir o caixa", keys: "abertura começar dia gaveta troco iniciar", screen: "caixa", who: CASH, intro: "É preciso abrir antes do primeiro recebimento do dia.",
    steps: ["Conte as notas e moedas que já estão na gaveta.", "Em **Caixa**, toque em **Abrir caixa**.", "Digite o valor contado e confirme."], notes: ["Esse valor é troco. Não conta como recebimento.", "Gaveta vazia? Abra com zero.", "Se o caixa de ontem ficou aberto, feche primeiro."], more: ["receber", "fechar-caixa"] },
  { id: "receber", group: "Caixa", title: "Receber um pagamento", keys: "pagamento pix dinheiro cartão débito crédito recibo troco dividir entrada", screen: "caixa", who: CASH, intro: "Serve para parcela, consulta ou qualquer outro recebimento.",
    steps: ["Em **Caixa**, toque em **Receber**.", "Busque o paciente e marque o que está sendo pago. Se não houver parcela, escreva a que se refere.", "Escolha a forma e confira o valor. No crédito, informe as vezes.", "Se pagou de dois jeitos, toque em **Dividir em outra forma**.", "Marque **Imprimir recibo**, se precisar, e confirme."], notes: ["Em dinheiro, informe quanto o paciente entregou e o sistema calcula o troco.", "Valor menor que a parcela entra como pagamento parcial, e o resto continua em aberto."], more: ["estornar", "abrir-caixa"] },
  { id: "retirar", group: "Caixa", title: "Retirar dinheiro, pagar despesa ou pôr troco", keys: "sangria suprimento reforço depósito gaveta despesa pequena", screen: "caixa", who: CASH, intro: "Tudo que entra ou sai da gaveta precisa ser registrado, ou o fechamento não bate.",
    steps: ["Em **Caixa**, toque em **Retirar ou reforçar**.", "Escolha **Retirada** para levar ao banco ou cofre, **Despesa** para um gasto pequeno ou **Reforço** para pôr troco.", "Digite o valor e o motivo.", "Toque em **Registrar**."], notes: ["Retirada não é gasto: o dinheiro só mudou de lugar."] },
  { id: "fechar-caixa", group: "Caixa", title: "Fechar o caixa", keys: "fechamento conferência fim do dia diferença sobra falta contar", screen: "caixa", who: CASH, intro: "Cada forma de pagamento é conferida separadamente.",
    steps: ["Em **Caixa**, toque em **Fechar caixa**.", "Conte a gaveta. Se ajudar, use **Contar notas e moedas**.", "Confira PIX e cartões com o extrato e marque **Bateu com o extrato**.", "Se houver diferença, explique o que aconteceu.", "Toque em **Fechar caixa**."], notes: ["Depois de fechado, o caixa não muda mais. Uma correção entra no próximo caixa.", "Diferença não se esconde: registre a sobra ou a falta como ela é."], more: ["fechamentos", "estornar"] },
  { id: "fechamentos", group: "Caixa", title: "Ver e imprimir caixas anteriores", keys: "histórico relatório de caixa ontem fechamento antigo imprimir", screen: "caixa", intro: "Todos os fechamentos ficam guardados.",
    steps: ["Em **Caixa**, toque em **Fechamentos**.", "Toque no dia que quer ver.", "Para papel ou PDF, toque em **Imprimir**."] },
  { id: "estornar", group: "Caixa", title: "Corrigir um recebimento errado", keys: "estorno devolver cancelar pagamento erro valor errado desfazer", screen: "caixa", who: FINANCE, intro: "Recebimento não se apaga. Ele é estornado e lançado de novo.",
    steps: ["Em **Caixa**, encontre o recebimento em **Movimentações**. Se for de outro dia, abra a aba **Financeiro** da ficha do paciente.", "Toque em **Estornar** e escreva o motivo.", "Lance o recebimento certo em **Receber**."], notes: ["O estorno tira o valor do caixa aberto e a parcela volta a ficar em aberto.", "Se já saiu nota fiscal, ela também precisa ser cancelada."], more: ["notas"] },

  // Orçamentos
  { id: "orcamento", group: "Orçamentos", title: "Fazer um orçamento", keys: "proposta tratamento preço valor desconto imprimir", screen: "orcamentos", who: FRONT, intro: "Os preços vêm da tabela da clínica.",
    steps: ["Em **Orçamentos**, toque em **Novo orçamento**.", "Escolha o paciente e use **Adicionar procedimento** para cada item.", "Se quiser, informe dente, desconto e validade.", "Toque em **Salvar orçamento**.", "Abra o orçamento para usar **Imprimir** e depois **Marcar como entregue ao paciente**."], more: ["aprovar"] },
  { id: "aprovar", group: "Orçamentos", title: "Aprovar e parcelar um orçamento", keys: "fechar tratamento entrada parcelas aceitar recusar", screen: "orcamentos", who: FRONT, intro: "A aprovação cria as parcelas do paciente.",
    steps: ["Abra o orçamento e toque em **Aprovar**.", "Deixe marcado só o que o paciente aceitou.", "Informe a entrada, o número de parcelas e o primeiro vencimento.", "Confirme em **Aprovar**."], notes: ["As parcelas aparecem na ficha do paciente, em **Financeiro**.", "Se ele não quis, toque em **Paciente recusou**."], more: ["receber"] },

  // Convênios
  { id: "associado", group: "Convênios", title: "Cadastrar um associado do Convênio Estelita", keys: "plano próprio parceiro titular dependente contrato carteirinha", screen: "convenios", who: DESK, intro: "O titular paga a mensalidade, e as pessoas do plano têm preço de associado.",
    steps: ["Em **Convênios**, toque em **Novo associado**.", "Escolha o titular e o plano, e inclua os dependentes.", "Informe o dia de vencimento e quantas mensalidades gerar.", "Salve. No contrato, use **Carteirinhas** para imprimir."], notes: ["Os planos são cadastrados em Configurações.", "Se o menu Convênios não aparecer, a administração precisa ligar **Usar convênios**."], more: ["mensalidades", "planos"] },
  { id: "mensalidades", group: "Convênios", title: "Gerar e cobrar mensalidades", keys: "carnê boleto pix cobrança associado vencida todo mês", screen: "convenios", to: "convenios/mensalidades", who: CASH, intro: "Gere para todos de uma vez, sem risco de duplicar.",
    steps: ["Em **Convênios**, abra **Mensalidades**.", "Toque em **Gerar para todos** e escolha os meses.", "Na mensalidade, toque em **Cobrar**.", "Envie por WhatsApp, imprima ou toque em **Receber no caixa**."], notes: ["PIX direto na conta da clínica precisa de baixa: quando o dinheiro cair, toque em **Receber no caixa**.", "Para imprimir o ano inteiro, abra o contrato e toque em **Imprimir carnê**."], more: ["boletos"] },
  { id: "boletos", group: "Convênios", title: "Emitir boletos das mensalidades", keys: "boleto banco inter asaas bradesco emitir baixa automática pago", screen: "convenios", to: "convenios/mensalidades", who: CASH, intro: "Funciona depois que a administração conecta um banco em Configurações.",
    steps: ["Em **Convênios**, abra **Mensalidades**.", "Emita todos os do mês de uma vez, ou toque em **Cobrar** e depois em **Emitir boleto**.", "Envie o boleto ao associado."], notes: ["Quando ele pagar, a baixa entra sozinha. Se demorar, toque em **Conferir no banco**.", "O titular precisa ter CPF e endereço completo.", "Se alguém pagar duas vezes, aparece o aviso **Pagamento em dobro** para você devolver."], more: ["config-boletos"] },
  { id: "bloqueado", group: "Convênios", title: "Por que o associado está bloqueado", keys: "bloqueio atraso carência preço normal não vale desconto", screen: "convenios", intro: "Bloqueado paga preço de particular até regularizar.",
    steps: ["Em **Convênios**, filtre por **Bloqueados**.", "Toque no associado para ver o motivo: atraso, carência ou primeira mensalidade.", "Se for atraso, receba a mensalidade vencida. O preço de associado volta."] },
  { id: "guias", group: "Convênios", title: "Cobrar a empresa do convênio", keys: "guia glosa operadora faturamento pagamento empresa", screen: "convenios", to: "convenios/empresas", who: FINANCE, intro: "Quando o atendimento é por convênio de empresa, a parte dela vira uma guia.",
    steps: ["Em **Convênios**, abra **Outras empresas**.", "Envie a guia no portal da empresa.", "Na guia, toque em **Enviar à empresa** para registrar.", "Quando ela pagar, toque em **Registrar pagamento** e informe o valor."], notes: ["Se a empresa pagar menos, a diferença fica registrada como glosa, com o motivo."] },

  // Contas
  { id: "a-receber", group: "Contas", title: "Ver quem está devendo", keys: "parcelas vencidas inadimplência atraso devedor cobrar a receber", screen: "financeiro", intro: "Todas as parcelas dos pacientes, por vencimento.",
    steps: ["Em **Contas**, fique em **A receber**.", "Filtre por **Vencidas**.", "Quando o paciente pagar, toque em **Receber** na parcela."] },
  { id: "a-pagar", group: "Contas", title: "Lançar e pagar uma conta", keys: "despesa fornecedor aluguel luz conta a pagar repetir mensal", screen: "financeiro", to: "financeiro/pagar", who: FINANCE, intro: "Para aluguel, fornecedores, impostos e outras despesas.",
    steps: ["Em **Contas**, toque em **Nova conta a pagar**.", "Preencha descrição, valor, vencimento e categoria.", "Se for todo mês, escolha por quanto tempo **Repetir**.", "No dia do pagamento, abra **A pagar** e toque em **Pagar**."], notes: ["O sistema só registra. O pagamento é feito no banco.", "Se pagou com dinheiro da gaveta, diga isso ao registrar: o valor sai do caixa."] },
  { id: "cartoes", group: "Contas", title: "Saber quanto cai dos cartões", keys: "maquininha taxa recebível previsão antecipação", screen: "financeiro", to: "financeiro/cartoes", intro: "Mostra os próximos depósitos já sem a taxa.",
    steps: ["Em **Contas**, abra **Cartões**.", "Veja a previsão por dia."], notes: ["Depende das taxas cadastradas em Configurações.", "Os dias são corridos. Fim de semana e feriado podem empurrar o depósito."], more: ["config-cartoes"] },
  { id: "comissoes", group: "Contas", title: "Fechar a comissão do dentista", keys: "repasse profissional pagar dentista percentual extrato", screen: "financeiro", to: "financeiro/comissoes", who: FINANCE, intro: "O sistema calcula pelas regras cadastradas em Configurações.",
    steps: ["Em **Contas**, abra **Comissões**.", "Toque no nome para conferir o extrato.", "Toque em **Fechar** e informe o vencimento.", "Pague depois em **A pagar**."], notes: ["O que espera pagamento do paciente entra só quando ele pagar.", "Um estorno depois do fechamento é descontado no próximo."], more: ["config-comissoes"] },
  { id: "previsao", group: "Contas", title: "Ver a previsão das próximas semanas", keys: "fluxo de caixa futuro saldo projeção", screen: "financeiro", to: "financeiro/previsao", intro: "Compara o que vence para receber e para pagar nas próximas 8 semanas.",
    steps: ["Em **Contas**, abra **Previsão**.", "Veja o resultado de cada semana e o acumulado."], notes: ["Só entra o que já foi lançado. Os vencidos ficam fora da conta e aparecem no aviso."] },

  // Notas
  { id: "notas", group: "Notas fiscais", title: "Emitir e guardar uma nota fiscal", keys: "nfse nfs-e imposto emissor nacional cancelar nota", screen: "notas", who: CASH, intro: "A nota é emitida no portal do governo. O sistema junta os dados e guarda o número.",
    steps: ["Em **Notas fiscais**, toque no recebimento em **A emitir**.", "Toque em **Emitir nota** e abra o Emissor Nacional.", "Copie os dados do sistema para o portal e emita.", "Volte, digite o número e toque em **Registrar nota emitida**."], notes: ["Recebimento estornado depois da nota aparece em **Falta cancelar**. Cancele no portal e registre aqui.", "Dúvida sobre imposto ou código? Fale com o contador.", "Se o menu não aparecer, a administração precisa ligar **Usar notas fiscais**."] },

  // Estoque
  { id: "insumo", group: "Estoque", title: "Cadastrar um insumo", keys: "material luva anestésico novo item mínimo validade", screen: "estoque", who: DESK, intro: "Insumo é o que se gasta: luva, anestésico, resina.",
    steps: ["Em **Estoque**, toque em **Novo insumo**.", "Informe a unidade de uso e, se vier em caixa, quantas unidades ela tem.", "Diga com que quantidade o sistema deve avisar para repor.", "Salve e registre a entrada em **Movimentar**."], more: ["entrada-estoque", "patrimonio"] },
  { id: "entrada-estoque", group: "Estoque", title: "Dar entrada e mandar para o consultório", keys: "compra chegou transferir transferência almoxarifado movimentar", screen: "estoque", who: DESK, intro: "A compra entra no almoxarifado e depois vai para cada consultório.",
    steps: ["Em **Estoque**, toque em **Movimentar** no insumo.", "Escolha **Entrada**, informe a quantidade e registre.", "Para abastecer um consultório, use **Movimentar** de novo e escolha **Transferir**."], notes: ["O sistema mostra como fica o saldo de cada local antes de confirmar."], more: ["usar-insumo"] },
  { id: "usar-insumo", group: "Estoque", title: "Registrar o que foi usado no consultório", keys: "baixa consumo gastar dentista uso parcial caixa aberta", screen: "estoque", who: CLINICAL, intro: "Registre só o que usou. O resto da caixa continua no saldo do consultório.",
    steps: ["Em **Estoque**, encontre o insumo.", "O dentista toca em **Registrar uso**. A administração usa **Movimentar** e escolhe **Uso**.", "Informe o consultório e quanto usou.", "Toque em **Registrar**."] },
  { id: "contagem", group: "Estoque", title: "Corrigir o saldo ou registrar perda", keys: "inventário acerto vencido quebrou estragou diferença ajuste", screen: "estoque", who: DESK, intro: "Use quando a prateleira não bate com o sistema.",
    steps: ["Em **Estoque**, toque em **Movimentar** no insumo.", "Escolha **Contagem** para digitar o que há de verdade, ou **Perda** para o que venceu ou estragou.", "Escreva o motivo e registre."], notes: ["O histórico mostra quem mexeu, quando e quanto ficou."] },
  { id: "patrimonio", group: "Estoque", title: "Cuidar do patrimônio: móveis, instrumentais e equipamentos", keys: "inventário bem plaqueta manutenção baixa instrumental cadeira", screen: "estoque", to: "estoque/patrimonio", who: ADMIN, intro: "Patrimônio é o que fica na clínica. Todos consultam, mas só a administração altera.",
    steps: ["Em **Estoque**, escolha **Patrimônio**.", "Para cadastrar, toque em **Novo bem**.", "Para mexer em um bem, toque nele e use **Mudar de local**, **Enviar para manutenção** ou **Dar baixa**."], notes: ["A baixa exige motivo e fica no histórico."] },
  { id: "locais", group: "Estoque", title: "Criar um consultório ou outro local", keys: "sala almoxarifado local novo consultório", screen: "estoque", who: ADMIN, intro: "Cada local tem o próprio saldo.",
    steps: ["Em **Estoque**, toque em **Locais**.", "Escreva o nome, escolha o tipo e toque em **Adicionar local**."] },

  // Relatórios
  { id: "relatorios", group: "Relatórios", title: "Ler os relatórios", keys: "resultado faturamento lucro mês período produção faltas", screen: "relatorios", intro: "Mostra o que entrou, o que saiu e o que foi feito em um período.",
    steps: ["Em **Relatórios**, escolha **Este mês**, **Mês passado** ou as datas.", "**Recebido** é o dinheiro que entrou, já sem os estornos.", "**Resultado** é o recebido menos o que foi pago.", "Mais abaixo ficam as formas de pagamento, as despesas e os atendimentos por profissional."], notes: ["**Procedimentos concluídos** soma o valor do serviço feito, que pode ser diferente do que o paciente já pagou."] },

  // Configurações
  { id: "procedimentos", group: "Configurações", title: "Mudar preços e procedimentos", keys: "tabela valor serviço preço duração reajuste", screen: "configuracoes", who: ADMIN, intro: "É desta tabela que saem os preços de orçamentos e atendimentos.",
    steps: ["Em **Configurações**, abra **Procedimentos e preços**.", "Toque no serviço para mudar o preço, ou em **Novo procedimento**.", "Salve."], notes: ["Orçamentos já feitos não mudam.", "Para parar de oferecer um serviço, desmarque **Disponível para novos orçamentos**."] },
  { id: "profissionais", group: "Configurações", title: "Cadastrar dentistas e outros profissionais", keys: "dentista cro agenda cor especialidade", screen: "configuracoes", to: "configuracoes/profissionais", who: ADMIN, intro: "Cada profissional ganha uma coluna na agenda.",
    steps: ["Em **Configurações**, abra **Profissionais**.", "Toque em **Novo profissional**.", "Informe nome, especialidade, registro e cor na agenda, e salve."], notes: ["Isto não cria o acesso ao sistema. Para isso, use **Usuários**."], more: ["usuarios"] },
  { id: "usuarios", group: "Configurações", title: "Criar ou bloquear o acesso de alguém", keys: "usuário login funcionário convite senha novo colaborador demitido", screen: "configuracoes", to: "configuracoes/usuarios", who: ADMIN, intro: "Cada pessoa precisa do próprio acesso, para o histórico mostrar quem fez o quê.",
    steps: ["Em **Configurações**, abra **Usuários**.", "Toque em **Novo usuário**, preencha nome e e-mail e escolha o perfil.", "Toque em **Criar e gerar link** e envie o link só para a pessoa.", "Ela abre o link e cria a própria senha."], notes: ["O link vale cerca de 1 hora. Se vencer, abra o usuário e toque em **Novo link de senha**.", "Quem saiu da clínica: abra o usuário e desmarque **Pode entrar no sistema**."], more: ["perfis"] },
  { id: "config-comissoes", group: "Configurações", title: "Definir as regras de comissão", keys: "percentual valor fixo dentista repasse regra", screen: "configuracoes", to: "configuracoes/comissoes", who: ADMIN, intro: "Pode ser percentual ou valor fixo, geral, por dentista ou por serviço.",
    steps: ["Em **Configurações**, abra **Comissões**.", "Toque em **Nova regra**.", "Escolha serviço, profissional, tipo e valor.", "Diga se o direito vem quando o serviço é feito ou conforme o paciente paga.", "Informe a partir de quando vale e toque em **Criar regra**."], notes: ["Para mudar, crie outra regra. O que já foi feito continua com a antiga.", "A regra do serviço vale antes da regra do profissional, e as duas antes da geral."] },
  { id: "config-cartoes", group: "Configurações", title: "Cadastrar as taxas da maquininha", keys: "cartão taxa desconto débito crédito parcelas", screen: "configuracoes", to: "configuracoes/cartoes", who: ADMIN, intro: "Com as taxas, o sistema mostra quanto cai de verdade no banco.",
    steps: ["Em **Configurações**, abra **Cartões**.", "Ligue ou desligue **Descontar a taxa do cartão**.", "Toque em **Nova taxa** e copie os percentuais do contrato da maquininha."], notes: ["O paciente paga o mesmo valor com a opção ligada ou desligada."] },
  { id: "planos", group: "Configurações", title: "Criar planos e convênios", keys: "convênio plano estelita empresa operadora carência bloqueio desconto pix", screen: "configuracoes", to: "configuracoes/convenios", who: ADMIN, intro: "Serve para o plano da clínica e para convênios de outras empresas.",
    steps: ["Em **Configurações**, abra **Convênios** e ligue **Usar convênios**.", "Toque em **Novo** no tipo que quer criar.", "Defina mensalidade, desconto, carência e bloqueio por atraso.", "Em **Preços**, informe os serviços com valor próprio.", "Em **PIX das mensalidades**, cadastre a chave da clínica."], notes: ["Mudar a mensalidade não altera os contratos já feitos."] },
  { id: "config-boletos", group: "Configurações", title: "Conectar o banco dos boletos", keys: "inter asaas bradesco integração certificado chave multa juros", screen: "configuracoes", to: "configuracoes/boletos", who: ADMIN, intro: "Você escolhe o banco e pode trocar quando quiser.",
    steps: ["Em **Configurações**, abra **Boletos**.", "Toque em **Configurar** no banco escolhido e preencha os dados da integração.", "Toque em **Salvar e testar**.", "Marque o banco por onde os boletos vão sair.", "Ajuste multa, juros e prazo em **Depois do vencimento**."], notes: ["O Bradesco ainda só guarda os dados, sem emitir.", "Nunca mande as chaves do banco por mensagem. Digite direto nesta tela.", "O certificado do banco vence. O sistema avisa antes."] },
  { id: "config-notas", group: "Configurações", title: "Ajustar os dados da nota fiscal", keys: "iss código serviço simples nacional contador inscrição", screen: "configuracoes", to: "configuracoes/notas", who: ADMIN, intro: "Peça estes dados ao contador.",
    steps: ["Em **Configurações**, abra **Nota fiscal** e ligue **Usar notas fiscais**.", "Decida se quer **Criar a nota em todo recebimento**.", "Preencha regime, inscrição, código do serviço e ISS.", "Salve."], notes: ["O sistema não calcula imposto."], more: ["notas"] },
  { id: "dados-clinica", group: "Configurações", title: "Mudar os dados da clínica", keys: "cnpj razão social telefone nome recibo cabeçalho", screen: "configuracoes", to: "configuracoes/clinica", who: ADMIN, intro: "Aparecem no topo de recibos, receitas e orçamentos.",
    steps: ["Em **Configurações**, abra **Dados da clínica**.", "Corrija o que precisar e toque em **Salvar**."] },
];

export const topicsFor = (role: Role) => TOPICS.filter((t) => canSee(role, t.screen) && (t.group !== "Configurações" || role === "admin"));

const STOP = new Set("a o as os um uma de da do das dos em no na nos nas para pra por com como que e ou eu faz fazer faco faço se meu minha quero".split(" ").map(plain));
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Procura em título, palavras-chave e texto, sem ligar para acento. "Como abrir o caixa?" acha "Abrir o caixa". */
export function searchTopics(list: Topic[], query: string): Topic[] {
  const all = words(query), terms = all.filter((w) => !STOP.has(w)), wanted = terms.length ? terms : all;
  if (!wanted.length) return [];
  // Raiz curta: "abertura" e "abrir", "fechando" e "fechar" se encontram pelas palavras-chave e pelo começo igual.
  const stem = (w: string) => (w.length > 6 ? w.slice(0, -2) : w.length > 4 ? w.slice(0, -1) : w);
  const score = (hay: string[], w: string) => (hay.includes(w) ? 3 : hay.some((h) => h.startsWith(w)) ? 2 : hay.some((h) => h.startsWith(stem(w))) ? 1 : 0);
  return list.map((t) => {
    const title = words(t.title), keys = words(`${t.keys} ${t.group}`), body = words([t.intro, ...t.steps, ...(t.notes ?? [])].join(" "));
    let points = 0, hits = 0;
    for (const w of wanted) { const s = score(title, w) * 10 + score(keys, w) * 5 + score(body, w); if (s) hits++; points += s; }
    return { t, hits, points };
  }).filter((x) => x.hits === wanted.length || (wanted.length > 2 && x.hits >= wanted.length - 1)).sort((a, b) => b.hits - a.hits || b.points - a.points).map((x) => x.t);
}
