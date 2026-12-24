import { NextResponse, type NextRequest } from "next/server";
import { cancel, checkAll, issue, pdf, saveConnection, service, type SaveInput } from "@/lib/banco/servidor";
import { BankError } from "@/lib/banco/tipos";
import { person } from "@/lib/sessao";
import type { Role } from "@/lib/types";

export const maxDuration = 60;
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const answer = (e: unknown) => {
  if (e instanceof BankError) return fail(e.message);
  console.error("boletos", e instanceof Error ? e.message : "erro");
  return fail("Não foi possível falar com o banco agora. Tente de novo.", 500);
};

const STAFF: Role[] = ["admin", "recepcao", "financeiro"];

export async function POST(req: NextRequest) {
  try {
    if (!req.headers.get("content-type")?.includes("application/json")) return fail("Pedido inválido.");
    const me = await person(STAFF);
    if (!me) return fail("Seu perfil não tem permissão para esta ação.", 403);
    const b = (await req.json()) as { action: string; id?: string } & Partial<SaveInput>, admin = service();
    if (b.action === "salvar") {
      if (me.role !== "admin") return fail("Só a administração configura o banco.", 403);
      if (!b.provider || !["inter", "bradesco", "asaas"].includes(b.provider)) return fail("Escolha o banco.");
      const s = b.secret ?? {}, str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 12000) : ""), set = b.settings ?? {};
      const origin = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/$/, "");
      return NextResponse.json(await saveConnection(admin, me.clinic, me.name, origin, { provider: b.provider, sandbox: b.sandbox !== false, email: str(b.email), settings: { account: str(set.account), agency: str(set.agency), wallet: str(set.wallet), agreement: str(set.agreement) },
        secret: { clientId: str(s.clientId), clientSecret: str(s.clientSecret), cert: str(s.cert), key: str(s.key), apiKey: str(s.apiKey) } }));
    }
    if (b.action === "conferir") return NextResponse.json(await checkAll(admin, me.clinic));
    if (!b.id) return fail("Pedido inválido.");
    if (b.action === "emitir") {
      // A reserva roda com a permissão da própria pessoa.
      const { data, error } = await me.db.rpc("start_bank_charge", { p_clinic: me.clinic, p_installment: b.id });
      if (error) return fail(error.message);
      await issue(admin, me.clinic, data as string);
    } else if (b.action === "cancelar") await cancel(admin, me.clinic, b.id);
    else return fail("Pedido inválido.");
    return NextResponse.json({});
  } catch (e) { return answer(e); }
}

export async function GET(req: NextRequest) {
  try {
    const me = await person(STAFF), id = req.nextUrl.searchParams.get("pdf");
    if (!me || !id) return fail("Seu perfil não tem permissão para esta ação.", 403);
    const file = await pdf(service(), me.clinic, id);
    return new NextResponse(Buffer.from(file), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="boleto.pdf"', "Cache-Control": "private, no-store" } });
  } catch (e) { return answer(e); }
}
