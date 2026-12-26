import type { Permission } from "./permissoes";

/** Perfil de acesso: a clínica marca o que cada um pode. */
export type AccessProfile = { id: string; name: string; description: string | null; full_access: boolean; permissions: Permission[]; created_at: string };
export type Method = "dinheiro" | "pix" | "debito" | "credito" | "transferencia" | "boleto";
export type AppointmentStatus = "agendado" | "confirmado" | "aguardando" | "em_atendimento" | "finalizado" | "faltou" | "cancelado";
export type BudgetStatus = "rascunho" | "enviado" | "aprovado" | "parcial" | "recusado" | "cancelado";
export type FinStatus = "pendente" | "pago" | "parcial" | "vencido" | "cancelado";

export type Address = { rua?: string; numero?: string; bairro?: string; cidade?: string; uf?: string; cep?: string };
export type Patient = {
  id: string; full_name: string; cpf: string | null; birth_date: string | null; phone: string | null; whatsapp: string | null;
  email: string | null; address: Address; guardian_name: string | null; notes: string | null; alert: string | null; active: boolean; created_at: string;
  plan_id: string | null; plan_card: string | null; plan_valid_until: string | null;
};
export type Professional = { id: string; name: string; specialty: string | null; council: string | null; color: string; active: boolean };
export type Procedure = { id: string; name: string; category: string; price: number; duration_min: number; active: boolean };
export type Appointment = {
  id: string; patient_id: string; provider_id: string | null; starts_at: string; ends_at: string; procedure_name: string | null;
  status: AppointmentStatus; origin: "clinica" | "site"; notes: string | null; created_at: string;
};
export type ScheduleBlock = { id: string; provider_id: string | null; starts_at: string; ends_at: string; reason: string };
export type Anamnesis = { id: string; patient_id: string; answers: Record<string, string>; alerts: string | null; created_at: string };
export type MedicalRecord = { id: string; patient_id: string; provider_id: string | null; title: string; content: string; procedure_name: string | null; created_at: string };
export type OdontoEvent = {
  id: string; patient_id: string; tooth_number: number; surface: string | null; event_type: string; status: string; notes: string | null; created_at: string;
};
export type Budget = {
  id: string; patient_id: string; provider_id: string | null; number: number; status: BudgetStatus; discount: number; total: number;
  valid_until: string | null; approved_at: string | null; notes: string | null; origin: "orcamento" | "atendimento"; plan_id: string | null; created_at: string;
};
export type BudgetItem = {
  id: string; budget_id: string; procedure_id: string | null; description: string; tooth_number: number | null; surface: string | null;
  quantity: number; unit_price: number; total: number; plan_amount: number; approved: boolean; done_at: string | null; done_by: string | null; created_at: string;
};
export type Receivable = { id: string; patient_id: string | null; budget_id: string | null; description: string; total: number; status: FinStatus; origin: "orcamento" | "atendimento" | "mensalidade"; arranged_at: string | null; membership_id: string | null; competence: string | null; created_at: string };
export type Installment = {
  id: string; account_receivable_id: string; installment_number: number; due_date: string; amount: number; paid_amount: number; status: FinStatus; boleto: string | null;
};
export type Payable = {
  id: string; supplier: string | null; description: string; due_date: string; amount: number; paid_amount: number; status: FinStatus;
  category: string | null; paid_at: string | null; paid_method: Method | null; created_at: string;
};
export type ByMethod = Partial<Record<Method, number>>;
export type CashSession = {
  id: string; opened_at: string; opened_by_name: string | null; opening_balance: number; closed_at: string | null; closed_by_name: string | null;
  expected_by_method: ByMethod | null; counted_by_method: ByMethod | null; expected_balance: number | null; counted_balance: number | null;
  difference: number | null; notes: string | null;
};
export type CashMovement = {
  id: string; cash_session_id: string; payment_id: string | null; movement_type: "entrada" | "saida" | "sangria" | "suprimento";
  category: string | null; description: string; amount: number; payment_method: Method; created_at: string; created_by_name: string | null;
};
export type Payment = {
  id: string; number: number; patient_id: string | null; installment_id: string | null; cash_session_id: string | null; amount: number; payment_method: Method;
  paid_at: string; notes: string | null; reversed_at: string | null; reversal_reason: string | null;
  card_installments: number; fee_percent: number | null; fee_amount: number; settles_on: string | null; settles_monthly: boolean; invoice_id: string | null;
};
export type PatientDocument = { id: string; patient_id: string; provider_id: string | null; kind: string; title: string; content: string; created_at: string };
export type StockItem = { id: string; name: string; category: string | null; unit: string; pack_name: string | null; pack_size: number | null; quantity: number; min_quantity: number; expires_at: string | null; active: boolean };
export type StockLocation = { id: string; name: string; kind: "almoxarifado" | "consultorio"; active: boolean };
export type StockBalance = { id: string; stock_item_id: string; location_id: string; quantity: number };
export type StockMove = "entrada" | "transferencia" | "uso" | "perda" | "ajuste";
export type StockMovement = {
  id: string; stock_item_id: string; movement_type: StockMove | "saida"; quantity: number; location_id: string | null; to_location_id: string | null;
  balance_before: number | null; balance_after: number | null; to_balance_after: number | null; notes: string | null; created_by_name: string | null; created_at: string;
};
export type Asset = {
  id: string; name: string; category: string; code: string | null; location_id: string | null; quantity: number; status: "em_uso" | "manutencao" | "baixado";
  brand: string | null; serial: string | null; acquired_at: string | null; value: number | null; notes: string | null; created_at: string;
};
export type AssetAction = "mudanca" | "manutencao" | "retorno" | "baixa";
export type AssetEvent = {
  id: string; asset_id: string; event_type: AssetAction; quantity: number; from_location_id: string | null; to_location_id: string | null;
  reason: string | null; created_by_name: string | null; created_at: string;
};
export type ProstheticStatus = "a_enviar" | "no_laboratorio" | "recebida" | "instalada" | "cancelada";
export type ProstheticAction = "enviar" | "receber" | "ajuste" | "instalar" | "cancelar";
export type Prosthetic = {
  id: string; patient_id: string; provider_id: string | null; description: string; teeth: string | null; shade: string | null; lab: string; notes: string | null; status: ProstheticStatus;
  sent_at: string | null; due_at: string | null; received_at: string | null; installed_at: string | null; cost: number | null; payable_id: string | null; created_at: string;
};
export type ProstheticEvent = { id: string; prosthetic_id: string; event_type: ProstheticAction; due_at: string | null; notes: string | null; created_by_name: string | null; created_at: string };
export type Waiting = { id: string; patient_id: string; provider_id: string | null; procedure_name: string | null; period: "manha" | "tarde" | "qualquer"; notes: string | null; status: "esperando" | "agendado" | "desistiu"; appointment_id: string | null; created_at: string };
export type PatientFile = {
  id: string; patient_id: string; kind: string; tooth_number: number | null; notes: string | null; taken_at: string; path: string; thumb_path: string | null; mime: string;
  archived_at: string | null; archive_reason: string | null; created_at: string;
};
export type CommissionRule = { id: string; provider_id: string | null; procedure_id: string | null; kind: "percentual" | "fixo"; rate: number; basis: "realizado" | "recebido"; starts_on: string; ends_on: string | null; notes: string | null; created_at: string };
export type Commission = { id: string; budget_item_id: string; provider_id: string; kind: CommissionRule["kind"]; rate: number; basis: CommissionRule["basis"]; done_on: string };
export type CommissionPayout = { id: string; provider_id: string; amount: number; payable_id: string; created_by_name: string | null; created_at: string };
export type CommissionPayoutItem = { id: string; payout_id: string; commission_id: string; amount: number };
/** Só leitura: calculada a partir da comissão, da cobrança e dos fechamentos. */
export type CommissionLine = Omit<Commission, "budget_item_id"> & { description: string; tooth_number: number | null; patient_id: string; net: number; full_amount: number; earned: number; paid: number };
export type Clinic = { id: string; name: string; legal_name: string | null; document: string | null; phone: string | null; email: string | null; address: Address; site_booking: boolean; site_slots: number } & Settings;
export type Fiscal = { regime?: string; inscricao?: string; servico?: string; iss?: string; descricao?: string };
/** Chaves de Configurações: ligam e desligam partes do sistema sem mudar código. */
export type Settings = { deduct_card_fee: boolean; use_plans: boolean; use_invoices: boolean; invoice_auto: boolean; fiscal: Fiscal; pix_key: string | null; pix_name: string | null; pix_city: string | null; boleto_provider: BankProvider | null; boleto_fine: number; boleto_interest: number; boleto_days: number };
export type Member = { id: string; user_id: string; name: string; email: string | null; profile_id: string; active: boolean; created_at: string };
export type BankProvider = "inter" | "bradesco" | "asaas";
export type BankSettings = { account?: string; agency?: string; wallet?: string; agreement?: string };
/** Situação de cada banco. As chaves ficam cifradas em outra tabela, que o navegador não lê. */
export type BankConnection = { id: string; provider: BankProvider; sandbox: boolean; settings: BankSettings; status: "ok" | "erro" | "aguardando"; message: string | null; webhook_on: boolean; cert_expires_on: string | null; updated_by_name: string | null; updated_at: string };
export type BankCharge = {
  id: string; number: number; installment_id: string; provider: BankProvider; sandbox: boolean; external_id: string | null; amount: number; due_date: string; status: "emitindo" | "aberto" | "pago" | "cancelado" | "erro";
  line: string | null; pix_code: string | null; message: string | null; received: number | null; fee: number; paid_on: string | null; must_refund: boolean; checked_at: string | null; created_at: string;
};
export type BankAction =
  | { action: "salvar"; provider: BankProvider; sandbox: boolean; settings: BankSettings; secret: { clientId?: string; clientSecret?: string; cert?: string; key?: string; apiKey?: string }; email: string }
  /** simular só existe na demonstração. */
  | { action: "emitir" | "cancelar" | "simular"; id: string } | { action: "conferir" };
