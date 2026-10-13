import type { Tables } from '@/types/database';

/**
 * Translatable text resolved from an entity's source-locale translation row
 * (translation rows are the only authored content store; see the
 * `*_with_content` views). Null when the source row has no value.
 */
export type EntityContent = {
  name: string | null;
  description: string | null;
  address: string | null;
  city: string | null;
  state_region: string | null;
  postcode: string | null;
  country: string | null;
  country_code: string | null;
};

/** An organization row with its source-language text joined in. */
export type Organization = Tables<'organizations'> & EntityContent;

/** A queue row with its source-language text and organization name joined in. */
export type Queue = Tables<'queues'> &
  EntityContent & {
    organization_name: string | null;
    organization_status: string | null;
  };
