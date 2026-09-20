alter table attendance_registrations
  add column if not exists qr_secret_encrypted text,
  add column if not exists recovery_code_encrypted text;
