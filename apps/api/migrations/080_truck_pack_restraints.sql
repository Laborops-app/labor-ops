-- Truck pack: straps and load bars on a plan, and how they are spaced.
--   restraints           [{ uid, kind: 'bar' | 'strap', x }]: a full-width band of floor at x inches from the nose
--   restraint_settings   { barT, strapT } inches of floor each one takes; { barEvery, strapEvery } feet between them
--                        (0 = none); { auto } adds them on Auto-pack and Optimize
ALTER TABLE load_plans
  ADD COLUMN restraints jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN restraint_settings jsonb NOT NULL DEFAULT '{"barT": 2, "strapT": 1, "barEvery": 8, "strapEvery": 4, "auto": true}';
