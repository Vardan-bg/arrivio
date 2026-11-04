// Central Lucide icon registry.
//
// Metro does not tree-shake the package's barrel export
// (`lucide-react-native`), so importing a single icon from it pulled the whole
// icon set (~1.6 MB) into the web entry bundle. Import per-icon subpaths here
// and use this module from app code instead. The package's subpath export
// (`./icons/*`) is already declared in its package.json.
//
// This file is the only place that knows the icon module paths; add new icons
// here rather than importing the barrel in a screen.
import Activity from 'lucide-react-native/icons/activity';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import BarChart3 from 'lucide-react-native/icons/chart-column';
import Bell from 'lucide-react-native/icons/bell';
import Bookmark from 'lucide-react-native/icons/bookmark';
import BriefcaseBusiness from 'lucide-react-native/icons/briefcase-business';
import Building2 from 'lucide-react-native/icons/building-complex';
import CalendarSearch from 'lucide-react-native/icons/calendar-search';
import Cat from 'lucide-react-native/icons/cat';
import Check from 'lucide-react-native/icons/check';
import CheckCircle2 from 'lucide-react-native/icons/circle-check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import Clock3 from 'lucide-react-native/icons/clock-3';
import Compass from 'lucide-react-native/icons/compass';
import CreditCard from 'lucide-react-native/icons/credit-card';
import Download from 'lucide-react-native/icons/download';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';
import Globe2 from 'lucide-react-native/icons/earth';
import Home from 'lucide-react-native/icons/house';
import Info from 'lucide-react-native/icons/info';
import Languages from 'lucide-react-native/icons/languages';
import LayoutGrid from 'lucide-react-native/icons/layout-grid';
import LifeBuoy from 'lucide-react-native/icons/life-buoy';
import Link2 from 'lucide-react-native/icons/link-2';
import List from 'lucide-react-native/icons/list';
import LogOut from 'lucide-react-native/icons/log-out';
import Mail from 'lucide-react-native/icons/mail';
import Maximize2 from 'lucide-react-native/icons/maximize-2';
import Megaphone from 'lucide-react-native/icons/megaphone';
import MessageCircle from 'lucide-react-native/icons/message-circle';
import Minimize2 from 'lucide-react-native/icons/minimize-2';
import Minus from 'lucide-react-native/icons/minus';
import Monitor from 'lucide-react-native/icons/monitor';
import Moon from 'lucide-react-native/icons/moon';
import MoreHorizontal from 'lucide-react-native/icons/ellipsis';
import Pause from 'lucide-react-native/icons/pause';
import Pencil from 'lucide-react-native/icons/pencil';
import Play from 'lucide-react-native/icons/play';
import Plus from 'lucide-react-native/icons/plus';
import Printer from 'lucide-react-native/icons/printer';
import QrCode from 'lucide-react-native/icons/qr-code';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Save from 'lucide-react-native/icons/save';
import Scale from 'lucide-react-native/icons/scale';
import Search from 'lucide-react-native/icons/search';
import Send from 'lucide-react-native/icons/send';
import Settings from 'lucide-react-native/icons/settings';
import Settings2 from 'lucide-react-native/icons/settings-2';
import Share2 from 'lucide-react-native/icons/share-2';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Square from 'lucide-react-native/icons/square';
import Star from 'lucide-react-native/icons/star';
import Sun from 'lucide-react-native/icons/sun';
import Tag from 'lucide-react-native/icons/tag';
import User from 'lucide-react-native/icons/user';
import Users from 'lucide-react-native/icons/users';
import X from 'lucide-react-native/icons/x';

export type { LucideIcon } from 'lucide-react-native';

export {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  Bookmark,
  BriefcaseBusiness,
  Building2,
  CalendarSearch,
  Cat,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Compass,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Globe2,
  Home,
  Info,
  Languages,
  LayoutGrid,
  LifeBuoy,
  Link2,
  List,
  LogOut,
  Mail,
  Maximize2,
  Megaphone,
  MessageCircle,
  Minimize2,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  Send,
  Settings,
  Settings2,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sun,
  Tag,
  User,
  Users,
  X,
};
