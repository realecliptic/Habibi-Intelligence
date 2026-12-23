import * as Lucide from 'lucide-react';
import { createContext, useContext, type ComponentType, type SVGProps } from 'react';

export type IconWeight = 'regular' | 'bold' | 'fill' | 'duotone' | 'light';
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref' | 'name'> & { size?: number; weight?: IconWeight };
export type AppIcon = ComponentType<IconProps>;

/**
 * The installed app supplies its own Phosphor renderer here. Browser tabs and desktop installs leave it empty and
 * keep Lucide, so the extra drawings are only ever downloaded by the installed app.
 */
export const IconSet = createContext<ComponentType<IconProps & { name: string }> | null>(null);

/** Icons that point along the reading direction, so they turn around in right-to-left languages. */
const directional = new Set(['ArrowRight', 'ArrowUpRight', 'ChevronLeft', 'ChevronRight', 'LogIn', 'LogOut', 'PanelLeftClose', 'PanelLeftOpen']);

function adapt(name: string, Base: Lucide.LucideIcon): AppIcon {
  return function Icon({ weight, ...given }: IconProps) {
    const Glyph = useContext(IconSet);
    const props = directional.has(name) ? { ...given, className: ['icon-directional', given.className].filter(Boolean).join(' ') } : given;
    return Glyph ? <Glyph name={name} weight={weight} {...props} /> : <Base {...props} />;
  };
}

