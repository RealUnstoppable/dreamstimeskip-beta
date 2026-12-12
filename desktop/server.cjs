const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

function createDesktopServer(rootDir) {
  const app = express();

  app.use(cors());

  // Enable CORS for all internal static assets & remote media proxies
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization');
    next();
  });

  // Body parsing for JSON
  app.use(express.json({ limit: '64kb' }));

  // Dynamic route rewrite for Medixly Desktop
  app.get('/', (req, res) => {
    res.redirect('/medixly.html');
  });

  app.get('/medixly', (req, res) => {
    res.sendFile(path.join(rootDir, 'medixly.html'));
  });

  app.get('/medixly/stream', (req, res) => {
    res.sendFile(path.join(rootDir, 'medixly.html'));
  });

  app.get('/medixly/hits', (req, res) => {
    res.sendFile(path.join(rootDir, 'medixly-hits.html'));
  });

  app.get('/medixly/artists', (req, res) => {
    res.sendFile(path.join(rootDir, 'medixly-artists.html'));
  });

  app.get(['/editors', '/for-editors', '/medixly/editors', '/medixly-editors', '/medixly-editors.html'], (req, res) => {
    res.sendFile(path.join(rootDir, 'medixly-editors.html'));
  });

  // Strip web advertising scripts for native desktop experience
  app.use((req, res, next) => {
    if (req.path.endsWith('.html') || req.path === '/medixly.html') {
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch (err) {
        return res.status(400).send('Bad Request');
      }

      if (decodedPath.indexOf('\0') !== -1) {
        return res.status(400).send('Bad Request');
      }

      const filePath = path.resolve(rootDir, '.' + decodedPath);
      if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        return res.status(403).send('Forbidden');
      }

      if (fs.existsSync(filePath)) {
        fs.readFile(filePath, 'utf8', (err, html) => {
          if (err) return next();
          // Remove Google AdSense scripts & banner ad slots
          let cleanedHtml = html.replace(/<script[^>]*adsbygoogle[^>]*><\/script>/gi, '');
          cleanedHtml = cleanedHtml.replace(/<!-- AD_SLOT_START -->[\s\S]*?<!-- AD_SLOT_END -->/g, '');
          cleanedHtml = cleanedHtml.replace(/<div[^>]*class="[^"]*ad-container[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
          // Mark desktop environment
          cleanedHtml = cleanedHtml.replace('<body>', '<body class="is-desktop-mac">');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.send(cleanedHtml);
        });
        return;
      }
    }
    next();
  });

  // Support Stripe checkout session forwarding
  app.post(['/create-checkout-session', '/api/create-checkout-session'], async (req, res) => {
    const payload = req.body || {};
    try {
      // Forward to authoritative cloud functions endpoint
      const response = await fetch('https://us-central1-dts-hub-website.cloudfunctions.net/createCheckoutSession', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          project: 'medixly',
          origin: payload.origin || 'https://realunstoppable.store'
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        return res.status(response.status).send(errorText);
      }

      const data = await response.json();
      return res.json(data);
    } catch (err) {
      console.warn('[Desktop Server] Checkout forwarding warning:', err.message);
      // Return structured fallback
      return res.status(502).json({
        error: 'Unable to connect to payment server. Please verify your internet connection.',
        details: err.message
      });
    }
  });

  // Dedicated music streaming route with fallback across unpacked and root directories
  app.use('/music', (req, res, next) => {
    const rawPath = req.path.replace(/^\//, '');
    const candidateDirs = [
      path.join(rootDir, 'music'),
      path.join(rootDir, '..', 'app.asar.unpacked', 'music'),
      path.join(process.resourcesPath || '', 'app.asar.unpacked', 'music'),
      path.join(process.resourcesPath || '', 'music')
    ];

    for (const dir of candidateDirs) {
      const fullPath = path.join(dir, rawPath);
      if (fs.existsSync(fullPath)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Content-Type', 'audio/mpeg');
            return res.sendFile(fullPath);
          }
        } catch (_) {}
      }
    }
    next();
  });

  // Audio proxy for remote streams (prevents Web Audio API CORS-tainting & silence)
  app.get('/proxy-audio', async (req, res) => {
    const targetUrl = req.query.url;
    if (!targetUrl || typeof targetUrl !== 'string') {
      return res.status(400).send('Missing url query parameter');
    }
    try {
      const headers = {};
      if (req.headers.range) {
        headers['range'] = req.headers.range;
      }
      const remoteRes = await fetch(targetUrl, { headers });
      res.status(remoteRes.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', remoteRes.headers.get('content-type') || 'audio/mpeg');
      if (remoteRes.headers.get('content-range')) {
        res.setHeader('Content-Range', remoteRes.headers.get('content-range'));
      }
      if (remoteRes.headers.get('content-length')) {
        res.setHeader('Content-Length', remoteRes.headers.get('content-length'));
      }
      const arrayBuffer = await remoteRes.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));
    } catch (err) {
      console.warn('[Desktop Server] Audio proxy error:', err.message);
      return res.status(502).send('Audio proxy failed');
    }
  });

  // Serve all static assets with byte-range support (vital for mp3 audio seeking)
  app.use(express.static(rootDir, {
    dotfiles: 'ignore',
    etag: true,
    maxAge: 0, // Fresh assets during local execution
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.mp3')) {
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', 'audio/mpeg');
      } else if (filePath.endsWith('.png')) {
        res.setHeader('Content-Type', 'image/png');
      } else if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      } else if (filePath.endsWith('.css')) {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
      }
    }
  }));

  return new Promise((resolve, reject) => {
    // Listen on deterministic port to guarantee persistent Firebase Auth & IndexedDB state across launches
    const PREFERRED_PORT = parseInt(process.env.MEDIXLY_PORT, 10) || 32849;

    const tryListen = (port, fallbackToZero = true) => {
      const server = app.listen(port, '127.0.0.1', () => {
        const address = server.address();
        const finalPort = address.port;
        console.log(`[Desktop Server] Internal server running at http://127.0.0.1:${finalPort}`);
        resolve({ server, port: finalPort, url: `http://127.0.0.1:${finalPort}` });
      });

      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && fallbackToZero) {
          console.warn(`[Desktop Server] Port ${port} is in use, falling back to ephemeral port...`);
          tryListen(0, false);
        } else {
          console.error('[Desktop Server] Failed to start:', err);
          reject(err);
        }
      });
    };

    tryListen(PREFERRED_PORT);
  });
}

module.exports = { createDesktopServer };
