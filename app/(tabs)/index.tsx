import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import ProductCard, { Product } from '../../src/components/ProductCard';

interface Category {
  id: string;
  name: string;
}

type SortOption = 'newest' | 'price_asc' | 'price_desc';

const PAGE_SIZE = 10;

// Features #4, #5, #6, #7, #14, #18, #19: Home catalog with categories, debounced search, sort, infinite scroll, and wishlist
export default function HomeScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [wishlistIds, setWishlistIds] = useState<Set<string>>(new Set());

  // Feature #6: 400ms debounced search input with cleanup
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 400);

    return () => clearTimeout(timer);
  }, [searchInput]);

  // Feature #5: Fetch categories for horizontal filter chips
  useEffect(() => {
    const fetchCategories = async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name')
        .order('name', { ascending: true });

      if (!error && data) {
        setCategories(data as Category[]);
      }
    };
    fetchCategories();
  }, []);

  // Feature #14: Fetch user's wishlist product IDs
  const fetchWishlistIds = useCallback(async () => {
    if (!user) {
      setWishlistIds(new Set());
      return;
    }
    const { data, error } = await supabase
      .from('wishlist')
      .select('product_id')
      .eq('user_id', user.id);

    if (!error && data) {
      setWishlistIds(new Set(data.map((row) => row.product_id)));
    }
  }, [user]);

  useEffect(() => {
    fetchWishlistIds();
  }, [fetchWishlistIds]);

  // Features #4, #5, #6, #7: Query products with category, search, sort, and 10-item pagination
  const fetchProducts = useCallback(
    async (pageNumber: number, replace: boolean) => {
      try {
        if (replace) {
          setErrorMsg(null);
        }

        let query = supabase
          .from('products')
          .select(
            'id, category_id, name, description, price, stock, images, barcode, created_at'
          );

        if (selectedCategory) {
          query = query.eq('category_id', selectedCategory);
        }

        if (debouncedSearch) {
          query = query.ilike('name', `%${debouncedSearch}%`);
        }

        if (sortBy === 'newest') {
          query = query.order('created_at', { ascending: false });
        } else if (sortBy === 'price_asc') {
          query = query.order('price', { ascending: true });
        } else {
          query = query.order('price', { ascending: false });
        }

        const from = pageNumber * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;
        const { data, error } = await query.range(from, to);

        if (error) {
          setErrorMsg(error.message);
          Alert.alert('Error Loading Products', error.message);
          return;
        }

        const rows = (data ?? []) as Product[];
        setHasMore(rows.length === PAGE_SIZE);
        setPage(pageNumber);

        if (replace) {
          setProducts(rows);
        } else {
          setProducts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const uniqueNew = rows.filter((r) => !existingIds.has(r.id));
            return [...prev, ...uniqueNew];
          });
        }
      } catch (err: any) {
        const message = err?.message ?? 'Unable to load products.';
        setErrorMsg(message);
        Alert.alert('Network Error', message);
      }
    },
    [selectedCategory, debouncedSearch, sortBy]
  );

  // Reload from page 0 whenever filters/search/sort change
  useEffect(() => {
    const loadInitial = async () => {
      setLoading(true);
      await fetchProducts(0, true);
      setLoading(false);
    };
    loadInitial();
  }, [fetchProducts]);

  // Feature #7: Pull-to-refresh
  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchProducts(0, true), fetchWishlistIds()]);
    setRefreshing(false);
  };

  // Feature #7: Infinite scroll load more
  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    await fetchProducts(page + 1, false);
    setLoadingMore(false);
  };

  // Feature #14: Optimistic wishlist toggle with rollback on failure
  const handleToggleWishlist = async (productId: string) => {
    if (!user) {
      Alert.alert('Sign In Required', 'Please log in to save favorites.');
      return;
    }

    const currentlySaved = wishlistIds.has(productId);
    const updatedSet = new Set(wishlistIds);
    if (currentlySaved) {
      updatedSet.delete(productId);
    } else {
      updatedSet.add(productId);
    }
    setWishlistIds(updatedSet);

    if (currentlySaved) {
      const { error } = await supabase
        .from('wishlist')
        .delete()
        .eq('user_id', user.id)
        .eq('product_id', productId);

      if (error) {
        setWishlistIds(new Set(wishlistIds));
        Alert.alert('Wishlist Error', error.message);
      }
    } else {
      const { error } = await supabase
        .from('wishlist')
        .insert({ user_id: user.id, product_id: productId });

      if (error) {
        setWishlistIds(new Set(wishlistIds));
        Alert.alert('Wishlist Error', error.message);
      }
    }
  };

  const headerControls = (
    <View style={styles.controlsWrapper}>
      {/* Feature #6: Search input */}
      <View
        style={[
          styles.searchBox,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={colors.subtext} />
        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="Search products..."
          placeholderTextColor={colors.subtext}
          style={[styles.searchInput, { color: colors.text }]}
        />
        {searchInput.length > 0 && (
          <TouchableOpacity onPress={() => setSearchInput('')}>
            <Ionicons name="close-circle" size={18} color={colors.subtext} />
          </TouchableOpacity>
        )}
      </View>

      {/* Feature #5: Category filter chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        <TouchableOpacity
          onPress={() => setSelectedCategory(null)}
          style={[
            styles.chip,
            {
              backgroundColor:
                selectedCategory === null ? colors.primary : colors.card,
              borderColor:
                selectedCategory === null ? colors.primary : colors.border,
            },
          ]}
        >
          <Text
            style={{
              color: selectedCategory === null ? '#FFFFFF' : colors.text,
              fontWeight: '600',
              fontSize: 13,
            }}
          >
            All
          </Text>
        </TouchableOpacity>

        {categories.map((cat) => {
          const active = selectedCategory === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              onPress={() => setSelectedCategory(cat.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#FFFFFF' : colors.text,
                  fontWeight: '600',
                  fontSize: 13,
                }}
              >
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Feature #6: Sort selector */}
      <View style={styles.sortRow}>
        {[
          { key: 'newest', label: 'Newest' },
          { key: 'price_asc', label: 'Price: Low-High' },
          { key: 'price_desc', label: 'Price: High-Low' },
        ].map((option) => {
          const active = sortBy === option.key;
          return (
            <TouchableOpacity
              key={option.key}
              onPress={() => setSortBy(option.key as SortOption)}
              style={[
                styles.sortButton,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#FFFFFF' : colors.subtext,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Header Bar with Store Locator & Barcode Scanner */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <Text style={[styles.brandTitle, { color: colors.text }]}>
          CampusShop
        </Text>
        <View style={styles.headerActions}>
          {/* Feature #19: Store Locator button */}
          <TouchableOpacity
            onPress={() => router.push('/stores')}
            style={[
              styles.iconBtn,
              { borderColor: colors.border, backgroundColor: colors.background },
            ]}
          >
            <Ionicons
              name="location-outline"
              size={20}
              color={colors.primary}
            />
          </TouchableOpacity>

          {/* Feature #18: Barcode / QR Scanner button */}
          <TouchableOpacity
            onPress={() => router.push('/scanner')}
            style={[
              styles.iconBtn,
              { borderColor: colors.border, backgroundColor: colors.background },
            ]}
          >
            <Ionicons
              name="barcode-outline"
              size={20}
              color={colors.primary}
            />
          </TouchableOpacity>
        </View>
      </View>

      {headerControls}


      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.stateText, { color: colors.subtext }]}>
            Loading products...
          </Text>
        </View>
      ) : errorMsg && products.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons
            name="alert-circle-outline"
            size={40}
            color={colors.danger}
          />
          <Text style={[styles.stateText, { color: colors.text }]}>
            {errorMsg}
          </Text>
          <TouchableOpacity
            onPress={handleRefresh}
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        /* Feature #4 & #7: 2-column FlatList with infinite scroll & pull-to-refresh */
        <FlatList
          data={products}
          keyExtractor={(item) => item.id}
          numColumns={2}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          renderItem={({ item }) => (
            <ProductCard
              product={item}
              isWishlisted={wishlistIds.has(item.id)}
              onToggleWishlist={handleToggleWishlist}
              onPress={() => router.push(`/product/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons
                name="cube-outline"
                size={44}
                color={colors.subtext}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No products found
              </Text>
              <Text style={[styles.stateText, { color: colors.subtext }]}>
                Try adjusting your search or category filter.
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : undefined
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsWrapper: {
    paddingHorizontal: 6,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  sortRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sortButton: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  listContent: {
    paddingHorizontal: 10,
    paddingBottom: 24,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  stateText: {
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
