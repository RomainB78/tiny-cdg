import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getLiveMetar } from './_upstream.js';

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const metar = await getLiveMetar();
    return res.status(200).json(metar);
  } catch (err) {
    return res.status(502).json({
      error: 'METAR upstream unavailable',
      details: err instanceof Error ? err.message : String(err),
    });
  }
}
