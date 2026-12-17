const test = require('node:test');
const assert = require('node:assert/strict');
const errorController = require('../../controllers/errorController');
const AppError = require('../../utils/appError');

const runHandler = (error) => {
  const response = {
    headersSent: false,
    statusCode: null,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  errorController(error, {}, response, () => {});
  return response;
};

test('legacy HTTP 200 not-found errors become 404', () => {
  const response = runHandler(new AppError('No Record Found', 200));
  assert.equal(response.statusCode, 404);
  assert.equal(response.payload.status, 'fail');
});

test('unique constraint errors become conflict responses', () => {
  const error = new Error('duplicate');
  error.name = 'SequelizeUniqueConstraintError';
  const response = runHandler(error);
  assert.equal(response.statusCode, 409);
});
