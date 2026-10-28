-- Registry entries only; UI translations are generated and published by admins.
insert into public.languages (code, english_name, native_name, flag, rtl, sort_order) values
  ('gu', 'Gujarati', 'ગુજરાતી', '🇮🇳', false, 351),
  ('kn', 'Kannada', 'ಕನ್ನಡ', '🇮🇳', false, 352)
on conflict (code) do nothing;
