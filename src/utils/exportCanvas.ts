import type { CanvasLayer } from '../types';

export interface RenderableDesign {
  title: string;
  width: number;
  height: number;
  backgroundColor: string;
  backgroundImage?: string;
  layers: CanvasLayer[];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function renderDesignToCanvas(
  design: RenderableDesign,
  scale = 2
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(design.width * scale);
  canvas.height = Math.round(design.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  ctx.scale(scale, scale);
  ctx.fillStyle = design.backgroundColor || '#0A0D14';
  ctx.fillRect(0, 0, design.width, design.height);

  if (design.backgroundImage) {
    const bg = await loadImage(design.backgroundImage);
    if (bg) {
      const imgRatio = bg.width / bg.height;
      const boxRatio = design.width / design.height;
      let dw = design.width;
      let dh = design.height;
      let dx = 0;
      let dy = 0;
      if (imgRatio > boxRatio) {
        dw = design.height * imgRatio;
        dx = (design.width - dw) / 2;
      } else {
        dh = design.width / imgRatio;
        dy = (design.height - dh) / 2;
      }
      ctx.drawImage(bg, dx, dy, dw, dh);
    }
  }

  for (const layer of design.layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    if (layer.rotation) {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    if (layer.kind === 'rect') {
      drawRoundedRect(ctx, layer.x, layer.y, layer.width, layer.height, layer.borderRadius ?? 0);
      if (layer.fill) {
        ctx.fillStyle = layer.fill;
        ctx.fill();
      }
      if (layer.stroke && layer.strokeWidth) {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth;
        ctx.stroke();
      }
    } else if (layer.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(
        layer.x + layer.width / 2,
        layer.y + layer.height / 2,
        layer.width / 2,
        layer.height / 2,
        0,
        0,
        Math.PI * 2
      );
      if (layer.fill) {
        ctx.fillStyle = layer.fill;
        ctx.fill();
      }
      if (layer.stroke && layer.strokeWidth) {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth;
        ctx.stroke();
      }
    } else if (layer.kind === 'image' && layer.src) {
      const img = await loadImage(layer.src);
      if (img) {
        ctx.drawImage(img, layer.x, layer.y, layer.width, layer.height);
      }
    } else if (layer.kind === 'text' && layer.text) {
      const fontSize = layer.fontSize ?? 28;
      const fontWeight = layer.fontWeight ?? 600;
      const fontFamily = layer.fontFamily ?? 'DM Sans';
      ctx.font = `${fontWeight} ${fontSize}px "${fontFamily}", system-ui, sans-serif`;
      ctx.fillStyle = layer.color ?? '#FFFFFF';
      ctx.textBaseline = 'top';
      const align = layer.textAlign ?? 'left';
      ctx.textAlign = align;
      const lines = wrapTextLines(ctx, layer.text, layer.width);
      const lineHeight = fontSize * 1.24;
      const anchorX =
        align === 'center'
          ? layer.x + layer.width / 2
          : align === 'right'
            ? layer.x + layer.width
            : layer.x;
      lines.forEach((line, idx) => {
        ctx.fillText(line, anchorX, layer.y + idx * lineHeight);
      });
    }

    ctx.restore();
  }

  return canvas;
}

export async function downloadDesignAsPng(design: RenderableDesign): Promise<void> {
  const canvas = await renderDesignToCanvas(design, 2);
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  const slug = design.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  link.download = `${slug || 'kmartstyle-design'}.png`;
  link.href = dataUrl;
  link.click();
}

export async function downloadDesignAsPdf(design: RenderableDesign): Promise<void> {
  const [{ jsPDF }, canvas] = await Promise.all([
    import('jspdf'),
    renderDesignToCanvas(design, 2),
  ]);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  const orientation = design.width > design.height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [design.width, design.height],
  });
  pdf.addImage(dataUrl, 'JPEG', 0, 0, design.width, design.height);
  const slug = design.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  pdf.save(`${slug || 'kmartstyle-design'}.pdf`);
}

export async function downloadEbookAsPdf(ebook: {
  title: string;
  author: string;
  description: string;
  backgroundColor: string;
  chapters: Array<{ title: string; content: string }>;
}): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 56;

  // Cover Page
  pdf.setFillColor(ebook.backgroundColor || '#0A1024');
  pdf.rect(0, 0, pageW, pageH, 'F');
  pdf.setTextColor(96, 165, 250);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('DIGITAL EBOOK · KMARTSTYLE STUDIO', margin, 140);

  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(34);
  const titleLines = pdf.splitTextToSize(ebook.title, pageW - margin * 2);
  pdf.text(titleLines, margin, 200);

  pdf.setTextColor(203, 213, 225);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(14);
  const descLines = pdf.splitTextToSize(ebook.description || '', pageW - margin * 2);
  pdf.text(descLines, margin, 200 + titleLines.length * 42 + 24);

  pdf.setTextColor(148, 163, 184);
  pdf.setFontSize(12);
  pdf.text(`By ${ebook.author || 'Studio Creator'}`, margin, pageH - 80);

  // Chapter Pages
  ebook.chapters.forEach((chapter, index) => {
    pdf.addPage();
    pdf.setFillColor('#FFFFFF');
    pdf.rect(0, 0, pageW, pageH, 'F');

    pdf.setTextColor(37, 99, 235);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(`CHAPTER ${index + 1}`, margin, 72);

    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(22);
    const chTitleLines = pdf.splitTextToSize(chapter.title || `Chapter ${index + 1}`, pageW - margin * 2);
    pdf.text(chTitleLines, margin, 102);

    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, 102 + chTitleLines.length * 26 + 8, pageW - margin, 102 + chTitleLines.length * 26 + 8);

    pdf.setTextColor(51, 65, 85);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(12);
    const bodyLines = pdf.splitTextToSize(chapter.content || '', pageW - margin * 2);
    pdf.text(bodyLines, margin, 102 + chTitleLines.length * 26 + 38, {
      maxWidth: pageW - margin * 2,
      lineHeightFactor: 1.55,
    });

    pdf.setTextColor(148, 163, 184);
    pdf.setFontSize(9);
    pdf.text(`${ebook.title} — Page ${index + 2}`, margin, pageH - 36);
  });

  const slug = ebook.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  pdf.save(`${slug || 'kmartstyle-ebook'}.pdf`);
}
