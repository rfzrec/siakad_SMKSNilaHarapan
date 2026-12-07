// Handler RPC internal academic-service (dipanggil layanan lain lewat callService('academic-service', '<metode>', payload)).
// Rute: POST /internal/rpc/academic-service/<metode> — hanya di jaringan internal, dijaga X-Internal-Token.
module.exports = {
  ...require('./subjects'),
};
