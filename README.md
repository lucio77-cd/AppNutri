# AppNutri

Acompanhamento nutricional: área da nutricionista (`/nutri`) e área do cliente (`/cliente`), com Firebase (Auth + Firestore) e funções serverless na Vercel.

## Área da nutricionista

Menu: **Início** (visão do dia: consultas, alertas, cobranças em atraso, números do mês), **Clientes**, **Agenda**, **Financeiro** (cobranças, recebimentos, resumo mensal, CSV), **Meu perfil** (dados profissionais, chave Pix, trocar senha) e **Configurações** (valores e planos, alertas, modelos de cardápio, cópia de segurança em JSON). Dados novos: `config/nutricionista`, `financeiro/{id}` e `agenda/{id}` (regras: só a nutricionista).

Área do cliente: cardápio (imprimir/salvar em PDF e botão de WhatsApp da nutricionista), checklist com salvamento automático, progresso com gráfico de peso e adesão da semana. Os dados da cliente ficam guardados no aparelho para funcionar sem internet e são apagados ao sair da conta. Nome, CRN e telefone da nutricionista são publicados em `config/publico` (preenchidos em Meu perfil).

## Implantação (100% no plano gratuito)

Não precisa do plano Blaze do Firebase. O site é estático e as operações de administração (criar cliente, nova senha, suspender/arquivar/restaurar) rodam em **funções serverless da Vercel** (`api/`), que usam o Firebase Admin SDK. O servidor confere o token de login e só aceita a nutricionista. Suspender/arquivar desativa o login do cliente e a trilha de auditoria fica em `clientes/{id}/auditLog` (leitura só da nutricionista).

> Atenção: o plano gratuito da Vercel (Hobby) é voltado a uso pessoal/não comercial. Se o app passar a ser usado comercialmente, confira os termos da Vercel ou migre as funções de `api/` para outro serviço (ex.: Cloudflare Pages Functions).

1. **Chave de serviço do Firebase:** Console do Firebase → Configurações do projeto → *Contas de serviço* → *Gerar nova chave privada*. É um arquivo JSON **secreto**: não coloque no GitHub nem mande por chat.
2. **Vercel:** projeto → *Settings → Environment Variables* → crie `FIREBASE_SERVICE_ACCOUNT` (Production, Preview) com o conteúdo inteiro do JSON (ou ele em base64). Faça um novo deploy.
3. **Regras do Firestore** (gratuito): cole `firestore.rules` em *Firestore → Regras → Publicar*, ou use `firebase deploy --only firestore:rules`.
4. **Desligar o cadastro público:** *Authentication → Settings → User actions* → desmarcar **"Enable create (sign-up)"**. As contas de cliente são criadas só pelo servidor, que ignora essa trava.
5. **Restringir a chave de API web** (Google Cloud Console → Credenciais) ao domínio do site, e conferir *Authentication → Settings → Authorized domains*.
6. Cliente que perdeu a senha: botão **Nova senha** na lista de clientes (gera uma senha nova e mostra para você enviar). O cliente também troca a própria senha em *Perfil → Alterar senha*. Cadastros antigos sem login são reparados pelo mesmo botão.

O UID da nutricionista precisa ser o mesmo em `shared/firebase-config.js`, `firestore.rules` e `api/_lib/servico.js`.

## Testes das regras do Firestore

Os testes em `tests/` conferem, contra o emulador do Firestore, quem pode ler/escrever o quê (cliente x nutricionista, consentimento LGPD, check-ins, anamnese, trilha de auditoria). Precisam de **Java** instalado.

```bash
cd tests
npm install
npm test
```

Rode sempre que mexer em `firestore.rules`.

## Privacidade e LGPD

- `/privacidade.html`: política de privacidade pública (texto-modelo; guarda do prontuário por 20 anos após o último registro (Resolução CFN 594/2017) — a nutricionista deve confirmar com seu CRN).
- Cliente: aba Perfil → "Privacidade e meus dados" (ver consentimento, pedir cópia/exclusão por WhatsApp, **revogar**). Revogado = área bloqueada até aceitar de novo; dados mantidos.
- Nutricionista: ficha do cliente → "Privacidade (LGPD)" mostra o consentimento e baixa os dados do cliente em JSON; o Início alerta consentimento revogado.
- Exclusão definitiva: só para cadastros arquivados, em Clientes → "Excluir definitivamente" (digitar o nome). Apaga login, cadastro com histórico e lançamentos de financeiro/agenda (`/api/excluir-cliente`); fica apenas `auditExclusoes/{id}` sem dados pessoais. **Republique o `firestore.rules`** após atualizar.

## Pontos de atenção da anamnese

Apoio à leitura das respostas na ficha do cliente (só a nutricionista vê; não é diagnóstico nem pontuação de triagem).
- Regras em `shared/pontos-atencao.js` (**versão 1, a validar com a nutricionista**; ao mudar uma regra, aumente `VERSAO_REGRAS`). Calculadas na hora, no navegador.
- Só a decisão (confirmado/editado/ignorado, frase de trabalho, hash das respostas, versão das regras, quem e quando) fica em `clientes/{id}/pontosAtencao/{ponto}`. Ignorado só volta se as respostas daquele ponto mudarem.
- Teste das regras (sem emulador): `node --test tests/pontos-atencao.test.js`. Ele também confere se cada opção usada nas regras ainda existe no formulário (`cliente/inicio.html`).
- Publique o `firestore.rules` atualizado.

## Uso no computador (nutricionista)

- Ficha do cliente em abas (Resumo, Consulta, Cardápio, Progresso, Cadastro e privacidade); a aba fica no endereço (`#consulta`), a barra de abas acompanha a rolagem e, em tela larga, anamnese e consulta usam duas colunas.
- Busca de cliente no menu de qualquer página: `/` ou `Ctrl+K`, setas e Enter. Na lista de Clientes, `/` vai ao campo de busca da página e Enter abre o primeiro resultado.
- `Ctrl+Enter` salva o caderno e a sessão; o navegador avisa se houver texto não salvo ao sair.

## Agenda

- Filtros por período (hoje, 7 dias, 30 dias, tudo), status e cliente; grade semanal com a quantidade de consultas e a ocupação de cada dia; detalhe do dia com horários ocupados e livres (expediente padrão 08:00–18:00, em `shared/agenda-util.js`).
- Consulta "vencida sem marcação" = agendada que já terminou; aparece em destaque na Agenda e avisada no Início.
- A Agenda define `cliente.proximaConsulta` (usado nos alertas e listas): marcar, editar, realizar, cancelar, faltar, reabrir ou excluir recalcula o campo. Se nada muda para o cliente, o cadastro não é tocado.
- Regras de agenda testadas sem emulador: `node --test tests/agenda-util.test.js`.

## Testes automáticos (GitHub Actions)

O workflow `.github/workflows/testes.yml` roda a cada push e pull request: sintaxe dos JS, pontos de atenção, agenda, lógica do servidor (`tests/servidor.test.js`, com firebase-admin simulado) e as regras do Firestore no emulador (`tests/rules.test.js`). Resultado: aba **Actions** do repositório. Localmente: `node --test tests/pontos-atencao.test.js tests/agenda-util.test.js`, `node tests/servidor.test.js` e `cd tests && npm ci && npm test` (precisa de Java).
