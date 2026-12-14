-- Enable official Dallas/Houston discovery adapters for controlled testing.
-- They remain non-live until terms_reviewed is explicitly set true.

update public.source_registry
set production_status = 'testing',
    updated_at = now()
where source_key in (
  'dallas-planning-development',
  'houston-plattracker-development'
)
and production_status = 'planned';

-- Do not set terms_reviewed here. That is an explicit approval gate for live production.
