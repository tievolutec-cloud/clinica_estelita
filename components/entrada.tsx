import type { ReactNode } from "react";

/** Moldura das telas antes do login: marca e frase de um lado, formulário do outro. */
export default function Entrada({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return <main className="login"><div className="login-top" />
    <section className="login-side">
      <svg className="pulse" viewBox="0 0 900 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path pathLength={1} d="M-10 120H250l22-34 26 62 34-128 42 176 30-98 20 22H900" /></svg>
      <div><h2>Cada sorriso começa com um bom <em>atendimento.</em></h2><p>Agenda, prontuário e caixa no mesmo lugar, para a equipe ter mais tempo com o paciente.</p></div>
    </section>
    <section className="login-form"><div><img className="login-logo" src="/logo-estelita.png" width={480} height={346} alt="Centro de Saúde Estelita" /><h1>{title}</h1><p>{text}</p>{children}</div></section>
  </main>;
}
