# Clínica Estelita

Sistema de gestão da clínica: agenda, pacientes, prontuário odontológico, orçamentos, caixa, contas, insumos, patrimônio e relatórios.

- `/demo`: demonstração completa com dados fictícios guardados só no navegador. Não usa o banco.
- `/`: sistema real, com login, quando o Supabase está configurado.

## Como está organizado

| Pasta | Conteúdo |
| --- | --- |
| `components/telas` | Uma tela por arquivo |
| `lib/regras.ts` | Cálculos de dinheiro, parcelas e acesso por perfil |
| `lib/permissoes.ts` | Lista de permissões e perfis iniciais |
| `lib/store` | Acesso aos dados: `supabase.ts` (real) e `demo.ts` (fictício), com a mesma interface |
| `supabase/migrations` | Banco: tabelas, permissões e funções |
| `tests` | Regras e banco (as migrações rodam num Postgres embutido) |

Regras que valem no banco, não só na tela:

- Recebimento, estorno, retirada e fechamento passam por funções transacionais. Ninguém grava direto nas tabelas de dinheiro.
- Só um caixa aberto por vez. Caixa fechado não muda. Diferença na conferência exige explicação.
- Prontuário não é alterado nem apagado. Só lê conteúdo clínico quem tem essa permissão no perfil.

## Rodar

```bash
npm ci
npm run dev   # http://localhost:3000/demo
npm test
```

## Ligar o banco

1. No projeto Supabase, execute os arquivos de `supabase/migrations` em ordem. São quatorze, da 001 à 014, e cada uma depende das anteriores.
2. Crie o primeiro usuário em Authentication e vincule-o à clínica:

```sql
with c as (insert into public.clinics (name) values ('Clínica Estelita') returning id)
insert into public.clinic_members (clinic_id, user_id, role)
select c.id, u.id, 'admin' from c join auth.users u on lower(u.email) = lower('EMAIL_DO_ADMIN');
```

Se a clínica já existir em `clinics`, use o `id` dela em vez de criar outra.

3. Na Vercel, configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e publique de novo. A chave secreta do Supabase vai só em `SUPABASE_SECRET_KEY`, nunca em variável `NEXT_PUBLIC_`: ela é usada pelo servidor para criar usuários e falar com o banco dos boletos. Os outros acessos são criados em Configurações, Usuários.

## Boleto automático

O banco é escolhido em Configurações, Boletos: Banco Inter, Asaas ou nenhum. O Bradesco guarda os dados, mas a emissão depende do manual que o banco entrega depois de aprovar a integração.

No servidor, configure `SUPABASE_SECRET_KEY`, `BOLETO_SECRET` e `NEXT_PUBLIC_APP_URL` (veja `.env.example`). As chaves do banco ficam cifradas e nenhum usuário consegue lê-las. O aviso de pagamento do banco só diz qual boleto conferir: a baixa depende sempre de uma consulta ao próprio banco.
