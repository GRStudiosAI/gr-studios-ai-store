import { GR_API_BASE } from '../config/api';
import React, { useState, useEffect, useRef } from 'react';
import { Shield, Lock, AlertTriangle, EyeOff } from 'lucide-react';
import { cn } from '../lib/utils';

interface ProtectedMerchImageProps {
  src: string;
  alt?: string;
  className?: string;
  imageClassName?: string;
  aspectRatio?: string;
  objectFit?: 'cover' | 'contain' | 'fill' | 'none';
  width?: number;
  showBadge?: boolean;
  watermarkText?: string;
  useCanvas?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  priority?: boolean;
}

export const getProtectedImageUrl = (rawUrl: string, targetWidth: number = 800): string => {
  if (!rawUrl) return '';
  // If it's already proxied or a blob/data URL, return as is
  if (rawUrl.startsWith((GR_API_BASE + '/store/api/media/protected')) || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  // Convert to protected proxy URL
  return `${GR_API_BASE}/store/api/media/protected?url=${encodeURIComponent(rawUrl)}&w=${targetWidth}`;
};

export const ProtectedMerchImage: React.FC<ProtectedMerchImageProps> = ({
  src,
  alt = 'GR Studios AI Merchandise',
  className = '',
  imageClassName = '',
  aspectRatio = 'aspect-square',
  objectFit = 'cover',
  width = 800,
  showBadge = false,
  watermarkText = 'GR STUDIOS AI • PROTECTED MERCHANDISE',
  useCanvas = false,
  onClick,
  priority = false,
}) => {
  const [isProtectedNoticeVisible, setIsProtectedNoticeVisible] = useState(false);
  const [isScreenCaptured, setIsScreenCaptured] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const noticeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const protectedUrl = getProtectedImageUrl(src, width);

  // Trigger protected notice feedback
  const triggerNotice = (reason: string = 'RIGHT_CLICK_BLOCKED') => {
    setIsProtectedNoticeVisible(true);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setIsProtectedNoticeVisible(false);
    }, 2200);
  };

  // Prevent Keyboard Shortcuts (PrintScreen, Cmd+S, Ctrl+S, Cmd+P, Ctrl+P)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // PrintScreen key
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        setIsScreenCaptured(true);
        triggerNotice('SCREENSHOT_ATTEMPT');
        setTimeout(() => setIsScreenCaptured(false), 2500);
      }
      // Save shortcut (Ctrl+S / Cmd+S)
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        triggerNotice('SAVE_SHORTCUT_BLOCKED');
      }
      // Print shortcut (Ctrl+P / Cmd+P)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        triggerNotice('PRINT_SHORTCUT_BLOCKED');
      }
    };

    // Hide/blur on window blur or tab switch during screen snippet
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsScreenCaptured(true);
      } else {
        setTimeout(() => setIsScreenCaptured(false), 800);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Optional Canvas Rendering Mode
  useEffect(() => {
    if (!useCanvas || !canvasRef.current || !protectedUrl) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = protectedUrl;

    img.onload = () => {
      canvas.width = img.naturalWidth || 800;
      canvas.height = img.naturalHeight || 800;

      // Draw image
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      // Draw Client-Side Canvas Security Overlay
      const fontSize = Math.max(14, Math.floor(canvas.width / 28));
      ctx.save();
      ctx.rotate((-20 * Math.PI) / 180);
      ctx.font = `900 ${fontSize}px sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.lineWidth = 1;

      for (let y = -canvas.height; y < canvas.height * 2; y += fontSize * 5) {
        for (let x = -canvas.width; x < canvas.width * 2; x += fontSize * 18) {
          ctx.strokeText(`🔒 ${watermarkText}`, x, y);
          ctx.fillText(`🔒 ${watermarkText}`, x, y);
        }
      }
      ctx.restore();

      setImageLoaded(true);
    };
  }, [useCanvas, protectedUrl, watermarkText]);

  // Handle Container Right Click / Context Menu
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    triggerNotice('RIGHT_CLICK_BLOCKED');
    return false;
  };

  // Handle Drag Start
  const handleDragStart = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    triggerNotice('DRAG_BLOCKED');
    return false;
  };

  return (
    <div
      className={cn(
        'protected-merch-container relative overflow-hidden select-none bg-zinc-950/80 group',
        aspectRatio,
        className
      )}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onClick={onClick}
      style={{
        WebkitUserSelect: 'none',
        MozUserSelect: 'none',
        msUserSelect: 'none',
        userSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
    >
      {/* Skeleton Loading State */}
      {!imageLoaded && (
        <div className="absolute inset-0 bg-zinc-900 animate-pulse flex items-center justify-center z-0">
          <Shield className="w-8 h-8 text-zinc-700 animate-spin" />
        </div>
      )}

      {/* Render Canvas or Image */}
      {useCanvas ? (
        <canvas
          ref={canvasRef}
          className={cn(
            'w-full h-full pointer-events-none select-none transition-all duration-300',
            objectFit === 'cover' && 'object-cover',
            objectFit === 'contain' && 'object-contain',
            isScreenCaptured && 'blur-xl scale-105 opacity-30',
            imageClassName
          )}
        />
      ) : (
        <img
          src={protectedUrl}
          alt={alt}
          draggable={false}
          loading={priority ? 'eager' : 'lazy'}
          onLoad={() => setImageLoaded(true)}
          className={cn(
            'w-full h-full pointer-events-none select-none transition-all duration-300',
            objectFit === 'cover' && 'object-cover',
            objectFit === 'contain' && 'object-contain',
            isScreenCaptured && 'blur-xl scale-105 opacity-30',
            imageClassName
          )}
          style={{
            WebkitUserSelect: 'none',
            userSelect: 'none',
            WebkitTouchCallout: 'none',
          } as React.CSSProperties}
        />
      )}

      {/* Transparent Protective Click/Touch Mask & Overlay */}
      <div
        className="absolute inset-0 z-10 cursor-pointer bg-transparent pointer-events-auto select-none"
        onContextMenu={handleContextMenu}
        onDragStart={handleDragStart}
        onTouchStart={(e) => {
          // Prevent long press save popup on mobile devices
          if (e.touches.length > 1) {
            e.preventDefault();
          }
        }}
      />

      {/* Watermark Diagonal Overlay Badge (DOM Layer) */}
      <div className="absolute inset-0 z-15 pointer-events-none opacity-25 group-hover:opacity-40 transition-opacity flex items-center justify-center overflow-hidden">
        <div className="transform -rotate-25 whitespace-nowrap text-[11px] font-black uppercase tracking-widest text-white/40 border-y border-white/10 py-1 px-12 bg-black/30 backdrop-blur-[1px]">
          🔒 GR STUDIOS AI • PROTECTED MERCHANDISE • PAID CONTENT ONLY
        </div>
      </div>

      {/* Top Security Badge indicator */}
      {showBadge && (
        <div className="absolute top-2 left-2 z-20 flex items-center gap-1.5 bg-black/85 backdrop-blur-md border border-neon-red/40 px-2 py-1 rounded text-[9px] font-mono text-neon-red shadow-lg pointer-events-none">
          <Shield className="w-3 h-3 text-neon-red animate-pulse" />
          <span>PROTECTED_ASSET</span>
        </div>
      )}

      {/* Screen Capture / Blur Shield */}
      {isScreenCaptured && (
        <div className="absolute inset-0 z-30 bg-black/95 backdrop-blur-2xl flex flex-col items-center justify-center p-4 text-center">
          <EyeOff className="w-10 h-10 text-neon-red mb-2 animate-bounce" />
          <p className="text-xs font-mono font-bold text-neon-red uppercase tracking-wider">
            CAPTURED_CONTENT_RESTRICTED
          </p>
          <p className="text-[10px] font-mono text-zinc-400 mt-1 max-w-xs">
            GR Studios AI merchandise artwork is protected paid content. Screen recording & capture prohibited.
          </p>
        </div>
      )}

      {/* Right-click / Copy Protection Alert Toast */}
      {isProtectedNoticeVisible && (
        <div className="absolute inset-x-2 bottom-2 z-40 bg-zinc-950/95 border border-neon-red/80 shadow-2xl p-2.5 rounded flex items-center gap-2 text-left animate-in fade-in slide-in-from-bottom-2 duration-200 pointer-events-none">
          <div className="p-1.5 bg-neon-red/20 rounded text-neon-red shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-mono font-black text-neon-red uppercase tracking-wide">
              PROTECTED_MERCHANDISE_ASSET
            </p>
            <p className="text-[9px] font-mono text-zinc-300 truncate">
              Direct download & copy restricted. Purchase required for master file.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
