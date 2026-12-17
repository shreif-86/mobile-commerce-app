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


insert into public.categories (name)
values
  ('Electronics'),
  ('Fashion'),
  ('Home & Living'),
  ('Sports & Fitness'),
  ('Books & Stationery'),
  ('Beauty & Personal Care'),
  ('Gaming & Consoles'),
  ('Kitchen & Dining'),
  ('Toys & Hobbies'),
  ('Automotive & Tools'),
  ('Pet Supplies'),
  ('Watches & Jewelry')
on conflict (name) do nothing;


insert into public.products (category_id, name, description, price, stock, images, barcode)
values
  ((select id from public.categories where name = 'Electronics'), 'Compact Mechanical Keyboard', '75% wireless mechanical keyboard with tactile switches, white backlighting, and USB-C multi-device pairing.', 94.99, 14, array['https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=800&q=80'], '8901234567910'),
  ((select id from public.categories where name = 'Fashion'), 'Polarized Classic Sunglasses', 'Lightweight acetate frame sunglasses with UV400 polarized lenses and hard protective travel case.', 48.00, 22, array['https://images.unsplash.com/photo-1572635196237-14b3f281503f?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=800&q=80'], '8901234567911'),
  ((select id from public.categories where name = 'Home & Living'), 'Woven Cotton Throw Blanket', 'Breathable 100% organic cotton textured throw blanket with fringed edges for sofas and beds.', 39.50, 19, array['https://images.unsplash.com/photo-1580301762395-21ce84d00bc6?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=800&q=80'], '8901234567912'),
  ((select id from public.categories where name = 'Sports & Fitness'), 'Non-Slip Eco Yoga Mat', 'High-density 6mm TPE exercise mat with alignment lines and carrying strap for yoga and floor workouts.', 34.99, 20, array['https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=800&q=80'], '8901234567913'),
  ((select id from public.categories where name = 'Sports & Fitness'), 'Adjustable Dumbbell Pair (20kg)', 'Compact cast-iron dumbbell set with textured chrome handles and spin-lock collars for home strength training.', 89.00, 11, array['https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1526506118085-60ce8714f8c5?auto=format&fit=crop&w=800&q=80'], '8901234567914'),
  ((select id from public.categories where name = 'Sports & Fitness'), 'Insulated Stainless Water Bottle', 'Double-wall vacuum insulated 750ml sports bottle that keeps drinks cold for 24 hours with a leak-proof lid.', 22.50, 30, array['https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1523362628745-0c100150b504?auto=format&fit=crop&w=800&q=80'], '8901234567915'),
  ((select id from public.categories where name = 'Books & Stationery'), 'Hardcover Dotted Bullet Journal', 'A5 lay-flat notebook with 160gsm bleed-proof ivory pages, ribbon bookmark, and expandable back pocket.', 18.99, 40, array['https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?auto=format&fit=crop&w=800&q=80'], '8901234567916'),
  ((select id from public.categories where name = 'Books & Stationery'), 'Matte Black Fountain Pen Set', 'Balanced aluminum fountain pen with medium nib, refillable ink converter, and gift presentation box.', 29.50, 16, array['https://images.unsplash.com/photo-1585336261022-680e295ce3fe?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1455390582262-044cdead277a?auto=format&fit=crop&w=800&q=80'], '8901234567917'),
  ((select id from public.categories where name = 'Books & Stationery'), 'Bamboo Desk Organizer Tray', 'Multi-compartment natural bamboo organizer for pens, sticky notes, cables, and smartphones.', 24.00, 25, array['https://images.unsplash.com/photo-1507925921958-8a62f3d1a50d?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1497032628192-86f99bcd76bc?auto=format&fit=crop&w=800&q=80'], '8901234567918'),
  ((select id from public.categories where name = 'Beauty & Personal Care'), 'Hydrating Hyaluronic Face Serum', 'Fragrance-free daily moisture serum formulated with multi-weight hyaluronic acid and vitamin B5.', 26.00, 28, array['https://images.unsplash.com/photo-1556228578-0d85b1a4d571?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?auto=format&fit=crop&w=800&q=80'], '8901234567919'),
  ((select id from public.categories where name = 'Beauty & Personal Care'), 'Botanical Eau de Parfum (50ml)', 'Warm citrus and cedarwood everyday fragrance crafted with natural essential oils.', 68.00, 10, array['https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&w=800&q=80'], '8901234567920'),
  ((select id from public.categories where name = 'Beauty & Personal Care'), 'Ceramic Ionic Hair Dryer', 'Lightweight 1800W salon hair dryer with tourmaline ceramic grille, 3 heat settings, and concentrator nozzle.', 54.00, 15, array['https://images.unsplash.com/photo-1522338242992-e1a54906a8da?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388?auto=format&fit=crop&w=800&q=80'], '8901234567921'),
  ((select id from public.categories where name = 'Gaming & Consoles'), 'Wireless Dual-Vibration Gamepad', 'Low-latency Bluetooth and USB-C controller with Hall-effect analog sticks and 18-hour rechargeable battery.', 59.99, 17, array['https://images.unsplash.com/photo-1592840496694-26d035b52b48?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1600080972464-8e5f35f63d08?auto=format&fit=crop&w=800&q=80'], '8901234567922'),
  ((select id from public.categories where name = 'Gaming & Consoles'), 'RGB Surround Gaming Headset', '50mm neodymium drivers with detachable noise-canceling boom mic and breathable cooling-gel ear pads.', 72.00, 14, array['https://images.unsplash.com/photo-1599669454699-248893623440?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=800&q=80'], '8901234567923'),
  ((select id from public.categories where name = 'Gaming & Consoles'), 'Ergonomic Lightweight Gaming Mouse', '63g honeycomb wireless mouse with 26,000 DPI optical sensor, PTFE feet, and customizable side buttons.', 49.50, 21, array['https://images.unsplash.com/photo-1527814050087-3793815479db?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?auto=format&fit=crop&w=800&q=80'], '8901234567924')
