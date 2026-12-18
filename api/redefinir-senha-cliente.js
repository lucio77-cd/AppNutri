const { endpoint } = require("./_lib/http");
const { redefinirSenhaCliente } = require("./_lib/servico");

module.exports = endpoint(redefinirSenhaCliente);
