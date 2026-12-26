-- =====================================================================
--  ORSYLE SYSTEM v3.2 - Skema database Supabase (POS + stok)
--  Cara pakai: Supabase > SQL Editor > New query > paste SEMUA isi file
--  ini > Run. Aman dijalankan ulang. Jika sebelumnya sudah menjalankan
--  skema versi lama, jalankan dulu reset.sql.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- 1. TABEL ----------

-- Pengguna. Login memakai username; email internal = username@EMAIL_DOMAIN
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text unique not null,
  full_name   text,
  role        text not null default 'staff' check (role in ('owner', 'supervisor', 'staff')),
  active      boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Pengaturan pembukuan (1 baris)
create table if not exists public.settings (
  id                 smallint primary key default 1 check (id = 1),
  book_start_date    date not null default (date_trunc('month', current_date))::date,
  opening_inventory  numeric(16,2) not null default 0,   -- persediaan awal
  opening_payable    numeric(16,2) not null default 0,   -- utang usaha awal (ke brand)
  opening_loan       numeric(16,2) not null default 0,   -- utang bank/pinjaman awal
  pos_sales_coa      text not null default '4-1100',     -- akun pendapatan untuk penjualan POS
  pos_return_coa     text not null default '4-2100',     -- akun retur untuk pembatalan penjualan POS
  updated_at         timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- Rekening kas & bank (dipisah)
create table if not exists public.cash_accounts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  kind             text not null check (kind in ('cash', 'bank')),
  opening_balance  numeric(16,2) not null default 0,
  active           boolean not null default true,
  sort             integer not null default 0,
  created_at       timestamptz not null default now()
);

-- Daftar akun (Chart of Accounts) Orsyle
create table if not exists public.coa (
  code       text primary key,
  name       text not null,
  type       text not null check (type in ('asset','contra_asset','liability','equity','revenue','cogs','expense','other_income','other_expense')),
  grp        text not null,                         -- kelompok di laporan
  input_dir  text check (input_dir in ('in','out','both')),  -- bisa dipilih saat catat transaksi kas? arahnya
  cf         text check (cf in ('operating','financing')),   -- kelompok arus kas
  system     boolean not null default false,        -- akun sistem: tidak bisa dihapus
  active     boolean not null default true
);

-- Transaksi kas/bank: sisi lawannya adalah akun COA
create table if not exists public.transactions (
  id           uuid primary key default gen_random_uuid(),
  trx_date     date not null default current_date,
  account_id   uuid not null references public.cash_accounts(id) on delete restrict,
  coa_code     text not null references public.coa(code) on delete restrict,
  direction    text not null check (direction in ('in', 'out')),
  amount       numeric(16,2) not null check (amount > 0),
  description  text,
  source       text not null default 'manual' check (source in ('manual', 'pos')),  -- pos = rekap otomatis dari kasir
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create unique index if not exists uq_trx_pos on public.transactions (trx_date, account_id, coa_code, direction) where source = 'pos';

-- Transfer antar rekening (mis. setor tunai ke bank)
create table if not exists public.transfers (
  id            uuid primary key default gen_random_uuid(),
  trx_date      date not null default current_date,
  from_account  uuid not null references public.cash_accounts(id) on delete restrict,
  to_account    uuid not null references public.cash_accounts(id) on delete restrict,
  amount        numeric(16,2) not null check (amount > 0),
  note          text,
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (from_account <> to_account)
);

-- Aset tetap (penyusutan garis lurus)
create table if not exists public.assets (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  coa_code       text not null default '1-2100' references public.coa(code) on delete restrict,
  account_id     uuid references public.cash_accounts(id) on delete restrict,  -- dibayar dari rekening
  purchase_date  date not null,
  cost           numeric(16,2) not null check (cost > 0),
  salvage_value  numeric(16,2) not null default 0 check (salvage_value >= 0),
  life_months    integer not null check (life_months > 0),
  note           text,
  created_at     timestamptz not null default now(),
  check (salvage_value <= cost)
);

-- Nilai persediaan akhir bulan (dari laporan POS)
create table if not exists public.inventory_snapshots (
  id          uuid primary key default gen_random_uuid(),
  period_end  date not null unique,
  value       numeric(16,2) not null check (value >= 0),
  note        text,
  created_at  timestamptz not null default now()
);

-- Waktu lokal toko (WIB). Dipakai untuk tanggal penjualan & stok.
create or replace function public.today_local()
returns date language sql stable as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

-- Master barang: 1 baris = 1 varian (nama + warna + ukuran)
create sequence if not exists public.item_barcode_seq start 1;

create table if not exists public.items (
  id           uuid primary key default gen_random_uuid(),
  barcode      text unique not null default ('OR' || lpad(nextval('public.item_barcode_seq')::text, 7, '0')),
  name         text not null,
  brand        text,
  category     text,
  color        text,
  size         text,
  sell_price   numeric(16,2) not null default 0 check (sell_price >= 0),
  qty_on_hand  integer not null default 0,           -- dijaga otomatis oleh trigger dari stock_movements
  min_stock    integer not null default 0,           -- batas stok menipis (0 = tidak dipantau)
  is_low       boolean generated always as (min_stock > 0 and qty_on_hand <= min_stock) stored,
  active       boolean not null default true,
  search       text,
  created_at   timestamptz not null default now()
);
create unique index if not exists uq_items_variant on public.items
  (lower(name), lower(coalesce(brand, '')), lower(coalesce(color, '')), lower(coalesce(size, '')));
create index if not exists idx_items_search on public.items (search);

-- Harga modal: terpisah agar karyawan tidak bisa melihatnya
create table if not exists public.item_costs (
  item_id     uuid primary key references public.items(id) on delete cascade,
  cost        numeric(16,2) not null default 0 check (cost >= 0),
  updated_at  timestamptz not null default now()
);

-- Buku stok: setiap perubahan stok = 1 baris (qty bertanda + / -)
create table if not exists public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.items(id) on delete cascade,
  move_date   date not null default public.today_local(),
  qty         integer not null check (qty <> 0),
  kind        text not null check (kind in ('opening', 'receipt', 'sale', 'void', 'adjust', 'opname')),
  ref_type    text,
  ref_id      uuid,
  note        text,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_mv_item on public.stock_movements (item_id, move_date);
create index if not exists idx_mv_ref  on public.stock_movements (ref_type, ref_id);

-- Kedatangan barang
create table if not exists public.goods_receipts (
  id                uuid primary key default gen_random_uuid(),
  receipt_date      date not null default current_date,
  brand             text not null,
  invoice_no        text,
  delivery_note_no  text,
  invoice_qty       integer not null default 0,         -- otomatis = jumlah qty invoice semua baris
  received_qty      integer not null default 0,         -- otomatis = jumlah qty diterima semua baris
  invoice_amount    numeric(16,2) not null default 0,   -- nilai menurut invoice
  actual_amount     numeric(16,2),                      -- nilai sebenarnya (kosong = sama dengan invoice)
  kind              text not null default 'restock' check (kind in ('new', 'restock', 'replacement')),
  stock_posted      boolean not null default false,     -- sudah dimasukkan ke stok sistem
  stock_posted_at   timestamptz,
  notes             text,
  created_by        uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now()
);

-- Rincian barang per kedatangan: nama barang + warna + ukuran + qty
create table if not exists public.goods_receipt_items (
  id            uuid primary key default gen_random_uuid(),
  receipt_id    uuid not null references public.goods_receipts(id) on delete cascade,
  item_name     text not null,
  color         text,
  size          text,
  category      text,
  unit_cost     numeric(16,2),                       -- harga modal per pcs (untuk barang baru / restock)
  sell_price    numeric(16,2),                       -- harga jual (opsional)
  item_id       uuid references public.items(id) on delete set null,
  qty_invoice   integer not null default 0 check (qty_invoice >= 0),
  qty_received  integer not null default 0 check (qty_received >= 0),
  note          text,
  sort          integer not null default 0
);

-- Pembayaran ke brand (boleh dicicil)
create table if not exists public.receipt_payments (
  id          uuid primary key default gen_random_uuid(),
  receipt_id  uuid not null references public.goods_receipts(id) on delete cascade,
  pay_date    date not null default current_date,
  amount      numeric(16,2) not null check (amount > 0),
  account_id  uuid not null references public.cash_accounts(id) on delete restrict,
  note        text,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Bukti transaksi (file di Storage bucket "evidence")
--   surat_jalan = dokumen DARI brand | bukti_bayar = bukti pembayaran DARI Orsyle | bukti_transaksi = bukti kas masuk/keluar
create table if not exists public.documents (
  id          uuid primary key default gen_random_uuid(),
  doc_type    text not null check (doc_type in ('surat_jalan', 'bukti_bayar', 'bukti_transaksi')),
  doc_date    date not null default current_date,
  receipt_id  uuid references public.goods_receipts(id) on delete set null,
  trx_id      uuid references public.transactions(id) on delete cascade,
  note        text,
  file_path   text not null,
  file_name   text,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Shift
create table if not exists public.shifts (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  start_time  time not null,
  end_time    time not null,
  active      boolean not null default true
);

-- Laporan shift harian (closing kasir: Shift 1 & Shift 2)
create table if not exists public.shift_reports (
  id           uuid primary key default gen_random_uuid(),
  report_date  date not null,
  shift_no     smallint not null check (shift_no in (1, 2)),
  pic          text,
  sales        numeric(16,2) not null default 0,   -- Laporan Penjualan
  qris         numeric(16,2) not null default 0,
  debit        numeric(16,2) not null default 0,
  other_noncash numeric(16,2) not null default 0,  -- transfer / non-tunai lain
  expense      numeric(16,2) not null default 0,   -- pengeluaran tunai dari laci
  cash_over    numeric(16,2) not null default 0,   -- uang lebih
  cash_short   numeric(16,2) not null default 0,   -- uang kurang
  cash_actual  numeric(16,2),                      -- uang cash saat ini (hasil hitung); kosong = Open
  note         text,
  updated_by   uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now(),
  unique (report_date, shift_no)
);
create index if not exists idx_shrep_date on public.shift_reports (report_date);

-- Absensi (data shift disalin saat absen agar riwayat tidak berubah)
create table if not exists public.attendance (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  work_date            date not null,
  shift_id             uuid references public.shifts(id) on delete set null,
  shift_name           text,
  shift_start          time,
  shift_end            time,
  check_in             timestamptz,
  check_out            timestamptz,
  late_minutes         integer not null default 0,
  early_leave_minutes  integer not null default 0,
  unique (user_id, work_date)
);

-- Checklist pekerjaan per shift
create table if not exists public.checklist_templates (
  id          uuid primary key default gen_random_uuid(),
  shift_id    uuid not null references public.shifts(id) on delete cascade,
  title       text not null,
  sort        integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.checklist_logs (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references public.checklist_templates(id) on delete cascade,
  work_date    date not null,
  done_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  done_name    text,
  done_at      timestamptz not null default now(),
  unique (template_id, work_date)
);

-- ---------- POS ----------

-- Pengaturan struk & kasir (boleh dibaca karyawan)
create table if not exists public.pos_settings (
  id                   smallint primary key default 1 check (id = 1),
  store_name           text not null default 'Orsyle',
  address              text,
  phone                text,
  receipt_footer       text not null default 'Terima kasih sudah berbelanja!',
  allow_negative_stock boolean not null default true,   -- boleh jual walau stok sistem 0
  updated_at           timestamptz not null default now()
);
insert into public.pos_settings (id) values (1) on conflict (id) do nothing;

-- Metode bayar -> masuk ke rekening kas/bank yang mana
create table if not exists public.payment_methods (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  account_id  uuid not null references public.cash_accounts(id) on delete restrict,
  is_cash     boolean not null default false,   -- tunai: boleh ada kembalian
  active      boolean not null default true,
  sort        integer not null default 0
);

create table if not exists public.sale_counter (
  day  date primary key,
  n    integer not null default 0
);

create table if not exists public.sales (
  id             uuid primary key default gen_random_uuid(),
  sale_no        text unique not null,
  sale_date      date not null default public.today_local(),
  sold_at        timestamptz not null default now(),
  customer       text,
  note           text,
  subtotal       numeric(16,2) not null default 0,
  discount       numeric(16,2) not null default 0,
  total          numeric(16,2) not null default 0,
  paid           numeric(16,2) not null default 0,
  change_amount  numeric(16,2) not null default 0,
  status         text not null default 'done' check (status in ('done', 'void')),
  voided_at      timestamptz,
  void_reason    text,
  cashier_id     uuid references public.profiles(id) on delete set null,
  cashier_name   text
);

create table if not exists public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales(id) on delete cascade,
  item_id     uuid references public.items(id) on delete set null,
  name        text not null,
  detail      text,
  barcode     text,
  qty         integer not null check (qty > 0),
  unit_price  numeric(16,2) not null,
  line_total  numeric(16,2) not null
);

create table if not exists public.sale_payments (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales(id) on delete cascade,
  method_id    uuid references public.payment_methods(id) on delete set null,
  method_name  text not null,
  account_id   uuid references public.cash_accounts(id) on delete set null,
  amount       numeric(16,2) not null          -- nominal yang masuk ke rekening (sudah dikurangi kembalian)
);
create index if not exists idx_sales_date  on public.sales (sale_date);
create index if not exists idx_sitems_sale on public.sale_items (sale_id);
create index if not exists idx_sitems_item on public.sale_items (item_id);
create index if not exists idx_spay_sale   on public.sale_payments (sale_id);

-- ---------- Stock opname ----------
create table if not exists public.stock_opnames (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  opname_date           date not null default public.today_local(),
  status                text not null default 'draft' check (status in ('draft', 'final')),
  scope_brand           text,
  scope_category        text,
  note                  text,
  created_by            uuid default auth.uid() references public.profiles(id) on delete set null,
  created_by_name       text,
  created_at            timestamptz not null default now(),
  finalized_at          timestamptz,
  total_variance_qty    integer,
  total_variance_value  numeric(16,2)
);

create table if not exists public.stock_opname_lines (
  id           uuid primary key default gen_random_uuid(),
  opname_id    uuid not null references public.stock_opnames(id) on delete cascade,
  item_id      uuid not null references public.items(id) on delete cascade,
  system_qty   integer not null,                -- stok sistem saat opname dimulai
  counted_qty  integer check (counted_qty >= 0),-- hasil hitung fisik (kosong = belum dihitung)
  adjusted     integer,                         -- penyesuaian yang benar-benar dibukukan saat finalisasi
  unique (opname_id, item_id)
);
create index if not exists idx_opl_opname on public.stock_opname_lines (opname_id);

create index if not exists idx_trx_date      on public.transactions (trx_date);
create index if not exists idx_trx_account   on public.transactions (account_id);
create index if not exists idx_receipt_date  on public.goods_receipts (receipt_date);
create index if not exists idx_items_receipt on public.goods_receipt_items (receipt_id);
create index if not exists idx_pay_receipt   on public.receipt_payments (receipt_id);
create index if not exists idx_docs_receipt  on public.documents (receipt_id);
create index if not exists idx_docs_trx      on public.documents (trx_id);
create index if not exists idx_att_date      on public.attendance (work_date);
create index if not exists idx_chk_date      on public.checklist_logs (work_date);

-- ---------- 2. FUNGSI BANTU ----------

create or replace function public.is_owner()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and active);
$$;

-- Owner atau Supervisor (pengelola operasional toko, tanpa akses keuangan & gaji)
create or replace function public.is_manager()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'supervisor') and active);
$$;

