import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useNetInfo } from '@react-native-community/netinfo';
import { CartItem, useCart } from '../../src/contexts/CartContext';
import { useTheme } from '../../src/contexts/ThemeContext';

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=400&q=80';

// Feature #9 & #20: Shopping Cart screen with quantity controls and offline checkout guard
export default function CartScreen() {
  const {
    items,
    loading,
    subtotal,
    totalCount,
    updateQuantity,
    removeFromCart,
    refreshCart,
  } = useCart();
  const { colors } = useTheme();
  const netInfo = useNetInfo();

  const isOffline = netInfo.isConnected === false;

  const renderCartItem = ({ item }: { item: CartItem }) => {
    const imageUrl = item.product.images?.[0] || FALLBACK_IMAGE;

    return (
      <View
        style={[
          styles.itemCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Image source={{ uri: imageUrl }} style={styles.itemImage} />

        <View style={styles.itemInfo}>
          <Text
            numberOfLines={2}
            style={[styles.itemName, { color: colors.text }]}
          >
            {item.product.name}
          </Text>
          <Text style={[styles.itemPrice, { color: colors.primary }]}>
            ${item.product.price.toFixed(2)}
          </Text>

          <View style={styles.qtyRow}>
            <TouchableOpacity
              onPress={() => updateQuantity(item.product_id, item.qty - 1)}
              style={[styles.qtyBtn, { borderColor: colors.border }]}
            >
              <Ionicons name="remove" size={16} color={colors.text} />
            </TouchableOpacity>

            <Text style={[styles.qtyText, { color: colors.text }]}>
              {item.qty}
            </Text>

            <TouchableOpacity
              onPress={() => updateQuantity(item.product_id, item.qty + 1)}
              style={[styles.qtyBtn, { borderColor: colors.border }]}
            >
              <Ionicons name="add" size={16} color={colors.text} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.rightCol}>
          <TouchableOpacity
            onPress={() => removeFromCart(item.product_id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </TouchableOpacity>
          <Text style={[styles.lineTotal, { color: colors.text }]}>
            ${(item.product.price * item.qty).toFixed(2)}
          </Text>
        </View>
      </View>
    );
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
          Shopping Cart ({totalCount})
        </Text>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.subtext, marginTop: 8 }}>
            Loading cart...
          </Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons name="cart-outline" size={56} color={colors.subtext} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            Your cart is empty
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.subtext }]}>
            Browse the catalog and add products to get started.
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)')}
            style={[styles.shopBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.shopBtnText}>Browse Products</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <FlatList
            data={items}
            keyExtractor={(item) => item.product_id}
            renderItem={renderCartItem}
            contentContainerStyle={styles.listContent}
            refreshing={loading}
            onRefresh={refreshCart}
          />

          <View
            style={[
              styles.footer,
              { backgroundColor: colors.card, borderTopColor: colors.border },
            ]}
          >
            <View style={styles.totalRow}>
              <Text style={[styles.totalLabel, { color: colors.subtext }]}>
                Subtotal
              </Text>
              <Text style={[styles.totalValue, { color: colors.text }]}>
                ${subtotal.toFixed(2)}
              </Text>
            </View>

            {/* Feature #20: Disable Checkout button while offline */}
            <TouchableOpacity
              disabled={isOffline || items.length === 0}
              onPress={() => router.push('/checkout')}
              style={[
                styles.checkoutBtn,
                {
                  backgroundColor: isOffline ? colors.subtext : colors.primary,
                },
              ]}
            >
              <Text style={styles.checkoutBtnText}>
                {isOffline ? 'Offline - Cannot Checkout' : 'Proceed to Checkout'}
              </Text>
            </TouchableOpacity>
          </View>
        </>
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
    padding: 14,
    gap: 10,
  },
  itemCard: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 12,
  },
  itemImage: {
    width: 78,
    height: 78,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  itemInfo: {
    flex: 1,
    justifyContent: 'space-between',
  },
  itemName: {
    fontSize: 14,
    fontWeight: '600',
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '700',
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  qtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    fontSize: 14,
    fontWeight: '700',
    minWidth: 20,
    textAlign: 'center',
  },
  rightCol: {
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  lineTotal: {
    fontSize: 14,
    fontWeight: '700',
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
  },
  emptySubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  shopBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  shopBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    gap: 12,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  totalValue: {
    fontSize: 20,
    fontWeight: '800',
  },
  checkoutBtn: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  checkoutBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
