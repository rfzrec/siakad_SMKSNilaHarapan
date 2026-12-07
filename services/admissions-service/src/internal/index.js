// Handler RPC internal admissions-service (dipanggil layanan lain lewat callService('admissions-service', '<metode>', payload)).
// Rute: POST /internal/rpc/admissions-service/<metode> — hanya di jaringan internal, dijaga X-Internal-Token.
module.exports = {
  ...require('./applicants'),
};
