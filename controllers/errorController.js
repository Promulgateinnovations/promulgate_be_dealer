module.exports = (err, req, res, next) => {
  if (!err || res.headersSent) return next(err);

  let statusCode = Number(err.statusCode) || 500;
  let message = err.message || 'Internal server error.';

  if (statusCode === 200) {
    statusCode = /not found|no record|no user/i.test(message) ? 404 : 400;
  }
  if (err.name === 'SequelizeValidationError') {
    statusCode = 400;
  }
  if (err.name === 'SequelizeUniqueConstraintError') {
    statusCode = 409;
    message = 'A record with the same unique value already exists.';
  }
  if (err.name === 'SequelizeForeignKeyConstraintError') {
    statusCode = 409;
    message = 'This operation conflicts with a related record.';
  }

  const status = statusCode >= 500 ? 'error' : 'fail';
  if (statusCode >= 500) {
    console.error(err.stack || err);
    if (process.env.NODE_ENV === 'production') {
      message = 'Internal server error.';
    }
  }

  return res.status(statusCode).json({ status, message });
};
