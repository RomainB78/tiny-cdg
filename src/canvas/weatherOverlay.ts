import { Container, Graphics } from 'pixi.js';
import type { ParsedWeather } from '../types/traffic';

interface CloudPuff {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
  g: Graphics;
}

interface PrecipDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
}

export class WeatherEffectsLayer {
  public readonly worldContainer = new Container();
  public readonly screenContainer = new Container();

  private clouds: CloudPuff[] = [];
  private fogBanks: CloudPuff[] = [];
  private precipG = new Graphics();
  private drops: PrecipDrop[] = [];

  constructor() {
    this.initClouds();
    this.initFog();
    this.initPrecip();
    this.screenContainer.addChild(this.precipG);
  }

  private initClouds() {
    for (let i = 0; i < 14; i++) {
      const g = new Graphics();
      const rx = 240 + (i % 4) * 140;
      const ry = 130 + (i % 3) * 75;
      g.ellipse(0, 0, rx, ry)
        .fill({ color: 0xffffff, alpha: 0.9 })
        .ellipse(rx * 0.45, -ry * 0.2, rx * 0.68, ry * 0.72)
        .fill({ color: 0xf8fafc, alpha: 0.75 })
        .ellipse(-rx * 0.4, ry * 0.15, rx * 0.62, ry * 0.66)
        .fill({ color: 0xf1f5f9, alpha: 0.75 });
      const x = -5000 + ((i * 1733) % 11000);
      const y = -3200 + ((i * 1187) % 6400);
      g.x = x;
      g.y = y;
      this.clouds.push({ x, y, rx, ry, alpha: 0.08 + (i % 3) * 0.03, g });
      this.worldContainer.addChild(g);
    }
  }

  private initFog() {
    for (let i = 0; i < 18; i++) {
      const g = new Graphics();
      const rx = 450 + (i % 4) * 190;
      const ry = 210 + (i % 3) * 90;
      g.ellipse(0, 0, rx, ry)
        .fill({ color: 0xe2e8f0, alpha: 0.35 })
        .ellipse(rx * 0.35, 20, rx * 0.7, ry * 0.65)
        .fill({ color: 0xf1f5f9, alpha: 0.28 });
      const x = -4200 + ((i * 1399) % 9400);
      const y = -2600 + ((i * 977) % 5200);
      g.x = x;
      g.y = y;
      g.visible = false;
      this.fogBanks.push({ x, y, rx, ry, alpha: 0.25, g });
      this.worldContainer.addChild(g);
    }
  }

  private initPrecip() {
    for (let i = 0; i < 130; i++) {
      this.drops.push({
        x: Math.random() * 2000,
        y: Math.random() * 1200,
        len: 10 + Math.random() * 14,
        speed: 420 + Math.random() * 260,
      });
    }
  }

  public update(
    dtSec: number,
    weather: ParsedWeather,
    nightMix: number,
    viewportW: number,
    viewportH: number,
  ) {
    // Wind drifts FROM windDirDeg TO (windDirDeg + 180)
    const dirToRad = ((((weather.windDirDeg ?? 250) + 180) % 360) * Math.PI) / 180;
    const speedMps = Math.max(2, (weather.windSpeedKt ?? 5) * 0.514444) * 3.5;
    const vx = Math.sin(dirToRad) * speedMps;
    const vy = -Math.cos(dirToRad) * speedMps;

    const showClouds = (weather.condition != null && weather.condition !== 'clear') || weather.ceilingFt !== null;
    const cloudTint = nightMix > 0.5 ? 0x334155 : 0xffffff;
    const cloudOpacityScale =
      weather.condition === 'clouds' || weather.condition === 'rain' || weather.condition === 'storm'
        ? 1.15
        : showClouds
          ? 0.75
          : 0.35;

    for (const c of this.clouds) {
      c.x += vx * dtSec;
      c.y += vy * dtSec;
      if (c.x > 6500) c.x = -5500;
      if (c.x < -5500) c.x = 6500;
      if (c.y > 3800) c.y = -3800;
      if (c.y < -3800) c.y = 3800;
      c.g.x = c.x;
      c.g.y = c.y;
      c.g.tint = cloudTint;
      c.g.alpha = c.alpha * cloudOpacityScale * (1 - nightMix * 0.45);
    }

    // Fog / Mist banks when visibility < 1500m or FG / BR reported
    const vis = weather.visibilityM ?? 10000;
    const isFog = weather.condition === 'fog' || vis < 1500;
    const isMist = weather.condition === 'mist' || vis < 4500;
    const fogStrength = isFog ? 0.62 : isMist ? 0.24 : 0;

    for (const f of this.fogBanks) {
      f.g.visible = fogStrength > 0.01;
      if (!f.g.visible) continue;
      f.x += vx * 0.4 * dtSec;
      f.y += vy * 0.4 * dtSec;
      if (f.x > 5500) f.x = -4500;
      if (f.x < -4500) f.x = 5500;
      if (f.y > 3000) f.y = -3000;
      if (f.y < -3000) f.y = 3000;
      f.g.x = f.x;
      f.g.y = f.y;
      f.g.tint = nightMix > 0.5 ? 0x64748b : 0xf1f5f9;
      f.g.alpha = fogStrength * (1 - nightMix * 0.35);
    }

    // Rain / Snow screen-space precipitation
    this.precipG.clear();
    if (weather.condition === 'rain' || weather.condition === 'storm' || weather.condition === 'snow') {
      const isSnow = weather.condition === 'snow';
      const windPush = Math.sin(dirToRad) * Math.min(180, (weather.windSpeedKt ?? 5) * 8);
      for (const d of this.drops) {
        const s = isSnow ? d.speed * 0.22 : d.speed;
        d.y += s * dtSec;
        d.x += windPush * dtSec;
        if (d.y > viewportH + 20) {
          d.y = -20;
          d.x = Math.random() * viewportW;
        }
        if (d.x > viewportW + 20) d.x -= viewportW + 40;
        if (d.x < -20) d.x += viewportW + 40;

        if (isSnow) {
          this.precipG.circle(d.x, d.y, 1.8).fill({ color: 0xf8fafc, alpha: 0.6 });
        } else {
          this.precipG
            .moveTo(d.x, d.y)
            .lineTo(d.x + windPush * 0.025, d.y + d.len)
            .stroke({ color: nightMix > 0.5 ? 0x93c5fd : 0x64748b, width: 1.1, alpha: 0.42 });
        }
      }
    }
  }
}
