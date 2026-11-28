-- Truck pack, part 3: flatbeds and drop decks, E-track, departments.
--   trucks.kind            'box' (van trailers and box trucks), 'flat' (flatbed) or 'step' (drop / step deck)
--   trucks.upper_*         drop decks only: the raised upper deck at the nose (length, and the freight height allowed on it)
--   trucks.etrack          box units only: { rails: [inches from the floor], vEvery: feet between vertical tracks (0 = none),
--                          depth: inches surface-mount track stands off each wall (0 = flush) }
--   trucks.builtin_key     set on the standard units we add, so "Add standard trucks" doesn't add one twice
--   pack_departments       a company's groups for its gear (Audio, Lighting, Video, Staging, Other, …)
--   case_types.department_id / max_stack   the department a case type belongs to, and how high it may be stacked
--   load_plans.truck_spec  the kind / upper deck / E-track of the truck as the plan was packed (like the size columns)
ALTER TABLE trucks
  ADD COLUMN kind text NOT NULL DEFAULT 'box' CHECK (kind IN ('box', 'flat', 'step')),
  ADD COLUMN upper_length_in numeric(7,2) CHECK (upper_length_in IS NULL OR (upper_length_in > 0 AND upper_length_in <= 600)),
  ADD COLUMN upper_height_in numeric(7,2) CHECK (upper_height_in IS NULL OR (upper_height_in > 0 AND upper_height_in <= 200)),
  ADD COLUMN etrack jsonb NOT NULL DEFAULT '{"rails": [30, 66], "vEvery": 0, "depth": 0}',
  ADD COLUMN builtin_key text;
CREATE UNIQUE INDEX trucks_builtin ON trucks (tenant_id, builtin_key) WHERE builtin_key IS NOT NULL;

CREATE TABLE pack_departments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key         text,                      -- 'audio', 'lighting', … on the starting set
  name        text NOT NULL,
  color       text NOT NULL DEFAULT '#9AA7B8' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort        int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pack_departments_tenant ON pack_departments (tenant_id, sort);
CREATE UNIQUE INDEX pack_departments_name ON pack_departments (tenant_id, lower(name));
ALTER TABLE pack_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE pack_departments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pack_departments USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON pack_departments TO laborops_app;

ALTER TABLE case_types
  ADD COLUMN department_id uuid REFERENCES pack_departments(id) ON DELETE SET NULL,
  ADD COLUMN max_stack int CHECK (max_stack IS NULL OR (max_stack >= 1 AND max_stack <= 60));

ALTER TABLE load_plans
  ADD COLUMN truck_spec jsonb NOT NULL DEFAULT '{"kind": "box", "etrack": {"rails": [30, 66], "vEvery": 0, "depth": 0}}';
