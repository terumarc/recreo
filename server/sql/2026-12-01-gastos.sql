-- Applied to Supabase (project 401, schema recreo) on 2026-12-01 as migration
-- "recreo_gastos". Kept here for reference: additive only.
-- Expenses (invoices and receipts) for the projects and for the studio, ready for the accountant.
create table if not exists recreo.gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date,
  proveedor text,
  proveedor_nif text,
  numero_factura text,
  concepto text,
  tipo_doc text not null default 'Factura' check (tipo_doc in ('Factura','Ticket','Otro')),
  categoria text,
  base numeric(12,2),
  iva_pct numeric(5,2),
  iva numeric(12,2),
  irpf_pct numeric(5,2),
  irpf numeric(12,2),
  total numeric(12,2),
  moneda text not null default 'EUR',
  estado_pago text not null default 'Pendiente' check (estado_pago in ('Pendiente','Pagado')),
  fecha_pago date,
  presupuesto_id uuid references recreo.presupuestos(id) on delete set null,
  capitulo text,
  archivo_path text,
  archivo_nombre text,
  archivo_tipo text,
  revisado boolean not null default false,
  ia jsonb,
  notas text,
  enviado_gestoria_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on recreo.gastos (fecha);
create index if not exists gastos_presupuesto_idx on recreo.gastos (presupuesto_id);
alter table recreo.gastos enable row level security;
revoke all on recreo.gastos from anon, authenticated;
create trigger gastos_actualizado before update on recreo.gastos for each row execute function recreo.tocar_actualizado();

-- What the client said they can spend (to see the margin against the estimate)
alter table recreo.presupuestos add column if not exists presupuesto_cliente numeric(12,2) check (presupuesto_cliente is null or presupuesto_cliente >= 0);
