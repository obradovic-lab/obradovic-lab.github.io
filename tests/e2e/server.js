'use strict';
// A minimal static file server for the built site, used by the browser tests and the poster script.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml',
};

/**
 * Serve `dir` on a free local port. `basePath` is the path the site was built for
 * (for example "/obradovic-website"); requests under it are mapped onto `dir`.
 * Resolves to { url, close }.
 */
function serve(dir, basePath = '') {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (basePath && pathname.startsWith(basePath)) pathname = pathname.slice(basePath.length) || '/';
    let file = path.join(dir, path.normalize(pathname));
    if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ url: `http://127.0.0.1:${server.address().port}${basePath}/`, close: () => new Promise((done) => server.close(done)) });
    });
  });
}

// Chromium flags that give headless browsers a software WebGL renderer.
const WEBGL_ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

module.exports = { serve, WEBGL_ARGS, SITE_DIR: path.resolve(__dirname, '..', '..', '_site') };
