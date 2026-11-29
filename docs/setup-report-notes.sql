-- SchoolSuggestions -- staff notes on Speak Up reports
-- Run AFTER docs/setup-speak-up.sql.
--
-- When staff move a report to "Being handled" or "Closed" they can add a
-- short note on what is being done or what was done. Every change is kept,
-- so the report shows its history. Like suggestions, it never records which
-- member of staff wrote it.

create table if not exists public.report_actions (
    id         bigint generated always as identity primary key,
    report_id  bigint not null references public.reports(id) on delete cascade,
    status     text   not null check (status in ('new', 'in_hand', 'closed')),
    note       text   check (note is null or char_length(note) <= 1000),
    created_at timestamptz not null default now()
);
alter table public.report_actions enable row level security;
revoke all on public.report_actions from public, anon, authenticated;

drop function if exists public.staff_set_report_status(bigint, text);
create or replace function public.staff_set_report_status(p_id bigint, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_staff() then
        raise exception 'Staff access required' using errcode = 'insufficient_privilege';
    end if;
    if p_status not in ('new', 'in_hand', 'closed') then
        raise exception 'Unknown status';
    end if;
    update public.reports set status = p_status where id = p_id;
    if not found then
        raise exception 'No such report';
    end if;
    insert into public.report_actions (report_id, status, note)
    values (p_id, p_status, nullif(btrim(left(coalesce(p_note, ''), 1000)), ''));
end;
$$;

drop function if exists public.staff_reports();
create or replace function public.staff_reports()
returns table (id bigint, created_at timestamptz, report text, place text, reporter_email text,
               category text, urgency text, summary text, checked boolean, status text, actions jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
    if not public.is_staff() then
        raise exception 'Staff access required' using errcode = 'insufficient_privilege';
    end if;
    return query
        select r.id, r.created_at, r.report, r.place, r.reporter_email,
               r.category, r.urgency, r.summary, r.checked, r.status,
               coalesce((select jsonb_agg(jsonb_build_object(
                                 'status', a.status, 'note', a.note, 'at', a.created_at)
                                 order by a.created_at, a.id)
                           from public.report_actions a where a.report_id = r.id), '[]'::jsonb)
          from public.reports r
         order by (r.status = 'closed'), (r.urgency = 'urgent') desc, r.created_at desc, r.id desc
         limit 300;
end;
$$;

revoke all on function public.staff_reports() from public, anon;
revoke all on function public.staff_set_report_status(bigint, text, text) from public, anon;
grant execute on function public.staff_reports() to authenticated;
grant execute on function public.staff_set_report_status(bigint, text, text) to authenticated;

notify pgrst, 'reload schema';

select 'report notes installed' as ok;