create or replace function public.is_active()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- Dipakai halaman login: apakah akun Owner sudah ada?
create or replace function public.has_owner()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where role = 'owner');
$$;
grant execute on function public.has_owner() to anon, authenticated;

-- ---------- 3. TRIGGER ----------

-- Akun baru -> profil otomatis. Akun PERTAMA = Owner (aktif).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  first_user boolean;
  uname text;
begin
  select not exists (select 1 from public.profiles) into first_user;
  uname := lower(split_part(new.email, '@', 1));
  if exists (select 1 from public.profiles where username = uname) then
    uname := uname || '-' || substr(new.id::text, 1, 4);
  end if;

  insert into public.profiles (id, username, full_name, role, active)
  values (
    new.id, uname,
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), uname),
    case when first_user then 'owner' else 'staff' end,
    first_user
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Total qty kedatangan dihitung otomatis dari rincian barang
create or replace function public.recompute_receipt_totals()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rid uuid := coalesce(new.receipt_id, old.receipt_id);
begin
  update public.goods_receipts g set
    invoice_qty  = coalesce((select sum(qty_invoice)  from public.goods_receipt_items where receipt_id = rid), 0),
    received_qty = coalesce((select sum(qty_received) from public.goods_receipt_items where receipt_id = rid), 0)
  where g.id = rid;
  return null;
end;
$$;

drop trigger if exists trg_items_totals on public.goods_receipt_items;
create trigger trg_items_totals
  after insert or update or delete on public.goods_receipt_items
  for each row execute function public.recompute_receipt_totals();

-- ---------- 4. FUNGSI ADMIN (khusus Owner) ----------

-- Owner membuat akun karyawan TANPA email sungguhan.
-- p_email = username@EMAIL_DOMAIN (disusun oleh aplikasi dari config.js).
create or replace function public.admin_create_user(
  p_email text, p_password text, p_full_name text, p_role text default 'staff'
) returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  uid   uuid;
  mail  text := lower(trim(p_email));
  uname text := split_part(lower(trim(p_email)), '@', 1);
begin
  if not public.is_owner() then raise exception 'Hanya Owner yang boleh membuat akun'; end if;
  if uname !~ '^[a-z0-9._-]{3,30}$' then
    raise exception 'Username 3-30 karakter: huruf kecil, angka, titik, strip';
  end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  if p_role not in ('owner', 'supervisor', 'staff') then raise exception 'Peran tidak valid'; end if;
  if exists (select 1 from auth.users where email = mail)
     or exists (select 1 from public.profiles where username = uname) then
    raise exception 'Username sudah dipakai';
  end if;

  uid := public._create_auth_user(mail, p_password, p_full_name);

  -- profil dibuat oleh trigger; aktifkan & set peran
  update public.profiles
     set active = true, role = p_role,
         full_name = coalesce(nullif(trim(p_full_name), ''), uname)
   where id = uid;

  return uid;
end;
$$;
revoke all on function public.admin_create_user(text, text, text, text) from public, anon;
grant execute on function public.admin_create_user(text, text, text, text) to authenticated;

-- Owner mengganti password karyawan
create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.is_owner() then raise exception 'Hanya Owner yang boleh mengganti password'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user;
end;
$$;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

-- ---------- 4b. STOK, POS, OPNAME (fungsi & trigger) ----------

-- Teks pencarian barang
create or replace function public.items_set_search()
returns trigger language plpgsql as $$
begin
  new.search := lower(concat_ws(' ', new.name, new.brand, new.category, new.color, new.size, new.barcode));
  return new;
end;
$$;
drop trigger if exists trg_items_search on public.items;
create trigger trg_items_search before insert or update on public.items
  for each row execute function public.items_set_search();

-- Stok di tabel items selalu = jumlah seluruh pergerakan stok
create or replace function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.items set qty_on_hand = qty_on_hand + new.qty where id = new.item_id;
    return new;
  else
    update public.items set qty_on_hand = qty_on_hand - old.qty where id = old.item_id;
    return old;
  end if;
end;
$$;
drop trigger if exists trg_stock_apply on public.stock_movements;
create trigger trg_stock_apply after insert or delete on public.stock_movements
  for each row execute function public.apply_stock_movement();

-- Karyawan hanya boleh mengisi hasil hitung (counted_qty) pada opname
create or replace function public.opname_line_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then
    new.system_qty := old.system_qty;
    new.item_id    := old.item_id;
    new.opname_id  := old.opname_id;
    new.adjusted   := old.adjusted;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_opline_guard on public.stock_opname_lines;
create trigger trg_opline_guard before update on public.stock_opname_lines
  for each row execute function public.opname_line_guard();

-- Pembukuan otomatis dari POS: 1 baris per (tanggal, rekening, akun, arah) agar tabel tetap ringan
create or replace function public._pos_book(p_date date, p_account uuid, p_coa text, p_dir text, p_amount numeric, p_desc text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_amount <= 0 then return; end if;
  insert into public.transactions (trx_date, account_id, coa_code, direction, amount, description, source)
  values (p_date, p_account, p_coa, p_dir, p_amount, p_desc, 'pos')
  on conflict (trx_date, account_id, coa_code, direction) where source = 'pos'
  do update set amount = public.transactions.amount + excluded.amount;
end;
$$;
revoke all on function public._pos_book(date, uuid, text, text, numeric, text) from public, anon, authenticated;

-- KASIR: simpan penjualan, kurangi stok, dan catat ke kas/bank (laporan keuangan) dalam satu langkah
create or replace function public.pos_checkout(
  p_items jsonb, p_discount numeric, p_payments jsonb, p_customer text default null, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_owner boolean := public.is_owner();
  v_day   date := public.today_local();
  v_n     integer; v_no text; v_sale uuid := gen_random_uuid();
  v_sub   numeric := 0; v_disc numeric := greatest(coalesce(p_discount, 0), 0); v_total numeric;
  v_paid  numeric := 0; v_cash numeric := 0; v_change numeric; v_left numeric; v_apply numeric;
  v_cname text; v_neg boolean; v_coa text;
  v_it    record; v_pay record; v_item public.items; v_pm public.payment_methods; v_price numeric;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang masih kosong';
  end if;
  if jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Pilih metode pembayaran';
  end if;

  select coalesce(full_name, username) into v_cname from public.profiles where id = auth.uid();
  select coalesce(allow_negative_stock, true) into v_neg from public.pos_settings where id = 1;
  select coalesce(pos_sales_coa, '4-1100') into v_coa from public.settings where id = 1;

  insert into public.sale_counter (day, n) values (v_day, 1)
    on conflict (day) do update set n = public.sale_counter.n + 1
    returning n into v_n;
  v_no := 'S' || to_char(v_day, 'YYMMDD') || '-' || lpad(v_n::text, 3, '0');

  insert into public.sales (id, sale_no, sale_date, customer, note, cashier_id, cashier_name)
  values (v_sale, v_no, v_day, nullif(trim(p_customer), ''), nullif(trim(p_note), ''), auth.uid(), v_cname);

  for v_it in select * from jsonb_to_recordset(p_items) as x(item_id uuid, qty integer, price numeric) loop
    if v_it.qty is null or v_it.qty <= 0 then raise exception 'Qty tidak valid'; end if;
    select * into v_item from public.items where id = v_it.item_id and active;
    if not found then raise exception 'Barang tidak ditemukan atau sudah nonaktif'; end if;
    if not v_neg and v_item.qty_on_hand < v_it.qty then
      raise exception 'Stok % kurang (sisa %)', v_item.name, v_item.qty_on_hand;
    end if;
    v_price := case when v_owner and v_it.price is not null and v_it.price >= 0 then v_it.price else v_item.sell_price end;

    insert into public.sale_items (sale_id, item_id, name, detail, barcode, qty, unit_price, line_total)
    values (v_sale, v_item.id, v_item.name, nullif(concat_ws(' / ', v_item.color, v_item.size), ''), v_item.barcode,
            v_it.qty, v_price, v_it.qty * v_price);
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item.id, v_day, -v_it.qty, 'sale', 'sale', v_sale, v_no);
    v_sub := v_sub + v_it.qty * v_price;
  end loop;

  if v_disc > v_sub then raise exception 'Diskon melebihi subtotal'; end if;
  v_total := v_sub - v_disc;
  if v_total <= 0 then raise exception 'Total belanja harus lebih dari 0'; end if;

  for v_pay in select * from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric) loop
    if coalesce(v_pay.amount, 0) <= 0 then raise exception 'Nominal pembayaran tidak valid'; end if;
    select * into v_pm from public.payment_methods where id = v_pay.method_id and active;
    if not found then raise exception 'Metode pembayaran tidak valid'; end if;
    v_paid := v_paid + v_pay.amount;
    if v_pm.is_cash then v_cash := v_cash + v_pay.amount; end if;
  end loop;
  if v_paid < v_total then raise exception 'Pembayaran kurang Rp %', (v_total - v_paid); end if;
  v_change := v_paid - v_total;
  if v_change > v_cash then raise exception 'Kembalian hanya bisa diberikan dari pembayaran tunai'; end if;

  v_left := v_change;
  for v_pay in select * from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric) loop
    select * into v_pm from public.payment_methods where id = v_pay.method_id;
    v_apply := v_pay.amount;
    if v_pm.is_cash and v_left > 0 then
      v_apply := v_pay.amount - least(v_left, v_pay.amount);
      v_left  := v_left - least(v_left, v_pay.amount);
    end if;
    if v_apply > 0 then
      insert into public.sale_payments (sale_id, method_id, method_name, account_id, amount)
      values (v_sale, v_pm.id, v_pm.name, v_pm.account_id, v_apply);
      perform public._pos_book(v_day, v_pm.account_id, v_coa, 'in', v_apply, 'Rekap penjualan POS');
    end if;
  end loop;

  update public.sales set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, change_amount = v_change
   where id = v_sale;

  return jsonb_build_object('id', v_sale, 'sale_no', v_no);
end;
$$;
revoke all on function public.pos_checkout(jsonb, numeric, jsonb, text, text) from public, anon;
grant execute on function public.pos_checkout(jsonb, numeric, jsonb, text, text) to authenticated;

