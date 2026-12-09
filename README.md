# Vitalis · VitaFlow 90D

Plataforma da Vitalis (Saúde Metabólica & Performance).

- **Paciente (modo esporte):** dia do programa (X/90), sequência de dias, anéis da semana (treino, plano alimentar, sono, água), treino guiado com séries e cronômetro de descanso, diário de 1 minuto, saúde (peso, pressão, exames) e mensagens com a equipe.
- **Equipe (médico, nutricionista, personal, gestão):** painel de pacientes por prioridade, alertas clínicos automáticos, ficha completa (diário, evoluções, medidas, exames, montagem de treino, mensagens, tarefas e sinalizações), gestão de contas e registro de acessos.

## Segurança e LGPD

- Login com senha (bcrypt), sessão em cookie `httpOnly` por 14 dias, limite de tentativas de login.
- Permissões por função: o paciente só acessa os próprios dados e não vê as evoluções clínicas internas.
- **Registro de acessos:** cada abertura de ficha e cada alteração ficam gravadas (quem, quando, IP). Menu "Registro de acessos".
- **Consentimento:** o paciente aceita o termo ao criar a conta; versão e data ficam gravadas.
- **Portabilidade:** o paciente baixa todos os seus dados em "Equipe → Baixar meus dados".
- **Dados mínimos:** a equipe cadastra só código e iniciais; o sistema bloqueia CPF, telefone e e-mail nos textos.
- Cabeçalhos de segurança (CSP, HSTS) e bloqueio de formulários de outros sites (CSRF).

> Os valores de corte dos alertas (`alerts.js`) são **provisórios** e precisam da validação do diretor clínico.

## Publicar na Railway

1. Em **railway.com**, entre com **Login with GitHub** (a mesma conta dona deste repositório).
2. **New Project → Deploy from GitHub repo →** `vitalis`.
3. No projeto: **+ Create → Database → PostgreSQL**.
4. No serviço **vitalis → Variables**, cadastre:

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `NODE_ENV` | `production` |
   | `ADMIN_EMAIL` | seu e-mail de gestão |
   | `ADMIN_PASSWORD` | uma senha provisória forte |
   | `ADMIN_NAME` | seu nome |

5. **Settings → Networking → Generate Domain** (ex.: `vitalis-production.up.railway.app`). Depois dá para ligar um domínio próprio em **Custom Domain**.
6. Abra o endereço, entre com `ADMIN_EMAIL` e `ADMIN_PASSWORD` e crie sua senha definitiva.
7. Em **Equipe**, cadastre os profissionais (cada um recebe uma senha provisória).
8. Em **Pacientes → Novo paciente**, cadastre com código e iniciais e envie o **link de convite**.

Cada `git push` na branch `main` publica uma nova versão.

**Backup:** em **Postgres → Backups**, ative backups automáticos antes de entrar com pacientes reais.

**Onde ficam os dados:** a Railway não tem servidores no Brasil; o termo de consentimento já informa a transferência internacional (LGPD, art. 33). Para manter no Brasil, crie um Postgres no **Supabase (região São Paulo)**, troque o `DATABASE_URL` e adicione `PGSSL=1`. O código não muda.

## Rodar localmente

```bash
npm install
DATABASE_URL=postgres://... ADMIN_EMAIL=... ADMIN_PASSWORD=... npm start
BASE=http://localhost:3000 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test
```

## Estrutura

- `server.js`: API, autenticação, permissões e registro de acessos
- `alerts.js`: regras de alerta clínico
- `schema.sql`: tabelas (criadas automaticamente ao iniciar)
- `public/`: app web, instalável na tela inicial do celular
- `test/smoke.js`: 37 verificações da API de ponta a ponta
