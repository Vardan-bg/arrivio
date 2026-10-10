-- Operators can see all operators in queues they belong to (needed for redirect).
drop policy if exists queue_operators_select on queue_operators;
create policy queue_operators_select
  on queue_operators for select
  using (is_queue_owner(queue_id) or operator_id = auth.uid() or is_admin() or is_queue_operator(queue_id));
