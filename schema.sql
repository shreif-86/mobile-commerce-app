-- ============================================================================
-- Mobile Shopping App (Scenario A) - Complete Supabase PostgreSQL Schema
-- ============================================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- ============================================================================
-- Feature #12: Order Status Enum
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_type where typname = 'order_status') then
    create type public.order_status as enum ('pending', 'shipped', 'delivered');
  end if;
end $$;

-- ============================================================================
-- Feature #3 & #17: User Profiles Table + Auto-Create Trigger
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  phone text not null default '',
  address text not null default '',
  avatar_url text,
  push_token text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Feature #3: RLS policies restricting profile access to the owning user
create policy "Users can view their own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Feature #3: Trigger function to create a profile row on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- Feature #5: Categories Table
-- ============================================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

alter table public.categories enable row level security;

create policy "Anyone can view categories"
  on public.categories for select
  using (true);

-- ============================================================================
-- Feature #4, #6, #7, #8, #18: Products Table
-- ============================================================================
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  description text not null default '',
  price numeric(10, 2) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  images text[] not null default '{}',
  barcode text unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_products_category_id on public.products(category_id);
create index if not exists idx_products_created_at on public.products(created_at desc);

alter table public.products enable row level security;

create policy "Anyone can view products"
  on public.products for select
  using (true);

-- ============================================================================
-- Feature #9: Shopping Cart Table
-- ============================================================================
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty integer not null default 1 check (qty > 0),
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

alter table public.cart_items enable row level security;

create policy "Users can manage their own cart"
  on public.cart_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ============================================================================
-- Feature #10, #11, #12, #13: Orders & Order Items Tables
-- ============================================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  total numeric(10, 2) not null check (total >= 0),
  status public.order_status not null default 'pending',
  delivery_address text not null,
  payment_method text not null check (payment_method in ('cod', 'card')),
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_user_created on public.orders(user_id, created_at desc);

alter table public.orders enable row level security;

-- Feature #12: User-scoped read policy for order history
create policy "Users can view their own orders"
  on public.orders for select
  using (auth.uid() = user_id);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  product_name text not null,
  price_at_purchase numeric(10, 2) not null,
  qty integer not null check (qty > 0)
);

alter table public.order_items enable row level security;

create policy "Users can view their own order items"
  on public.order_items for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
    )
  );

-- Feature #13: Enable Realtime updates for orders
alter table public.orders replica identity full;
alter publication supabase_realtime add table public.orders;

