const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const tokens = require('../../utils/facebookPageToken');

test('Facebook worker publishes each due format once and records provider failures', async (t) => {
  const dbPath = require.resolve('../../models');
  require.cache[require.resolve('../../controllers/imageDownloader')] = { exports: {} };
  let claimed = false;
  let outcome;
  require.cache[dbPath] = { exports: { campaignContentPost: {
    async update(values) {
      if (!values.postStatus) {
        if (claimed) return [0];
        claimed = true;
      } else outcome = values;
      return [1];
    },
  } } };
  process.env.FACEBOOK_TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32);
  process.env.FACEBOOK_GRAPH_API_VERSION = 'v27.0';
  const { publishScheduledFacebook } = require('../../controllers/postController');
  const pageToken = tokens.encrypt('page-token');
  assert.notEqual(pageToken, 'page-token');
  const post = {
    postAt: new Date(Date.now() - 1000), connectionActive: true, ownConnection: true,
    pageId: '123', pageToken, description: 'Launch', campaignContentPostID: 'job',
  };
  const requests = [];
  t.mock.method(axios, 'post', async (url, body, options) => {
    requests.push([url, new URLSearchParams(body), options.headers.Authorization]);
    if (requests.length === 4) throw { response: { data: { error: { code: 190 } } } };
    return { data: { id: '123_456' } };
  });
  await publishScheduledFacebook({ ...post, postAt: new Date(Date.now() + 60000) });
  assert.equal(requests.length, 0);
  for (const [format, url, edge, field] of [
    ['text', '', 'feed', 'message'],
    ['link', 'https://example.org/launch', 'feed', 'link'],
    ['photo', 'https://example.org/photo.jpg', 'photos', 'caption'],
  ]) {
    claimed = false;
    const job = { ...post, publishVideoAs: 'facebook_' + format, url };
    const before = requests.length;
    await Promise.all([publishScheduledFacebook(job), publishScheduledFacebook(job)]);
    assert.equal(requests.length, before + 1);
    const [endpoint, payload, authorization] = requests.at(-1);
    assert.match(endpoint, new RegExp('/' + edge + '$'));
    assert.equal(payload.get(field), format === 'link' ? url : 'Launch');
    assert.equal(authorization, 'Bearer page-token');
    assert.equal(outcome.postStatus, 'SUCCESS');
  }
  claimed = false;
  await publishScheduledFacebook({ ...post, publishVideoAs: 'facebook_text' });
  assert.equal(outcome.postStatus, 'FAILED');
  assert.match(outcome.apiResponseMessage, /Reconnect/);
});