export type BankResult = { status?: BankConnection["status"]; message?: string | null; checked?: number; paid?: number; failed?: number };
export type CardFee = { id: string; method: "debito" | "credito"; from_installments: number; to_installments: number; percent: number; days: number; monthly: boolean; starts_on: string; created_at: string };
export type Invoice = {
  id: string; patient_id: string | null; payer_name: string | null; payer_document: string | null; description: string; amount: number; status: "pendente" | "emitida" | "cancelada" | "dispensada";
  must_cancel: boolean; number: string | null; access_key: string | null; issued_on: string | null; reason: string | null; created_by_name: string | null; created_at: string;
};
export type HealthPlan = {
  id: string; kind: "proprio" | "empresa"; name: string; active: boolean; notes: string | null; discount_percent: number; holder_fee: number; dependent_fee: number; max_people: number | null; grace_days: number;
  block_after_days: number | null; needs_first_payment: boolean; document: string | null; ans_code: string | null; pay_days: number; created_at: string;
};
export type PlanPrice = { id: string; plan_id: string; procedure_id: string; patient_amount: number; plan_amount: number; active: boolean };
export type Membership = { id: string; number: number; plan_id: string; holder_id: string; started_on: string; due_day: number; monthly_amount: number; status: "ativo" | "cancelado"; cancelled_on: string | null; cancel_reason: string | null; created_by_name: string | null; created_at: string };
export type MembershipPerson = { id: string; membership_id: string; patient_id: string; holder: boolean; active: boolean };
/** Só leitura: convênio de cada paciente hoje. blocked diz por que o preço do convênio não vale agora. */
export type PatientPlan = { id: string; patient_id: string; plan_id: string; kind: HealthPlan["kind"]; name: string; membership_id: string | null; holder: boolean; blocked: string | null };
export type ClaimAction = "enviar" | "receber" | "desfazer" | "cancelar";
export type PlanClaim = { id: string; plan_id: string; patient_id: string; budget_id: string; guide: string | null; amount: number; received: number; denied: number; status: "a_enviar" | "enviada" | "paga" | "glosada" | "cancelada"; sent_on: string | null; due_on: string | null; created_at: string };
export type PlanClaimEvent = { id: string; claim_id: string; event_type: ClaimAction; amount: number; happened_on: string; notes: string | null; created_by_name: string | null; created_at: string };

