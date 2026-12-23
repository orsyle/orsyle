-- =====================================================================
--  ORSYLE SYSTEM - RESET
--  HANYA jalankan file ini jika ingin MENGHAPUS SEMUA DATA aplikasi dan
--  mulai dari awal (mis. sebelumnya sudah menjalankan skema versi lama).
--  File ini menghapus semua tabel aplikasi DAN semua akun login.
--  Setelah selesai, jalankan schema.sql.
-- =====================================================================

drop trigger if exists on_auth_user_created on auth.users;

drop table if exists public.stock_opname_lines    cascade;
drop table if exists public.stock_opnames         cascade;
drop table if exists public.sale_payments         cascade;
drop table if exists public.sale_items            cascade;
drop table if exists public.sales                 cascade;
drop table if exists public.sale_counter          cascade;
drop table if exists public.payment_methods       cascade;
drop table if exists public.pos_settings          cascade;
drop table if exists public.item_costs            cascade;
drop table if exists public.items                 cascade;
drop sequence if exists public.item_barcode_seq;
drop table if exists public.shopify_refunds       cascade;
drop table if exists public.shopify_order_lines   cascade;
drop table if exists public.shopify_orders        cascade;
drop table if exists public.work_schedule cascade;
drop table if exists public.brand_returns cascade;
drop table if exists public.requests cascade;
drop table if exists public.customers cascade;
drop table if exists public.sales_targets cascade;
drop table if exists public.audit_log cascade;
drop table if exists public.shopify_queue         cascade;
drop table if exists public.shopify_settings      cascade;
drop table if exists public.kpi_results           cascade;
drop table if exists public.kpis                  cascade;
drop table if exists public.payroll_entries       cascade;
drop table if exists public.shift_reports         cascade;
drop table if exists public.checklist_logs        cascade;
drop table if exists public.checklist_templates   cascade;
drop table if exists public.attendance            cascade;
drop table if exists public.shifts                cascade;
drop table if exists public.documents             cascade;
drop table if exists public.receipt_payments      cascade;
drop table if exists public.goods_receipt_items   cascade;
drop table if exists public.goods_receipts        cascade;
drop table if exists public.inventory_snapshots   cascade;
drop table if exists public.assets                cascade;
drop table if exists public.transfers             cascade;
drop table if exists public.transactions          cascade;
drop table if exists public.stock_movements       cascade;
drop table if exists public.products              cascade;
drop table if exists public.coa                   cascade;
drop table if exists public.cash_accounts         cascade;
drop table if exists public.settings              cascade;
drop table if exists public.profiles              cascade;

drop function if exists public.guard_locked_period()  cascade;
drop function if exists public.audit_row()  cascade;
drop function if exists public.shopify_book_online(uuid)  cascade;
drop function if exists public.request_create(text, uuid, uuid, integer, numeric, text) cascade;
drop function if exists public.request_decide(uuid, boolean, text) cascade;
drop function if exists public.request_item_sizes(text, text, text, text, jsonb, numeric, text) cascade;
drop function if exists public.request_item_new(text, text, text, text, text, numeric, integer, text) cascade;
drop view if exists public.pay_settings cascade;
drop view if exists public.team_basic cascade;
drop function if exists public.set_weekly_pattern(uuid, smallint[], smallint[]) cascade;
drop function if exists public.is_manager() cascade;
drop function if exists public.shopify_set_account(uuid) cascade;
drop function if exists public._shopify_coa_in() cascade;
drop function if exists public.today_local()                             cascade;
drop function if exists public.items_set_search()                        cascade;
drop function if exists public.opname_line_guard()                       cascade;
drop function if exists public._pos_book(date, uuid, text, text, numeric, text) cascade;
drop function if exists public.pos_checkout(jsonb, numeric, jsonb, text, text) cascade;
drop function if exists public.pos_void_sale(uuid, text)                 cascade;
drop function if exists public.post_receipt_to_stock(uuid)               cascade;
drop function if exists public.unpost_receipt_stock(uuid)                cascade;
drop function if exists public.stock_value_at(date)                      cascade;
drop function if exists public.import_items(jsonb)                       cascade;
drop function if exists public.opname_start(text, text, text)            cascade;
drop function if exists public.opname_finalize(uuid, boolean)            cascade;
drop function if exists public.admin_delete_user(uuid)                   cascade;
drop function if exists public.handle_new_user()                         cascade;
drop function if exists public.apply_stock_movement()                    cascade;
drop function if exists public.guard_receipt_payment()                   cascade;
drop function if exists public.recompute_receipt_totals()                cascade;
drop function if exists public.admin_create_user(text, text, text, text) cascade;
drop function if exists public.admin_set_password(uuid, text)            cascade;
drop function if exists public._create_auth_user(text, text, text)         cascade;
drop function if exists public.bootstrap_owner(text, text, text)          cascade;
drop function if exists public.shopify_enqueue()                          cascade;
drop function if exists public.shopify_order_event(text, jsonb)           cascade;
drop function if exists public.shopify_pending(integer)                   cascade;
drop function if exists public.shopify_done(uuid, timestamptz)            cascade;
drop function if exists public.shopify_queue_all()                        cascade;
drop function if exists public.shopify_set_state(boolean, text, text, text, boolean) cascade;
drop function if exists public.shopify_save_mapping(jsonb)                cascade;
drop function if exists public.has_owner()                               cascade;
drop function if exists public.is_owner()                                cascade;
drop function if exists public.is_active()                               cascade;

-- Hapus semua akun login (supaya akun pertama yang mendaftar menjadi Owner)
delete from auth.users;

-- Catatan: file di Storage bucket "evidence" (jika ada) tidak ikut terhapus.
-- Hapus lewat menu Storage di dashboard Supabase bila perlu.
