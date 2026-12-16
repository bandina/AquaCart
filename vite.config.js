import { defineConfig, loadEnv } from 'vite';
import api from './api/index.js';

export default defineConfig(({mode}) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [{
      name: 'local-api',
      configureServer(server) {
        server.middlewares.use('/api', async (req,res) => {
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 65536) { res.statusCode = 413; return res.end(); }
          }
          req.body = raw;
          res.status = code => { res.statusCode = code; return res; };
          res.json = data => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(data)); };
          await api(req,res);
        });
      }
    }]
  };
});