-- Batalkan penjualan (Owner): stok kembali, uang dicatat sebagai Retur pada hari pembatalan
create or replace function public.pos_void_sale(p_sale uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.sales; v_day date := public.today_local(); v_ret text; r record;
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor yang boleh membatalkan penjualan'; end if;
  select * into s from public.sales where id = p_sale for update;
  if not found then raise exception 'Penjualan tidak ditemukan'; end if;
  if s.status = 'void' then raise exception 'Penjualan ini sudah dibatalkan'; end if;
  select coalesce(pos_return_coa, '4-2100') into v_ret from public.settings where id = 1;

  update public.sales set status = 'void', voided_at = now(), void_reason = nullif(trim(p_reason), '') where id = p_sale;

  for r in select * from public.sale_items where sale_id = p_sale and item_id is not null loop
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (r.item_id, v_day, r.qty, 'void', 'sale', p_sale, 'Batal ' || s.sale_no);
  end loop;
  for r in select * from public.sale_payments where sale_id = p_sale and account_id is not null and amount > 0 loop
    perform public._pos_book(v_day, r.account_id, v_ret, 'out', r.amount, 'Rekap pembatalan penjualan POS');
  end loop;
end;
$$;
revoke all on function public.pos_void_sale(uuid, text) from public, anon;
grant execute on function public.pos_void_sale(uuid, text) to authenticated;

-- Kedatangan barang -> masuk ke stok sistem (barang baru dibuat otomatis jika belum ada)
create or replace function public.post_receipt_to_stock(p_receipt uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.goods_receipts; l record; v_item uuid; v_cnt integer := 0;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select * into r from public.goods_receipts where id = p_receipt for update;
  if not found then raise exception 'Kedatangan tidak ditemukan'; end if;
  if r.stock_posted then raise exception 'Kedatangan ini sudah dimasukkan ke stok'; end if;

  for l in select * from public.goods_receipt_items where receipt_id = p_receipt and qty_received > 0 order by sort loop
    v_item := l.item_id;
    if v_item is null then
      select id into v_item from public.items
       where lower(name) = lower(trim(l.item_name))
         and lower(coalesce(brand, ''))  = lower(coalesce(trim(r.brand), ''))
         and lower(coalesce(color, ''))  = lower(coalesce(trim(l.color), ''))
         and lower(coalesce(size, ''))   = lower(coalesce(trim(l.size), ''))
       limit 1;
    end if;
    if v_item is null then
      insert into public.items (name, brand, category, color, size, sell_price)
      values (trim(l.item_name), nullif(trim(r.brand), ''), nullif(trim(l.category), ''),
              nullif(trim(l.color), ''), nullif(trim(l.size), ''), coalesce(l.sell_price, 0))
      returning id into v_item;
    elsif coalesce(l.sell_price, 0) > 0 then
      update public.items set sell_price = l.sell_price, active = true where id = v_item;
    end if;
    if coalesce(l.unit_cost, 0) > 0 then
      insert into public.item_costs (item_id, cost) values (v_item, l.unit_cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;

    update public.goods_receipt_items set item_id = v_item where id = l.id;
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item, public.today_local(), l.qty_received, 'receipt', 'receipt', p_receipt,
            'Barang datang ' || coalesce(r.invoice_no, r.brand));
    v_cnt := v_cnt + 1;
  end loop;

  update public.goods_receipts set stock_posted = true, stock_posted_at = now() where id = p_receipt;
  return v_cnt;
end;
$$;
revoke all on function public.post_receipt_to_stock(uuid) from public, anon;
grant execute on function public.post_receipt_to_stock(uuid) to authenticated;

-- Batalkan posting stok kedatangan (Owner), mis. karena salah input
create or replace function public.unpost_receipt_stock(p_receipt uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor yang boleh membatalkan posting stok'; end if;
  delete from public.stock_movements where ref_type = 'receipt' and ref_id = p_receipt;
  update public.goods_receipts set stock_posted = false, stock_posted_at = null where id = p_receipt;
end;
$$;
revoke all on function public.unpost_receipt_stock(uuid) from public, anon;
grant execute on function public.unpost_receipt_stock(uuid) to authenticated;

-- Nilai persediaan sistem pada tanggal tertentu (qty x harga modal terakhir). Owner.
create or replace function public.stock_value_at(p_date date)
returns numeric
language plpgsql security definer stable set search_path = public as $$
declare v numeric;
begin
  if not public.is_owner() then raise exception 'Hanya Owner'; end if;
  select coalesce(sum(greatest(q.q, 0) * coalesce(c.cost, 0)), 0) into v
    from (select item_id, sum(qty) as q from public.stock_movements where move_date <= p_date group by item_id) q
    left join public.item_costs c on c.item_id = q.item_id;
  return v;
end;
$$;
revoke all on function public.stock_value_at(date) from public, anon;
grant execute on function public.stock_value_at(date) to authenticated;

-- Impor barang dari CSV (Owner). Baris: name, brand, category, color, size, barcode, sell_price, cost, stock, min_stock
create or replace function public.import_items(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x record; v_id uuid; v_cur integer; v_new integer := 0; v_upd integer := 0;
begin
  if not public.is_owner() then raise exception 'Hanya Owner yang boleh impor barang'; end if;
  for x in select * from jsonb_to_recordset(p_rows) as t(
      name text, brand text, category text, color text, size text, barcode text,
      sell_price numeric, cost numeric, stock integer, min_stock integer) loop
    if coalesce(trim(x.name), '') = '' then continue; end if;
    v_id := null;
    if coalesce(trim(x.barcode), '') <> '' then
      select id into v_id from public.items where barcode = trim(x.barcode);
    end if;
    if v_id is null then
      select id into v_id from public.items
       where lower(name) = lower(trim(x.name))
         and lower(coalesce(brand, '')) = lower(coalesce(trim(x.brand), ''))
         and lower(coalesce(color, '')) = lower(coalesce(trim(x.color), ''))
         and lower(coalesce(size, ''))  = lower(coalesce(trim(x.size), ''));
    end if;
    if v_id is null then
      if coalesce(trim(x.barcode), '') <> '' then
        insert into public.items (barcode, name, brand, category, color, size, sell_price, min_stock)
        values (trim(x.barcode), trim(x.name), nullif(trim(x.brand), ''), nullif(trim(x.category), ''),
                nullif(trim(x.color), ''), nullif(trim(x.size), ''), coalesce(x.sell_price, 0), coalesce(x.min_stock, 0))
        returning id into v_id;
      else
        insert into public.items (name, brand, category, color, size, sell_price, min_stock)
        values (trim(x.name), nullif(trim(x.brand), ''), nullif(trim(x.category), ''),
                nullif(trim(x.color), ''), nullif(trim(x.size), ''), coalesce(x.sell_price, 0), coalesce(x.min_stock, 0))
        returning id into v_id;
      end if;
      v_new := v_new + 1;
    else
      update public.items set
        category   = coalesce(nullif(trim(x.category), ''), category),
        sell_price = coalesce(x.sell_price, sell_price),
        min_stock  = coalesce(x.min_stock, min_stock),
        active     = true
       where id = v_id;
      v_upd := v_upd + 1;
    end if;
    if x.cost is not null and x.cost >= 0 then
      insert into public.item_costs (item_id, cost) values (v_id, x.cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;
    if x.stock is not null then
      select qty_on_hand into v_cur from public.items where id = v_id;
      if x.stock - v_cur <> 0 then
        insert into public.stock_movements (item_id, qty, kind, ref_type, note)
        values (v_id, x.stock - v_cur, 'opening', 'import', 'Stok awal / impor');
      end if;
    end if;
  end loop;
  return jsonb_build_object('created', v_new, 'updated', v_upd);
end;
$$;
revoke all on function public.import_items(jsonb) from public, anon;
grant execute on function public.import_items(jsonb) to authenticated;

-- Mulai sesi stock opname: salin stok sistem saat ini sebagai pembanding
create or replace function public.opname_start(p_name text, p_brand text default null, p_category text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  insert into public.stock_opnames (name, scope_brand, scope_category, created_by_name)
  values (coalesce(nullif(trim(p_name), ''), 'Stock opname ' || to_char(public.today_local(), 'DD Mon YYYY')),
          nullif(trim(p_brand), ''), nullif(trim(p_category), ''), v_name)
  returning id into v_id;
  insert into public.stock_opname_lines (opname_id, item_id, system_qty)
  select v_id, i.id, i.qty_on_hand from public.items i
   where i.active
     and (nullif(trim(p_brand), '') is null    or lower(coalesce(i.brand, ''))    = lower(trim(p_brand)))
     and (nullif(trim(p_category), '') is null or lower(coalesce(i.category, '')) = lower(trim(p_category)));
  return v_id;
end;
$$;
revoke all on function public.opname_start(text, text, text) from public, anon;
grant execute on function public.opname_start(text, text, text) to authenticated;

-- Finalisasi opname (Owner): stok sistem disesuaikan menjadi hasil hitung fisik
create or replace function public.opname_finalize(p_id uuid, p_zero_uncounted boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o public.stock_opnames; l record; v_cur integer; v_target integer; v_delta integer;
  v_vq integer := 0; v_vv numeric := 0; v_cost numeric;
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor yang boleh memfinalisasi opname'; end if;
  select * into o from public.stock_opnames where id = p_id for update;
  if not found then raise exception 'Opname tidak ditemukan'; end if;
  if o.status = 'final' then raise exception 'Opname ini sudah final'; end if;

  for l in select * from public.stock_opname_lines where opname_id = p_id loop
    v_target := l.counted_qty;
    if v_target is null and p_zero_uncounted then v_target := 0; end if;
    if v_target is null then continue; end if;

    select qty_on_hand into v_cur from public.items where id = l.item_id;
    v_delta := v_target - v_cur;
    if v_delta <> 0 then
      insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
      values (l.item_id, public.today_local(), v_delta, 'opname', 'opname', p_id, o.name);
    end if;
    update public.stock_opname_lines set counted_qty = v_target, adjusted = v_delta where id = l.id;

    select coalesce(cost, 0) into v_cost from public.item_costs where item_id = l.item_id;
    v_vq := v_vq + (v_target - l.system_qty);
    v_vv := v_vv + (v_target - l.system_qty) * coalesce(v_cost, 0);
  end loop;

  update public.stock_opnames
     set status = 'final', finalized_at = now(), total_variance_qty = v_vq, total_variance_value = v_vv
   where id = p_id;
  return jsonb_build_object('variance_qty', v_vq, 'variance_value', v_vv);
end;
$$;
revoke all on function public.opname_finalize(uuid, boolean) from public, anon;
grant execute on function public.opname_finalize(uuid, boolean) to authenticated;

-- Hapus akun karyawan (Owner). Riwayat transaksi tetap ada; absensi akun itu ikut terhapus.
create or replace function public.admin_delete_user(p_user uuid)
returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_owner() then raise exception 'Hanya Owner yang boleh menghapus akun'; end if;
  if p_user = auth.uid() then raise exception 'Anda tidak bisa menghapus akun Anda sendiri'; end if;
  if (select role from public.profiles where id = p_user) = 'owner'
     and (select count(*) from public.profiles where role = 'owner' and active and id <> p_user) = 0 then
    raise exception 'Tidak bisa menghapus Owner terakhir';
  end if;
  delete from auth.users where id = p_user;
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ---------- 5. DATA AWAL ----------

-- Rekening awal (bisa diubah di menu Pengaturan)
insert into public.cash_accounts (name, kind, sort)
select * from (values ('Kas Toko', 'cash', 1), ('Bank Utama', 'bank', 2)) v(name, kind, sort)
where not exists (select 1 from public.cash_accounts);

-- Metode bayar awal -> rekening (bisa diubah di Pengaturan)
insert into public.payment_methods (name, account_id, is_cash, sort)
select v.name, (select id from public.cash_accounts where kind = v.kind order by sort limit 1), v.is_cash, v.sort
from (values ('Tunai', 'cash', true, 1), ('QRIS', 'bank', false, 2), ('Debit', 'bank', false, 3), ('Transfer', 'bank', false, 4)) v(name, kind, is_cash, sort)
where not exists (select 1 from public.payment_methods);

-- Shift awal
insert into public.shifts (name, start_time, end_time)
select * from (values ('Pagi', '09:00'::time, '17:00'::time), ('Siang', '13:00'::time, '21:00'::time)) v(name, s, e)
where not exists (select 1 from public.shifts);

-- Contoh checklist (bisa diubah / dihapus di menu Checklist)
insert into public.checklist_templates (shift_id, title, sort)
select s.id, v.title, v.sort
from public.shifts s
join (values
  ('Pagi', 'Buka toko, nyalakan lampu, AC, dan musik', 1),
  ('Pagi', 'Cek kebersihan lantai, kaca, dan fitting room', 2),
  ('Pagi', 'Rapikan dan lengkapi display produk', 3),
  ('Pagi', 'Cek uang kembalian dan kas awal', 4),
  ('Pagi', 'Cek barang datang / kiriman hari ini', 5),
  ('Siang', 'Cek ulang kerapian display dan fitting room', 1),
  ('Siang', 'Input barang datang ke POS', 2),
  ('Siang', 'Packing dan kirim pesanan online', 3),
  ('Siang', 'Hitung kas dan rekap penjualan hari ini', 4),
  ('Siang', 'Tutup toko: matikan lampu & AC, kunci pintu', 5)
) v(shift_name, title, sort) on v.shift_name = s.name
where not exists (select 1 from public.checklist_templates);

-- Daftar akun (COA) Orsyle - toko fashion multi-brand
insert into public.coa (code, name, type, grp, input_dir, cf, system) values
  -- ASET
  ('1-1100', 'Kas',                                  'asset',        'Aset Lancar',  null, null, true),
  ('1-1200', 'Bank',                                 'asset',        'Aset Lancar',  null, null, true),
  ('1-1300', 'Persediaan Barang Dagang',             'asset',        'Aset Lancar',  null, null, true),
  ('1-2100', 'Peralatan Toko (rak, display, manekin)','asset',       'Aset Tetap',   null, null, true),
  ('1-2200', 'Peralatan Elektronik (AC, komputer, CCTV)','asset',    'Aset Tetap',   null, null, true),
  ('1-2300', 'Furnitur & Perabot',                   'asset',        'Aset Tetap',   null, null, true),
  ('1-2400', 'Renovasi & Interior Toko',             'asset',        'Aset Tetap',   null, null, true),
  ('1-2500', 'Kendaraan',                            'asset',        'Aset Tetap',   null, null, true),
  ('1-2600', 'Aset Tetap Lainnya',                   'asset',        'Aset Tetap',   null, null, true),
  ('1-2900', 'Akumulasi Penyusutan Aset Tetap',      'contra_asset', 'Aset Tetap',   null, null, true),
  -- LIABILITAS
  ('2-1100', 'Utang Usaha (Brand/Supplier)',         'liability',    'Liabilitas Jangka Pendek', 'out',  'operating', true),
  ('2-2100', 'Utang Bank / Pinjaman',                'liability',    'Pinjaman',                 'both', 'financing', true),
  -- EKUITAS
  ('3-1100', 'Modal Pemilik',                        'equity',       'Ekuitas',      'in',  'financing', true),
  ('3-1200', 'Prive (Penarikan Pemilik)',            'equity',       'Ekuitas',      'out', 'financing', true),
  ('3-2100', 'Laba Ditahan',                         'equity',       'Ekuitas',      null,  null, true),
  ('3-2200', 'Laba Tahun Berjalan',                  'equity',       'Ekuitas',      null,  null, true),
  -- PENDAPATAN
  ('4-1100', 'Penjualan Toko (Offline)',             'revenue',      'Pendapatan Usaha', 'in',  'operating', false),
  ('4-1200', 'Penjualan Online (Website/IG/WhatsApp)','revenue',     'Pendapatan Usaha', 'in',  'operating', false),
  ('4-1300', 'Penjualan Marketplace',                'revenue',      'Pendapatan Usaha', 'in',  'operating', false),
  ('4-1400', 'Penjualan Grosir / Reseller',          'revenue',      'Pendapatan Usaha', 'in',  'operating', false),
  ('4-2100', 'Retur & Diskon Penjualan',             'revenue',      'Pendapatan Usaha', 'out', 'operating', false),
  -- HPP
  ('5-1100', 'Harga Pokok Penjualan',                'cogs',         'Harga Pokok Penjualan', null,  null, true),
  ('5-1200', 'Biaya Angkut Pembelian',               'cogs',         'Harga Pokok Penjualan', 'out', 'operating', false),
  -- BEBAN OPERASIONAL
  ('6-1100', 'Iklan & Promosi',                      'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-1200', 'Komisi & Biaya Marketplace',           'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-1300', 'Packaging & Kemasan',                  'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-1400', 'Ongkos Kirim Penjualan',               'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-1500', 'Biaya Admin Bank & Pembayaran (QRIS/EDC)','expense','Beban Penjualan & Pemasaran','out', 'operating', false),
  ('6-2100', 'Gaji & Upah',                          'expense', 'Beban Karyawan', 'out', 'operating', false),
  ('6-2200', 'Bonus, Insentif & Tunjangan',          'expense', 'Beban Karyawan', 'out', 'operating', false),
  ('6-2300', 'Konsumsi & Kesejahteraan Karyawan',    'expense', 'Beban Karyawan', 'out', 'operating', false),
  ('6-3100', 'Sewa Tempat',                          'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3200', 'Listrik, Air & Internet',              'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3300', 'Perlengkapan Toko & ATK',              'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3400', 'Kebersihan & Keamanan',                'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3500', 'Perbaikan & Pemeliharaan',             'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3600', 'Transportasi & Perjalanan',            'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3700', 'Perizinan, Pajak & Retribusi',         'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-1700', 'Royalti',                              'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-1800', 'Entertainment',                        'expense', 'Beban Penjualan & Pemasaran', 'out', 'operating', false),
  ('6-2400', 'Jasa Freelance (Desain, dll)',         'expense', 'Beban Karyawan', 'out', 'operating', false),
  ('6-3800', 'Sedekah & Zakat',                      'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-3900', 'Beban Operasional Lain-lain',          'expense', 'Beban Umum & Administrasi', 'out', 'operating', false),
  ('6-9100', 'Beban Penyusutan Aset Tetap',          'expense', 'Penyusutan', null, null, true),
  -- PENDAPATAN & BEBAN LAIN
  ('7-1100', 'Pendapatan Bunga & Jasa Giro',         'other_income',  'Pendapatan Lain-lain', 'in',  'operating', false),
  ('7-1200', 'Laba Penjualan Aset / Barang Bekas',   'other_income',  'Pendapatan Lain-lain', 'in',  'operating', false),
  ('7-1900', 'Pendapatan Lain-lain',                 'other_income',  'Pendapatan Lain-lain', 'in',  'operating', false),
  ('7-2100', 'Beban Bunga Pinjaman',                 'other_expense', 'Beban Lain-lain',      'out', 'operating', false),
  ('7-2200', 'Kerugian Barang Rusak / Hilang',       'other_expense', 'Beban Lain-lain',      'out', 'operating', false),
  ('7-2300', 'Denda & Sanksi',                        'other_expense', 'Beban Lain-lain',      'out', 'operating', false),
  ('7-2400', 'Kerugian Selisih Kurs',               'other_expense', 'Beban Lain-lain',      'out', 'operating', false),
  ('7-2900', 'Beban Lain-lain Non-operasional',      'other_expense', 'Beban Lain-lain',      'out', 'operating', false)
on conflict (code) do nothing;

-- ---------- 6. KEAMANAN (Row Level Security) ----------
--   OWNER : semuanya
--   STAFF : absen, checklist, catat kedatangan barang, unggah SURAT JALAN.
--           Tidak bisa membuka keuangan, aset, pembayaran, maupun bukti bayar.

alter table public.profiles            enable row level security;
alter table public.settings            enable row level security;
alter table public.cash_accounts       enable row level security;
alter table public.coa                 enable row level security;
alter table public.transactions        enable row level security;
alter table public.transfers           enable row level security;
alter table public.assets              enable row level security;
alter table public.inventory_snapshots enable row level security;
alter table public.goods_receipts      enable row level security;
alter table public.goods_receipt_items enable row level security;
alter table public.receipt_payments    enable row level security;
alter table public.documents           enable row level security;
alter table public.shifts              enable row level security;
alter table public.attendance          enable row level security;
alter table public.checklist_templates enable row level security;
alter table public.checklist_logs      enable row level security;
alter table public.shift_reports       enable row level security;

-- profiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_owner());
drop policy if exists "profiles_update_owner" on public.profiles;
create policy "profiles_update_owner" on public.profiles
  for update to authenticated using (public.is_owner()) with check (public.is_owner());

-- tabel khusus owner
drop policy if exists "settings_owner" on public.settings;
create policy "settings_owner" on public.settings
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "cash_accounts_owner" on public.cash_accounts;
create policy "cash_accounts_owner" on public.cash_accounts
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "trx_owner" on public.transactions;
drop policy if exists "trx_select_owner" on public.transactions;
create policy "trx_select_owner" on public.transactions
  for select to authenticated using (public.is_owner());
drop policy if exists "trx_insert_owner" on public.transactions;
create policy "trx_insert_owner" on public.transactions
  for insert to authenticated with check (public.is_owner() and source = 'manual');
drop policy if exists "trx_update_owner" on public.transactions;
create policy "trx_update_owner" on public.transactions
  for update to authenticated using (public.is_owner() and source = 'manual') with check (public.is_owner() and source = 'manual');
drop policy if exists "trx_delete_owner" on public.transactions;
create policy "trx_delete_owner" on public.transactions
  for delete to authenticated using (public.is_owner() and source = 'manual');
drop policy if exists "transfers_owner" on public.transfers;
create policy "transfers_owner" on public.transfers
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "assets_owner" on public.assets;
create policy "assets_owner" on public.assets
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "snap_owner" on public.inventory_snapshots;
create policy "snap_owner" on public.inventory_snapshots
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "payments_owner" on public.receipt_payments;
create policy "payments_owner" on public.receipt_payments
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- coa
drop policy if exists "coa_select" on public.coa;
create policy "coa_select" on public.coa
  for select to authenticated using (public.is_active());
drop policy if exists "coa_write_owner" on public.coa;
create policy "coa_write_owner" on public.coa
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- goods_receipts
drop policy if exists "receipts_select" on public.goods_receipts;
create policy "receipts_select" on public.goods_receipts
  for select to authenticated using (public.is_active());
drop policy if exists "receipts_insert" on public.goods_receipts;
create policy "receipts_insert" on public.goods_receipts
  for insert to authenticated with check (public.is_active() and created_by = auth.uid());
drop policy if exists "receipts_update" on public.goods_receipts;
create policy "receipts_update" on public.goods_receipts
  for update to authenticated using (public.is_active()) with check (public.is_active());
drop policy if exists "receipts_delete_owner" on public.goods_receipts;
create policy "receipts_delete_owner" on public.goods_receipts
  for delete to authenticated using (public.is_owner());

-- goods_receipt_items
drop policy if exists "items_all" on public.goods_receipt_items;
create policy "items_all" on public.goods_receipt_items
  for all to authenticated using (public.is_active()) with check (public.is_active());

-- documents
drop policy if exists "docs_select" on public.documents;
create policy "docs_select" on public.documents
  for select to authenticated
  using (public.is_owner() or (public.is_active() and doc_type = 'surat_jalan'));
drop policy if exists "docs_insert" on public.documents;
create policy "docs_insert" on public.documents
  for insert to authenticated
  with check (created_by = auth.uid()
              and (public.is_owner() or (public.is_active() and doc_type = 'surat_jalan')));
drop policy if exists "docs_update_owner" on public.documents;
create policy "docs_update_owner" on public.documents
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "docs_delete_owner" on public.documents;
create policy "docs_delete_owner" on public.documents
  for delete to authenticated using (public.is_owner());

-- shifts
drop policy if exists "shifts_select" on public.shifts;
create policy "shifts_select" on public.shifts
  for select to authenticated using (public.is_active());
drop policy if exists "shifts_write_owner" on public.shifts;
create policy "shifts_write_owner" on public.shifts
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- attendance
drop policy if exists "att_select" on public.attendance;
create policy "att_select" on public.attendance
  for select to authenticated using (user_id = auth.uid() or public.is_manager());
drop policy if exists "att_insert" on public.attendance;
create policy "att_insert" on public.attendance
  for insert to authenticated with check (public.is_active() and user_id = auth.uid());
drop policy if exists "att_update" on public.attendance;
create policy "att_update" on public.attendance
  for update to authenticated
  using (user_id = auth.uid() or public.is_manager())
  with check (user_id = auth.uid() or public.is_manager());
drop policy if exists "att_delete_owner" on public.attendance;
create policy "att_delete_owner" on public.attendance
  for delete to authenticated using (public.is_owner());

-- checklist
drop policy if exists "chk_tpl_select" on public.checklist_templates;
create policy "chk_tpl_select" on public.checklist_templates
  for select to authenticated using (public.is_active());
drop policy if exists "chk_tpl_write_owner" on public.checklist_templates;
create policy "chk_tpl_write_owner" on public.checklist_templates
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

drop policy if exists "chk_log_select" on public.checklist_logs;
create policy "chk_log_select" on public.checklist_logs
  for select to authenticated using (public.is_active());
drop policy if exists "chk_log_insert" on public.checklist_logs;
create policy "chk_log_insert" on public.checklist_logs
  for insert to authenticated with check (public.is_active() and done_by = auth.uid());
drop policy if exists "chk_log_delete" on public.checklist_logs;
create policy "chk_log_delete" on public.checklist_logs
  for delete to authenticated using (public.is_owner() or done_by = auth.uid());


-- ---------- 6b. KEAMANAN tabel baru ----------
alter table public.items               enable row level security;
alter table public.item_costs          enable row level security;
alter table public.stock_movements     enable row level security;
alter table public.pos_settings        enable row level security;
alter table public.payment_methods     enable row level security;
alter table public.sale_counter        enable row level security;
alter table public.sales               enable row level security;
alter table public.sale_items          enable row level security;
alter table public.sale_payments       enable row level security;
alter table public.stock_opnames       enable row level security;
alter table public.stock_opname_lines  enable row level security;

-- laporan shift: semua karyawan aktif mengisi; hanya Owner menghapus
drop policy if exists "shrep_select" on public.shift_reports;
create policy "shrep_select" on public.shift_reports for select to authenticated using (public.is_active());
drop policy if exists "shrep_insert" on public.shift_reports;
create policy "shrep_insert" on public.shift_reports for insert to authenticated with check (public.is_active());
drop policy if exists "shrep_update" on public.shift_reports;
create policy "shrep_update" on public.shift_reports for update to authenticated using (public.is_active()) with check (public.is_active());
drop policy if exists "shrep_delete_owner" on public.shift_reports;
create policy "shrep_delete_owner" on public.shift_reports for delete to authenticated using (public.is_owner());

-- barang: semua karyawan aktif boleh melihat; hanya Owner mengubah
drop policy if exists "items_select" on public.items;
create policy "items_select" on public.items for select to authenticated using (public.is_active());
drop policy if exists "items_write_owner" on public.items;
create policy "items_write_owner" on public.items for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- harga modal: hanya Owner
drop policy if exists "costs_owner" on public.item_costs;
create policy "costs_owner" on public.item_costs for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- buku stok: semua boleh lihat; hanya Owner menambah penyesuaian manual (selebihnya lewat fungsi)
drop policy if exists "mv_select" on public.stock_movements;
create policy "mv_select" on public.stock_movements for select to authenticated using (public.is_active());
drop policy if exists "mv_insert_owner" on public.stock_movements;
create policy "mv_insert_owner" on public.stock_movements for insert to authenticated
  with check (public.is_manager() and kind in ('adjust', 'opening'));

-- pengaturan kasir
drop policy if exists "possettings_select" on public.pos_settings;
create policy "possettings_select" on public.pos_settings for select to authenticated using (public.is_active());
drop policy if exists "possettings_write" on public.pos_settings;
create policy "possettings_write" on public.pos_settings for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "paymethods_select" on public.payment_methods;
create policy "paymethods_select" on public.payment_methods for select to authenticated using (public.is_active());
drop policy if exists "paymethods_write" on public.payment_methods;
create policy "paymethods_write" on public.payment_methods for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- penjualan: dibaca semua karyawan aktif; ditulis HANYA lewat pos_checkout / pos_void_sale
drop policy if exists "sales_select" on public.sales;
create policy "sales_select" on public.sales for select to authenticated using (public.is_active());
drop policy if exists "sale_items_select" on public.sale_items;
create policy "sale_items_select" on public.sale_items for select to authenticated using (public.is_active());
drop policy if exists "sale_payments_select" on public.sale_payments;
create policy "sale_payments_select" on public.sale_payments for select to authenticated using (public.is_active());

-- opname
drop policy if exists "opname_select" on public.stock_opnames;
create policy "opname_select" on public.stock_opnames for select to authenticated using (public.is_active());
drop policy if exists "opname_write_owner" on public.stock_opnames;
create policy "opname_write_owner" on public.stock_opnames for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
drop policy if exists "opname_delete_owner" on public.stock_opnames;
create policy "opname_delete_owner" on public.stock_opnames for delete to authenticated using (public.is_owner());

drop policy if exists "opl_select" on public.stock_opname_lines;
create policy "opl_select" on public.stock_opname_lines for select to authenticated using (public.is_active());
drop policy if exists "opl_update" on public.stock_opname_lines;
create policy "opl_update" on public.stock_opname_lines for update to authenticated
  using (public.is_active() and exists (select 1 from public.stock_opnames o where o.id = opname_id and o.status = 'draft'))
  with check (public.is_active() and exists (select 1 from public.stock_opnames o where o.id = opname_id and o.status = 'draft'));

-- ---------- 7. PENYIMPANAN FILE BUKTI (Storage) ----------
--   surat_jalan/...  -> owner & staff aktif
--   bukti_bayar/..., bukti_transaksi/...  -> hanya owner

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'evidence', 'evidence', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

drop policy if exists "evidence_select" on storage.objects;
create policy "evidence_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'evidence' and (
    public.is_owner() or (public.is_active() and (storage.foldername(name))[1] = 'surat_jalan')
  ));

drop policy if exists "evidence_insert" on storage.objects;
create policy "evidence_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'evidence' and (
    public.is_owner() or (public.is_active() and (storage.foldername(name))[1] = 'surat_jalan')
  ));

drop policy if exists "evidence_delete_owner" on storage.objects;
create policy "evidence_delete_owner" on storage.objects
  for delete to authenticated
  using (bucket_id = 'evidence' and public.is_owner());


-- =====================================================================
-- v3.2  Akun tanpa email, gaji & KPI, Google Drive, Shopify
-- =====================================================================

-- ---------- Pembuatan akun auth (dipakai Owner & pembuatan Owner pertama) ----------
create or replace function public._create_auth_user(p_email text, p_password text, p_full_name text)
returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  uid  uuid := gen_random_uuid();
  mail text := lower(trim(p_email));
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', coalesce(nullif(trim(p_full_name), ''), split_part(mail, '@', 1))),
    now(), now(), '', '', '', '', '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), uid, uid::text,
    jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true),
    'email', now(), now(), now()
  );
  return uid;