on conflict (barcode) do nothing;


insert into public.products (category_id, name, description, price, stock, images, barcode)
values
  ((select id from public.categories where name = 'Kitchen & Dining'), 'Enameled Cast Iron Dutch Oven', '5.5-quart heavy-duty cast iron pot for slow cooking, braising, and baking crusty artisan bread.', 84.00, 9, array['https://images.unsplash.com/photo-1584990347449-a2d4c2c044c9?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=800&q=80'], '8901234567925'),
  ((select id from public.categories where name = 'Kitchen & Dining'), 'Japanese Damascus Chef Knife', '8-inch 67-layer stainless steel chef knife with ergonomic pakkawood handle and razor-sharp 15-degree edge.', 64.99, 13, array['https://images.unsplash.com/photo-1593618998160-e34014e67546?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1566454419290-57a64afe30ac?auto=format&fit=crop&w=800&q=80'], '8901234567926'),
  ((select id from public.categories where name = 'Kitchen & Dining'), 'Electric Gooseneck Pour Kettle', 'Stainless steel precision spout kettle with 1-degree temperature control and 60-minute keep-warm mode.', 69.00, 16, array['https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=800&q=80'], '8901234567927'),
  ((select id from public.categories where name = 'Toys & Hobbies'), 'Wooden Architecture Building Set', '120-piece natural beechwood architectural block kit for creative STEM construction and display.', 36.00, 24, array['https://images.unsplash.com/photo-1587654780291-39c9404d746b?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?auto=format&fit=crop&w=800&q=80'], '8901234567928'),
  ((select id from public.categories where name = 'Toys & Hobbies'), 'Foldable Mini Camera Drone', 'Beginner-friendly quadcopter with 1080p HD stabilized camera, altitude hold, and two modular batteries.', 115.00, 8, array['https://images.unsplash.com/photo-1507582020474-9a35b7d455d9?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1473968512647-3e447244af8f?auto=format&fit=crop&w=800&q=80'], '8901234567929'),
  ((select id from public.categories where name = 'Toys & Hobbies'), 'Strategy Tabletop Board Game', 'Illustrated resource-building strategy game for 2 to 4 players with wooden tokens and modular board tiles.', 44.50, 18, array['https://images.unsplash.com/photo-1610890716171-6b1bb98ffd09?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1632501641765-e568d28b0015?auto=format&fit=crop&w=800&q=80'], '8901234567930'),
  ((select id from public.categories where name = 'Automotive & Tools'), 'Cordless 20V Brushless Drill Kit', 'Compact 2-speed power drill driver with 2.0Ah lithium battery, fast charger, and 24-piece bit set.', 79.00, 12, array['https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=800&q=80'], '8901234567931'),
  ((select id from public.categories where name = 'Automotive & Tools'), 'Portable Digital Tire Inflator', 'Rechargeable 150 PSI air compressor with backlit LCD pressure gauge, auto shut-off, and LED emergency light.', 45.00, 20, array['https://images.unsplash.com/photo-1486262715619-67b85e0b08d3?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=800&q=80'], '8901234567932'),
  ((select id from public.categories where name = 'Automotive & Tools'), 'Magnetic Car Vent Phone Mount', '360-degree rotatable CNC aluminum dashboard and air-vent mount with N52 neodymium magnets.', 19.99, 35, array['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&w=800&q=80'], '8901234567933'),
  ((select id from public.categories where name = 'Pet Supplies'), 'Orthopedic Memory Foam Dog Bed', 'Supportive egg-crate foam pet mattress with removable machine-washable microfiber cover and non-slip base.', 52.00, 14, array['https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1583511655857-d19b40a7a54e?auto=format&fit=crop&w=800&q=80'], '8901234567934'),
  ((select id from public.categories where name = 'Pet Supplies'), 'Automatic Programmable Pet Feeder', '4L dry food dispenser with scheduled portion control, stainless steel bowl, and backup battery power.', 65.00, 11, array['https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?auto=format&fit=crop&w=800&q=80'], '8901234567935'),
  ((select id from public.categories where name = 'Pet Supplies'), 'Interactive Sisal Cat Scratching Post', '32-inch natural woven sisal tower with plush top perch and dangling feather toy for indoor cats.', 33.50, 19, array['https://images.unsplash.com/photo-1545249390-6bdfa286032f?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=800&q=80'], '8901234567936'),
  ((select id from public.categories where name = 'Watches & Jewelry'), 'Automatic Stainless Chronograph Watch', '40mm brushed 316L steel case with sapphire crystal, luminous hands, and 100m water resistance.', 185.00, 7, array['https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=800&q=80'], '8901234567937'),
  ((select id from public.categories where name = 'Watches & Jewelry'), 'Sterling Silver Minimalist Chain', '925 solid sterling silver box chain necklace with anti-tarnish rhodium finish and lobster clasp.', 42.00, 26, array['https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=800&q=80'], '8901234567938'),
  ((select id from public.categories where name = 'Watches & Jewelry'), 'Leather Watch & Jewelry Travel Roll', 'Full-grain pebble leather case with removable suede watch cushions and zippered ring pouch.', 49.00, 15, array['https://images.unsplash.com/photo-1614164185128-e4ec99c436d7?auto=format&fit=crop&w=800&q=80', 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=800&q=80'], '8901234567939')
on conflict (barcode) do nothing;
