import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import ProductCard, { Product } from '../../src/components/ProductCard';

// Feature #14: Wishlist tab showing user's saved products with optimistic removal
export default function WishlistScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchWishlist = useCallback(async () => {
    if (!user) {
      setProducts([]);
      setLoading(false);
      return;
    }

    try {
      setErrorMsg(null);
      const { data, error } = await supabase
        .from('wishlist')
        .select(
          'product_id, product:products(id, category_id, name, description, price, stock, images, barcode, created_at)'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        setErrorMsg(error.message);
        Alert.alert('Wishlist Error', error.message);
        return;
      }

      const items = (data ?? [])
        .map((row: any) => row.product)
        .filter(Boolean) as Product[];

      setProducts(items);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Failed to load wishlist.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Refresh wishlist whenever the tab gains focus
  useFocusEffect(
    useCallback(() => {
      fetchWishlist();
    }, [fetchWishlist])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchWishlist();
    setRefreshing(false);
  };

  // Feature #14: Optimistically remove product from wishlist and roll back on failure
  const handleRemoveFromWishlist = async (productId: string) => {
    if (!user) return;

    const previous = products;
    setProducts((prev) => prev.filter((item) => item.id !== productId));

    const { error } = await supabase
      .from('wishlist')
      .delete()
      .eq('user_id', user.id)
      .eq('product_id', productId);

    if (error) {
      setProducts(previous);
      Alert.alert('Error', error.message);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <Text style={[styles.headerTitle, { color: colors.text }]}>
          Wishlist ({products.length})
        </Text>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.subtext, marginTop: 8 }}>
            Loading wishlist...
          </Text>
        </View>
      ) : errorMsg && products.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons
            name="alert-circle-outline"
            size={42}
            color={colors.danger}
          />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            {errorMsg}
          </Text>
          <TouchableOpacity
            onPress={fetchWishlist}
            style={[styles.btn, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.btnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item) => item.id}
          numColumns={2}
          contentContainerStyle={
            products.length === 0 ? styles.emptyList : styles.listContent
          }
          refreshing={refreshing}
          onRefresh={handleRefresh}
          renderItem={({ item }) => (
            <ProductCard
              product={item}
              isWishlisted={true}
              onToggleWishlist={handleRemoveFromWishlist}
              onPress={() => router.push(`/product/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Ionicons name="heart-outline" size={56} color={colors.subtext} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Your wishlist is empty
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.subtext }]}>
                Tap the heart icon on any product to save it here.
              </Text>
              <TouchableOpacity
                onPress={() => router.push('/(tabs)')}
                style={[styles.btn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.btnText}>Explore Products</Text>
              </TouchableOpacity>
            </View>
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
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  listContent: {
    padding: 10,
    paddingBottom: 24,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  btn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