export const Accessibility = adapt('Accessibility', Lucide.Accessibility);
export const Activity = adapt('Activity', Lucide.Activity);
export const Archive = adapt('Archive', Lucide.Archive);
export const ArchiveRestore = adapt('ArchiveRestore', Lucide.ArchiveRestore);
export const ArrowDown = adapt('ArrowDown', Lucide.ArrowDown);
export const ArrowRight = adapt('ArrowRight', Lucide.ArrowRight);
export const ArrowUp = adapt('ArrowUp', Lucide.ArrowUp);
export const ArrowUpRight = adapt('ArrowUpRight', Lucide.ArrowUpRight);
export const Bell = adapt('Bell', Lucide.Bell);
export const BookOpen = adapt('BookOpen', Lucide.BookOpen);
export const Brain = adapt('Brain', Lucide.Brain);
export const Briefcase = adapt('Briefcase', Lucide.Briefcase);
export const CalendarDays = adapt('CalendarDays', Lucide.CalendarDays);
export const Camera = adapt('Camera', Lucide.Camera);
export const Check = adapt('Check', Lucide.Check);
export const ChevronDown = adapt('ChevronDown', Lucide.ChevronDown);
export const ChevronLeft = adapt('ChevronLeft', Lucide.ChevronLeft);
export const ChevronRight = adapt('ChevronRight', Lucide.ChevronRight);
export const CircleAlert = adapt('CircleAlert', Lucide.CircleAlert);
export const CircleHelp = adapt('CircleHelp', Lucide.CircleHelp);
export const Clock3 = adapt('Clock3', Lucide.Clock3);
export const Cloud = adapt('Cloud', Lucide.Cloud);
export const CloudDrizzle = adapt('CloudDrizzle', Lucide.CloudDrizzle);
export const CloudFog = adapt('CloudFog', Lucide.CloudFog);
export const CloudLightning = adapt('CloudLightning', Lucide.CloudLightning);
export const CloudMoon = adapt('CloudMoon', Lucide.CloudMoon);
export const CloudRain = adapt('CloudRain', Lucide.CloudRain);
export const CloudSnow = adapt('CloudSnow', Lucide.CloudSnow);
export const CloudSun = adapt('CloudSun', Lucide.CloudSun);
export const Code = adapt('Code', Lucide.Code);
export const Compass = adapt('Compass', Lucide.Compass);
export const Copy = adapt('Copy', Lucide.Copy);
export const DoorOpen = adapt('DoorOpen', Lucide.DoorOpen);
export const Download = adapt('Download', Lucide.Download);
export const Droplets = adapt('Droplets', Lucide.Droplets);
export const Ellipsis = adapt('Ellipsis', Lucide.Ellipsis);
export const EyeOff = adapt('EyeOff', Lucide.EyeOff);
export const ExternalLink = adapt('ExternalLink', Lucide.ExternalLink);
export const FilePlus = adapt('FilePlus', Lucide.FilePlus);
export const FileText = adapt('FileText', Lucide.FileText);
export const Folder = adapt('Folder', Lucide.Folder);
export const GitBranch = adapt('GitBranch', Lucide.GitBranch);
export const Globe = adapt('Globe', Lucide.Globe);
export const GraduationCap = adapt('GraduationCap', Lucide.GraduationCap);
export const HardDrive = adapt('HardDrive', Lucide.HardDrive);
export const Heart = adapt('Heart', Lucide.Heart);
export const Image = adapt('Picture', Lucide.Image);
export const ImagePlus = adapt('ImagePlus', Lucide.ImagePlus);
export const Images = adapt('Images', Lucide.Images);
export const Info = adapt('Info', Lucide.Info);
export const KeyRound = adapt('KeyRound', Lucide.KeyRound);
export const Languages = adapt('Languages', Lucide.Languages);
export const LayoutDashboard = adapt('LayoutDashboard', Lucide.LayoutDashboard);
export const Link2 = adapt('Link2', Lucide.Link2);
export const ListChecks = adapt('ListChecks', Lucide.ListChecks);
export const Lock = adapt('Lock', Lucide.Lock);
export const LockKeyhole = adapt('LockKeyhole', Lucide.LockKeyhole);
export const LogIn = adapt('LogIn', Lucide.LogIn);
export const LogOut = adapt('LogOut', Lucide.LogOut);
export const MapIcon = adapt('Map', Lucide.Map);
export const MapPin = adapt('MapPin', Lucide.MapPin);
export const Maximize = adapt('Maximize', Lucide.Maximize);
export const Megaphone = adapt('Megaphone', Lucide.Megaphone);
export const Menu = adapt('Menu', Lucide.Menu);
export const MessageSquare = adapt('MessageSquare', Lucide.MessageSquare);
export const MessageSquareText = adapt('MessageSquareText', Lucide.MessageSquareText);
export const Mic = adapt('Mic', Lucide.Mic);
export const Moon = adapt('Moon', Lucide.Moon);
export const PanelLeftClose = adapt('PanelLeftClose', Lucide.PanelLeftClose);
export const PanelLeftOpen = adapt('PanelLeftOpen', Lucide.PanelLeftOpen);
export const Paperclip = adapt('Paperclip', Lucide.Paperclip);
export const PenLine = adapt('PenLine', Lucide.PenLine);
export const Pencil = adapt('Pencil', Lucide.Pencil);
export const Pin = adapt('Pin', Lucide.Pin);
export const PinOff = adapt('PinOff', Lucide.PinOff);
export const Plug = adapt('Plug', Lucide.Plug);
export const Plus = adapt('Plus', Lucide.Plus);
export const RefreshCw = adapt('RefreshCw', Lucide.RefreshCw);
export const RotateCcw = adapt('RotateCcw', Lucide.RotateCcw);
export const RotateCw = adapt('RotateCw', Lucide.RotateCw);
export const Scale = adapt('Scale', Lucide.Scale);
export const Search = adapt('Search', Lucide.Search);
export const Settings2 = adapt('Settings2', Lucide.Settings2);
export const Share2 = adapt('Share2', Lucide.Share2);
export const ShieldCheck = adapt('ShieldCheck', Lucide.ShieldCheck);
export const Smartphone = adapt('Smartphone', Lucide.Smartphone);
export const Smile = adapt('Smile', Lucide.Smile);
export const Snowflake = adapt('Snowflake', Lucide.Snowflake);
export const Sparkles = adapt('Sparkles', Lucide.Sparkles);
export const Square = adapt('Square', Lucide.Square);
export const SquarePen = adapt('SquarePen', Lucide.SquarePen);
export const Navigation = adapt('Navigation', Lucide.Navigation);
export const Phone = adapt('Phone', Lucide.Phone);
export const Star = adapt('Star', Lucide.Star);
export const Sun = adapt('Sun', Lucide.Sun);
export const Sunrise = adapt('Sunrise', Lucide.Sunrise);
export const Sunset = adapt('Sunset', Lucide.Sunset);
export const ThumbsDown = adapt('ThumbsDown', Lucide.ThumbsDown);
export const ThumbsUp = adapt('ThumbsUp', Lucide.ThumbsUp);
export const Timer = adapt('Timer', Lucide.Timer);
export const Trash2 = adapt('Trash2', Lucide.Trash2);
export const Upload = adapt('Upload', Lucide.Upload);
export const UserRound = adapt('UserRound', Lucide.UserRound);
export const Users = adapt('Users', Lucide.Users);
export const UsersRound = adapt('UsersRound', Lucide.UsersRound);
export const Volume2 = adapt('Volume2', Lucide.Volume2);
export const Wind = adapt('Wind', Lucide.Wind);
export const X = adapt('X', Lucide.X);
