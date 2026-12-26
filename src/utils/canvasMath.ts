import type { CanvasLayer, DesignTemplate, TemplateCategory } from '../types';

export interface Bounds {
  width: number;
  height: number;
}

export function clampLayerPosition(
  x: number,
  y: number,
  layerWidth: number,
  layerHeight: number,
  canvas: Bounds
): { x: number; y: number } {
  const minX = -layerWidth * 0.5;
  const maxX = canvas.width - layerWidth * 0.2;
  const minY = -layerHeight * 0.5;
  const maxY = canvas.height - layerHeight * 0.2;
  return {
    x: Math.round(Math.min(Math.max(x, minX), maxX)),
    y: Math.round(Math.min(Math.max(y, minY), maxY)),
  };
}

export function snapToGrid(value: number, gridSize = 8): number {
  if (gridSize <= 1) return Math.round(value);
  return Math.round(value / gridSize) * gridSize;
}

export function moveLayerOrder(
  layers: CanvasLayer[],
  layerId: string,
  direction: 'up' | 'down' | 'front' | 'back'
): CanvasLayer[] {
  const idx = layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return layers;
  const next = [...layers];
  const [item] = next.splice(idx, 1);

  if (direction === 'up') {
    next.splice(Math.min(idx + 1, next.length), 0, item);
  } else if (direction === 'down') {
    next.splice(Math.max(idx - 1, 0), 0, item);
  } else if (direction === 'front') {
    next.push(item);
  } else {
    next.unshift(item);
  }
  return next;
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe === 0) return 'Free';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function buildUpiDeepLink(params: {
  pa: string;
  pn: string;
  am: number;
  tn: string;
}): string {
  const query = new URLSearchParams({
    pa: params.pa.trim(),
    pn: params.pn.trim(),
    am: params.am.toFixed(2),
    cu: 'INR',
    tn: params.tn.trim().slice(0, 80),
  });
  return `upi://pay?${query.toString()}`;
}

const VALID_CATEGORIES: ReadonlySet<string> = new Set<string>([
  'Instagram Post',
  'Instagram Reel',
  'Menu',
  'Wedding Card',
  'Festival Poster',
  'eBook',
]);

export function serializeEditableDesign(design: {
  title: string;
  category: TemplateCategory | 'eBook';
  width: number;
  height: number;
  backgroundColor: string;
  backgroundImage?: string;
  layers: CanvasLayer[];
}): string {
  return JSON.stringify(
    {
      format: 'kmartstyle-editable-v1',
      title: design.title,
      category: design.category,
      width: design.width,
      height: design.height,
      backgroundColor: design.backgroundColor,
      backgroundImage: design.backgroundImage,
      layers: design.layers,
    },
    null,
    2
  );
}

export function parseEditableDesign(rawJson: string): {
  ok: true;
  data: Pick<
    DesignTemplate,
    'title' | 'category' | 'width' | 'height' | 'backgroundColor' | 'backgroundImage' | 'layers'
  >;
} | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Expected a design JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  const width = Number(obj.width);
  const height = Number(obj.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 100 || height < 100) {
    return { ok: false, error: 'Canvas width and height must be at least 100 px.' };
  }

  if (!Array.isArray(obj.layers)) {
    return { ok: false, error: 'Design JSON must contain a layers array.' };
  }

  const sanitizedLayers: CanvasLayer[] = [];
  for (const entry of obj.layers) {
    if (!entry || typeof entry !== 'object') continue;
    const l = entry as Record<string, unknown>;
    const kind =
      l.kind === 'text' || l.kind === 'rect' || l.kind === 'circle' || l.kind === 'image'
        ? l.kind
        : null;
    if (!kind) continue;
    sanitizedLayers.push({
      id: typeof l.id === 'string' && l.id.trim() ? l.id : `layer-${sanitizedLayers.length + 1}`,
      kind,
      name: typeof l.name === 'string' && l.name.trim() ? l.name : `${kind} layer`,
      x: Number.isFinite(Number(l.x)) ? Number(l.x) : 40,
      y: Number.isFinite(Number(l.y)) ? Number(l.y) : 40,
      width: Number.isFinite(Number(l.width)) ? Math.max(20, Number(l.width)) : 200,
      height: Number.isFinite(Number(l.height)) ? Math.max(20, Number(l.height)) : 60,
      rotation: Number.isFinite(Number(l.rotation)) ? Number(l.rotation) : 0,
      opacity: Number.isFinite(Number(l.opacity))
        ? Math.min(1, Math.max(0.05, Number(l.opacity)))
        : 1,
      visible: l.visible !== false,
      locked: Boolean(l.locked),
      text: typeof l.text === 'string' ? l.text : undefined,
      fontFamily: typeof l.fontFamily === 'string' ? l.fontFamily : 'DM Sans',
      fontSize: Number.isFinite(Number(l.fontSize)) ? Math.max(10, Number(l.fontSize)) : 32,
      fontWeight: Number.isFinite(Number(l.fontWeight)) ? Number(l.fontWeight) : 600,
      color: typeof l.color === 'string' ? l.color : '#FFFFFF',
      textAlign:
        l.textAlign === 'left' || l.textAlign === 'center' || l.textAlign === 'right'
          ? l.textAlign
          : 'left',
      letterSpacing: Number.isFinite(Number(l.letterSpacing)) ? Number(l.letterSpacing) : 0,
      fill: typeof l.fill === 'string' ? l.fill : '#3B82F6',
      stroke: typeof l.stroke === 'string' ? l.stroke : undefined,
      strokeWidth: Number.isFinite(Number(l.strokeWidth)) ? Number(l.strokeWidth) : 0,
      borderRadius: Number.isFinite(Number(l.borderRadius)) ? Number(l.borderRadius) : 0,
      src: typeof l.src === 'string' ? l.src : undefined,
    });
  }

  const category =
    typeof obj.category === 'string' && VALID_CATEGORIES.has(obj.category)
      ? (obj.category as TemplateCategory)
      : 'Instagram Post';

  return {
    ok: true,
    data: {
      title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : 'Imported Design',
      category,
      width: Math.min(4000, Math.round(width)),
      height: Math.min(4000, Math.round(height)),
      backgroundColor:
        typeof obj.backgroundColor === 'string' ? obj.backgroundColor : '#0B1120',
      backgroundImage:
        typeof obj.backgroundImage === 'string' ? obj.backgroundImage : undefined,
      layers: sanitizedLayers,
    },
  };
}