export type Tables = {
  clinics: Clinic; patients: Patient; professionals: Professional; procedures: Procedure; appointments: Appointment; schedule_blocks: ScheduleBlock;
  anamneses: Anamnesis; medical_records: MedicalRecord; odontogram_events: OdontoEvent; budgets: Budget; budget_items: BudgetItem;
  accounts_receivable: Receivable; receivable_installments: Installment; accounts_payable: Payable; cash_sessions: CashSession;
  cash_movements: CashMovement; payments: Payment; patient_documents: PatientDocument; stock_items: StockItem; stock_movements: StockMovement;
  stock_locations: StockLocation; stock_balances: StockBalance; assets: Asset; asset_events: AssetEvent;
  prosthetics: Prosthetic; prosthetic_events: ProstheticEvent; waitlist: Waiting; commission_rules: CommissionRule; commissions: Commission;
  commission_payouts: CommissionPayout; commission_payout_items: CommissionPayoutItem; commission_lines: CommissionLine; patient_files: PatientFile;
  card_fees: CardFee; invoices: Invoice; health_plans: HealthPlan; plan_prices: PlanPrice; memberships: Membership; membership_people: MembershipPerson; patient_plans: PatientPlan;
  plan_claims: PlanClaim; plan_claim_events: PlanClaimEvent; bank_connections: BankConnection; bank_charges: BankCharge; clinic_members: Member; access_profiles: AccessProfile;
};
export type TableName = keyof Tables;

