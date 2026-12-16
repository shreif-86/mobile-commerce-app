import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';

export interface Product {
  id: string;
  category_id: string | null;
  name: string;
  description: string;
  price: number;
  stock: number;
  images: string[];
  barcode: string | null;
  created_at: string;
}

interface ProductCardProps {
  product: Product;
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onPress: () => void;
}

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&q=80';

// Feature #4 & #14: Product card with image, name, price, stock indicator, and wishlist heart
export default function ProductCard({
  product,
  isWishlisted,
  onToggleWishlist,
  onPress,
}: ProductCardProps) {
  const { colors } = useTheme();
  const thumbnail = product.images?.[0] || FALLBACK_IMAGE;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.imageWrapper}>
        <Image source={{ uri: thumbnail }} style={styles.image} />

        {/* Feature #14: Wishlist heart button */}
        <TouchableOpacity
          onPress={() => onToggleWishlist(product.id)}
          style={[styles.heartButton, { backgroundColor: colors.card }]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons
            name={isWishlisted ? 'heart' : 'heart-outline'}
            size={18}
            color={isWishlisted ? '#EF4444' : colors.subtext}
          />
        </TouchableOpacity>

        {product.stock === 0 && (
          <View style={styles.outOfStockTag}>
            <Text style={styles.outOfStockText}>Out of Stock</Text>
          </View>
        )}
      </View>

      <View style={styles.info}>
        <Text
          numberOfLines={2}
          style={[styles.name, { color: colors.text }]}
        >
          {product.name}
        </Text>
        <Text style={[styles.price, { color: colors.primary }]}>
          ${Number(product.price).toFixed(2)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    margin: 6,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageWrapper: {
    position: 'relative',
    width: '100%',
    height: 150,
    backgroundColor: '#E2E8F0',
  },
  image: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  heartButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  outOfStockTag: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  outOfStockText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  info: {
    padding: 10,
    gap: 4,
  },
  name: {
    fontSize: 14,
    fontWeight: '600',
    minHeight: 38,
  },
  price: {
    fontSize: 15,
    fontWeight: '700',
  },
});
