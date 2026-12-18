// api/_lib/http.js
//
// Cola entre a Vercel e o serviço: inicia o Admin SDK (uma vez), confere o
// token de login do navegador e traduz erros em respostas JSON.

const admin = require("firebase-admin");
const { ApiError } = require("./servico");

function iniciarAdmin() {
  if (admin.apps.length) return;
  const bruto = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!bruto) throw new ApiError("failed-precondition", "Servidor sem FIREBASE_SERVICE_ACCOUNT configurada.");
  let json = bruto.trim();
  if (!json.startsWith("{")) json = Buffer.from(json, "base64").toString("utf8"); // aceita base64
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(json)) });
}

const STATUS = {
  "invalid-argument": 400,
  unauthenticated: 401,
  "permission-denied": 403,
  "not-found": 404,
  "resource-exhausted": 429,
  "failed-precondition": 500,
  internal: 500,
};

// Monta o handler de um endpoint POST que chama `servico({ auth, data })`.
function endpoint(servico) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: { code: "method-not-allowed", message: "Use POST." } });
    }
    try {
      iniciarAdmin();
      const cab = String(req.headers.authorization || "");
      const token = cab.startsWith("Bearer ") ? cab.slice(7) : "";
      if (!token) throw new ApiError("unauthenticated", "Faça login novamente.");
      let decodificado;
      try {
        decodificado = await admin.auth().verifyIdToken(token, true);
      } catch (_) {
        throw new ApiError("unauthenticated", "Sessão expirada. Entre novamente.");
      }
      const data = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const resultado = await servico({ auth: { uid: decodificado.uid }, data });
      return res.status(200).json(resultado);
    } catch (err) {
      if (err instanceof ApiError) {
        return res.status(STATUS[err.code] || 500).json({ error: { code: err.code, message: err.message } });
      }
      console.error("Erro inesperado na API", err);
      return res.status(500).json({ error: { code: "internal", message: "Erro interno. Tente novamente." } });
    }
  };
}

module.exports = { endpoint };
