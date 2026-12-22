import { useId, useRef } from 'react';

/**
 * The orbital symbol from habibi-intelligence-mark.svg, drawn inline so it can take the chosen accent colour.
 * A lively mark lets light pass through once when it appears and again when touched, then rests.
 */
export function BrandMark({ size = 44, className = '', lively = false }: { size?: number; className?: string; lively?: boolean }) {
  const gradient = useId();
  const mark = useRef<SVGSVGElement>(null);
  return <svg ref={mark} className={`brand-mark${lively ? ' is-lively' : ''} ${className}`}
    onPointerDown={lively ? () => {
      for (const animation of mark.current?.getAnimations?.({ subtree: true }) ?? []) {
        if (!(animation instanceof CSSAnimation) || animation.animationName === 'mark-in') continue;
        animation.cancel();
        animation.play();
      }
    } : undefined} width={size} height={Math.round(size * 157 / 168)} viewBox="0 0 168 157" fill="none" aria-hidden="true">
    <path stroke={`url(#${gradient})`} strokeWidth="15.625" strokeLinecap="round" strokeLinejoin="round"
      d="M111.066 107.67C112.483 106.005 113.829 104.247 115.094 102.405C122.486 91.2537 126.298 78.0748 125.702 65.7307C125.106 53.3866 120.149 42.8744 111.909 36.4772C103.669 30.0801 92.8111 28.3148 81.6934 31.5647C70.5758 34.8147 60.0965 42.8174 52.5317 53.8346C45.1395 64.9858 41.3276 78.1647 41.9239 90.5088C42.5203 102.853 47.4768 113.365 55.7168 119.762C63.9568 126.159 74.8149 127.925 85.9325 124.675C95.1913 121.968 104.007 115.965 111.066 107.67ZM115.094 102.405C113.781 104.205 112.438 105.961 111.066 107.67M52.5317 53.8346C65.55 35.9767 81.6103 22.444 97.7614 15.7212C113.912 8.99838 129.07 9.53777 140.449 17.2402C151.829 24.9427 158.666 39.291 159.704 57.6491C160.743 76.0072 155.913 97.1422 146.102 117.171M111.066 107.67C98.8379 122.91 84.3943 134.451 69.878 140.488C53.7334 147.204 38.5824 146.661 27.2068 138.96C15.8313 131.26 8.99462 116.918 7.95213 98.5685C6.90963 80.2188 11.7313 59.0927 21.5317 39.069M122.867 148.438H122.946M44.7424 7.8125H44.8206M91.6174 78.125C91.6174 82.4397 88.1197 85.9375 83.8049 85.9375C79.4902 85.9375 75.9924 82.4397 75.9924 78.125C75.9924 73.8103 79.4902 70.3125 83.8049 70.3125C88.1197 70.3125 91.6174 73.8103 91.6174 78.125Z" />
    <defs><linearGradient id={gradient} x1="52" y1="4" x2="116" y2="153" gradientUnits="userSpaceOnUse">
      <stop className="mark-light" /><stop className="mark-middle" offset=".52" /><stop className="mark-deep" offset="1" />
    </linearGradient></defs>
  </svg>;
}
