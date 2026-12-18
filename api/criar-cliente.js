const { endpoint } = require("./_lib/http");
const { criarCliente } = require("./_lib/servico");

module.exports = endpoint(criarCliente);
