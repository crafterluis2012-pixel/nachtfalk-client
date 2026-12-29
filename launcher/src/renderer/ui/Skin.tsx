import { useEffect, useRef, type ReactNode } from 'react';
import { UserRound } from 'lucide-react';

type Part = [sx: number, sy: number, w: number, h: number, dx: number, dy: number, mirror?: boolean];

function useSkin(skin: string | undefined, draw: (ctx: CanvasRenderingContext2D, img: HTMLImageElement) => void, deps: unknown[]): React.RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!skin) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const canvas = ref.current, ctx = canvas?.getContext('2d');
      if (!live || !canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      draw(ctx, img);
    };
    img.src = skin;
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skin, ...deps]);
  return ref;
}

export function Face({ skin, size }: { skin?: string; size: number }): ReactNode {
  const ref = useSkin(skin, (ctx, img) => {
    ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
    ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
  }, []);
  if (!skin) return <span className="face face-empty" style={{ width: size, height: size }}><UserRound size={size * 0.55} /></span>;
  return <canvas ref={ref} className="face" width={8} height={8} style={{ width: size, height: size }} />;
}

/** Vorderansicht des Skins mit beiden Ebenen; versteht auch das alte 64×32-Format. */
export function Body({ skin, slim, height }: { skin: string; slim: boolean; height: number }): ReactNode {
  const ref = useSkin(skin, (ctx, img) => {
    const legacy = img.height < 64;
    const arm = slim && !legacy ? 3 : 4;
    const parts: Part[] = [
      [8, 8, 8, 8, 4, 0], [20, 20, 8, 12, 4, 8],
      [44, 20, arm, 12, 4 - arm, 8], legacy ? [44, 20, arm, 12, 12, 8, true] : [36, 52, arm, 12, 12, 8],
      [4, 20, 4, 12, 4, 20], legacy ? [4, 20, 4, 12, 8, 20, true] : [20, 52, 4, 12, 8, 20],
      [40, 8, 8, 8, 4, 0],
    ];
    if (!legacy) parts.push([20, 36, 8, 12, 4, 8], [44, 36, arm, 12, 4 - arm, 8], [52, 52, arm, 12, 12, 8], [4, 36, 4, 12, 4, 20], [4, 52, 4, 12, 8, 20]);
    for (const [sx, sy, w, h, dx, dy, mirror] of parts) {
      ctx.save();
      if (mirror) { ctx.translate(dx * 2 + w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
      ctx.restore();
    }
  }, [slim]);
  return <canvas ref={ref} className="body-skin" width={16} height={32} style={{ height, width: height / 2 }} role="img" aria-label="Dein Skin" />;
}
