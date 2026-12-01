-- Applied to Supabase (project 401, schema recreo) on 2026-12-01 as migration
-- "recreo_presupuestos_audiovisuales". Kept here for reference: additive only.
-- Catalogue for audiovisual quotes. RLS on and no policies: only the server,
-- with the secret key, reads or writes these tables.

create table if not exists recreo.proveedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null default 'Rental' check (tipo in ('Rental','Localizaciones','Casting','Postproducción','Transporte','Catering','Otro')),
  web text, email text, telefono text, ciudad text,
  publica_tarifas text check (publica_tarifas in ('Sí','No','Sin comprobar')) default 'Sin comprobar',
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists recreo.profesionales (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  puesto text,
  departamento text,
  email text, telefono text, ciudad text,
  tarifa_jornada numeric(12,2) not null default 0 check (tarifa_jornada >= 0),
  horas_jornada numeric(4,1) not null default 10 check (horas_jornada > 0 and horas_jornada <= 24),
  tarifa_hora_extra numeric(12,2) not null default 0 check (tarifa_hora_extra >= 0),
  facturacion text check (facturacion in ('Autónomo','Sociedad','Nómina','Otro')),
  activo boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists recreo.material (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  categoria text not null default 'Otro',
  proveedor_id uuid references recreo.proveedores(id) on delete set null,
  referencia text,
  tarifa_jornada numeric(12,2) not null default 0 check (tarifa_jornada >= 0),
  fuente text,
  fecha_tarifa date,
  activo boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists recreo.localizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text,
  ciudad text,
  direccion text,
  proveedor_id uuid references recreo.proveedores(id) on delete set null,
  tarifa_jornada numeric(12,2) not null default 0 check (tarifa_jornada >= 0),
  activo boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists recreo.partidas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  capitulo text not null default 'varios',
  unidad text not null default 'ud',
  tarifa numeric(12,2) not null default 0 check (tarifa >= 0),
  activo boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index if not exists material_categoria_idx on recreo.material (categoria);
create index if not exists material_proveedor_idx on recreo.material (proveedor_id);
create index if not exists localizaciones_proveedor_idx on recreo.localizaciones (proveedor_id);

alter table recreo.proveedores enable row level security;
alter table recreo.profesionales enable row level security;
alter table recreo.material enable row level security;
alter table recreo.localizaciones enable row level security;
alter table recreo.partidas enable row level security;
revoke all on recreo.proveedores, recreo.profesionales, recreo.material, recreo.localizaciones, recreo.partidas from anon, authenticated;

create trigger proveedores_actualizado before update on recreo.proveedores for each row execute function recreo.tocar_actualizado();
create trigger profesionales_actualizado before update on recreo.profesionales for each row execute function recreo.tocar_actualizado();
create trigger material_actualizado before update on recreo.material for each row execute function recreo.tocar_actualizado();
create trigger localizaciones_actualizado before update on recreo.localizaciones for each row execute function recreo.tocar_actualizado();
create trigger partidas_actualizado before update on recreo.partidas for each row execute function recreo.tocar_actualizado();

-- Quotes: new columns with defaults; existing rows keep working
alter table recreo.presupuestos
  add column if not exists fee numeric not null default 0 check (fee >= 0 and fee <= 100),
  add column if not exists imprevistos numeric not null default 0 check (imprevistos >= 0 and imprevistos <= 100),
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists version_de uuid references recreo.presupuestos(id) on delete set null,
  add column if not exists jornadas integer check (jornadas >= 0 and jornadas <= 365),
  add column if not exists detalle_pdf text not null default 'lineas' check (detalle_pdf in ('lineas','capitulos'));
create index if not exists presupuestos_version_de_idx on recreo.presupuestos (version_de);

-- The migration also seeded recreo.proveedores with 20 Barcelona rental houses
-- found while researching (names, websites and whether their site seems to
-- publish prices; no prices). See the panel: Tarifas → Proveedores.
