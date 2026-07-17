import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert } from '@/types/database';

type Category = Tables<'categories'>;

export async function getCategories(queueId: string): Promise<Category[]> {
  const { data } = await supabase
    .from('categories')
    .select('*')
    .eq('queue_id', queueId)
    .order('name');
  return data ?? [];
}

export async function createCategory(cat: TablesInsert<'categories'>): Promise<Category | null> {
  const { data } = await supabase
    .from('categories')
    .insert(cat)
    .select()
    .single();
  return data;
}

export async function deleteCategory(id: string): Promise<void> {
  await supabase.from('categories').delete().eq('id', id);
}

export async function updateCategory(id: string, updates: Partial<TablesInsert<'categories'>>): Promise<Category | null> {
  const { data } = await supabase
    .from('categories')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return data;
}
