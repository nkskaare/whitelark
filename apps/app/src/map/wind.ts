// Wind on the map, three ways: arrows (where it blows to), barbs (the meteorologist's symbol, in knots), and
// animated particles that drift with the wind. All read the same ArrowLayer: direction + speed per grid cell.
import type { Map as MlMap } from 'maplibre-gl';
import { sampleField, type GridGeometry } from '@snowy/core';

export type WindStyle = 'arrows' | 'barbs' | 'particles';

export const KNOTS = 1.943844;
export const BARB_MAX = 150;
/** Barb image id for a speed in m/s: speed rounded to 5 kt. */
export const barbId = (ms: number) => `barb-${Math.min(BARB_MAX, Math.round((ms * KNOTS) / 5) * 5)}`;

/**
 * A wind barb for `kt` knots, drawn at 2× for sharp edges. The staff starts at the image centre (the grid point) and
 * points up; the map rotates it to point where the wind comes from. Pennant = 50 kt, barb = 10, half barb = 5.
 * Feathers on the right of the staff (northern hemisphere convention). Black with a white halo, like the arrows.
 */
export function barbImage(kt: number): ImageData {
  const S = 96, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const cx = S / 2, top = 6, step = 7, len = 20;
  const pennants = Math.floor(kt / 50), rest = kt - pennants * 50;
  const barbs = Math.floor(rest / 10);
  const half = rest - barbs * 10 >= 5;

  const draw = (stroke: string, width: number, fill: boolean) => {
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kt < 3) {
      ctx.beginPath(); // calm: a ring around the point
      ctx.arc(cx, cx, 7, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(cx, cx);
    ctx.lineTo(cx, top);
    ctx.stroke();
    let y = top;
    for (let k = 0; k < pennants; k++, y += step + 2) {
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + len, y - 2);
      ctx.lineTo(cx, y + step);
      ctx.closePath();
      if (fill) ctx.fill();
      ctx.stroke();
    }
    for (let k = 0; k < barbs; k++, y += step) {
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + len, y - 6);
      ctx.stroke();
    }
    if (half) {
      if (pennants === 0 && barbs === 0) y += step; // a lone half barb sits away from the tip
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + len / 2, y - 3);
      ctx.stroke();
    }
  };
  draw('#fff', 7, true);
  draw('#000', 2.6, true);
  return ctx.getImageData(0, 0, S, S);
}

export function addBarbImages(m: MlMap) {
  for (let kt = 0; kt <= BARB_MAX; kt += 5) m.addImage(`barb-${kt}`, barbImage(kt), { pixelRatio: 2 });
}

type Field = { grid: GridGeometry; u: Float32Array; v: Float32Array };
type Particle = { lon: number; lat: number; age: number; x?: number; y?: number };

/**
 * Particles drifting with the wind, drawn on a canvas over the map. Each particle moves in geographic coordinates
 * (so the flow follows the map in 3D), at a screen speed proportional to the wind and the same at every zoom.
 * Trails fade a little each frame. Paused while the map moves (the trails would smear).
 */
export class WindParticles {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private field?: Field;
  private ps: Particle[] = [];
  private raf = 0;
  private moving = false;
  color = '#000';
  /** The whole layer's opacity (lower under 3D wind aloft). */
  set opacity(v: number) { this.canvas.style.opacity = String(v); }

  constructor(private map: MlMap) {
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    this.canvas.className = 'wind-particles';
    map.getCanvasContainer().after(this.canvas);
    map.on('movestart', this.onMoveStart);
    map.on('moveend', this.onMoveEnd);
    map.on('resize', this.resize);
    this.resize();
  }

  private resize = () => {
    const r = this.map.getContainer().getBoundingClientRect(), dpr = devicePixelRatio || 1;
    this.canvas.width = r.width * dpr;
    this.canvas.height = r.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  private onMoveStart = () => {
    this.moving = true;
    this.clear();
  };
  private onMoveEnd = () => {
    this.moving = false;
    this.seed();
  };
  private clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** dir: where the wind comes from (degrees); spd: m/s. */
  setField(grid: GridGeometry, dir: ArrayLike<number | null>, spd: ArrayLike<number | null>) {
    const n = grid.nx * grid.ny, u = new Float32Array(n), v = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const d = dir[k], s = spd[k];
      if (d == null || s == null || Number.isNaN(d) || Number.isNaN(s)) (u[k] = NaN), (v[k] = NaN);
      else {
        const r = (d * Math.PI) / 180;
        u[k] = -s * Math.sin(r);
        v[k] = -s * Math.cos(r);
      }
    }
    this.field = { grid, u, v };
  }

  start() {
    if (this.raf) return;
    this.canvas.style.display = '';
    this.seed();
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      if (!this.moving) this.frame();
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.clear();
    this.canvas.style.display = 'none';
  }

  remove() {
    this.stop();
    this.map.off('movestart', this.onMoveStart);
    this.map.off('moveend', this.onMoveEnd);
    this.map.off('resize', this.resize);
    this.canvas.remove();
  }

  /** Where new particles may start: the view, clipped to the wind grid. */
  private spawnBox() {
    const b = this.map.getBounds(), g = this.field?.grid.bbox;
    if (!g) return undefined;
    const box = {
      w: Math.max(b.getWest(), g.west), e: Math.min(b.getEast(), g.east),
      s: Math.max(b.getSouth(), g.south), n: Math.min(b.getNorth(), g.north),
    };
    return box.w < box.e && box.s < box.n ? box : undefined;
  }

  private respawn(p: Particle, box: NonNullable<ReturnType<WindParticles['spawnBox']>>) {
    p.lon = box.w + Math.random() * (box.e - box.w);
    p.lat = box.s + Math.random() * (box.n - box.s);
    p.age = Math.floor(Math.random() * 80);
    p.x = p.y = undefined;
  }

  private seed() {
    const box = this.spawnBox();
    const { width, height } = this.map.getContainer().getBoundingClientRect();
    const count = Math.min(2500, Math.round((width * height) / 450));
    this.ps = [];
    if (!box) return;
    for (let i = 0; i < count; i++) {
      const p: Particle = { lon: 0, lat: 0, age: 0 };
      this.respawn(p, box);
      this.ps.push(p);
    }
  }

  private frame() {
    const f = this.field, box = this.spawnBox();
    if (!f || !box) return;
    const ctx = this.ctx, m = this.map;
    // Fade what is there: trails.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.globalCompositeOperation = 'source-over';

    const zoom = m.getZoom();
    ctx.beginPath();
    for (const p of this.ps) {
      const u = sampleField(f.grid, f.u, p.lat, p.lon), v = sampleField(f.grid, f.v, p.lat, p.lon);
      if (!Number.isFinite(u) || !Number.isFinite(v) || ++p.age > 100) {
        this.respawn(p, box);
        continue;
      }
      // ~0.12 px per frame per m/s on screen, whatever the zoom.
      const mpp = (40075016.686 * Math.cos((p.lat * Math.PI) / 180)) / (512 * 2 ** zoom);
      const k = 0.12 * mpp;
      p.lon += (u * k) / (111320 * Math.cos((p.lat * Math.PI) / 180));
      p.lat += (v * k) / 110540;
      if (p.lon < box.w || p.lon > box.e || p.lat < box.s || p.lat > box.n) {
        this.respawn(p, box);
        continue;
      }
      const s = m.project([p.lon, p.lat]);
      if (p.x !== undefined && p.y !== undefined && Math.abs(s.x - p.x) < 20 && Math.abs(s.y - p.y) < 20) {
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(s.x, s.y);
      }
      p.x = s.x;
      p.y = s.y;
    }
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}
