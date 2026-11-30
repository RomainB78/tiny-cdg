import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getLiveTraffic } from './_upstream.js';

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const payload = await getLiveTraffic();
    return res.status(200).json(payload);
  } catch (err) {
    return res.status(502).json({
      error: 'Upstream ADS-B feeds unavailable',
      details: err instanceof Error ? err.message : String(err),
      now: Date.now() / 1000,
      source: 'error',
      ac: [],
    });
  }
}
