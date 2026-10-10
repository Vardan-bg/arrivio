-- Global assignments: scope='org' span whole org, scope='queue' per-queue (existing)
ALTER TABLE queue_assignments ADD COLUMN scope text NOT NULL DEFAULT 'queue';
ALTER TABLE queue_assignments ADD COLUMN organization_id uuid REFERENCES organizations(id);
ALTER TABLE queue_assignments ALTER COLUMN queue_id DROP NOT NULL;
ALTER TABLE queue_assignments ADD CONSTRAINT queue_assignments_scope_check CHECK (
  (scope = 'queue' AND queue_id IS NOT NULL AND organization_id IS NULL) OR
  (scope = 'org' AND queue_id IS NULL AND organization_id IS NOT NULL)
);

-- operator_assignments.queue_id also nullable (global assignments have no queue)
ALTER TABLE operator_assignments ALTER COLUMN queue_id DROP NOT NULL;
