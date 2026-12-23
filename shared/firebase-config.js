// shared/firebase-config.js
//
// Inicializa o Firebase e exporta `db` (Firestore) e `auth` (Authentication)
// para serem usados em qualquer outra página/arquivo do app.
//
// COMO USAR:
// Em qualquer HTML que precise do Firebase, inclua:
//   <script type="module" src="/shared/firebase-config.js"></script>
// E em qualquer outro arquivo .js que precise do db/auth, importe assim:
//   import { db, auth, UID_NUTRICIONISTA } from "/shared/firebase-config.js";
//
// IMPORTANTE: todo arquivo que faz import/export precisa ser carregado como
// <script type="module">, senão o navegador não entende o import.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDUSSCIyY_mgtxNh2aZIsoQ0bLCpw_BBo0",
  authDomain: "app-nutri-edd78.firebaseapp.com",
  projectId: "app-nutri-edd78",
  storageBucket: "app-nutri-edd78.firebasestorage.app",
  messagingSenderId: "1019966010776",
  appId: "1:1019966010776:web:f3502ca4e4cef60ff127ed",
};

// ============================================================
// UID da nutricionista no Firebase Authentication.
//
// ATENÇÃO: esse mesmo UID também precisa estar, IGUALZINHO, em
// firestore.rules (função isNutri()) e em api/_lib/servico.js. Se recriar a
// conta dela e o UID mudar, atualize nos TRÊS lugares.
// ============================================================
export const UID_NUTRICIONISTA = "Tzcb9pugJvN57n5YI1TUQ5zRu4h1";

const app = initializeApp(firebaseConfig);

// Na área do CLIENTE os dados dela (cardápio, check-ins) ficam guardados no aparelho para
// o app funcionar sem internet; o cache é apagado ao sair da conta (shared/auth.js).
// A área da nutricionista não guarda nada no aparelho.
export const PERSISTENCIA_OFFLINE = typeof location !== "undefined" && location.pathname.startsWith("/cliente/");
function criarFirestore() {
  if (PERSISTENCIA_OFFLINE) {
    try {
      return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    } catch (e) {
      console.warn("Cache offline indisponível; usando só a memória.", e);
    }
  }
  return getFirestore(app);
}
export const db = criarFirestore();
export const auth = getAuth(app);
