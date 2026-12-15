# AppNutri

Acompanhamento nutricional: área da nutricionista (`/nutri`) e área do cliente (`/cliente`), com Firebase (Auth + Firestore + Cloud Functions).

## Implantação (nesta ordem)

A criação de contas de cliente e a redefinição de senha rodam em **Cloud Functions** (`functions/`). O site novo chama essas funções, então **publique as funções antes (ou junto) do site**. O mesmo vale para suspender, arquivar e restaurar clientes (`definirStatusCliente`): a função também desativa ou reativa o login do cliente e grava a trilha de auditoria em `clientes/{id}/auditLog` (leitura só da nutricionista).

1. Plano **Blaze** no projeto Firebase (obrigatório para Cloud Functions; há cota gratuita mensal).
2. Instalar e publicar:
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase use app-nutri-edd78
   cd functions && npm install && cd ..
   firebase deploy --only functions,firestore:rules
   ```
3. **Desligar o cadastro público** no Firebase Console: *Authentication → Settings → User actions* → desmarcar **"Enable create (sign-up)"**. As contas de cliente agora são criadas só pelo servidor (Admin SDK), que ignora essa trava.
4. Cliente que perdeu a senha: na lista de clientes, botão **Nova senha** (gera uma senha nova e mostra para você enviar ao cliente). O cliente também pode trocar a própria senha em *Perfil → Alterar senha*.
5. Cadastros antigos que ficaram sem login (falha do fluxo anterior) são reparados pelo botão **Nova senha**.

O UID da nutricionista precisa ser o mesmo em `shared/firebase-config.js`, `firestore.rules` e `functions/index.js`.

## Testes das regras do Firestore

Os testes em `tests/` conferem, contra o emulador do Firestore, quem pode ler/escrever o quê (cliente x nutricionista, consentimento LGPD, check-ins, anamnese, trilha de auditoria). Precisam de **Java** instalado.

```bash
cd tests
npm install
npm test
```

Rode sempre que mexer em `firestore.rules`.
