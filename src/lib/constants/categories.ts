import Banknote from 'lucide-react-native/icons/banknote';
import Briefcase from 'lucide-react-native/icons/briefcase';
import Clapperboard from 'lucide-react-native/icons/clapperboard';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Gamepad2 from 'lucide-react-native/icons/gamepad-2';
import GraduationCap from 'lucide-react-native/icons/graduation-cap';
import Headset from 'lucide-react-native/icons/headset';
import Landmark from 'lucide-react-native/icons/landmark';
import Plane from 'lucide-react-native/icons/plane';
import ShoppingCart from 'lucide-react-native/icons/shopping-cart';
import Stethoscope from 'lucide-react-native/icons/stethoscope';
import Trophy from 'lucide-react-native/icons/trophy';
import Users from 'lucide-react-native/icons/users';
import UtensilsCrossed from 'lucide-react-native/icons/utensils-crossed';
import type { LucideIcon } from 'lucide-react-native';

export type QueueCategory = {
  value: string;
  labelKey: string;
  icon: LucideIcon;
  color: string;
};

export const QUEUE_CATEGORIES: QueueCategory[] = [
  {
    value: 'healthcare',
    labelKey: 'queue.category.healthcare',
    icon: Stethoscope,
    color: '#4CAF50',
  },
  { value: 'government', labelKey: 'queue.category.government', icon: Landmark, color: '#2196F3' },
  { value: 'finance', labelKey: 'queue.category.finance', icon: Banknote, color: '#FF9800' },
  {
    value: 'education',
    labelKey: 'queue.category.education',
    icon: GraduationCap,
    color: '#9C27B0',
  },
  { value: 'retail', labelKey: 'queue.category.retail', icon: ShoppingCart, color: '#F44336' },
  { value: 'food', labelKey: 'queue.category.food', icon: UtensilsCrossed, color: '#FF5722' },
  {
    value: 'entertainment',
    labelKey: 'queue.category.entertainment',
    icon: Clapperboard,
    color: '#E91E63',
  },
  { value: 'sports', labelKey: 'queue.category.sports', icon: Trophy, color: '#0EA5E9' },
  { value: 'hobbies', labelKey: 'queue.category.hobbies', icon: Gamepad2, color: '#8B5CF6' },
  { value: 'business', labelKey: 'queue.category.business', icon: Briefcase, color: '#0F766E' },
  { value: 'community', labelKey: 'queue.category.community', icon: Users, color: '#F59E0B' },
  { value: 'transport', labelKey: 'queue.category.transport', icon: Plane, color: '#607D8B' },
  {
    value: 'customer_service',
    labelKey: 'queue.category.customerService',
    icon: Headset,
    color: '#00BCD4',
  },
  { value: 'other', labelKey: 'queue.category.other', icon: Ellipsis, color: '#9E9E9E' },
];

export function getCategory(value: string): QueueCategory | undefined {
  return QUEUE_CATEGORIES.find((c) => c.value === value);
}

/** The neutral `other` chip — the tint used when a category is missing/unknown
 *  (cover placeholders, tiles that must always render something). */
const OTHER_CATEGORY = QUEUE_CATEGORIES[QUEUE_CATEGORIES.length - 1];

export function getCategoryOrDefault(value: string | null | undefined): QueueCategory {
  return (value ? getCategory(value) : undefined) ?? OTHER_CATEGORY;
}