-- ============================================================================
-- Feature #10: Atomic Checkout RPC (place_order)
-- ============================================================================
create or replace function public.place_order(
  p_delivery_address text,
  p_payment_method text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_order_id uuid;
  v_total numeric(10, 2) := 0;
  v_item_count integer := 0;
  v_row record;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'User must be logged in to place an order.';
  end if;

  if trim(coalesce(p_delivery_address, '')) = '' then
    raise exception 'Delivery address is required.';
  end if;

  if p_payment_method not in ('cod', 'card') then
    raise exception 'Invalid payment method.';
  end if;

  -- Lock product rows in deterministic order to avoid race conditions
  for v_row in
    select
      ci.product_id,
      ci.qty,
      p.name as product_name,
      p.price as product_price,
      p.stock as product_stock
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    where ci.user_id = v_user_id
    order by ci.product_id
    for update of p
  loop
    v_item_count := v_item_count + 1;

    if v_row.product_stock < v_row.qty then
      raise exception 'Insufficient stock for "%". Available: %',
        v_row.product_name, v_row.product_stock;
    end if;

    v_total := v_total + (v_row.product_price * v_row.qty);
  end loop;

  if v_item_count = 0 then
    raise exception 'Your cart is empty.';
  end if;

  -- Create the order record
  insert into public.orders (user_id, total, status, delivery_address, payment_method)
  values (v_user_id, v_total, 'pending', trim(p_delivery_address), p_payment_method)
  returning id into v_order_id;

  -- Insert order items from cart + current product prices
  insert into public.order_items (order_id, product_id, product_name, price_at_purchase, qty)
  select
    v_order_id,
    ci.product_id,
    p.name,
    p.price,
    ci.qty
  from public.cart_items ci
  join public.products p on p.id = ci.product_id
  where ci.user_id = v_user_id;

  -- Decrement product stock
  update public.products p
  set stock = p.stock - ci.qty
  from public.cart_items ci
  where ci.user_id = v_user_id
    and ci.product_id = p.id;

  -- Clear user's cart
  delete from public.cart_items
  where user_id = v_user_id;

  return v_order_id;
end;
$$;

-- ============================================================================
-- Feature #14: Wishlist Table
-- ============================================================================
create table if not exists public.wishlist (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

alter table public.wishlist enable row level security;

create policy "Users can manage their own wishlist"
  on public.wishlist for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ============================================================================
-- Feature #15: Reviews & Product Ratings View
-- ============================================================================
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  user_name text not null default 'Shopper',
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

alter table public.reviews enable row level security;

create policy "Anyone can view reviews"
  on public.reviews for select
  using (true);

create policy "Users can insert their own reviews"
  on public.reviews for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own reviews"
  on public.reviews for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own reviews"
  on public.reviews for delete
  using (auth.uid() = user_id);

create or replace view public.product_ratings as
select
  product_id,
  round(avg(rating)::numeric, 1) as avg_rating,
  count(*)::integer as review_count
from public.reviews
group by product_id;

-- ============================================================================
-- Feature #19: Store Branches Table
-- ============================================================================
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now()
);

alter table public.branches enable row level security;

create policy "Anyone can view store branches"
  on public.branches for select
  using (true);

-- ============================================================================
-- Feature #16: Storage Bucket & RLS Policies for Avatars
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

create policy "Avatar images are publicly accessible"
  on storage.objects for select
  using (bucket_id = 'avatars');

create policy "Users can upload their own avatar"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can update their own avatar"
  on storage.objects for update
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can delete their own avatar"
  on storage.objects for delete
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- ============================================================================
-- Seed Data: 3 Categories, 6 Sample Products, 3 Store Branches
-- ============================================================================
insert into public.categories (name)
values
  ('Electronics'),
  ('Fashion'),
  ('Home & Living')
on conflict (name) do nothing;

insert into public.products (category_id, name, description, price, stock, images, barcode)
values
  (
    (select id from public.categories where name = 'Electronics'),
    'Wireless Noise-Canceling Headphones',
    'Over-ear Bluetooth 5.3 headphones with active noise cancellation, 35-hour battery life, and soft memory foam ear cushions.',
    129.99,
    18,
    array[
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1484704849700-f032a568e944?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567890'
  ),
  (
    (select id from public.categories where name = 'Electronics'),
    'Minimalist Smart Watch',
    'Fitness and notification tracker featuring an AMOLED display, heart rate monitor, water resistance, and 7-day battery life.',
    179.50,
    12,
    array[
      'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567891'
  ),
  (
    (select id from public.categories where name = 'Fashion'),
    'Classic Canvas Sneakers',
    'Lightweight everyday low-top sneakers crafted with breathable organic cotton canvas and a cushioned rubber sole.',
    64.00,
    25,
    array[
      'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567892'
  ),
  (
    (select id from public.categories where name = 'Fashion'),
    'Urban Commuter Backpack',
    'Water-resistant 20L daypack with a padded 15-inch laptop sleeve, hidden passport pocket, and ergonomic shoulder straps.',
    74.95,
    9,
    array[
      'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1622560480605-d83c853bc5c3?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567893'
  ),
  (
    (select id from public.categories where name = 'Home & Living'),
    'Ceramic Pour-Over Coffee Set',
    'Hand-glazed stoneware dripper and matching carafe designed for smooth, clean morning filter coffee.',
    42.00,
    15,
    array[
      'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567894'
  ),
  (
    (select id from public.categories where name = 'Home & Living'),
    'Nordic LED Desk Lamp',
    'Matte aluminum adjustable study lamp with 3 warm-to-cool color temperatures and touch dimming.',
    54.99,
    0,
    array[
      'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=800&q=80'
    ],
    '8901234567895'
  )
on conflict (barcode) do nothing;

insert into public.branches (name, address, lat, lng)
values
  ('Downtown Flagship Store', '120 Market Street, Suite 100', 37.7897, -122.4014),
  ('University Campus Branch', '450 College Ave, Building B', 37.8719, -122.2585),
  ('Westside Mall Kiosk', '880 Sunset Blvd, Level 2', 37.7599, -122.4848);
