import React, {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useState,
} from 'react';
import { Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

export interface CartProduct {
  id: string;
  name: string;
  price: number;
  images: string[];
  stock: number;
}

export interface CartItem {
  product_id: string;
  qty: number;
  product: CartProduct;
}

// Feature #9: Cart reducer actions
type CartAction =
  | { type: 'SET_CART'; payload: CartItem[] }
  | { type: 'ADD'; payload: { product: CartProduct; qty: number } }
  | { type: 'REMOVE'; payload: { product_id: string } }
  | { type: 'UPDATE_QTY'; payload: { product_id: string; qty: number } }
  | { type: 'CLEAR' };

function cartReducer(state: CartItem[], action: CartAction): CartItem[] {
  switch (action.type) {
    case 'SET_CART':
      return action.payload;

    case 'ADD': {
      const existing = state.find(
        (item) => item.product_id === action.payload.product.id
      );
      if (existing) {
        return state.map((item) =>
          item.product_id === action.payload.product.id
            ? { ...item, qty: item.qty + action.payload.qty }
            : item
        );
      }
      return [
        ...state,
        {
          product_id: action.payload.product.id,
          qty: action.payload.qty,
          product: action.payload.product,
        },
      ];
    }

    case 'REMOVE':
      return state.filter(
        (item) => item.product_id !== action.payload.product_id
      );

    case 'UPDATE_QTY':
      if (action.payload.qty <= 0) {
        return state.filter(
          (item) => item.product_id !== action.payload.product_id
        );
      }
      return state.map((item) =>
        item.product_id === action.payload.product_id
          ? { ...item, qty: action.payload.qty }
          : item
      );

    case 'CLEAR':
      return [];

    default:
      return state;
  }
}

interface CartContextType {
  items: CartItem[];
  loading: boolean;
  totalCount: number;
  subtotal: number;
  addToCart: (product: CartProduct, qty?: number) => Promise<void>;
  removeFromCart: (productId: string) => Promise<void>;
  updateQuantity: (productId: string, qty: number) => Promise<void>;
  clearCart: () => Promise<void>;
  refreshCart: () => Promise<void>;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [items, dispatch] = useReducer(cartReducer, []);
  const [loading, setLoading] = useState(false);

  // Feature #9: Fetch user's cart items from Supabase
  const refreshCart = async () => {
    if (!user) {
      dispatch({ type: 'CLEAR' });
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('cart_items')
        .select('product_id, qty, product:products(id, name, price, images, stock)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });

      if (error) {
        Alert.alert('Cart Error', error.message);
        return;
      }

      const formatted: CartItem[] = (data ?? [])
        .filter((row: any) => row.product)
        .map((row: any) => ({
          product_id: row.product_id,
          qty: row.qty,
          product: {
            id: row.product.id,
            name: row.product.name,
            price: Number(row.product.price),
            images: row.product.images ?? [],
            stock: row.product.stock,
          },
        }));

      dispatch({ type: 'SET_CART', payload: formatted });
    } catch (err: any) {
      Alert.alert('Cart Error', err?.message ?? 'Failed to load cart.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshCart();
  }, [user?.id]);

  // Feature #9: Add item to cart and sync via upsert on (user_id, product_id)
  const addToCart = async (product: CartProduct, qty = 1) => {
    if (!user) {
      Alert.alert('Sign In Required', 'Please log in to add items to your cart.');
      return;
    }

    const existing = items.find((i) => i.product_id === product.id);
    const nextQty = (existing?.qty ?? 0) + qty;

    if (nextQty > product.stock) {
      Alert.alert(
        'Stock Limit',
        `Only ${product.stock} unit(s) available for ${product.name}.`
      );
      return;
    }

    const previousItems = items;
    dispatch({ type: 'ADD', payload: { product, qty } });

    const { error } = await supabase.from('cart_items').upsert(
      {
        user_id: user.id,
        product_id: product.id,
        qty: nextQty,
      },
      { onConflict: 'user_id,product_id' }
    );

    if (error) {
      dispatch({ type: 'SET_CART', payload: previousItems });
      Alert.alert('Cart Error', error.message);
    }
  };

  // Feature #9: Remove item from cart and Supabase
  const removeFromCart = async (productId: string) => {
    if (!user) return;

    const previousItems = items;
    dispatch({ type: 'REMOVE', payload: { product_id: productId } });

    const { error } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', user.id)
      .eq('product_id', productId);

    if (error) {
      dispatch({ type: 'SET_CART', payload: previousItems });
      Alert.alert('Cart Error', error.message);
    }
  };

  // Feature #9: Update quantity or remove if qty <= 0
  const updateQuantity = async (productId: string, qty: number) => {
    if (!user) return;

    if (qty <= 0) {
      await removeFromCart(productId);
      return;
    }

    const existing = items.find((i) => i.product_id === productId);
    if (existing && qty > existing.product.stock) {
      Alert.alert(
        'Stock Limit',
        `Only ${existing.product.stock} unit(s) in stock.`
      );
      return;
    }

    const previousItems = items;
    dispatch({ type: 'UPDATE_QTY', payload: { product_id: productId, qty } });

    const { error } = await supabase.from('cart_items').upsert(
      {
        user_id: user.id,
        product_id: productId,
        qty,
      },
      { onConflict: 'user_id,product_id' }
    );

    if (error) {
      dispatch({ type: 'SET_CART', payload: previousItems });
      Alert.alert('Cart Error', error.message);
    }
  };

  // Feature #9: Clear entire cart
  const clearCart = async () => {
    dispatch({ type: 'CLEAR' });
    if (!user) return;

    const { error } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', user.id);

    if (error) {
      Alert.alert('Cart Error', error.message);
      await refreshCart();
    }
  };

  const totalCount = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.price * item.qty,
    0
  );

  return (
    <CartContext.Provider
      value={{
        items,
        loading,
        totalCount,
        subtotal,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        refreshCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return ctx;
}
