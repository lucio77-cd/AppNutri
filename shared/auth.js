// shared/auth.js
//
// Funções de autenticação usadas tanto pela nutricionista quanto pelos
// clientes. Como o Firebase Auth trabalha com e-mail+senha, usamos um
// "e-mail interno" fabricado a partir do código de acesso do cliente
// (ele nunca precisa saber que aquilo é um e-mail).
//
// A CRIAÇÃO de contas de cliente não acontece mais aqui: ela é feita pela
// servidor, em /api/criar-cliente (ver shared/db.js e api/_lib/servico.js).

import { auth, db, PERSISTENCIA_OFFLINE } from "./firebase-config.js";
import { terminate, clearIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";

function codigoParaEmail(codigo) {
  return `${codigo.toLowerCase()}@clientes.appnutri.local`;
}

export async function loginNutricionista(email, senha) {
  const cred = await signInWithEmailAndPassword(auth, email, senha);
  return cred.user;
}

// "Esqueci minha senha" da nutricionista: o Firebase envia um link por e-mail.
// Só serve para a conta dela (e-mail real); clientes usam "Nova senha" no dashboard.
export function enviarRedefinicaoSenha(email) {
  return sendPasswordResetEmail(auth, email);
}

export async function loginCliente(codigo, senha) {
  const email = codigoParaEmail(codigo);
  const cred = await signInWithEmailAndPassword(auth, email, senha);
  return cred.user;
}

// O cliente troca a própria senha (a temporária entregue pela nutricionista).
// O Firebase exige confirmar a senha atual antes de trocar.
export async function alterarSenhaCliente(senhaAtual, novaSenha) {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error("Sessão expirada. Entre novamente.");
  if (typeof novaSenha !== "string" || novaSenha.length < 8) {
    throw new Error("A nova senha precisa ter pelo menos 8 caracteres.");
  }
  const credencial = EmailAuthProvider.credential(user.email, senhaAtual);
  await reauthenticateWithCredential(user, credencial);
  await updatePassword(user, novaSenha);
}

// Qualquer usuário logado com e-mail (a nutricionista também) troca a própria senha.
export const alterarSenha = alterarSenhaCliente;

// Ao sair, apaga os dados guardados no aparelho (cliente) antes de encerrar a sessão,
// para um aparelho compartilhado não mostrar dados de saúde da pessoa anterior.
export async function logout() {
  if (PERSISTENCIA_OFFLINE) {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (e) {
      console.warn("Não foi possível limpar o cache local:", e);
    }
  }
  return signOut(auth);
}

// Espera o Firebase restaurar a sessão guardada no aparelho antes de decidir
// se a pessoa está logada. Sem isso, a primeira resposta pode vir "sem usuário"
// e a página protegida manda para o login, que aparece por um instante mesmo
// com a pessoa já logada (o "pisca a página de logar e depois entra").
export async function aguardarSessao() {
  if (typeof auth.authStateReady === "function") {
    // Sem internet a restauração pode demorar; não travar a tela por isso.
    await Promise.race([auth.authStateReady(), new Promise((r) => setTimeout(r, 3000))]);
  }
  return auth.currentUser;
}

export function observarLogin(callback) {
  let sessaoPronta = false;
  const pendentes = [];
  const entregar = (user) => {
    if (!sessaoPronta && !user) { pendentes.push(user); return; }
    callback(user);
  };
  const cancelar = onAuthStateChanged(auth, entregar);
  aguardarSessao().then(() => {
    sessaoPronta = true;
    // Se a sessão restaurada trouxe usuário, o onAuthStateChanged já chamou
    // com ele; só entregamos o "sem usuário" guardado se continuar sem.
    if (!auth.currentUser && pendentes.length) callback(null);
    pendentes.length = 0;
  });
  return cancelar;
}