end;
$$;
revoke all on function public._create_auth_user(text, text, text) from public, anon, authenticated;

-- Akun Owner pertama hanya dengan username + PIN (hanya boleh jika belum ada akun sama sekali)
create or replace function public.bootstrap_owner(p_username text, p_pin text, p_full_name text)
returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  uname text := lower(trim(p_username));
  uid uuid;
begin
  if exists (select 1 from public.profiles) then raise exception 'Akun Owner sudah ada'; end if;
  if uname !~ '^[a-z0-9._-]{3,30}$' then raise exception 'Username 3-30 karakter: huruf kecil, angka, titik, strip'; end if;
  if p_pin !~ '^[0-9]{6}$' then raise exception 'PIN harus 6 angka'; end if;
  uid := public._create_auth_user(uname || '@orsyle.local', p_pin, p_full_name);
  update public.profiles set active = true, role = 'owner' where id = uid;
  return uid;
end;
$$;
revoke all on function public.bootstrap_owner(text, text, text) from public;
grant execute on function public.bootstrap_owner(text, text, text) to anon, authenticated;

-- ---------- Gaji, potongan telat, KPI ----------
alter table public.profiles add column if not exists daily_rate numeric(14,2) not null default 0;
alter table public.profiles add column if not exists off_days smallint[] not null default '{}';   -- 0=Minggu .. 6=Sabtu
alter table public.settings add column if not exists late_fee_per_min numeric(12,2) not null default 1000;
alter table public.settings add column if not exists late_max_min integer not null default 50;
alter table public.settings add column if not exists late_grace_min integer not null default 0;

create table if not exists public.payroll_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  work_date   date not null,
  kind        text not null default 'daily' check (kind in ('daily', 'bonus', 'deduction')),
  amount      numeric(14,2) not null check (amount >= 0),
  note        text,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_pay_user_date on public.payroll_entries (user_id, work_date);
-- satu gaji harian per orang per hari (bonus & potongan boleh lebih dari satu)
create unique index if not exists uq_pay_daily on public.payroll_entries (user_id, work_date) where kind = 'daily';

