import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/contexts/AuthContext';
import { useCart } from '../../src/contexts/CartContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { Product } from '../../src/components/ProductCard';

interface Review {
  id: string;
  user_id: string;
  user_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

interface ProductRatingSummary {
  avg_rating: number;
  review_count: number;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80';

// Features #8, #9, #14, #15: Product details gallery, Add to Cart, Wishlist toggle, and Reviews
export default function ProductDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, profile } = useAuth();
  const { addToCart } = useCart();
  const { colors } = useTheme();

  const [product, setProduct] = useState<Product | null>(null);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [ratingSummary, setRatingSummary] =
    useState<ProductRatingSummary | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  // Review form state
  const [myRating, setMyRating] = useState(5);
  const [myComment, setMyComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadProductData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const { data: productData, error: productError } = await supabase
        .from('products')
        .select(
          'id, category_id, name, description, price, stock, images, barcode, created_at'
        )
        .eq('id', id)
        .single();

      if (productError || !productData) {
        setErrorMsg(productError?.message ?? 'Product not found.');
        setLoading(false);
        return;
      }

      setProduct(productData as Product);

      // Feature #15: Fetch average rating summary and reviews
      const [{ data: summaryData }, { data: reviewsData }] = await Promise.all([
        supabase
          .from('product_ratings')
          .select('avg_rating, review_count')
          .eq('product_id', id)
          .maybeSingle(),
        supabase
          .from('reviews')
          .select('id, user_id, user_name, rating, comment, created_at')
          .eq('product_id', id)
          .order('created_at', { ascending: false }),
      ]);

      setRatingSummary((summaryData as ProductRatingSummary) ?? null);
      const reviewList = (reviewsData ?? []) as Review[];
      setReviews(reviewList);

      if (user) {
        const existingReview = reviewList.find((r) => r.user_id === user.id);
        if (existingReview) {
          setMyRating(existingReview.rating);
          setMyComment(existingReview.comment);
        }

        const { data: wishRow } = await supabase
          .from('wishlist')
          .select('product_id')
          .eq('user_id', user.id)
          .eq('product_id', id)
          .maybeSingle();

        setIsWishlisted(Boolean(wishRow));
      }
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Failed to load product details.');
    } finally {
      setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => {
    loadProductData();
  }, [loadProductData]);

  // Feature #14: Optimistic wishlist toggle
  const handleToggleWishlist = async () => {
    if (!user || !product) {
      Alert.alert('Sign In Required', 'Please log in to manage your wishlist.');
      return;
    }

    const previous = isWishlisted;
    setIsWishlisted(!previous);

    if (previous) {
      const { error } = await supabase
        .from('wishlist')
        .delete()
        .eq('user_id', user.id)
        .eq('product_id', product.id);
      if (error) {
        setIsWishlisted(previous);
        Alert.alert('Wishlist Error', error.message);
      }
    } else {
      const { error } = await supabase
        .from('wishlist')
        .insert({ user_id: user.id, product_id: product.id });
      if (error) {
        setIsWishlisted(previous);
        Alert.alert('Wishlist Error', error.message);
      }
    }
  };

  // Feature #9: Add item to cart
  const handleAddToCart = async () => {
    if (!product || product.stock === 0) return;
    await addToCart({
      id: product.id,
      name: product.name,
      price: Number(product.price),
      images: product.images ?? [],
      stock: product.stock,
    });
    Alert.alert('Added to Cart', `${product.name} was added to your cart.`);
  };

  // Feature #15: Submit or update review
  const handleSubmitReview = async () => {
    if (!user || !product) {
      Alert.alert('Sign In Required', 'Please log in to submit a review.');
      return;
    }

    if (!myComment.trim()) {
      Alert.alert('Missing Comment', 'Please write a short review comment.');
      return;
    }

    setSubmittingReview(true);
    const { error } = await supabase.from('reviews').upsert(
      {
        user_id: user.id,
        product_id: product.id,
        user_name: profile?.name?.trim() || 'Shopper',
        rating: myRating,
        comment: myComment.trim(),
      },
      { onConflict: 'user_id,product_id' }
    );
    setSubmittingReview(false);

    if (error) {
      Alert.alert('Review Error', error.message);
      return;
    }

    Alert.alert('Thank You', 'Your review has been saved.');
    await loadProductData();
  };

