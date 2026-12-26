const { endpoint } = require("./_lib/http");
const { excluirCliente } = require("./_lib/servico");

module.exports = endpoint(excluirCliente);
