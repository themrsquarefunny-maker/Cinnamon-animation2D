import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileJson, Film, Image } from 'lucide-react';

export const EXPORT_ACTION_EVENT = 'cinnamon:export-action';
export const EXPORT_CLOSE_EVENT = 'cinnamon:export-close';
export const EXPORT_PROGRESS_EVENT = 'cinnamon:export-progress';

type ExportAction = 'project' | 'image' | 'video';
type MenuPosition = { top: number; left: number };

const MENU_WIDTH = 248;
const MENU_HEIGHT = 190;
const VIEWPORT_GUTTER = 8;

const actions: Array<{ id: ExportAction; elementId: string; title: string; description: string; icon: typeof FileJson }> = [
  { id: 'project', elementId: 'exportProjectBtn', title: 'Exportar proyecto', description: 'Proyecto editable · .cinnamon.json', icon: FileJson },
  { id: 'image', elementId: 'exportPngBtn', title: 'Exportar imagen', description: 'Fotograma actual · PNG', icon: Image },
  { id: 'video', elementId: 'exportMp4Btn', title: 'Exportar vídeo', description: 'Animación completa · MP4', icon: Film },
];

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

/**
 * The legacy top bar scrolls horizontally on small screens. A menu rendered as
 * its descendant is clipped by that scroll container even with a high z-index.
 * Portalling the menu to body keeps it visible without giving up the scrolling
 * toolbar or changing any of the existing export engine actions.
 */
export function ExportMenu() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState<MenuPosition>({ top: VIEWPORT_GUTTER, left: VIEWPORT_GUTTER });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || MENU_WIDTH + VIEWPORT_GUTTER * 2;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 720;
    const maximumLeft = Math.max(VIEWPORT_GUTTER, viewportWidth - MENU_WIDTH - VIEWPORT_GUTTER);
    const preferredLeft = rect.right - MENU_WIDTH;
    const left = clamp(Number.isFinite(preferredLeft) ? preferredLeft : viewportWidth - MENU_WIDTH - VIEWPORT_GUTTER, VIEWPORT_GUTTER, maximumLeft);
    const below = rect.bottom + VIEWPORT_GUTTER;
    const above = rect.top - MENU_HEIGHT - VIEWPORT_GUTTER;
    const top = below + MENU_HEIGHT <= viewportHeight - VIEWPORT_GUTTER
      ? below
      : Math.max(VIEWPORT_GUTTER, above);
    setPosition({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const frame = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    const onClose = () => close();
    const onProgress = (event: Event) => setBusy(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(EXPORT_CLOSE_EVENT, onClose);
    window.addEventListener(EXPORT_PROGRESS_EVENT, onProgress);
    return () => {
      window.removeEventListener(EXPORT_CLOSE_EVENT, onClose);
      window.removeEventListener(EXPORT_PROGRESS_EVENT, onProgress);
    };
  }, [close]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  const runAction = (action: ExportAction) => {
    if (busy) return;
    close();
    window.dispatchEvent(new CustomEvent<ExportAction>(EXPORT_ACTION_EVENT, { detail: action }));
  };

  const menu = (
    <div
      ref={menuRef}
      className="export-menu export-menu-portal fixed z-[100] rounded-[9px] border border-[#41424d] bg-[#202127] p-[5px] shadow-[0_14px_42px_#0009]"
      id="exportMenu"
      role="menu"
      aria-label="Opciones de exportación"
      hidden={!open}
      style={{ position: 'fixed', top: position.top, left: position.left, width: MENU_WIDTH }}
    >
      {actions.map(({ id, elementId, title, description, icon: Icon }) => (
        <button
          type="button"
          id={elementId}
          key={id}
          role="menuitem"
          disabled={busy}
          className="flex min-h-12 w-full flex-wrap items-center gap-[9px] rounded-[6px] border-0 bg-transparent px-[10px] py-2 text-left text-[#d9d8df] hover:bg-[#30313a] hover:text-white disabled:cursor-progress disabled:opacity-55"
          onClick={() => runAction(id)}
        >
          <Icon size={17} className="w-5 shrink-0 text-[#f28a70]" aria-hidden="true" />
          <strong className="flex-1 text-[11px] font-semibold">{title}</strong>
          <small className="ml-[29px] -mt-1 w-full text-[9px] text-[#92939c]">{description}</small>
        </button>
      ))}
    </div>
  );

  return (
    <div className="export-menu-wrap relative">
      <button
        ref={buttonRef}
        type="button"
        className="button button-primary"
        id="exportBtn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="exportMenu"
        disabled={busy}
        onClick={() => {
          if (busy) return;
          setOpen((value) => !value);
        }}
      >
        <Download size={16} aria-hidden="true" />
        <span>Exportar</span>
      </button>
      {createPortal(menu, document.body)}
    </div>
  );
}
