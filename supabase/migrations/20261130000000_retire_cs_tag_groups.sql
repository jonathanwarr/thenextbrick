-- Retire the customer-success tag groups (November 2026).
--
-- The site is repositioning from "Claude for Customer Success" to practical
-- Claude lessons for professionals broadly, so the "CS Functions" and
-- "CS Leadership" groups — and every tag in them — are removed entirely.
--
-- What goes:
--   • CS Functions: Onboarding & Implementation, Adoption & Engagement,
--     Contracts & Renewals, Expansion & Growth, Relationship Management,
--     Customer Advocacy, Customer Support, CS Operations.
--   • CS Leadership: Training & Enablement, Change Management, AI Governance,
--     ROI Measurement, Tool Evaluation.
--   • Any other tag that was added to either group through the admin UI.
--
-- Tags are matched both by group membership and by their seeded slugs, so a
-- tag added to these groups later, or one that had already fallen to
-- group_id NULL, is removed too.
--
-- Deleted tags cascade their post_tags links away (post_tags_tag_id_fkey is
-- ON DELETE CASCADE) — that loss is intentional: existing posts simply lose
-- these tags. Tags are deleted before their groups so nothing falls to
-- group_id NULL ("Other" in the filter UI). Re-runnable: both deletes are
-- no-ops once applied.

delete from public.tags
where group_id in (
        select id from public.tag_groups
        where slug in ('cs-functions', 'cs-leadership')
      )
   or slug in (
        -- CS Functions
        'onboarding-implementation', 'adoption-engagement', 'contracts-renewals',
        'expansion-growth', 'relationship-management', 'customer-advocacy',
        'customer-support', 'customer-education', 'customer-voice', 'cs-operations',
        -- CS Leadership
        'training-enablement', 'change-management', 'ai-governance',
        'roi-measurement', 'tool-evaluation'
      );

delete from public.tag_groups
where slug in ('cs-functions', 'cs-leadership');
