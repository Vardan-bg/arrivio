export type QueueCategory = {
  value: string;
  labelKey: string;
  icon: string;
  color: string;
};

export const QUEUE_CATEGORIES: QueueCategory[] = [
  { value: 'healthcare', labelKey: 'queue.category.healthcare', icon: 'medical', color: '#4CAF50' },
  { value: 'government', labelKey: 'queue.category.government', icon: 'business', color: '#2196F3' },
  { value: 'finance', labelKey: 'queue.category.finance', icon: 'cash', color: '#FF9800' },
  { value: 'education', labelKey: 'queue.category.education', icon: 'school', color: '#9C27B0' },
  { value: 'retail', labelKey: 'queue.category.retail', icon: 'cart', color: '#F44336' },
  { value: 'food', labelKey: 'queue.category.food', icon: 'restaurant', color: '#FF5722' },
  { value: 'entertainment', labelKey: 'queue.category.entertainment', icon: 'film', color: '#E91E63' },
  { value: 'sports', labelKey: 'queue.category.sports', icon: 'trophy', color: '#0EA5E9' },
  { value: 'hobbies', labelKey: 'queue.category.hobbies', icon: 'gamepad', color: '#8B5CF6' },
  { value: 'business', labelKey: 'queue.category.business', icon: 'briefcase', color: '#0F766E' },
  { value: 'community', labelKey: 'queue.category.community', icon: 'users', color: '#F59E0B' },
  { value: 'transport', labelKey: 'queue.category.transport', icon: 'airplane', color: '#607D8B' },
  { value: 'customer_service', labelKey: 'queue.category.customerService', icon: 'help-circle', color: '#00BCD4' },
  { value: 'other', labelKey: 'queue.category.other', icon: 'ellipsis-horizontal', color: '#9E9E9E' },
];

export function getCategory(value: string): QueueCategory | undefined {
  return QUEUE_CATEGORIES.find((c) => c.value === value);
}