create table if not exists public.kpis (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  metric      text not null check (metric in ('ontime_days', 'sales_total', 'checklist_done', 'manual')),
  target      numeric(16,2) not null check (target > 0),
  reward      numeric(14,2) not null check (reward >= 0),
  user_id     uuid references public.profiles(id) on delete cascade,   -- kosong = berlaku untuk semua karyawan
  active      boolean not null default true,
  note        text,
  created_at  timestamptz not null default now()
);
create table if not exists public.kpi_results (
  kpi_id   uuid not null references public.kpis(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  month    text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  value    numeric(16,2) not null default 0,
  primary key (kpi_id, user_id, month)
);

alter table public.payroll_entries enable row level security;
alter table public.kpis            enable row level security;
alter table public.kpi_results     enable row level security;
drop policy if exists "pay_select" on public.payroll_entries;
create policy "pay_select" on public.payroll_entries for select to authenticated using (user_id = auth.uid() or public.is_owner());
drop policy if exists "pay_write_owner" on public.payroll_entries;
create policy "pay_write_owner" on public.payroll_entries for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "kpi_select" on public.kpis;
create policy "kpi_select" on public.kpis for select to authenticated using (public.is_active());
drop policy if exists "kpi_write_owner" on public.kpis;
create policy "kpi_write_owner" on public.kpis for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "kpir_select" on public.kpi_results;
create policy "kpir_select" on public.kpi_results for select to authenticated using (user_id = auth.uid() or public.is_owner());
drop policy if exists "kpir_write_owner" on public.kpi_results;
create policy "kpir_write_owner" on public.kpi_results for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ---------- Dokumen: penyimpanan Google Drive, hash anti-duplikat ----------
alter table public.documents add column if not exists storage text not null default 'supabase' check (storage in ('supabase', 'drive'));
alter table public.documents add column if not exists drive_id text;
alter table public.documents add column if not exists file_hash text;
alter table public.documents add column if not exists size_bytes integer;
create index if not exists idx_doc_hash on public.documents (file_hash);

-- ---------- Shopify: stok satu sumber (sistem ini), dikirim sebagai angka mutlak ----------
alter table public.stock_movements drop constraint if exists stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('opening', 'receipt', 'sale', 'void', 'adjust', 'opname', 'online', 'online_return'));

alter table public.items add column if not exists shopify_variant_id text;
alter table public.items add column if not exists shopify_inventory_item_id text;
create unique index if not exists uq_items_shopify_variant on public.items (shopify_variant_id) where shopify_variant_id is not null;

create table if not exists public.shopify_settings (
  id             smallint primary key default 1 check (id = 1),
  enabled        boolean not null default false,
  shop_domain    text,
  location_id    text,
  last_push_at   timestamptz,
  last_event_at  timestamptz,
  last_error     text,
  last_error_at  timestamptz
);
insert into public.shopify_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.shopify_queue (
  item_id    uuid primary key references public.items(id) on delete cascade,
  queued_at  timestamptz not null default clock_timestamp()
);
create table if not exists public.shopify_orders (
  shopify_order_id  text primary key,
  name              text,
  status            text not null default 'open' check (status in ('open', 'cancelled')),
  unmapped          jsonb not null default '[]',
  created_at        timestamptz not null default now()
);
create table if not exists public.shopify_order_lines (
  shopify_line_id   text primary key,
  shopify_order_id  text not null references public.shopify_orders(shopify_order_id) on delete cascade,
  item_id           uuid references public.items(id) on delete set null,
  qty               integer not null,
  restocked_qty     integer not null default 0
);
create table if not exists public.shopify_refunds (
  refund_id   text primary key,
  created_at  timestamptz not null default now()
);

alter table public.shopify_settings    enable row level security;
alter table public.shopify_queue       enable row level security;
alter table public.shopify_orders      enable row level security;
alter table public.shopify_order_lines enable row level security;
alter table public.shopify_refunds     enable row level security;
drop policy if exists "shop_set_owner" on public.shopify_settings;
create policy "shop_set_owner" on public.shopify_settings for select to authenticated using (public.is_owner());
drop policy if exists "shop_ord_owner" on public.shopify_orders;
create policy "shop_ord_owner" on public.shopify_orders for select to authenticated using (public.is_owner());
-- (queue, lines, refunds: tanpa kebijakan = hanya service role / fungsi database)

-- setiap perubahan stok pada barang yang terhubung -> masuk antrean kirim (satu baris per barang, tidak dobel)
create or replace function public.shopify_enqueue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.shopify_inventory_item_id is not null
     and (select enabled from public.shopify_settings where id = 1) then
    insert into public.shopify_queue (item_id, queued_at) values (new.id, clock_timestamp())
    on conflict (item_id) do update set queued_at = excluded.queued_at;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_shopify_enqueue on public.items;
create trigger trg_shopify_enqueue after update of qty_on_hand on public.items
  for each row when (old.qty_on_hand is distinct from new.qty_on_hand)
  execute function public.shopify_enqueue();

