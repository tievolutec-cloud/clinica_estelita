import { NextResponse, type NextRequest } from "next/server";
import { notified } from "@/lib/banco/servidor";

export const maxDuration = 60;
/** O Inter manda uma lista de cobranças; o Asaas, um evento por vez. Só o código do boleto é aproveitado. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ conexao: string; token: string }> }) {
  const { conexao, token } = await params;
  if (!/^[0-9a-f-]{36}$/.test(conexao) || !/^[0-9a-f]{64}$/.test(token)) return new NextResponse(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as unknown, list = (Array.isArray(body) ? body : [body]) as { codigoSolicitacao?: unknown; payment?: { id?: unknown } }[];
  const ids = list.map((x) => x?.codigoSolicitacao ?? x?.payment?.id).filter((x): x is string => typeof x === "string");
  try { return new NextResponse(null, { status: (await notified(conexao, token, ids)) ? 200 : 404 }); }
  // Erro devolve 500 para o banco tentar de novo mais tarde.
  catch (e) { console.error("aviso de boleto", e instanceof Error ? e.message : "erro"); return new NextResponse(null, { status: 500 }); }
}