export type Query = {
  eq?: Record<string, string | number | boolean | null>;
  gte?: Record<string, string>; lt?: Record<string, string>;
  in?: Record<string, string[]>;
  order?: [string, "asc" | "desc"];
  limit?: number;
};

/** Operações que mexem em mais de uma tabela: no banco são funções transacionais. */
export type Rpc = {
  open_cash: { p_opening: number };
  cash_movement: { p_type: "sangria" | "suprimento" | "saida"; p_amount: number; p_description: string };
  close_cash: { p_counted: ByMethod; p_note: string | null };
  register_payment: { p_patient: string | null; p_installment: string | null; p_description: string; p_lines: { method: Method; amount: number; installments?: number }[] };
  reverse_payment: { p_payment: string; p_reason: string };
  pay_payable: { p_payable: string; p_method: Method; p_from_cash: boolean };
  save_budget: { p_budget: string | null; p_patient: string; p_provider: string | null; p_discount: number; p_valid_until: string | null; p_notes: string | null; p_items: { procedure_id: string | null; description: string; tooth_number: number | null; surface: string | null; quantity: number; unit_price: number }[] };
  approve_budget: { p_budget: string; p_items: string[]; p_down: number; p_installments: number; p_first_due: string };
  complete_item: { p_item: string; p_provider: string | null; p_note: string | null };
  launch_visit: { p_patient: string; p_appointment: string | null; p_provider: string; p_done: string[]; p_items: { procedure_id: string; tooth_number: number | null; quantity: number }[]; p_note: string | null; p_plan: string | null };
  arrange_charge: { p_account: string; p_discount: number; p_installments: number; p_first_due: string };
  cancel_charge: { p_account: string; p_reason: string };
  /** p_quantity sempre na unidade de uso; na contagem, é o que foi contado. */
  stock_move: { p_item: string; p_type: StockMove; p_location: string; p_to: string | null; p_quantity: number; p_notes: string | null };
  prosthetic_action: { p_id: string; p_action: ProstheticAction; p_date: string | null; p_cost: number | null; p_payable_due: string | null; p_notes: string | null };
  request_invoice: { p_payment: string };
  invoice_action: { p_invoice: string; p_action: "emitir" | "cancelar" | "dispensar"; p_number: string | null; p_key: string | null; p_date: string | null; p_reason: string | null };
  save_membership: { p_membership: string | null; p_plan: string; p_holder: string; p_dependents: string[]; p_start: string; p_due_day: number };
  cancel_membership: { p_membership: string; p_reason: string };
  generate_dues: { p_membership: string | null; p_first: string; p_months: number };
  set_member: { p_member: string; p_name: string; p_profile: string; p_active: boolean };
  save_profile: { p_profile: string | null; p_name: string; p_description: string | null; p_permissions: Permission[] };
  delete_profile: { p_profile: string };
  resolve_refund: { p_charge: string; p_note: string };
  set_boleto: { p_installment: string; p_boleto: string | null };
  claim_action: { p_claim: string; p_action: ClaimAction; p_date: string; p_amount: number | null; p_guide: string | null; p_notes: string | null };
  close_commission: { p_provider: string; p_due: string };
  asset_action: { p_asset: string; p_action: AssetAction; p_quantity: number | null; p_location: string | null; p_reason: string | null };
};

export interface Store {
  list<T extends TableName>(table: T, query?: Query): Promise<Tables[T][]>;
  insert<T extends TableName>(table: T, row: Partial<Tables[T]>): Promise<Tables[T]>;
  update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Promise<void>;
  /** Guarda um arquivo privado e devolve o caminho completo. */
  putFile(name: string, file: Blob): Promise<string>;
  /** Links temporários para ver os arquivos. */
  fileUrls(paths: string[]): Promise<Record<string, string>>;
  rpc<K extends keyof Rpc>(name: K, args: Rpc[K]): Promise<string>;
  /** Cria um acesso, ou renova o de quem já existe, e devolve o link para a pessoa criar a senha. */
  invite(a: { name: string; email: string; profile: string } | { member: string }): Promise<string>;
  /** Fala com o banco pelo servidor. */
  bank(a: BankAction): Promise<BankResult>;
  /** Endereço do PDF do boleto, ou null na demonstração. */
  bankPdf(chargeId: string): string | null;
}