-- Pesanan / pembatalan / refund dari Shopify. Aman dipanggil berulang (idempoten) dan tidak peduli urutan kedatangan.
-- v3.5: pesanan juga otomatis menjadi PENJUALAN (channel online) dan masuk kas ke rekening Shopify bila sudah dipilih.
create or replace function public._shopify_coa_in() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select code from public.coa where code = '4-1200' and active), (select pos_sales_coa from public.settings where id = 1), '4-1100');
$$;
create or replace function public.shopify_order_event(p_topic text, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  oid text; oname text; rc integer; st text; li jsonb; r jsonb; ln record;
  itm uuid; q integer; rest integer; unm jsonb := '[]'; n integer := 0;
  v_acc uuid; v_sale uuid; v_no text; v_date date; v_sub numeric := 0; v_total numeric; v_price numeric; v_it public.items;
  v_amt numeric; v_ref numeric; v_left numeric; v_paid numeric; v_ret text; pay record;
begin
  update public.shopify_settings set last_event_at = now() where id = 1;
  select account_id into v_acc from public.shopify_settings where id = 1;
  select coalesce(pos_return_coa, '4-2100') into v_ret from public.settings where id = 1;

  if p_topic = 'orders/create' then
    oid := p_payload->>'id'; oname := coalesce(p_payload->>'name', '#' || oid);
    if oid is null then raise exception 'payload tanpa id'; end if;
    v_date := coalesce(nullif(left(p_payload->>'created_at', 10), '')::date, current_date);
    v_total := coalesce(nullif(p_payload->>'total_price', '')::numeric, 0);
    insert into public.shopify_orders (shopify_order_id, name, total, order_date) values (oid, oname, v_total, v_date) on conflict do nothing;
    get diagnostics rc = row_count;
    if rc = 0 then return jsonb_build_object('status', 'duplicate'); end if;

    v_sale := gen_random_uuid();
    v_no := 'SH-' || regexp_replace(oname, '^#', '');
    if exists (select 1 from public.sales where sale_no = v_no) then v_no := v_no || '-' || substr(oid, greatest(length(oid) - 3, 1)); end if;
    insert into public.sales (id, sale_no, sale_date, customer, note, cashier_name, channel)
    values (v_sale, v_no, v_date,
            nullif(trim(concat_ws(' ', p_payload#>>'{customer,first_name}', p_payload#>>'{customer,last_name}')), ''),
            'Pesanan website ' || oname, 'Shopify', 'online');

    for li in select * from jsonb_array_elements(coalesce(p_payload->'line_items', '[]')) loop
      q := coalesce((li->>'quantity')::integer, 0);
      if q <= 0 then continue; end if;
      v_price := coalesce(nullif(li->>'price', '')::numeric, 0);
      select id into itm from public.items where shopify_variant_id = li->>'variant_id';
      if itm is null then
        unm := unm || jsonb_build_array(jsonb_build_object('line', li->>'id', 'variant', li->>'variant_id', 'title', li->>'title', 'qty', q));
        insert into public.sale_items (sale_id, item_id, name, detail, qty, unit_price, line_total)
        values (v_sale, null, coalesce(li->>'title', 'Produk website'), nullif(li->>'variant_title', ''), q, v_price, q * v_price);
        v_sub := v_sub + q * v_price;
        continue;
      end if;
      select * into v_it from public.items where id = itm;
      insert into public.sale_items (sale_id, item_id, name, detail, barcode, qty, unit_price, line_total)
      values (v_sale, itm, v_it.name, nullif(concat_ws(' / ', v_it.color, v_it.size), ''), v_it.barcode, q, v_price, q * v_price);
      v_sub := v_sub + q * v_price;
      insert into public.shopify_order_lines (shopify_line_id, shopify_order_id, item_id, qty)
        values (li->>'id', oid, itm, q) on conflict do nothing;
      get diagnostics rc = row_count;
      if rc = 1 then
        insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note, created_by)
          values (itm, v_date, -q, 'online', 'sale', v_sale, 'Shopify ' || oname, null);
        n := n + 1;
      end if;
    end loop;
    if v_total > v_sub then   -- ongkir / biaya lain
      insert into public.sale_items (sale_id, item_id, name, qty, unit_price, line_total)
      values (v_sale, null, 'Ongkir & biaya lain', 1, v_total - v_sub, v_total - v_sub);
      v_sub := v_total;
    end if;
    update public.sales set subtotal = v_sub, discount = greatest(v_sub - v_total, 0), total = v_total, paid = v_total where id = v_sale;
    if v_acc is not null and v_total > 0 then
      insert into public.sale_payments (sale_id, method_name, account_id, amount) values (v_sale, 'Shopify', v_acc, v_total);
      perform public._pos_book(v_date, v_acc, public._shopify_coa_in(), 'in', v_total, 'Rekap penjualan online Shopify');
    end if;
    update public.shopify_orders set unmapped = unm, sale_id = v_sale where shopify_order_id = oid;
    return jsonb_build_object('status', 'ok', 'lines', n, 'unmapped', jsonb_array_length(unm));

  elsif p_topic = 'orders/cancelled' then
    oid := p_payload->>'id'; oname := coalesce(p_payload->>'name', '#' || oid);
    insert into public.shopify_orders (shopify_order_id, name, status) values (oid, oname, 'cancelled') on conflict do nothing;
    get diagnostics rc = row_count;
    if rc = 1 then return jsonb_build_object('status', 'cancel_before_create'); end if;   -- pembatalan tiba lebih dulu
    select status, name, sale_id, refund_booked into st, oname, v_sale, v_ref from public.shopify_orders where shopify_order_id = oid for update;
    if st = 'cancelled' then return jsonb_build_object('status', 'duplicate'); end if;
    for ln in select * from public.shopify_order_lines where shopify_order_id = oid and restocked_qty < qty and item_id is not null for update loop
      insert into public.stock_movements (item_id, qty, kind, note, created_by)
        values (ln.item_id, ln.qty - ln.restocked_qty, 'online_return', 'Batal Shopify ' || oname, null);
      update public.shopify_order_lines set restocked_qty = qty where shopify_line_id = ln.shopify_line_id;
      n := n + 1;
    end loop;
    update public.shopify_orders set status = 'cancelled' where shopify_order_id = oid;
    if v_sale is not null then
      update public.sales set status = 'void', voided_at = now(), void_reason = 'Dibatalkan di Shopify' where id = v_sale and status = 'done';
      v_left := coalesce(v_ref, 0);
      for pay in select * from public.sale_payments where sale_id = v_sale and account_id is not null and amount > 0 loop
        v_amt := greatest(pay.amount - v_left, 0); v_left := greatest(v_left - pay.amount, 0);
        perform public._pos_book(public.today_local(), pay.account_id, v_ret, 'out', v_amt, 'Rekap pembatalan penjualan online Shopify');
      end loop;
    end if;
    return jsonb_build_object('status', 'ok', 'lines', n);

  elsif p_topic = 'refunds/create' then
    oid := p_payload->>'order_id';
    select name, sale_id, total, refund_booked into oname, v_sale, v_total, v_ref from public.shopify_orders where shopify_order_id = oid;
    if not found then return jsonb_build_object('status', 'order_unknown'); end if;   -- pemanggil membalas error agar Shopify mengulang
    insert into public.shopify_refunds (refund_id) values (p_payload->>'id') on conflict do nothing;
    get diagnostics rc = row_count;
    if rc = 0 then return jsonb_build_object('status', 'duplicate'); end if;
    v_amt := (select coalesce(sum(coalesce(nullif(t->>'amount', '')::numeric, 0)), 0) from jsonb_array_elements(coalesce(p_payload->'transactions', '[]')) t where t->>'kind' = 'refund');
    update public.shopify_orders set refunded = refunded + v_amt where shopify_order_id = oid;
    if v_sale is not null and v_acc is not null and (select status from public.sales where id = v_sale) = 'done' then
      select account_id into v_acc from public.sale_payments where sale_id = v_sale and account_id is not null limit 1;
      v_amt := least(v_amt, v_total - coalesce(v_ref, 0));
      if v_acc is not null and v_amt > 0 then
        perform public._pos_book(public.today_local(), v_acc, v_ret, 'out', v_amt, 'Rekap refund penjualan online Shopify');
        update public.shopify_orders set refund_booked = refund_booked + v_amt where shopify_order_id = oid;
      end if;
    end if;
    for r in select * from jsonb_array_elements(coalesce(p_payload->'refund_line_items', '[]')) loop
      if coalesce(r->>'restock_type', 'no_restock') not in ('return', 'cancel', 'legacy_restock') then continue; end if;
      select * into ln from public.shopify_order_lines where shopify_line_id = r->>'line_item_id' for update;
      if not found or ln.item_id is null then continue; end if;
      rest := least(coalesce((r->>'quantity')::integer, 0), ln.qty - ln.restocked_qty);
      if rest > 0 then
        insert into public.stock_movements (item_id, qty, kind, note, created_by)
          values (ln.item_id, rest, 'online_return', 'Refund Shopify ' || oname, null);
        update public.shopify_order_lines set restocked_qty = restocked_qty + rest where shopify_line_id = ln.shopify_line_id;
        n := n + 1;
      end if;
    end loop;
    return jsonb_build_object('status', 'ok', 'lines', n);
  end if;
  return jsonb_build_object('status', 'ignored');
end;
$$;

-- antrean kirim stok (dibaca Edge Function)
create or replace function public.shopify_pending(p_limit integer default 50)
returns table (item_id uuid, inventory_item_id text, qty integer, queued_at timestamptz)
language sql security definer set search_path = public as $$
  select q.item_id, i.shopify_inventory_item_id, i.qty_on_hand, q.queued_at
    from public.shopify_queue q join public.items i on i.id = q.item_id
   where i.shopify_inventory_item_id is not null
   order by q.queued_at limit greatest(1, least(p_limit, 200));
$$;
create or replace function public.shopify_done(p_item uuid, p_queued_at timestamptz)
returns void language sql security definer set search_path = public as $$
  delete from public.shopify_queue where item_id = p_item and queued_at = p_queued_at;   -- jika berubah lagi, biarkan masuk antrean
  ;
$$;
create or replace function public.shopify_queue_all()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.shopify_queue (item_id, queued_at)
    select id, clock_timestamp() from public.items where shopify_inventory_item_id is not null
  on conflict (item_id) do update set queued_at = excluded.queued_at;
  get diagnostics n = row_count;
  return n;
end;
$$;
create or replace function public.shopify_set_state(p_enabled boolean, p_domain text, p_location text, p_error text, p_pushed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.shopify_settings set
    enabled = coalesce(p_enabled, enabled),
    shop_domain = coalesce(p_domain, shop_domain),
    location_id = coalesce(p_location, location_id),
    last_push_at = case when p_pushed then now() else last_push_at end,
    last_error = case when p_pushed then null else p_error end,
    last_error_at = case when p_error is not null then now() else last_error_at end
  where id = 1;
end;
$$;
create or replace function public.shopify_save_mapping(p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare r jsonb; n integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    update public.items set shopify_variant_id = r->>'variant_id', shopify_inventory_item_id = r->>'inventory_item_id'
     where id = (r->>'item_id')::uuid;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.shopify_order_event(text, jsonb)       from public, anon, authenticated;
revoke all on function public.shopify_pending(integer)               from public, anon, authenticated;
revoke all on function public.shopify_done(uuid, timestamptz)        from public, anon, authenticated;
revoke all on function public.shopify_queue_all()                    from public, anon, authenticated;
revoke all on function public.shopify_set_state(boolean, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.shopify_save_mapping(jsonb)            from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.shopify_order_event(text, jsonb)       to service_role;
    grant execute on function public.shopify_pending(integer)               to service_role;
    grant execute on function public.shopify_done(uuid, timestamptz)        to service_role;
    grant execute on function public.shopify_queue_all()                    to service_role;
    grant execute on function public.shopify_set_state(boolean, text, text, text, boolean) to service_role;
    grant execute on function public.shopify_save_mapping(jsonb)            to service_role;
  end if;
end $$;

-- =====================================================================
-- v3.3: jadwal libur / full shift, form receiving (PIC, defect)
-- =====================================================================
alter table public.shifts add column if not exists auto_pick boolean not null default true;  -- false = tidak dipilih otomatis saat absen (mis. Full shift, hanya lewat jadwal)
insert into public.shifts (name, start_time, end_time, auto_pick)
select 'Full (Pagi-Malam)', '09:00'::time, '21:00'::time, false
where not exists (select 1 from public.shifts where auto_pick = false);

alter table public.profiles add column if not exists full_days smallint[] not null default '{}';  -- hari full shift mingguan (0=Minggu..6=Sabtu)

-- Jadwal per tanggal (menimpa pola mingguan). off = libur; selain itu wajib shift_id.
create table if not exists public.work_schedule (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  work_date  date not null,
  off        boolean not null default false,
  shift_id   uuid references public.shifts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, work_date),
  check (off or shift_id is not null)
);
create index if not exists idx_sched_date on public.work_schedule (work_date);
alter table public.work_schedule enable row level security;
drop policy if exists "sched_select" on public.work_schedule;
create policy "sched_select" on public.work_schedule for select to authenticated using (public.is_active());
drop policy if exists "sched_write_owner" on public.work_schedule;
create policy "sched_write_owner" on public.work_schedule for all to authenticated using (public.is_manager()) with check (public.is_manager());
grant select, insert, update, delete on public.work_schedule to authenticated;

alter table public.goods_receipts      add column if not exists pic text;
alter table public.goods_receipt_items add column if not exists defect_qty integer not null default 0 check (defect_qty >= 0);

-- Posting stok: yang masuk = diterima - defect
create or replace function public.post_receipt_to_stock(p_receipt uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.goods_receipts; l record; v_item uuid; v_cnt integer := 0; v_q integer;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select * into r from public.goods_receipts where id = p_receipt for update;
  if not found then raise exception 'Kedatangan tidak ditemukan'; end if;
  if r.stage = 'po' then raise exception 'Barang belum datang. Ubah tahap menjadi Sudah datang dulu'; end if;
  if r.stock_posted then raise exception 'Kedatangan ini sudah dimasukkan ke stok'; end if;

  for l in select * from public.goods_receipt_items where receipt_id = p_receipt and qty_received - defect_qty > 0 order by sort loop
    v_q := l.qty_received - l.defect_qty;
    v_item := l.item_id;
    if v_item is null then
      select id into v_item from public.items
       where lower(name) = lower(trim(l.item_name))
         and lower(coalesce(brand, ''))  = lower(coalesce(trim(r.brand), ''))
         and lower(coalesce(color, ''))  = lower(coalesce(trim(l.color), ''))
         and lower(coalesce(size, ''))   = lower(coalesce(trim(l.size), ''))
       limit 1;
    end if;
    if v_item is null then
      insert into public.items (name, brand, category, color, size, sell_price)
      values (trim(l.item_name), nullif(trim(r.brand), ''), nullif(trim(l.category), ''),
              nullif(trim(l.color), ''), nullif(trim(l.size), ''), coalesce(l.sell_price, 0))
      returning id into v_item;
    elsif coalesce(l.sell_price, 0) > 0 then
      update public.items set sell_price = l.sell_price, active = true where id = v_item;
    end if;
    if coalesce(l.unit_cost, 0) > 0 then
      insert into public.item_costs (item_id, cost) values (v_item, l.unit_cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;

    update public.goods_receipt_items set item_id = v_item where id = l.id;
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item, public.today_local(), v_q, 'receipt', 'receipt', p_receipt,
            'Barang datang ' || coalesce(r.invoice_no, r.brand));
    v_cnt := v_cnt + 1;
  end loop;

  update public.goods_receipts set stock_posted = true, stock_posted_at = now() where id = p_receipt;
  return v_cnt;
end;
$$;
revoke all on function public.post_receipt_to_stock(uuid) from public, anon;
grant execute on function public.post_receipt_to_stock(uuid) to authenticated;

-- =====================================================================
-- v3.4: jatuh tempo hutang, retur brand, pelanggan, target penjualan,
--       log aktivitas, pembukuan penjualan Shopify
-- =====================================================================
alter table public.goods_receipts add column if not exists due_date date;                 -- jatuh tempo pembayaran ke brand

create table if not exists public.brand_returns (
  id           uuid primary key default gen_random_uuid(),
  return_date  date not null default current_date,
  brand        text not null,
  item_name    text not null,
  size         text,
  qty          integer not null check (qty > 0),
  reason       text,
  status       text not null default 'diajukan' check (status in ('diajukan', 'dikirim', 'diganti', 'selesai')),
  note         text,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text,
  note        text,
  created_at  timestamptz not null default now()
);
create unique index if not exists uq_customer_name on public.customers (lower(name));
create table if not exists public.sales_targets (
  id       uuid primary key default gen_random_uuid(),
  month    text not null check (month ~ '^\d{4}-\d{2}$'),
  user_id  uuid references public.profiles(id) on delete cascade,     -- kosong = target toko
  amount   numeric(16,2) not null check (amount >= 0)
);
create unique index if not exists uq_target on public.sales_targets (month, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid));
create table if not exists public.audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  user_name   text,
  action      text not null,
  table_name  text not null,
  row_id      text,
  detail      jsonb
);
create index if not exists idx_audit_at on public.audit_log (at desc);

alter table public.settings add column if not exists locked_until date;                  -- tutup buku: transaksi sampai tanggal ini terkunci

alter table public.shopify_orders add column if not exists total numeric(16,2) not null default 0;
alter table public.shopify_orders add column if not exists refunded numeric(16,2) not null default 0;
alter table public.shopify_orders add column if not exists order_date date not null default current_date;
alter table public.shopify_orders add column if not exists booked_on date;

alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check check (source in ('manual', 'pos', 'shopify'));

-- RLS
alter table public.brand_returns enable row level security;
alter table public.customers     enable row level security;
alter table public.sales_targets enable row level security;
alter table public.audit_log     enable row level security;
drop policy if exists "ret_select" on public.brand_returns;
create policy "ret_select" on public.brand_returns for select to authenticated using (public.is_active());
drop policy if exists "ret_insert" on public.brand_returns;
create policy "ret_insert" on public.brand_returns for insert to authenticated with check (public.is_active());
drop policy if exists "ret_update" on public.brand_returns;
create policy "ret_update" on public.brand_returns for update to authenticated using (public.is_active()) with check (public.is_active());
drop policy if exists "ret_delete" on public.brand_returns;
create policy "ret_delete" on public.brand_returns for delete to authenticated using (public.is_owner());
drop policy if exists "cus_select" on public.customers;
create policy "cus_select" on public.customers for select to authenticated using (public.is_active());
drop policy if exists "cus_insert" on public.customers;
create policy "cus_insert" on public.customers for insert to authenticated with check (public.is_active());
drop policy if exists "cus_update" on public.customers;
create policy "cus_update" on public.customers for update to authenticated using (public.is_active()) with check (public.is_active());
drop policy if exists "cus_delete" on public.customers;
create policy "cus_delete" on public.customers for delete to authenticated using (public.is_owner());
drop policy if exists "tgt_select" on public.sales_targets;
create policy "tgt_select" on public.sales_targets for select to authenticated using (public.is_active());
drop policy if exists "tgt_write" on public.sales_targets;
create policy "tgt_write" on public.sales_targets for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "audit_select" on public.audit_log;
create policy "audit_select" on public.audit_log for select to authenticated using (public.is_owner());
grant select, insert, update, delete on public.brand_returns, public.customers, public.sales_targets to authenticated;
grant select on public.audit_log to authenticated;

-- (fitur tutup buku dibuang di v3.4; bersihkan sisa pemicu bila pernah terpasang)
drop trigger if exists trg_lock_transactions on public.transactions;
drop trigger if exists trg_lock_transfers on public.transfers;
drop function if exists public.guard_locked_period() cascade;

-- Log aktivitas: siapa mengubah apa
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb; rid text; skip boolean := false;
begin
  if tg_table_name = 'transactions' then
    if tg_op = 'DELETE' then skip := old.source <> 'manual'; else skip := new.source <> 'manual'; end if;   -- rekap POS / Shopify otomatis tidak dicatat
  end if;
  if skip then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then v := to_jsonb(old); else v := to_jsonb(new); end if;
  rid := v->>'id';
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('dari', o.value, 'jadi', n.value)), '{}'::jsonb) into v
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o on o.key = n.key
     where n.value is distinct from o.value and n.key not in ('qty_on_hand', 'is_low', 'search', 'updated_at', 'stock_posted_at');
    if v = '{}'::jsonb then return new; end if;
  end if;
  insert into public.audit_log (user_id, user_name, action, table_name, row_id, detail)
  values (auth.uid(), (select coalesce(nullif(full_name, ''), username) from public.profiles where id = auth.uid()), lower(tg_op), tg_table_name, rid, v);
  return coalesce(new, old);
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['transactions', 'transfers', 'goods_receipts', 'receipt_payments', 'items', 'stock_opnames', 'profiles', 'payroll_entries', 'kpis', 'settings', 'coa', 'assets', 'brand_returns', 'sales_targets'] loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;
drop trigger if exists trg_audit on public.sales;
create trigger trg_audit after update or delete on public.sales for each row execute function public.audit_row();

-- (v3.5) pembukuan manual dibuang: pesanan Shopify langsung jadi penjualan + kas otomatis
drop function if exists public.shopify_book_online(uuid);



-- v3.5: penjualan Shopify otomatis masuk daftar penjualan & kas
alter table public.sales add column if not exists channel text not null default 'toko';
alter table public.shopify_settings add column if not exists account_id uuid references public.cash_accounts(id) on delete set null;
alter table public.shopify_orders add column if not exists sale_id uuid references public.sales(id) on delete set null;
alter table public.shopify_orders add column if not exists refund_booked numeric(16,2) not null default 0;

-- Owner memilih rekening penerima uang Shopify. Penjualan online yang sudah masuk sebelum rekening dipilih ikut dibukukan.
create or replace function public.shopify_set_account(p_account uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare s record; n integer := 0;
begin
  if not public.is_owner() then raise exception 'Hanya Owner'; end if;
  update public.shopify_settings set account_id = p_account where id = 1;
  if p_account is null then return 0; end if;
  for s in select * from public.sales sa where sa.channel = 'online' and sa.status = 'done' and sa.total > 0
              and not exists (select 1 from public.sale_payments x where x.sale_id = sa.id) loop
    insert into public.sale_payments (sale_id, method_name, account_id, amount) values (s.id, 'Shopify', p_account, s.total);
    perform public._pos_book(s.sale_date, p_account, public._shopify_coa_in(), 'in', s.total, 'Rekap penjualan online Shopify');
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.shopify_set_account(uuid) from public, anon;
grant execute on function public.shopify_set_account(uuid) to authenticated;

-- v3.5: Permintaan karyawan -> disetujui / ditolak Owner
create table if not exists public.requests (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('stok', 'harga', 'batal', 'lainnya')),
  item_id       uuid references public.items(id) on delete set null,
  sale_id       uuid references public.sales(id) on delete set null,
  new_qty       integer check (new_qty >= 0),
  new_price     numeric(16,2) check (new_price >= 0),
  summary       text,                                  -- ringkasan permintaan (terbaca tanpa join)
  note          text,                                  -- alasan dari karyawan
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_name  text,
  created_at    timestamptz not null default now(),
  decided_name  text,
  decided_at    timestamptz,
  decision_note text
);
create index if not exists idx_req_status on public.requests (status, created_at desc);
alter table public.requests enable row level security;
drop policy if exists "req_select" on public.requests;
create policy "req_select" on public.requests for select to authenticated using (public.is_manager() or (public.is_active() and created_by = auth.uid()));
drop policy if exists "req_delete" on public.requests;
create policy "req_delete" on public.requests for delete to authenticated using (public.is_owner() or (created_by = auth.uid() and status = 'pending'));
grant select, delete on public.requests to authenticated;

create or replace function public.request_create(p_kind text, p_item uuid, p_sale uuid, p_new_qty integer, p_new_price numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_sum text; it public.items; s public.sales;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  if p_kind in ('stok', 'harga') then
    select * into it from public.items where id = p_item;
    if not found then raise exception 'Pilih barang dari daftar'; end if;
  end if;
  if p_kind = 'stok' then
    if p_new_qty is null then raise exception 'Isi stok yang seharusnya'; end if;
    v_sum := 'Stok ' || it.name || coalesce(' ' || nullif(concat_ws(' / ', it.color, it.size), ''), '') || ': ' || it.qty_on_hand || ' menjadi ' || p_new_qty;
  elsif p_kind = 'harga' then
    if p_new_price is null then raise exception 'Isi harga baru'; end if;
    v_sum := 'Harga ' || it.name || coalesce(' ' || nullif(concat_ws(' / ', it.color, it.size), ''), '') || ': Rp ' || it.sell_price::bigint || ' menjadi Rp ' || p_new_price::bigint;
  elsif p_kind = 'batal' then
    select * into s from public.sales where id = p_sale;
    if not found then raise exception 'Pilih penjualan dari daftar'; end if;
    v_sum := 'Batalkan penjualan ' || s.sale_no || ' (Rp ' || s.total::bigint || ')';
  elsif p_kind = 'lainnya' then
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Isi keterangan permintaan'; end if;
    v_sum := 'Permintaan lain';
  else raise exception 'Jenis permintaan tidak dikenal'; end if;
  insert into public.requests (kind, item_id, sale_id, new_qty, new_price, summary, note, created_by, created_name)
  values (p_kind, case when p_kind in ('stok', 'harga') then p_item end, case when p_kind = 'batal' then p_sale end,
          case when p_kind = 'stok' then p_new_qty end, case when p_kind = 'harga' then p_new_price end,
          v_sum, nullif(trim(p_note), ''), auth.uid(), v_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.request_create(text, uuid, uuid, integer, numeric, text) from public, anon;
grant execute on function public.request_create(text, uuid, uuid, integer, numeric, text) to authenticated;

-- Owner: setujui (perubahan langsung dijalankan) atau tolak
create or replace function public.request_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.requests; it public.items; v_name text; v_delta integer;
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor yang boleh memutuskan'; end if;
  select * into r from public.requests where id = p_id for update;
  if not found then raise exception 'Permintaan tidak ditemukan'; end if;
  if r.status <> 'pending' then raise exception 'Permintaan ini sudah diputuskan'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  if p_approve then
    if r.kind = 'stok' then
      select * into it from public.items where id = r.item_id for update;
      if not found then raise exception 'Barang sudah dihapus'; end if;
      v_delta := r.new_qty - it.qty_on_hand;
      if v_delta <> 0 then
        insert into public.stock_movements (item_id, qty, kind, ref_type, ref_id, note)
        values (r.item_id, v_delta, 'adjust', 'request', r.id, 'Permintaan ' || coalesce(r.created_name, '') || (case when r.note is null then '' else ': ' || r.note end));
      end if;
    elsif r.kind = 'harga' then
      update public.items set sell_price = r.new_price where id = r.item_id;
      if not found then raise exception 'Barang sudah dihapus'; end if;
    elsif r.kind = 'barang' then
      declare sz text; v_item uuid; v_pl jsonb := r.payload; v_list text[];
      begin
        v_list := case when length(trim(coalesce(v_pl->>'sizes', ''))) = 0 then array[null]::text[] else regexp_split_to_array(trim(v_pl->>'sizes'), '\s*,\s*') end;
        foreach sz in array v_list loop
          insert into public.items (name, brand, category, color, size, sell_price)
          values (v_pl->>'name', v_pl->>'brand', v_pl->>'category', v_pl->>'color', sz, (v_pl->>'price')::numeric) returning id into v_item;
          if (v_pl->>'stock')::integer > 0 then
            insert into public.stock_movements (item_id, qty, kind, ref_type, ref_id, note) values (v_item, (v_pl->>'stock')::integer, 'opening', 'request', r.id, 'Stok awal (permintaan)');
          end if;
        end loop;
      end;
    elsif r.kind = 'batal' then
      if r.sale_id is null then raise exception 'Penjualan sudah dihapus'; end if;
      if (select channel from public.sales where id = r.sale_id) = 'online' then raise exception 'Penjualan online dibatalkan lewat Shopify'; end if;
      perform public.pos_void_sale(r.sale_id, 'Permintaan ' || coalesce(r.created_name, '') || coalesce(': ' || r.note, ''));
    end if;
  end if;
  update public.requests set status = case when p_approve then 'approved' else 'rejected' end,
         decided_name = v_name, decided_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
end;
$$;
revoke all on function public.request_decide(uuid, boolean, text) from public, anon;
grant execute on function public.request_decide(uuid, boolean, text) to authenticated;
drop trigger if exists trg_audit on public.requests;
create trigger trg_audit after update on public.requests for each row execute function public.audit_row();

-- v3.6: akun karyawan perlu membaca aturan telat (tanpa data keuangan di tabel settings)
drop view if exists public.pay_settings;
create view public.pay_settings as
  select id, late_fee_per_min, late_max_min, late_grace_min from public.settings;
grant select on public.pay_settings to authenticated;

-- v3.6: karyawan boleh mengajukan barang baru (butuh persetujuan Owner)
alter table public.requests add column if not exists payload jsonb;
alter table public.requests drop constraint if exists requests_kind_check;
alter table public.requests add constraint requests_kind_check check (kind in ('stok', 'harga', 'batal', 'lainnya', 'barang'));

create or replace function public.request_item_new(p_name text, p_brand text, p_category text, p_color text, p_sizes text, p_price numeric, p_stock integer, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Isi nama barang'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  insert into public.requests (kind, summary, note, payload, created_by, created_name)
  values ('barang', 'Barang baru: ' || trim(p_name) || coalesce(' (' || nullif(trim(p_brand), '') || ')', '') || coalesce(', size ' || nullif(trim(p_sizes), ''), '') || ', harga Rp ' || coalesce(p_price, 0)::bigint || ', stok awal ' || coalesce(p_stock, 0),
          nullif(trim(p_note), ''),
          jsonb_build_object('name', trim(p_name), 'brand', nullif(trim(p_brand), ''), 'category', nullif(trim(p_category), ''), 'color', nullif(trim(p_color), ''), 'sizes', coalesce(p_sizes, ''), 'price', coalesce(p_price, 0), 'stock', coalesce(p_stock, 0)),
          auth.uid(), v_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.request_item_new(text, text, text, text, text, numeric, integer, text) from public, anon;
grant execute on function public.request_item_new(text, text, text, text, text, numeric, integer, text) to authenticated;

-- v3.7: PO ke brand / merch band: tahap PO (belum datang) -> datang, DP / pelunasan dengan bukti per pembayaran
alter table public.goods_receipts add column if not exists stage    text not null default 'datang';
alter table public.goods_receipts drop constraint if exists goods_receipts_stage_check;
alter table public.goods_receipts add constraint goods_receipts_stage_check check (stage in ('po', 'datang'));
alter table public.goods_receipts add column if not exists po_no    text;
alter table public.goods_receipts add column if not exists po_date  date;
alter table public.goods_receipts add column if not exists eta_date date;
alter table public.receipt_payments add column if not exists pay_kind text not null default 'cicilan';
alter table public.receipt_payments drop constraint if exists receipt_payments_pay_kind_check;
alter table public.receipt_payments add constraint receipt_payments_pay_kind_check check (pay_kind in ('dp', 'cicilan', 'pelunasan'));
alter table public.documents add column if not exists payment_id uuid references public.receipt_payments(id) on delete set null;
create index if not exists idx_doc_payment on public.documents (payment_id);


-- v3.8: peran Supervisor
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('owner', 'supervisor', 'staff'));

-- Daftar tim untuk Supervisor (tanpa data gaji / keuangan): nama, peran, jadwal mingguan
create or replace view public.team_basic as
  select id, username, full_name, role, active, created_at, off_days, full_days from public.profiles
   where public.is_manager();
grant select on public.team_basic to authenticated;

-- Supervisor mengatur pola libur / full shift mingguan (hanya kolom jadwal, bukan gaji)
create or replace function public.set_weekly_pattern(p_user uuid, p_off smallint[], p_full smallint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor'; end if;
  update public.profiles set off_days = coalesce(p_off, '{}'), full_days = coalesce(p_full, '{}') where id = p_user;
end;
$$;
revoke all on function public.set_weekly_pattern(uuid, smallint[], smallint[]) from public, anon;
grant execute on function public.set_weekly_pattern(uuid, smallint[], smallint[]) to authenticated;

-- v3.9: foto barang (tampil di Kasir). Foto dikompres di browser sebelum diunggah.
alter table public.items add column if not exists photo_path text;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = 2097152;
drop policy if exists "photos_insert" on storage.objects;
create policy "photos_insert" on storage.objects for insert to authenticated with check (bucket_id = 'product-photos' and public.is_manager());
drop policy if exists "photos_update" on storage.objects;
create policy "photos_update" on storage.objects for update to authenticated using (bucket_id = 'product-photos' and public.is_manager()) with check (bucket_id = 'product-photos' and public.is_manager());
drop policy if exists "photos_delete" on storage.objects;
create policy "photos_delete" on storage.objects for delete to authenticated using (bucket_id = 'product-photos' and public.is_manager());


-- v3.10: stok awal berbeda tiap ukuran (pengajuan karyawan), foto ikut ke ukuran baru
create or replace function public.request_item_sizes(p_name text, p_brand text, p_category text, p_color text, p_list jsonb, p_price numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_txt text;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Isi nama barang'; end if;
  if jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) = 0 then raise exception 'Isi minimal satu ukuran'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  select string_agg(coalesce(nullif(trim(e->>'size'), ''), '-') || ' x' || coalesce(e->>'stock', '0'), ', ') into v_txt from jsonb_array_elements(p_list) e;
  insert into public.requests (kind, summary, note, payload, created_by, created_name)
  values ('barang', 'Barang baru: ' || trim(p_name) || coalesce(' (' || nullif(trim(p_brand), '') || ')', '') || ', harga Rp ' || coalesce(p_price, 0)::bigint || ', stok awal ' || v_txt,
          nullif(trim(p_note), ''),
          jsonb_build_object('name', trim(p_name), 'brand', nullif(trim(p_brand), ''), 'category', nullif(trim(p_category), ''), 'color', nullif(trim(p_color), ''), 'list', p_list, 'price', coalesce(p_price, 0)),
          auth.uid(), v_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.request_item_sizes(text, text, text, text, jsonb, numeric, text) from public, anon;
grant execute on function public.request_item_sizes(text, text, text, text, jsonb, numeric, text) to authenticated;

create or replace function public.request_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.requests; it public.items; v_name text; v_delta integer;
begin
  if not public.is_manager() then raise exception 'Hanya Owner atau Supervisor yang boleh memutuskan'; end if;
  select * into r from public.requests where id = p_id for update;
  if not found then raise exception 'Permintaan tidak ditemukan'; end if;
  if r.status <> 'pending' then raise exception 'Permintaan ini sudah diputuskan'; end if;
  select coalesce(full_name, username) into v_name from public.profiles where id = auth.uid();
  if p_approve then
    if r.kind = 'stok' then
      select * into it from public.items where id = r.item_id for update;
      if not found then raise exception 'Barang sudah dihapus'; end if;
      v_delta := r.new_qty - it.qty_on_hand;
      if v_delta <> 0 then
        insert into public.stock_movements (item_id, qty, kind, ref_type, ref_id, note)
        values (r.item_id, v_delta, 'adjust', 'request', r.id, 'Permintaan ' || coalesce(r.created_name, '') || (case when r.note is null then '' else ': ' || r.note end));
      end if;
    elsif r.kind = 'harga' then
      update public.items set sell_price = r.new_price where id = r.item_id;
      if not found then raise exception 'Barang sudah dihapus'; end if;
    elsif r.kind = 'barang' then
      declare v_item uuid; v_pl jsonb := r.payload; e jsonb; sz text;
      begin
        if jsonb_typeof(v_pl->'list') = 'array' then
          for e in select * from jsonb_array_elements(v_pl->'list') loop
            insert into public.items (name, brand, category, color, size, sell_price)
            values (v_pl->>'name', v_pl->>'brand', v_pl->>'category', v_pl->>'color', nullif(trim(e->>'size'), ''), (v_pl->>'price')::numeric) returning id into v_item;
            if coalesce((e->>'stock')::integer, 0) > 0 then
              insert into public.stock_movements (item_id, qty, kind, ref_type, ref_id, note) values (v_item, (e->>'stock')::integer, 'opening', 'request', r.id, 'Stok awal (permintaan)');
            end if;
          end loop;
        else
          foreach sz in array (case when length(trim(coalesce(v_pl->>'sizes', ''))) = 0 then array[null]::text[] else regexp_split_to_array(trim(v_pl->>'sizes'), '\s*,\s*') end) loop
            insert into public.items (name, brand, category, color, size, sell_price)
            values (v_pl->>'name', v_pl->>'brand', v_pl->>'category', v_pl->>'color', sz, (v_pl->>'price')::numeric) returning id into v_item;
            if (v_pl->>'stock')::integer > 0 then
              insert into public.stock_movements (item_id, qty, kind, ref_type, ref_id, note) values (v_item, (v_pl->>'stock')::integer, 'opening', 'request', r.id, 'Stok awal (permintaan)');
            end if;
          end loop;
        end if;
      end;
    elsif r.kind = 'batal' then
      if r.sale_id is null then raise exception 'Penjualan sudah dihapus'; end if;
      if (select channel from public.sales where id = r.sale_id) = 'online' then raise exception 'Penjualan online dibatalkan lewat Shopify'; end if;
      perform public.pos_void_sale(r.sale_id, 'Permintaan ' || coalesce(r.created_name, '') || coalesce(': ' || r.note, ''));
    end if;
  end if;
  update public.requests set status = case when p_approve then 'approved' else 'rejected' end,
         decided_name = v_name, decided_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
end;
$$;
revoke all on function public.request_decide(uuid, boolean, text) from public, anon;
grant execute on function public.request_decide(uuid, boolean, text) to authenticated;

create or replace function public.post_receipt_to_stock(p_receipt uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.goods_receipts; l record; v_item uuid; v_cnt integer := 0; v_q integer;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select * into r from public.goods_receipts where id = p_receipt for update;
  if not found then raise exception 'Kedatangan tidak ditemukan'; end if;
  if r.stage = 'po' then raise exception 'Barang belum datang. Ubah tahap menjadi Sudah datang dulu'; end if;
  if r.stock_posted then raise exception 'Kedatangan ini sudah dimasukkan ke stok'; end if;

  for l in select * from public.goods_receipt_items where receipt_id = p_receipt and qty_received - defect_qty > 0 order by sort loop
    v_q := l.qty_received - l.defect_qty;
    v_item := l.item_id;
    if v_item is null then
      select id into v_item from public.items
       where lower(name) = lower(trim(l.item_name))
         and lower(coalesce(brand, ''))  = lower(coalesce(trim(r.brand), ''))
         and lower(coalesce(color, ''))  = lower(coalesce(trim(l.color), ''))
         and lower(coalesce(size, ''))   = lower(coalesce(trim(l.size), ''))
       limit 1;
    end if;
    if v_item is null then
      insert into public.items (name, brand, category, color, size, sell_price, photo_path)
      values (trim(l.item_name), nullif(trim(r.brand), ''), nullif(trim(l.category), ''),
              nullif(trim(l.color), ''), nullif(trim(l.size), ''), coalesce(l.sell_price, 0),
              (select i2.photo_path from public.items i2 where lower(i2.name) = lower(trim(l.item_name)) and lower(coalesce(i2.brand, '')) = lower(coalesce(trim(r.brand), '')) and lower(coalesce(i2.color, '')) = lower(coalesce(trim(l.color), '')) and i2.photo_path is not null limit 1))
      returning id into v_item;
    elsif coalesce(l.sell_price, 0) > 0 then
      update public.items set sell_price = l.sell_price, active = true where id = v_item;
    end if;
    if coalesce(l.unit_cost, 0) > 0 then
      insert into public.item_costs (item_id, cost) values (v_item, l.unit_cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;

    update public.goods_receipt_items set item_id = v_item where id = l.id;
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item, public.today_local(), v_q, 'receipt', 'receipt', p_receipt,
            'Barang datang ' || coalesce(r.invoice_no, r.brand));
    v_cnt := v_cnt + 1;
  end loop;

  update public.goods_receipts set stock_posted = true, stock_posted_at = now() where id = p_receipt;
  return v_cnt;
end;
$$;
revoke all on function public.post_receipt_to_stock(uuid) from public, anon;
grant execute on function public.post_receipt_to_stock(uuid) to authenticated;


-- v3.10b: foto barang dari form PO / kedatangan
alter table public.goods_receipt_items add column if not exists photo_path text;
drop policy if exists "photos_insert" on storage.objects;
create policy "photos_insert" on storage.objects for insert to authenticated with check (bucket_id = 'product-photos' and public.is_active());

create or replace function public.post_receipt_to_stock(p_receipt uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.goods_receipts; l record; v_item uuid; v_cnt integer := 0; v_q integer;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  select * into r from public.goods_receipts where id = p_receipt for update;
  if not found then raise exception 'Kedatangan tidak ditemukan'; end if;
  if r.stage = 'po' then raise exception 'Barang belum datang. Ubah tahap menjadi Sudah datang dulu'; end if;
  if r.stock_posted then raise exception 'Kedatangan ini sudah dimasukkan ke stok'; end if;

  for l in select * from public.goods_receipt_items where receipt_id = p_receipt and qty_received - defect_qty > 0 order by sort loop
    v_q := l.qty_received - l.defect_qty;
    v_item := l.item_id;
    if v_item is null then
      select id into v_item from public.items
       where lower(name) = lower(trim(l.item_name))
         and lower(coalesce(brand, ''))  = lower(coalesce(trim(r.brand), ''))
         and lower(coalesce(color, ''))  = lower(coalesce(trim(l.color), ''))
         and lower(coalesce(size, ''))   = lower(coalesce(trim(l.size), ''))
       limit 1;
    end if;
    if v_item is null then
      insert into public.items (name, brand, category, color, size, sell_price, photo_path)
      values (trim(l.item_name), nullif(trim(r.brand), ''), nullif(trim(l.category), ''),
              nullif(trim(l.color), ''), nullif(trim(l.size), ''), coalesce(l.sell_price, 0),
              coalesce(l.photo_path, (select i2.photo_path from public.items i2 where lower(i2.name) = lower(trim(l.item_name)) and lower(coalesce(i2.brand, '')) = lower(coalesce(trim(r.brand), '')) and lower(coalesce(i2.color, '')) = lower(coalesce(trim(l.color), '')) and i2.photo_path is not null limit 1)))
      returning id into v_item;
    elsif coalesce(l.sell_price, 0) > 0 then
      update public.items set sell_price = l.sell_price, active = true where id = v_item;
    end if;
    if coalesce(l.unit_cost, 0) > 0 then
      insert into public.item_costs (item_id, cost) values (v_item, l.unit_cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;

    if l.photo_path is not null then
      -- foto dari kedatangan dipasang ke barang ini dan ukuran lain yang namanya + warnanya sama
      update public.items set photo_path = l.photo_path
       where id = v_item
          or (lower(name) = lower(trim(l.item_name))
              and lower(coalesce(brand, '')) = lower(coalesce(trim(r.brand), ''))
              and lower(coalesce(color, '')) = lower(coalesce(trim(l.color), '')));
    end if;
    update public.goods_receipt_items set item_id = v_item where id = l.id;
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item, public.today_local(), v_q, 'receipt', 'receipt', p_receipt,
            'Barang datang ' || coalesce(r.invoice_no, r.brand));
    v_cnt := v_cnt + 1;
  end loop;

  update public.goods_receipts set stock_posted = true, stock_posted_at = now() where id = p_receipt;
  return v_cnt;
end;
$$;
revoke all on function public.post_receipt_to_stock(uuid) from public, anon;
grant execute on function public.post_receipt_to_stock(uuid) to authenticated;


-- v3.21: absen hanya sah bila HP berada dalam radius (default 5 m) dari titik toko
alter table public.settings add column if not exists store_lat double precision;
alter table public.settings add column if not exists store_lng double precision;
alter table public.settings add column if not exists att_radius_m numeric(7,1) not null default 5;
alter table public.attendance
  add column if not exists in_lat double precision, add column if not exists in_lng double precision,
  add column if not exists in_acc numeric(8,1),     add column if not exists in_dist numeric(8,1),
  add column if not exists out_lat double precision, add column if not exists out_lng double precision,
  add column if not exists out_acc numeric(8,1),     add column if not exists out_dist numeric(8,1);

drop view if exists public.pay_settings;
create view public.pay_settings as
  select id, late_fee_per_min, late_max_min, late_grace_min, store_lat, store_lng, att_radius_m from public.settings;
grant select on public.pay_settings to authenticated;

create or replace function public.geo_dist_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function public.att_geo_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record; d double precision; isin boolean;
begin
  -- hanya absen milik sendiri yang dicek; Owner/Supervisor yang mengubah data orang lain dikecualikan
  if NEW.user_id is distinct from auth.uid() then return NEW; end if;
  select store_lat, store_lng, att_radius_m into s from public.settings where id = 1;
  if s.store_lat is null or s.store_lng is null then return NEW; end if;   -- titik toko belum diatur
  if TG_OP = 'INSERT' then
    isin := true;
  else
    if NEW.check_out is not distinct from OLD.check_out then return NEW; end if;
    isin := false;
  end if;
  if isin then
    if NEW.in_lat is null or NEW.in_lng is null then
      raise exception 'Absen masuk perlu lokasi. Aktifkan GPS/lokasi di HP lalu coba lagi.';
    end if;
    d := public.geo_dist_m(NEW.in_lat, NEW.in_lng, s.store_lat, s.store_lng);
    NEW.in_dist := round(d::numeric, 1);
    if d > s.att_radius_m then
      raise exception 'Anda berjarak % m dari toko. Absen hanya bisa dalam radius % m.', round(d::numeric), s.att_radius_m;
    end if;
  else
    if NEW.out_lat is null or NEW.out_lng is null then
      raise exception 'Absen pulang perlu lokasi. Aktifkan GPS/lokasi di HP lalu coba lagi.';
    end if;
    d := public.geo_dist_m(NEW.out_lat, NEW.out_lng, s.store_lat, s.store_lng);
    NEW.out_dist := round(d::numeric, 1);
    if d > s.att_radius_m then
      raise exception 'Anda berjarak % m dari toko. Absen hanya bisa dalam radius % m.', round(d::numeric), s.att_radius_m;
    end if;
  end if;
  return NEW;
end;
$$;
drop trigger if exists trg_att_geo on public.attendance;
create trigger trg_att_geo before insert or update on public.attendance for each row execute function public.att_geo_check();


-- v3.22: ongkir pembelian dicatat dari form PO / barang datang (transaksi kas keluar terhubung ke kedatangan)
alter table public.transactions add column if not exists receipt_id uuid references public.goods_receipts(id) on delete set null;
create index if not exists idx_trx_receipt on public.transactions (receipt_id);


-- v3.27: hapus kedatangan = stok dikembalikan + ongkir ikut terhapus
create or replace function public.receipt_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.stock_movements where ref_type = 'receipt' and ref_id = old.id;   -- trigger stok mengembalikan qty
  delete from public.transactions where receipt_id = old.id;
  return old;
end;
$$;
drop trigger if exists trg_receipt_before_delete on public.goods_receipts;
create trigger trg_receipt_before_delete before delete on public.goods_receipts for each row execute function public.receipt_before_delete();

-- bersihkan sisa stok dari kedatangan yang dulu sudah terhapus
delete from public.stock_movements m
 where m.ref_type = 'receipt' and m.ref_id is not null
   and not exists (select 1 from public.goods_receipts g where g.id = m.ref_id);


-- v3.28: log aktivitas ringkas (1 kedatangan = 1 catatan, siapa yang mengerjakan tetap tercatat)
create or replace function public.post_receipt_to_stock(p_receipt uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.goods_receipts; l record; v_item uuid; v_cnt integer := 0; v_q integer;
begin
  if not public.is_active() then raise exception 'Akun tidak aktif'; end if;
  perform set_config('app.audit_skip', '1', true);   -- isi stok otomatis tidak dicatat per barang
  select * into r from public.goods_receipts where id = p_receipt for update;
  if not found then raise exception 'Kedatangan tidak ditemukan'; end if;
  if r.stage = 'po' then raise exception 'Barang belum datang. Ubah tahap menjadi Sudah datang dulu'; end if;
  if r.stock_posted then raise exception 'Kedatangan ini sudah dimasukkan ke stok'; end if;

  for l in select * from public.goods_receipt_items where receipt_id = p_receipt and qty_received - defect_qty > 0 order by sort loop
    v_q := l.qty_received - l.defect_qty;
    v_item := l.item_id;
    if v_item is null then
      select id into v_item from public.items
       where lower(name) = lower(trim(l.item_name))
         and lower(coalesce(brand, ''))  = lower(coalesce(trim(r.brand), ''))
         and lower(coalesce(color, ''))  = lower(coalesce(trim(l.color), ''))
         and lower(coalesce(size, ''))   = lower(coalesce(trim(l.size), ''))
       limit 1;
    end if;
    if v_item is null then
      insert into public.items (name, brand, category, color, size, sell_price, photo_path)
      values (trim(l.item_name), nullif(trim(r.brand), ''), nullif(trim(l.category), ''),
              nullif(trim(l.color), ''), nullif(trim(l.size), ''), coalesce(l.sell_price, 0),
              coalesce(l.photo_path, (select i2.photo_path from public.items i2 where lower(i2.name) = lower(trim(l.item_name)) and lower(coalesce(i2.brand, '')) = lower(coalesce(trim(r.brand), '')) and lower(coalesce(i2.color, '')) = lower(coalesce(trim(l.color), '')) and i2.photo_path is not null limit 1)))
      returning id into v_item;
    elsif coalesce(l.sell_price, 0) > 0 then
      update public.items set sell_price = l.sell_price, active = true where id = v_item;
    end if;
    if coalesce(l.unit_cost, 0) > 0 then
      insert into public.item_costs (item_id, cost) values (v_item, l.unit_cost)
      on conflict (item_id) do update set cost = excluded.cost, updated_at = now();
    end if;

    if l.photo_path is not null then
      -- foto dari kedatangan dipasang ke barang ini dan ukuran lain yang namanya + warnanya sama
      update public.items set photo_path = l.photo_path
       where id = v_item
          or (lower(name) = lower(trim(l.item_name))
              and lower(coalesce(brand, '')) = lower(coalesce(trim(r.brand), ''))
              and lower(coalesce(color, '')) = lower(coalesce(trim(l.color), '')));
    end if;
    update public.goods_receipt_items set item_id = v_item where id = l.id;
    insert into public.stock_movements (item_id, move_date, qty, kind, ref_type, ref_id, note)
    values (v_item, public.today_local(), v_q, 'receipt', 'receipt', p_receipt,
            'Barang datang ' || coalesce(r.invoice_no, r.brand));
    v_cnt := v_cnt + 1;
  end loop;

  update public.goods_receipts set stock_posted = true, stock_posted_at = now() where id = p_receipt;
  perform set_config('app.audit_skip', '0', true);
  return v_cnt;
end;
$$;

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb; rid text; skip boolean := false;
begin
  if coalesce(current_setting('app.audit_skip', true), '') = '1' then return coalesce(new, old); end if;   -- proses otomatis (mis. stok masuk)
  if tg_table_name = 'transactions' then
    if tg_op = 'DELETE' then skip := old.source <> 'manual'; else skip := new.source <> 'manual'; end if;   -- rekap POS / Shopify otomatis tidak dicatat
  end if;
  if skip then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then v := to_jsonb(old); else v := to_jsonb(new); end if;
  rid := v->>'id';
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('dari', o.value, 'jadi', n.value)), '{}'::jsonb) into v
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o on o.key = n.key
     where n.value is distinct from o.value and n.key not in ('qty_on_hand', 'is_low', 'search', 'updated_at', 'stock_posted_at', 'stock_posted', 'received_qty', 'invoice_qty');
    if v = '{}'::jsonb then return new; end if;
  end if;
  -- barang baru dengan nama + brand sama yang dibuat oleh orang yang sama dalam 2 menit (beda ukuran/warna) cukup satu catatan
  if tg_table_name = 'items' and tg_op = 'INSERT' then
    if exists (select 1 from public.audit_log a where a.table_name = 'items' and a.action = 'insert' and a.user_id is not distinct from auth.uid()
                 and a.at > now() - interval '2 minutes' and a.detail->>'name' = v->>'name' and (a.detail->>'brand') is not distinct from (v->>'brand')) then
      return new;
    end if;
  end if;
  insert into public.audit_log (user_id, user_name, action, table_name, row_id, detail)
  values (auth.uid(), (select coalesce(nullif(full_name, ''), username) from public.profiles where id = auth.uid()), lower(tg_op), tg_table_name, rid, v);
  return coalesce(new, old);
end;
$$;

-- rapikan log lama: buang catatan "stok masuk" dan catatan barang ganda per kedatangan
delete from public.audit_log
 where table_name = 'goods_receipts' and action = 'update' and (select count(*) from jsonb_object_keys(detail)) = 1 and detail ? 'stock_posted';
delete from public.audit_log a
 where a.table_name = 'items' and a.action = 'insert'
   and exists (select 1 from public.audit_log b where b.table_name = 'items' and b.action = 'insert' and b.user_id is not distinct from a.user_id
                 and b.detail->>'name' = a.detail->>'name' and (b.detail->>'brand') is not distinct from (a.detail->>'brand')
                 and b.at between a.at - interval '2 minutes' and a.at and (b.at < a.at or (b.at = a.at and b.id < a.id)));
