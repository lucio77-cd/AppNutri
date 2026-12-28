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

// Espera o Firebase restaurar a sessão guardada no aparelho e devolve o usuário
// (ou null). Usa o primeiro aviso do onAuthStateChanged, que só vem depois da
// restauração, então funciona em qualquer versão do SDK. Com o limite de tempo,
// uma restauração lenta (sem internet) não trava a tela.
export function aguardarSessao(limiteMs = 3000) {
  return new Promise((resolve) => {
    let resolvido = false;
    let cancelar = () => {};
    const fim = (user) => {
      if (resolvido) return;
      resolvido = true;
      clearTimeout(timer);
      try { cancelar(); } catch (_) {}
      resolve(user);
    };
    const timer = setTimeout(() => fim(auth.currentUser), limiteMs);
    cancelar = onAuthStateChanged(auth, fim, () => fim(auth.currentUser));
    if (resolvido) cancelar();
  });
}

// Observa o login/logout. O Firebase só avisa depois de restaurar a sessão, mas
// esperamos aguardarSessao() antes de registrar, para a página protegida nunca
// receber um "sem usuário" provisório e mandar para o login antes da hora.
export function observarLogin(callback) {
  let cancelado = false;
  let cancelarObservador = () => {};
  aguardarSessao().then(() => {
    if (!cancelado) cancelarObservador = onAuthStateChanged(auth, callback);
  });
  return () => { cancelado = true; cancelarObservador(); };
}
