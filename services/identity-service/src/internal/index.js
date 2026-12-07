// Handler RPC internal identity-service (dipanggil layanan lain lewat callService('identity-service', '<metode>', payload)).
// Rute: POST /internal/rpc/identity-service/<metode> — hanya di jaringan internal, dijaga X-Internal-Token.
module.exports = {
  ...require('./users'),
};
