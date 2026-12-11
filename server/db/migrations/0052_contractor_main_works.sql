ALTER TABLE contractors
  ADD COLUMN IF NOT EXISTS main_works jsonb NOT NULL DEFAULT '[]'::jsonb;
UPDATE contractors
  SET main_works = jsonb_build_array(main_work)
  WHERE main_work IS NOT NULL
    AND main_work <> ''
    AND main_works = '[]'::jsonb;