  if (loading) {
    return (
      <View
        style={[styles.centerBox, { backgroundColor: colors.background }]}
      >
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.subtext, marginTop: 8 }}>
          Loading product...
        </Text>
      </View>
    );
  }

  if (errorMsg || !product) {
    return (
      <View
        style={[styles.centerBox, { backgroundColor: colors.background }]}
      >
        <Ionicons name="alert-circle-outline" size={44} color={colors.danger} />
        <Text style={[styles.errorText, { color: colors.text }]}>
          {errorMsg ?? 'Product not found.'}
        </Text>
        <TouchableOpacity
          onPress={loadProductData}
          style={[styles.retryBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.retryBtnText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const galleryImages =
    product.images && product.images.length > 0
      ? product.images
      : [FALLBACK_IMAGE];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Feature #8: Swipeable horizontal image gallery */}
      <View style={styles.galleryWrapper}>
        <FlatList
          data={galleryImages}
          keyExtractor={(uri, index) => `${uri}-${index}`}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            const idx = Math.round(
              e.nativeEvent.contentOffset.x / SCREEN_WIDTH
            );
            setActiveImageIndex(idx);
          }}
          renderItem={({ item }) => (
            <Image source={{ uri: item }} style={styles.galleryImage} />
          )}
        />

        {galleryImages.length > 1 && (
          <View style={styles.dotsRow}>
            {galleryImages.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    backgroundColor:
                      idx === activeImageIndex ? colors.primary : '#CBD5E1',
                  },
                ]}
              />
            ))}
          </View>
        )}
      </View>

      {/* Product Info Card */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.text }]}>
            {product.name}
          </Text>
          <TouchableOpacity onPress={handleToggleWishlist}>
            <Ionicons
              name={isWishlisted ? 'heart' : 'heart-outline'}
              size={26}
              color={isWishlisted ? '#EF4444' : colors.subtext}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.priceRatingRow}>
          <Text style={[styles.price, { color: colors.primary }]}>
            ${Number(product.price).toFixed(2)}
          </Text>
          <View style={styles.ratingBadge}>
            <Ionicons name="star" size={16} color="#F59E0B" />
            <Text style={[styles.ratingText, { color: colors.text }]}>
              {ratingSummary
                ? `${ratingSummary.avg_rating} (${ratingSummary.review_count})`
                : 'No ratings yet'}
            </Text>
          </View>
        </View>

        <Text
          style={[
            styles.stockText,
            { color: product.stock > 0 ? colors.success : colors.danger },
          ]}
        >
          {product.stock > 0
            ? `In Stock (${product.stock} available)`
            : 'Out of Stock'}
        </Text>

        <Text style={[styles.description, { color: colors.subtext }]}>
          {product.description}
        </Text>

        {/* Feature #8 & #9: Add to Cart button (disabled if out of stock) */}
        <TouchableOpacity
          disabled={product.stock === 0}
          onPress={handleAddToCart}
          style={[
            styles.addCartBtn,
            {
              backgroundColor:
                product.stock === 0 ? colors.subtext : colors.primary,
            },
          ]}
        >
          <Ionicons name="cart-outline" size={20} color="#FFFFFF" />
          <Text style={styles.addCartText}>
            {product.stock === 0 ? 'Out of Stock' : 'Add to Cart'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Feature #15: Write / Update a Review */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Write a Review
        </Text>

        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((star) => (
            <TouchableOpacity key={star} onPress={() => setMyRating(star)}>
              <Ionicons
                name={star <= myRating ? 'star' : 'star-outline'}
                size={28}
                color="#F59E0B"
              />
            </TouchableOpacity>
          ))}
        </View>

        <TextInput
          value={myComment}
          onChangeText={setMyComment}
          placeholder="Share your thoughts about this product..."
          placeholderTextColor={colors.subtext}
          multiline
          style={[
            styles.reviewInput,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <TouchableOpacity
          onPress={handleSubmitReview}
          disabled={submittingReview}
          style={[styles.reviewBtn, { backgroundColor: colors.primary }]}
        >
          {submittingReview ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.reviewBtnText}>Submit Review</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Feature #15: Customer Reviews List */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Customer Reviews ({reviews.length})
        </Text>

        {reviews.length === 0 ? (
          <Text style={{ color: colors.subtext, marginTop: 8 }}>
            No reviews yet. Be the first to review this product!
          </Text>
        ) : (
          <View style={styles.reviewsList}>
            {reviews.map((rev) => (
              <View
                key={rev.id}
                style={[styles.reviewItem, { borderColor: colors.border }]}
              >
                <View style={styles.reviewHeader}>
                  <Text style={[styles.reviewerName, { color: colors.text }]}>
                    {rev.user_name}
                  </Text>
                  <View style={styles.smallStars}>
                    <Ionicons name="star" size={14} color="#F59E0B" />
                    <Text style={{ color: colors.text, fontWeight: '600' }}>
                      {rev.rating}/5
                    </Text>
                  </View>
                </View>
                <Text style={{ color: colors.subtext, fontSize: 14 }}>
                  {rev.comment}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
  },
  galleryWrapper: {
    position: 'relative',
    backgroundColor: '#E2E8F0',
  },
  galleryImage: {
    width: SCREEN_WIDTH,
    height: 300,
    resizeMode: 'cover',
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  card: {
    marginHorizontal: 14,
    marginTop: 14,
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
  },
  priceRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  price: {
    fontSize: 22,
    fontWeight: '800',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '600',
  },
  stockText: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
    marginTop: 10,
  },
  addCartBtn: {
    marginTop: 16,
    paddingVertical: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addCartText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  starsRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 12,
  },
  reviewInput: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
    fontSize: 14,
  },
  reviewBtn: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  reviewBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  reviewsList: {
    marginTop: 10,
    gap: 10,
  },
  reviewItem: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reviewerName: {
    fontSize: 14,
    fontWeight: '700',
  },
  smallStars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
