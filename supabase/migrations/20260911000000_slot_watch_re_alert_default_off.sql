-- Default the freed-slot re-alert OFF: users opt in to the repeating alarm.
alter table slot_watches alter column re_alert set default false;
