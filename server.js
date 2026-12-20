const http = require('http');
const pool = require('./db');

const PORT = process.env.PORT || 5000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', ...CORS });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 10000) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204, {});

    // Health endpoint used by the Jenkins smoke test
    if (req.url === '/health') return send(res, 200, { status: 'ok' });

    if (req.url === '/api/db') {
      await pool.query('SELECT 1');
      return send(res, 200, { database: 'connected' });
    }

    if (req.url === '/api/messages' && req.method === 'GET') {
      const [rows] = await pool.query('SELECT id, text, created_at FROM messages ORDER BY id DESC LIMIT 20');
      return send(res, 200, rows);
    }

    if (req.url === '/api/messages' && req.method === 'POST') {
      const { text } = JSON.parse((await readBody(req)) || '{}');
      if (!text) return send(res, 400, { error: 'text is required' });
      await pool.query('INSERT INTO messages (text) VALUES (?)', [String(text).slice(0, 500)]);
      return send(res, 201, { saved: true });
    }

    send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(err.message);
    send(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, () => console.log('Backend listening on', PORT));
