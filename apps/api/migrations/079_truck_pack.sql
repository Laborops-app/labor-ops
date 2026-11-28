-- Truck pack: plan how road cases and speaker carts go into a trailer or a box truck.
--   trucks       the company's fleet (inside size and payload limit)
--   case_types   the company's case library (filled with the standard road cases and L-Acoustics carts on first use)
--   load_plans   one plan per truck load; the placed cases are kept as JSON with a copy of each case's size and weight,
--                so editing the library later does not move or re-weigh a plan that was already packed.
CREATE TABLE trucks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  length_in   numeric(7,2) NOT NULL CHECK (length_in > 0 AND length_in <= 1200),
  width_in    numeric(7,2) NOT NULL CHECK (width_in > 0 AND width_in <= 200),
  height_in   numeric(7,2) NOT NULL CHECK (height_in > 0 AND height_in <= 200),
  payload_lb  integer NOT NULL CHECK (payload_lb > 0 AND payload_lb <= 200000),
  sort        int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trucks_tenant ON trucks (tenant_id, sort, lower(name));
ALTER TABLE trucks ENABLE ROW LEVEL SECURITY;
ALTER TABLE trucks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON trucks USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON trucks TO laborops_app;

CREATE TABLE case_types (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  builtin_key  text,                       -- set on cases copied from the built-in catalog (lets "Restore built-in cases" re-add them)
  category     text NOT NULL DEFAULT 'custom',
  name         text NOT NULL,
  code         text NOT NULL,              -- the short label drawn on the plan
  width_in     numeric(7,2) NOT NULL CHECK (width_in > 0 AND width_in <= 200),
  length_in    numeric(7,2) NOT NULL CHECK (length_in > 0 AND length_in <= 600),
  height_in    numeric(7,2) NOT NULL CHECK (height_in > 0 AND height_in <= 200),
  weight_lb    numeric(8,1) NOT NULL DEFAULT 0 CHECK (weight_lb >= 0 AND weight_lb <= 20000),
  weight_estimated boolean NOT NULL DEFAULT false,  -- a placeholder weight nobody has confirmed yet
  size_estimated   boolean NOT NULL DEFAULT false,  -- part of the size is approximate
  stackable    boolean NOT NULL DEFAULT true,
  cart         boolean NOT NULL DEFAULT false,    -- a speaker cart or dolly: rolls, never stacked
  color        text NOT NULL DEFAULT '#9AA7B8' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort         int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX case_types_tenant ON case_types (tenant_id, category, sort);
CREATE UNIQUE INDEX case_types_builtin ON case_types (tenant_id, builtin_key) WHERE builtin_key IS NOT NULL;
ALTER TABLE case_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_types FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON case_types USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON case_types TO laborops_app;

CREATE TABLE load_plans (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name         text NOT NULL,
  event_id     uuid REFERENCES events(id) ON DELETE SET NULL,
  truck_id     uuid REFERENCES trucks(id) ON DELETE SET NULL,
  -- the truck as it was when the plan was made (a later change to the truck does not move a packed plan)
  truck_name   text NOT NULL,
  length_in    numeric(7,2) NOT NULL CHECK (length_in > 0 AND length_in <= 1200),
  width_in     numeric(7,2) NOT NULL CHECK (width_in > 0 AND width_in <= 200),
  height_in    numeric(7,2) NOT NULL CHECK (height_in > 0 AND height_in <= 200),
  payload_lb   integer NOT NULL CHECK (payload_lb > 0 AND payload_lb <= 200000),
  items        jsonb NOT NULL DEFAULT '[]',   -- placed stacks: position, footprint, count and a copy of the case
  unplaced     jsonb NOT NULL DEFAULT '[]',   -- cases that did not fit, with a copy of the case and how many
  notes        text,
  case_count   int NOT NULL DEFAULT 0,        -- kept up to date on save, for the list
  weight_lb    numeric(10,1) NOT NULL DEFAULT 0,
  version      int NOT NULL DEFAULT 1,        -- bumped on every save; a save from an older version is refused
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX load_plans_tenant ON load_plans (tenant_id, updated_at DESC);
CREATE INDEX load_plans_event ON load_plans (event_id) WHERE event_id IS NOT NULL;
ALTER TABLE load_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON load_plans USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON load_plans TO laborops_app;
