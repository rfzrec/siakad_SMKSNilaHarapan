// Handler RPC internal cms-service (dipanggil layanan lain lewat callService('cms-service', '<metode>', payload)).
// Rute: POST /internal/rpc/cms-service/<metode> — hanya di jaringan internal, dijaga X-Internal-Token.
module.exports = {
  ...require('./programs'),
};
