import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Circle,
  Download,
  Eye,
  EyeOff,
  FileDown,
  ImagePlus,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  CanvasLayer,
  DesignTemplate,
  EbookChapter,
  ProductType,
  TemplateCategory,
} from '../types';
import { AVAILABLE_FONTS } from '../data/templates';
import {
  clampLayerPosition,
  moveLayerOrder,
  parseEditableDesign,
  serializeEditableDesign,
  snapToGrid,
} from '../utils/canvasMath';
import {
  downloadDesignAsPdf,
  downloadDesignAsPng,
  downloadEbookAsPdf,
} from '../utils/exportCanvas';

interface StudioEditorProps {
  design: DesignTemplate;
  onChange: (updated: DesignTemplate) => void;
  onOpenPublish: () => void;
}

const CATEGORIES: TemplateCategory[] = [
  'Instagram Post',
  'Instagram Reel',
  'Menu',
  'Wedding Card',
  'Festival Poster',
];

export default function StudioEditor({
  design,
  onChange,
  onOpenPublish,
}: StudioEditorProps) {
  const productType: ProductType =
    design.productType ??
    (design.category === 'eBook'
      ? 'ebook'
      : design.category === 'Festival Poster'
        ? 'poster'
        : 'template');

  const chapters: EbookChapter[] =
    design.ebookChapters && design.ebookChapters.length > 0
      ? design.ebookChapters
      : [
          {
            id: 'ch-default-1',
            title: 'Introduction',
            content:
              'Outline what readers will learn, the key takeaways, and how to put this guide into practice right away.',
          },
        ];

  const [selectedId, setSelectedId] = useState<string | null>(
    design.layers[0]?.id ?? null
  );
  const [activeChapterId, setActiveChapterId] = useState<string>(
    chapters[0]?.id ?? 'ch-default-1'
  );
  const [activeToolTab, setActiveToolTab] = useState<'layers' | 'assistant'>('layers');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState(false);

  // Fast copy suggest state
  const [copyBrief, setCopyBrief] = useState('');
  const [copyOptions, setCopyOptions] = useState<string[]>([]);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  // High-res image generation state
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgSize, setImgSize] = useState<'1K' | '2K' | '4K'>('1K');
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    scale: number;
  } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const uploadImgInputRef = useRef<HTMLInputElement | null>(null);

  const selectedLayer = design.layers.find((l) => l.id === selectedId) ?? null;

  // Responsive preview scaling to keep full canvas framed cleanly inside 1440x900
  const maxDisplayW = 540;
  const maxDisplayH = 560;
  const scale = Math.min(maxDisplayW / design.width, maxDisplayH / design.height, 1);
  const displayW = Math.round(design.width * scale);
  const displayH = Math.round(design.height * scale);

  const showToast = (msg: string) => {
    setStatusNote(msg);
    window.setTimeout(() => {
      setStatusNote((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const activeChapter =
    chapters.find((c) => c.id === activeChapterId) ?? chapters[0];

  const totalWords = chapters.reduce(
    (sum, ch) =>
      sum +
      `${ch.title} ${ch.content}`
        .trim()
        .split(/\s+/)
        .filter(Boolean).length,
    0
  );

  const switchProductType = (nextType: ProductType) => {
    if (nextType === productType) return;
    if (nextType === 'ebook') {
      const nextChapters =
        design.ebookChapters && design.ebookChapters.length > 0
          ? design.ebookChapters
          : [
              {
                id: `ch-${Date.now()}-1`,
                title: 'Introduction',
                content:
                  'Welcome to this digital guide. Share your workflow, examples, and step-by-step advice for your buyers.',
              },
              {
                id: `ch-${Date.now()}-2`,
                title: 'Core Framework',
                content:
                  'Break down your process into clear steps that readers can apply right away.',
              },
            ];
      onChange({
        ...design,
        productType: 'ebook',
        category: 'eBook',
        width: 794,
        height: 1123,
        ebookChapters: nextChapters,
      });
      setActiveChapterId(nextChapters[0].id);
      return;
    }

    onChange({
      ...design,
      productType: nextType,
      category:
        design.category === 'eBook'
          ? nextType === 'poster'
            ? 'Festival Poster'
            : 'Instagram Post'
          : design.category,
      width: nextType === 'poster' && design.category === 'eBook' ? 1080 : design.width,
      height: nextType === 'poster' && design.category === 'eBook' ? 1350 : design.height,
    });
  };

  const updateChapter = (id: string, patch: Partial<EbookChapter>) => {
    const next = chapters.map((ch) => (ch.id === id ? { ...ch, ...patch } : ch));
    onChange({ ...design, productType: 'ebook', category: 'eBook', ebookChapters: next });
  };

  const addChapter = () => {
    const id = `ch-${Date.now()}`;
    const next: EbookChapter[] = [
      ...chapters,
      {
        id,
        title: `Chapter ${chapters.length + 1}`,
        content: '',
      },
    ];
    onChange({ ...design, productType: 'ebook', category: 'eBook', ebookChapters: next });
    setActiveChapterId(id);
  };

  const removeChapter = (id: string) => {
    if (chapters.length <= 1) return;
    const next = chapters.filter((ch) => ch.id !== id);
    onChange({ ...design, productType: 'ebook', category: 'eBook', ebookChapters: next });
    if (activeChapterId === id) {
      setActiveChapterId(next[0].id);
    }
  };

  const moveChapter = (id: string, dir: 'up' | 'down') => {
    const idx = chapters.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= chapters.length) return;
    const next = [...chapters];
    const temp = next[idx];
    next[idx] = next[swapIdx];
    next[swapIdx] = temp;
    onChange({ ...design, productType: 'ebook', category: 'eBook', ebookChapters: next });
  };

  const handleExportEbookPdf = async () => {
    setBusyExport(true);
    try {
      await downloadEbookAsPdf({
        title: design.title,
        author: design.author || 'Studio Creator',
        description: design.description || '',
        backgroundColor: design.backgroundColor,
        chapters,
      });
      showToast('eBook PDF downloaded.');
    } catch {
      showToast('Could not export eBook PDF.');
    } finally {
      setBusyExport(false);
    }
  };

  const updateLayer = (id: string, patch: Partial<CanvasLayer>) => {
    onChange({
      ...design,
      layers: design.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    });
  };

  const addTextLayer = () => {
    const id = `txt-${Date.now()}`;
    const next: CanvasLayer = {
      id,
      kind: 'text',
      name: 'New Heading',
      x: snapToGrid(Math.round(design.width * 0.12)),
      y: snapToGrid(Math.round(design.height * 0.22)),
      width: Math.round(design.width * 0.76),
      height: 80,
      rotation: 0,
      opacity: 1,
      visible: true,
      text: 'Edit this headline',
      fontFamily: 'Bricolage Grotesque',
      fontSize: 40,
      fontWeight: 700,
      color: '#FFFFFF',
      textAlign: 'left',
    };
    onChange({ ...design, layers: [...design.layers, next] });
    setSelectedId(id);
  };

  const addShapeLayer = (kind: 'rect' | 'circle') => {
    const id = `${kind}-${Date.now()}`;
    const size = kind === 'circle' ? 160 : 220;
    const next: CanvasLayer = {
      id,
      kind,
      name: kind === 'circle' ? 'Accent Circle' : 'Accent Panel',
      x: snapToGrid(Math.round((design.width - size) / 2)),
      y: snapToGrid(Math.round((design.height - 120) / 2)),
      width: size,
      height: kind === 'circle' ? size : 120,
      rotation: 0,
      opacity: 0.9,
      visible: true,
      fill: '#2563EB',
      borderRadius: kind === 'rect' ? 12 : 0,
    };
    onChange({ ...design, layers: [...design.layers, next] });
    setSelectedId(id);
  };

  const handleUploadImageLayer = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const id = `img-${Date.now()}`;
      const next: CanvasLayer = {
        id,
        kind: 'image',
        name: file.name.slice(0, 24),
        x: 60,
        y: 60,
        width: Math.min(320, Math.round(design.width * 0.55)),
        height: Math.min(320, Math.round(design.height * 0.45)),
        rotation: 0,
        opacity: 1,
        visible: true,
        src: dataUrl,
      };
      onChange({ ...design, layers: [...design.layers, next] });
      setSelectedId(id);
      showToast('Image added to canvas.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const removeLayer = (id: string) => {
    const remaining = design.layers.filter((l) => l.id !== id);
    onChange({ ...design, layers: remaining });
    setSelectedId(remaining[remaining.length - 1]?.id ?? null);
  };

  const reorder = (id: string, dir: 'up' | 'down') => {
    onChange({ ...design, layers: moveLayerOrder(design.layers, id, dir) });
  };

  const handlePointerDown = (e: React.PointerEvent, layer: CanvasLayer) => {
    e.stopPropagation();
    setSelectedId(layer.id);
    if (layer.locked) return;
    dragRef.current = {
      id: layer.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.x,
      origY: layer.y,
      scale,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const active = dragRef.current;
    if (!active) return;
    const dx = (e.clientX - active.startX) / active.scale;
    const dy = (e.clientY - active.startY) / active.scale;
    const target = design.layers.find((l) => l.id === active.id);
    if (!target) return;
    const snapped = clampLayerPosition(
      snapToGrid(active.origX + dx, 4),
      snapToGrid(active.origY + dy, 4),
      target.width,
      target.height,
      { width: design.width, height: design.height }
    );
    updateLayer(active.id, snapped);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleExportPng = async () => {
    setBusyExport(true);
    try {
      await downloadDesignAsPng(design);
      showToast('PNG downloaded at 2x resolution.');
    } catch {
      showToast('Could not export PNG. Try another image.');
    } finally {
      setBusyExport(false);
    }
  };

  const handleExportPdf = async () => {
    setBusyExport(true);
    try {
      await downloadDesignAsPdf(design);
      showToast('PDF downloaded.');
    } catch {
      showToast('Could not export PDF.');
    } finally {
      setBusyExport(false);
    }
  };

  const handleExportJson = () => {
    const json = serializeEditableDesign(design);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${design.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'design'}.kmartstyle.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Editable JSON exported.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = parseEditableDesign(String(reader.result ?? ''));
      if (!result.ok) {
        showToast(result.error);
        return;
      }
      onChange({
        ...design,
        ...result.data,
        id: `tpl-import-${Date.now()}`,
      });
      setSelectedId(result.data.layers[0]?.id ?? null);
      showToast(`Imported "${result.data.title}".`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSuggestCopy = async () => {
    if (!copyBrief.trim()) return;
    setCopyLoading(true);
    setCopyError(null);
    try {
      const res = await fetch('/api/copy-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: copyBrief, category: design.category }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate copy.');
      setCopyOptions(Array.isArray(data.options) ? data.options : []);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setCopyLoading(false);
    }
  };

  const handleGenerateImage = async () => {
    if (!imgPrompt.trim()) return;
    setImgLoading(true);
    setImgError(null);
    try {
      const res = await fetch('/api/media/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: imgPrompt,
          aspectRatio: design.width > design.height ? '16:9' : design.width < design.height ? '3:4' : '1:1',
          imageSize: imgSize,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image generation failed.');
      if (data.imageUrl) {
        onChange({ ...design, backgroundImage: data.imageUrl });
        showToast('Generated background applied.');
      }
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setImgLoading(false);
    }
  };

  const sellButtonLabel =
    productType === 'ebook'
      ? 'List eBook for Sale (INR)'
      : productType === 'poster'
        ? 'List Poster for Sale (INR)'
        : 'List Template for Sale (INR)';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[272px_1fr_296px] min-h-[calc(100vh-65px)]">
      {/* Left Rail: Mode Switcher & Tools */}
      <aside className="border-b lg:border-b-0 lg:border-r border-[#1E2638] bg-[#0D111A] p-4 flex flex-col gap-5">
        <div>
          <span className="block text-xs text-slate-400 mb-1.5">Create to sell</span>
          <div
            className="flex gap-1 p-1 bg-[#131926] rounded-lg"
            role="tablist"
            aria-label="Product creation mode"
          >
            {(
              [
                { id: 'poster', label: 'Poster' },
                { id: 'template', label: 'Template' },
                { id: 'ebook', label: 'eBook' },
              ] as const
            ).map((mode) => {
              const active = productType === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchProductType(mode.id)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="design-title-input" className="block text-xs text-slate-400 mb-1.5">
            {productType === 'ebook' ? 'eBook title' : 'Design title'}
          </label>
          <input
            id="design-title-input"
            type="text"
            value={design.title}
            onChange={(e) => onChange({ ...design, title: e.target.value })}
            className="w-full bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          />
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-400 tabular-nums">
            {productType === 'ebook' ? (
              <>
                <span>A4 PDF</span>
                <span aria-hidden="true">·</span>
                <span>{chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}</span>
              </>
            ) : (
              <>
                <span>{design.width} × {design.height} px</span>
                <span aria-hidden="true">·</span>
                <span>{design.layers.length} layers</span>
              </>
            )}
          </div>
        </div>

        {productType === 'ebook' ? (
          <>
            <div className="flex flex-col gap-3 text-xs">
              <label className="flex flex-col gap-1 text-slate-400">
                Author name
                <input
                  type="text"
                  value={design.author}
                  onChange={(e) => onChange({ ...design, author: e.target.value })}
                  className="bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-slate-400">
                Cover description
                <textarea
                  rows={2}
                  value={design.description}
                  onChange={(e) => onChange({ ...design, description: e.target.value })}
                  placeholder="Short pitch shown on cover and marketplace card"
                  className="bg-[#131926] border border-[#243047] rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Chapters</span>
                <button
                  type="button"
                  onClick={addChapter}
                  className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#161D2D] border border-[#26324A] hover:border-blue-500/60 text-xs text-slate-200 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Add Chapter
                </button>
              </div>
              <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[280px]">
                {chapters.map((ch, idx) => {
                  const isActive = ch.id === activeChapter?.id;
                  return (
                    <div
                      key={ch.id}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                        isActive
                          ? 'bg-blue-600/15 border-blue-500/60 text-white'
                          : 'bg-[#111724] border-transparent text-slate-300 hover:bg-[#172033]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveChapterId(ch.id)}
                        className="flex-1 text-left truncate tabular-nums"
                      >
                        {idx + 1}. {ch.title || 'Untitled Chapter'}
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Move ${ch.title} up`}
                          onClick={() => moveChapter(ch.id, 'up')}
                          className="p-1 text-slate-400 hover:text-white rounded"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${ch.title} down`}
                          onClick={() => moveChapter(ch.id, 'down')}
                          className="p-1 text-slate-400 hover:text-white rounded"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${ch.title}`}
                          disabled={chapters.length <= 1}
                          onClick={() => removeChapter(ch.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 disabled:opacity-30 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={addTextLayer}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#161D2D] border border-[#26324A] text-xs font-medium text-slate-200 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap"
          >
            <Type className="w-3.5 h-3.5" />
            Add Text
          </button>
          <button
            type="button"
            onClick={() => addShapeLayer('rect')}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#161D2D] border border-[#26324A] text-xs font-medium text-slate-200 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5" />
            Rectangle
          </button>
          <button
            type="button"
            onClick={() => addShapeLayer('circle')}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#161D2D] border border-[#26324A] text-xs font-medium text-slate-200 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap"
          >
            <Circle className="w-3.5 h-3.5" />
            Circle
          </button>
          <button
            type="button"
            onClick={() => uploadImgInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#161D2D] border border-[#26324A] text-xs font-medium text-slate-200 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Image
          </button>
          <input
            ref={uploadImgInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadImageLayer}
            className="hidden"
            aria-label="Upload image layer"
          />
        </div>

        {/* Segmented tab for Layers vs Copy & Backdrop tools */}
        <div className="flex gap-1 p-1 bg-[#131926] rounded-lg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeToolTab === 'layers'}
            onClick={() => setActiveToolTab('layers')}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeToolTab === 'layers'
                ? 'bg-[#222C42] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Layers
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeToolTab === 'assistant'}
            onClick={() => setActiveToolTab('assistant')}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeToolTab === 'assistant'
                ? 'bg-[#222C42] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Smart Tools
          </button>
        </div>

        {activeToolTab === 'layers' ? (
          <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[340px]">
            {[...design.layers].reverse().map((layer) => {
              const isSelected = layer.id === selectedId;
              return (
                <div
                  key={layer.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                    isSelected
                      ? 'bg-blue-600/15 border-blue-500/60 text-white'
                      : 'bg-[#111724] border-transparent text-slate-300 hover:bg-[#172033]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(layer.id)}
                    className="flex-1 text-left truncate"
                  >
                    {layer.name}
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Toggle visibility for ${layer.name}`}
                      onClick={() => updateLayer(layer.id, { visible: !layer.visible })}
                      className="p-1 text-slate-400 hover:text-white rounded"
                    >
                      {layer.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${layer.name} forward`}
                      onClick={() => reorder(layer.id, 'up')}
                      className="p-1 text-slate-400 hover:text-white rounded"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${layer.name} backward`}
                      onClick={() => reorder(layer.id, 'down')}
                      className="p-1 text-slate-400 hover:text-white rounded"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${layer.name}`}
                      onClick={() => removeLayer(layer.id)}
                      className="p-1 text-slate-400 hover:text-rose-400 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-5 text-xs">
            <div>
              <p className="text-slate-200 font-medium mb-2 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                Headline ideas
              </p>
              <textarea
                rows={2}
                value={copyBrief}
                onChange={(e) => setCopyBrief(e.target.value)}
                placeholder="e.g. Weekend monsoon sale 25% off"
                className="w-full bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                disabled={copyLoading || !copyBrief.trim()}
                onClick={handleSuggestCopy}
                className="mt-2 w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium transition-colors"
              >
                {copyLoading ? 'Writing...' : 'Suggest Headlines'}
              </button>
              {copyError && (
                <p className="mt-2 text-rose-300 leading-relaxed">{copyError}</p>
              )}
              {copyOptions.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-1.5">
                  {copyOptions.map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        if (selectedLayer?.kind === 'text') {
                          updateLayer(selectedLayer.id, { text: opt });
                          showToast('Headline applied.');
                        } else {
                          const id = `txt-${Date.now()}`;
                          onChange({
                            ...design,
                            layers: [
                              ...design.layers,
                              {
                                id,
                                kind: 'text',
                                name: 'Suggested Headline',
                                x: 56,
                                y: 140,
                                width: design.width - 112,
                                height: 100,
                                rotation: 0,
                                opacity: 1,
                                visible: true,
                                text: opt,
                                fontFamily: 'Bricolage Grotesque',
                                fontSize: 42,
                                fontWeight: 700,
                                color: '#FFFFFF',
                                textAlign: 'left',
                              },
                            ],
                          });
                          setSelectedId(id);
                        }
                      }}
                      className="text-left p-2 rounded-lg bg-[#141B2B] border border-[#243047] hover:border-blue-500/60 text-slate-200 transition-colors"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#1E2638]">
              <p className="text-slate-200 font-medium mb-1">
                High-res backdrop generator
              </p>
              <p className="text-slate-400 mb-2 leading-relaxed">
                Uses a billing-enabled key to generate 1K–4K backdrops.
              </p>
              <textarea
                rows={2}
                value={imgPrompt}
                onChange={(e) => setImgPrompt(e.target.value)}
                placeholder="Minimal indigo silk texture with soft gold rim light"
                className="w-full bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <div className="mt-2 flex gap-1.5">
                {(['1K', '2K', '4K'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setImgSize(sz)}
                    className={`flex-1 py-1.5 rounded-md border text-xs font-medium ${
                      imgSize === sz
                        ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                        : 'bg-[#131926] border-[#243047] text-slate-400'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={imgLoading || !imgPrompt.trim()}
                onClick={handleGenerateImage}
                className="mt-2 w-full py-2 px-3 rounded-lg bg-[#1A2438] hover:bg-[#23304A] border border-[#2C3A57] disabled:opacity-50 text-slate-100 font-medium transition-colors"
              >
                {imgLoading ? 'Generating...' : 'Generate Backdrop'}
              </button>
              {imgError && (
                <p className="mt-2 text-amber-300 leading-relaxed">{imgError}</p>
              )}
            </div>
          </div>
        )}

          </>
        )}

        {/* Export / Import controls */}
        <div className="mt-auto pt-4 border-t border-[#1E2638] flex flex-col gap-2">
          {productType === 'ebook' ? (
            <button
              type="button"
              disabled={busyExport}
              onClick={handleExportEbookPdf}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              {busyExport ? 'Building PDF...' : 'Export eBook PDF'}
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyExport}
                onClick={handleExportPng}
                className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                PNG
              </button>
              <button
                type="button"
                disabled={busyExport}
                onClick={handleExportPdf}
                className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-[#161D2D] border border-[#26324A] hover:border-blue-500/60 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                PDF
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="py-1.5 px-2 rounded-lg text-xs text-slate-300 hover:text-white border border-[#222B3F] hover:bg-[#151C2B] transition-colors whitespace-nowrap"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-xs text-slate-300 hover:text-white border border-[#222B3F] hover:bg-[#151C2B] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3 h-3" />
              Import JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
              aria-label="Import editable design JSON"
            />
          </div>
          <button
            type="button"
            onClick={onOpenPublish}
            className="w-full py-2 px-3 rounded-lg border border-blue-500/40 text-blue-300 hover:bg-blue-500/10 text-xs font-medium transition-colors whitespace-nowrap"
          >
            {sellButtonLabel}
          </button>
        </div>
      </aside>

      {/* Center Stage: eBook Composer or Drag-and-Drop Canvas */}
      <main
        className="relative bg-[#070A10] flex flex-col items-center justify-start lg:justify-center p-6 overflow-auto"
        onClick={() => setSelectedId(null)}
      >
        {statusNote && (
          <div
            role="status"
            className="mb-4 px-4 py-2 rounded-lg bg-[#142038] border border-blue-500/40 text-xs text-blue-100"
          >
            {statusNote}
          </div>
        )}

        {productType === 'ebook' ? (
          <div className="w-full max-w-2xl flex flex-col gap-5">
            {/* Cover preview card */}
            <div
              className="rounded-xl border border-[#232D42] p-8 shadow-2xl"
              style={{ backgroundColor: design.backgroundColor || '#0A1024' }}
            >
              <div className="flex items-center gap-2 text-xs text-blue-300 font-medium tracking-wide uppercase">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Digital eBook Preview</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold text-white leading-tight">
                {design.title || 'Untitled eBook'}
              </h2>
              <p className="mt-3 text-sm text-slate-300 leading-relaxed max-w-xl">
                {design.description || 'Add a cover description in the left panel to pitch your digital guide.'}
              </p>
              <p className="mt-6 text-xs text-slate-400">
                By {design.author || 'Studio Creator'}
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="tabular-nums">{chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="tabular-nums">{totalWords} words</span>
              </p>
            </div>

            {/* Active chapter editor page */}
            {activeChapter && (
              <div className="rounded-xl bg-white text-slate-900 p-8 shadow-2xl border border-slate-200">
                <div className="flex items-center justify-between gap-4 mb-4">
                  <span className="text-xs font-semibold uppercase tracking-wider text-blue-600 tabular-nums">
                    Chapter {chapters.findIndex((c) => c.id === activeChapter.id) + 1} of {chapters.length}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">
                    Page {chapters.findIndex((c) => c.id === activeChapter.id) + 2}
                  </span>
                </div>
                <input
                  type="text"
                  aria-label="Chapter title"
                  value={activeChapter.title}
                  onChange={(e) =>
                    updateChapter(activeChapter.id, { title: e.target.value })
                  }
                  placeholder="Chapter heading"
                  className="w-full font-display text-2xl font-bold text-slate-900 bg-transparent border-b border-slate-200 pb-3 focus:outline-none focus:border-blue-500"
                />
                <textarea
                  aria-label="Chapter content"
                  rows={10}
                  value={activeChapter.content}
                  onChange={(e) =>
                    updateChapter(activeChapter.id, { content: e.target.value })
                  }
                  placeholder="Write your chapter content here. Exported automatically to a formatted A4 PDF..."
                  className="mt-4 w-full text-sm text-slate-700 leading-relaxed bg-transparent resize-y focus:outline-none"
                />
              </div>
            )}
          </div>
        ) : (
          <>
            <div
              ref={stageRef}
              data-testid="studio-canvas"
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                width: `${displayW}px`,
                height: `${displayH}px`,
                backgroundColor: design.backgroundColor,
              }}
              className="relative rounded-md shadow-2xl overflow-hidden border border-[#232D42] select-none shrink-0"
            >
          {design.backgroundImage && (
            <img
              src={design.backgroundImage}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
          )}

          {design.layers.map((layer) => {
            if (!layer.visible) return null;
            const isSelected = layer.id === selectedId;
            const style: React.CSSProperties = {
              position: 'absolute',
              left: `${layer.x * scale}px`,
              top: `${layer.y * scale}px`,
              width: `${layer.width * scale}px`,
              height: layer.kind === 'text' ? 'auto' : `${layer.height * scale}px`,
              minHeight: `${layer.height * scale * 0.5}px`,
              opacity: layer.opacity,
              transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
              cursor: layer.locked ? 'default' : 'move',
              outline: isSelected ? '2px solid #3B82F6' : '1px solid transparent',
              outlineOffset: '3px',
            };

            if (layer.kind === 'rect') {
              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => handlePointerDown(e, layer)}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    ...style,
                    backgroundColor: layer.fill,
                    borderRadius: `${(layer.borderRadius ?? 0) * scale}px`,
                    border:
                      layer.stroke && layer.strokeWidth
                        ? `${Math.max(1, layer.strokeWidth * scale)}px solid ${layer.stroke}`
                        : undefined,
                  }}
                />
              );
            }

            if (layer.kind === 'circle') {
              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => handlePointerDown(e, layer)}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    ...style,
                    backgroundColor: layer.fill,
                    borderRadius: '9999px',
                  }}
                />
              );
            }

            if (layer.kind === 'image' && layer.src) {
              return (
                <img
                  key={layer.id}
                  src={layer.src}
                  alt={layer.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onPointerDown={(e) => handlePointerDown(e, layer)}
                  onClick={(e) => e.stopPropagation()}
                  style={{ ...style, objectFit: 'cover' }}
                />
              );
            }

            return (
              <div
                key={layer.id}
                onPointerDown={(e) => handlePointerDown(e, layer)}
                onClick={(e) => e.stopPropagation()}
                style={{
                  ...style,
                  fontFamily: `"${layer.fontFamily ?? 'DM Sans'}", system-ui, sans-serif`,
                  fontSize: `${(layer.fontSize ?? 28) * scale}px`,
                  fontWeight: layer.fontWeight ?? 600,
                  color: layer.color ?? '#FFFFFF',
                  textAlign: layer.textAlign ?? 'left',
                  letterSpacing: `${(layer.letterSpacing ?? 0) * scale}px`,
                  lineHeight: 1.24,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {layer.text}
              </div>
            );
          })}
        </div>

            <p className="mt-4 text-xs text-slate-400">
              Drag any element on the canvas to reposition. Select a layer to edit text, typography, or color.
            </p>
          </>
        )}
      </main>

      {/* Right Rail: Layer Inspector or eBook Publishing Summary */}
      <aside className="border-t lg:border-t-0 lg:border-l border-[#1E2638] bg-[#0D111A] p-4 flex flex-col gap-5 overflow-y-auto">
        {productType === 'ebook' ? (
          <>
            <div>
              <h2 className="text-sm font-semibold text-white mb-3">Cover & Format</h2>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Cover background
                <div className="h-9 flex items-center gap-2 bg-[#131926] border border-[#243047] rounded-lg px-2">
                  <input
                    type="color"
                    aria-label="eBook cover background color"
                    value={design.backgroundColor}
                    onChange={(e) =>
                      onChange({ ...design, backgroundColor: e.target.value })
                    }
                    className="w-5 h-5 rounded-sm cursor-pointer bg-transparent border-0 p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm"
                  />
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                    {design.backgroundColor}
                  </span>
                </div>
              </label>
            </div>

            <div className="pt-4 border-t border-[#1E2638] text-xs space-y-2.5 tabular-nums">
              <h2 className="text-sm font-semibold text-white mb-2">Publishing Summary</h2>
              <div className="flex justify-between text-slate-400">
                <span>Product type</span>
                <span className="text-slate-200">Digital eBook</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Export format</span>
                <span className="text-slate-200">A4 PDF</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Total pages</span>
                <span className="text-slate-200">{chapters.length + 1}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Chapters</span>
                <span className="text-slate-200">{chapters.length}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Word count</span>
                <span className="text-slate-200">{totalWords}</span>
              </div>
              <p className="pt-3 text-slate-400 leading-relaxed border-t border-[#1E2638]">
                Buyers unlock instant A4 PDF downloads after paying via UPI Direct or Razorpay. Manage payouts in Templates → Payments.
              </p>
              <button
                type="button"
                onClick={onOpenPublish}
                className="mt-2 w-full py-2.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors"
              >
                List eBook for Sale (INR)
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2 className="text-sm font-semibold text-white mb-3">Canvas</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="flex flex-col gap-1 text-slate-400">
                  Category
                  <select
                    value={design.category === 'eBook' ? 'Instagram Post' : design.category}
                    onChange={(e) =>
                      onChange({ ...design, category: e.target.value as TemplateCategory })
                    }
                    className="h-9 bg-[#131926] border border-[#243047] rounded-lg px-2.5 text-slate-100"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-slate-400">
                  Background
                  <div className="h-9 flex items-center gap-2 bg-[#131926] border border-[#243047] rounded-lg px-2">
                    <input
                      type="color"
                      aria-label="Canvas background color"
                      value={design.backgroundColor}
                      onChange={(e) =>
                        onChange({ ...design, backgroundColor: e.target.value })
                      }
                      className="w-5 h-5 rounded-sm cursor-pointer bg-transparent border-0 p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm"
                    />
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {design.backgroundColor}
                    </span>
                  </div>
                </label>
              </div>
              {design.backgroundImage && (
                <button
                  type="button"
                  onClick={() => onChange({ ...design, backgroundImage: undefined })}
                  className="mt-2 text-xs text-slate-400 hover:text-rose-300 transition-colors"
                >
                  Remove background photo
                </button>
              )}
            </div>

            <div className="pt-4 border-t border-[#1E2638]">
              <h2 className="text-sm font-semibold text-white mb-3">
                {selectedLayer ? selectedLayer.name : 'Inspector'}
              </h2>

          {!selectedLayer ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Click any text, shape, or image layer on the canvas to edit its properties.
            </p>
          ) : (
            <div className="flex flex-col gap-3.5 text-xs">
              {selectedLayer.kind === 'text' && (
                <>
                  <label className="flex flex-col gap-1 text-slate-400">
                    Text copy
                    <textarea
                      rows={3}
                      value={selectedLayer.text ?? ''}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { text: e.target.value })
                      }
                      className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-slate-400">
                    Font family
                    <select
                      value={selectedLayer.fontFamily ?? 'DM Sans'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { fontFamily: e.target.value })
                      }
                      className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-2 text-slate-100"
                    >
                      {AVAILABLE_FONTS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-slate-400">
                      Font size
                      <input
                        type="number"
                        min={10}
                        max={160}
                        value={selectedLayer.fontSize ?? 32}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            fontSize: Math.max(10, Number(e.target.value) || 12),
                          })
                        }
                        className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-slate-400">
                      Text color
                      <div className="h-9 flex items-center gap-2 bg-[#131926] border border-[#243047] rounded-lg px-2">
                        <input
                          type="color"
                          aria-label="Text color"
                          value={selectedLayer.color ?? '#FFFFFF'}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { color: e.target.value })
                          }
                          className="w-5 h-5 rounded-sm cursor-pointer bg-transparent border-0 p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm"
                        />
                        <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                          {selectedLayer.color ?? '#FFFFFF'}
                        </span>
                      </div>
                    </label>
                  </div>

                  <div>
                    <span className="block text-slate-400 mb-1.5">Alignment</span>
                    <div className="flex gap-1 p-1 bg-[#131926] rounded-lg">
                      {(['left', 'center', 'right'] as const).map((align) => (
                        <button
                          key={align}
                          type="button"
                          aria-label={`Align text ${align}`}
                          onClick={() => updateLayer(selectedLayer.id, { textAlign: align })}
                          className={`flex-1 flex items-center justify-center py-1.5 rounded-md transition-colors ${
                            selectedLayer.textAlign === align
                              ? 'bg-[#222C42] text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                          {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                          {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {(selectedLayer.kind === 'rect' || selectedLayer.kind === 'circle') && (
                <label className="flex flex-col gap-1 text-slate-400">
                  Fill color
                  <div className="h-9 flex items-center gap-2 bg-[#131926] border border-[#243047] rounded-lg px-2">
                    <input
                      type="color"
                      aria-label="Shape fill color"
                      value={selectedLayer.fill ?? '#2563EB'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { fill: e.target.value })
                      }
                      className="w-5 h-5 rounded-sm cursor-pointer bg-transparent border-0 p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-sm"
                    />
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {selectedLayer.fill ?? '#2563EB'}
                    </span>
                  </div>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-slate-400">
                  X
                  <input
                    type="number"
                    value={Math.round(selectedLayer.x)}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { x: Number(e.target.value) || 0 })
                    }
                    className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 text-slate-400">
                  Y
                  <input
                    type="number"
                    value={Math.round(selectedLayer.y)}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { y: Number(e.target.value) || 0 })
                    }
                    className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-slate-400">
                  Width
                  <input
                    type="number"
                    min={20}
                    value={Math.round(selectedLayer.width)}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        width: Math.max(20, Number(e.target.value) || 20),
                      })
                    }
                    className="bg-[#131926] border border-[#243047] rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 text-slate-400">
                  Opacity
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedLayer.opacity}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { opacity: Number(e.target.value) })
                    }
                    className="mt-2 accent-blue-500"
                  />
                </label>
              </div>
            </div>
          )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
