import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import os from 'node:os';

const PORT = 5173;

function lanIps() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push({ name, address: i.address });
  }
  out.sort((a, b) => Number(/^(en0|wl)/.test(b.name)) - Number(/^(en0|wl)/.test(a.name)));
  return out.map((o) => o.address);
}

// Stampa gli URL HTTPS con l'IP della rete locale.
function lanBanner() {
  return {
    name: 'lan-banner',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const ip = lanIps()[0] || 'localhost';
        setTimeout(() => {
          console.log('\n  SpatialSynth');
          console.log(`  host (computer):  https://localhost:${PORT}/host/`);
          console.log(`  host (rete):      https://${ip}:${PORT}/host/`);
          console.log(`  controller:       https://${ip}:${PORT}/controller/   (o scansiona il QR sull'host)`);
          console.log('  certificato autofirmato: accettalo nel browser (vedi README)\n');
        }, 300);
      });
    },
  };
}

export default defineConfig({
  plugins: [basicSsl(), lanBanner()],
  server: {
    host: true,
    port: PORT,
    strictPort: true,
    // domini dei tunnel pubblici (Cloudflare / ngrok)
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.app'],
    proxy: {
      '/socket.io': { target: 'http://localhost:3000', ws: true, changeOrigin: true },
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        host: 'host/index.html',
        controller: 'controller/index.html',
      },
    },
  },
});
