/** Decorative: the name is always written next to it. */
export function Face({ src, size, className = "" }: { src: string | null | undefined; size: number; className?: string }) {
  // Private pictures skip the image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" loading="lazy" width={size} height={size} draggable={false} className={`shrink-0 rounded-full bg-moss object-cover ${className}`} style={{ width: size, height: size }} /> : null;
}
