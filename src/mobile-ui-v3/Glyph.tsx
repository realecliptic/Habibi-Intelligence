import type { IconProps } from '../icons';
import { phosphor } from './phosphor';

const keys = { regular: 'r', bold: 'b', fill: 'f', duotone: 'd', light: 'l' } as const;

/**
 * Draws one Phosphor icon. Regular suits navigation and lists, fill marks something active, duotone adds context
 * such as the weather, light is for large weather symbols, and bold keeps chevrons, ticks and other small marks clear.
 */
export function Glyph({ name, weight, size = 20, className, strokeWidth, fill, ...props }: IconProps & { name: string }) {
  const icon = phosphor[name];
  if (!icon) return null;
  const paths = (weight && icon[keys[weight]]) ?? icon[icon.base]!;
  const tinted = (paths === icon.d || paths === icon.l) && paths.length > 1;
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 256 256" fill="currentColor"
    className={`glyph${className ? ' ' + className : ''}`} aria-hidden={props['aria-label'] ? undefined : true} {...props}>
    {paths.map((d, index) => <path key={index} d={d} opacity={tinted && index === 0 ? .24 : undefined} />)}
  </svg>;
}
