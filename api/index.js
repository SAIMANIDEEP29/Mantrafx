const api = require('../local');

module.exports = (req, res) => {
  const pathname = (req.url || '/').split('?')[0];
  return api(req, res, pathname);
};
