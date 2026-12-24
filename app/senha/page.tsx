import SenhaForm from "@/components/senha-form";

export const metadata = { title: "Criar senha | Clínica Estelita", referrer: "no-referrer" as const, robots: { index: false } };
export const viewport = { themeColor: "#3239a0" };
export default function SenhaPage() { return <SenhaForm />; }
