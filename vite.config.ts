import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { getLiveMetar, getLiveTraffic } from './api/_upstream';

function lfpgApiProxyPlugin(): Plugin {
  const attach = (middlewares: {
    use: (
      path: string,
      handler: (
        req: unknown,
        res: {
          statusCode: number;
          setHeader: (k: string, v: string) => void;
          end: (body: string) => void;
        },
      ) => Promise<void>,
    ) => void;
  }) => {
    middlewares.use('/api/traffic', async (_req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 's-maxage=2, stale-while-revalidate=3');
      try {
        const data = await getLiveTraffic();
        res.statusCode = 200;
        res.end(JSON.stringify(data));
      } catch (err) {
        res.statusCode = 502;
        res.end(
          JSON.stringify({
            error: 'Upstream ADS-B feeds unavailable',
            details: err instanceof Error ? err.message : String(err),
            now: Date.now() / 1000,
            source: 'error',
            ac: [],
          }),
        );
      }
    });

    middlewares.use('/api/metar', async (_req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=60');
      try {
        const metar = await getLiveMetar();
        res.statusCode = 200;
        res.end(JSON.stringify(metar));
      } catch (err) {
        res.statusCode = 502;
        res.end(
          JSON.stringify({
            error: 'METAR upstream unavailable',
            details: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    });
  };

  return {
    name: 'lfpg-api-proxy',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), lfpgApiProxyPlugin()],
});
