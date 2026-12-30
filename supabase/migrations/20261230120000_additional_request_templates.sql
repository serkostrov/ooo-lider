alter table public.request_types
  add column additional_blank_template_ids uuid[] not null default '{}',
  add constraint request_types_distinct_primary_template
    check (blank_template_id is null or not (blank_template_id = any(additional_blank_template_ids)));
