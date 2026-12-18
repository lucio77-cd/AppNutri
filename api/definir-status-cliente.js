const { endpoint } = require("./_lib/http");
const { definirStatusCliente } = require("./_lib/servico");

module.exports = endpoint(definirStatusCliente);
