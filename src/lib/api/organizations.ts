import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert } from '@/types/database';

type Organization = Tables<'organizations'>;

export async function getOrganizationById(id: string): Promise<Organization | null> {
  const { data } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', id)
    .single();
  return data;
}

export async function getMyOrganizations(ownerId: string): Promise<Organization[]> {
  const { data } = await supabase
    .from('organizations')
    .select('*')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function createOrganization(org: TablesInsert<'organizations'>): Promise<Organization | null> {
  const { data } = await supabase
    .from('organizations')
    .insert(org)
    .select()
    .single();

  // First org → mark user as queue owner
  if (data) {
    await supabase
      .from('profiles')
      .update({ is_queue_owner: true })
      .eq('id', org.owner_id);
  }

  return data;
}

export async function updateOrganization(id: string, updates: Partial<TablesInsert<'organizations'>>): Promise<Organization | null> {
  const { data } = await supabase
    .from('organizations')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return data;
}

export async function deleteOrganization(id: string): Promise<void> {
  await supabase.from('organizations').delete().eq('id', id);
}
