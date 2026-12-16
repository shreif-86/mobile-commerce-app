import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { useNetInfo } from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { useAuth } from '../src/contexts/AuthContext';
import { useCart } from '../src/contexts/CartContext';
import { useTheme } from '../src/contexts/ThemeContext';

type PaymentMethod = 'cod' | 'card';

interface CheckoutFormValues {
  deliveryAddress: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
}

// Validate MM/YY is in the future
function isFutureExpiry(value: string): boolean | string {
  const match = /^(\d{2})\/(\d{2})$/.exec(value.trim());
  if (!match) return 'Use MM/YY format';

  const month = parseInt(match[1], 10);
  const year = 2000 + parseInt(match[2], 10);

  if (month < 1 || month > 12) {
    return 'Month must be between 01 and 12';
  }

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (year < currentYear || (year === currentYear && month < currentMonth)) {
    return 'Card expiry must be in the future';
  }

  return true;
}

// Features #10, #11, #20: Checkout with atomic place_order RPC, Card validation, and Offline guard
export default function CheckoutScreen() {
  const { profile } = useAuth();
  const { items, subtotal, refreshCart } = useCart();
  const { colors } = useTheme();
  const netInfo = useNetInfo();

  const isOffline = netInfo.isConnected === false;

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<CheckoutFormValues>({
    defaultValues: {
      deliveryAddress: profile?.address ?? '',
      cardNumber: '',
      expiry: '',
      cvv: '',
    },
  });

  // Feature #10: Pre-fill user's saved profile address
  useEffect(() => {
    if (profile?.address) {
      setValue('deliveryAddress', profile.address);
    }
  }, [profile?.address, setValue]);

  // Feature #10 & #11: Call place_order RPC without ever storing card details
  const onSubmit = async (formData: CheckoutFormValues) => {
    if (isOffline) {
      Alert.alert('Offline', 'You cannot place an order while offline.');
      return;
    }

    if (items.length === 0) {
      Alert.alert('Empty Cart', 'Please add items before checking out.');
      return;
    }

    setSubmitting(true);
    try {
      const { data: orderId, error } = await supabase.rpc('place_order', {
        p_delivery_address: formData.deliveryAddress.trim(),
        p_payment_method: paymentMethod,
      });

      if (error) {
        Alert.alert('Checkout Failed', error.message);
        return;
      }

      await refreshCart();

      Alert.alert(
        'Order Confirmed!',
        `Order #${String(orderId).slice(0, 8)} has been placed.`,
        [{ text: 'View Orders', onPress: () => router.replace('/(tabs)/profile') }]
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'Unexpected error during checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Order Summary */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Order Summary ({items.length}{' '}
            {items.length === 1 ? 'item' : 'items'})
          </Text>

          {items.map((item) => (
            <View key={item.product_id} style={styles.summaryRow}>
              <Text
                numberOfLines={1}
                style={[styles.summaryName, { color: colors.subtext }]}
              >
                {item.qty}x {item.product.name}
              </Text>
              <Text style={[styles.summaryPrice, { color: colors.text }]}>
                ${(item.product.price * item.qty).toFixed(2)}
              </Text>
            </View>
          ))}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.summaryRow}>
            <Text style={[styles.totalLabel, { color: colors.text }]}>
              Total
            </Text>
            <Text style={[styles.totalValue, { color: colors.primary }]}>
              ${subtotal.toFixed(2)}
            </Text>
          </View>
        </View>

        {/* Delivery Address */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Delivery Address
          </Text>

          <Controller
            control={control}
            name="deliveryAddress"
            rules={{ required: 'Delivery address is required' }}
            render={({ field: { onChange, value } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                placeholder="Enter full street address, apartment, city"
                placeholderTextColor={colors.subtext}
                multiline
                style={[
                  styles.input,
                  styles.multiline,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: errors.deliveryAddress
                      ? colors.danger
                      : colors.border,
                    color: colors.text,
                  },
                ]}
              />
            )}
          />
          {errors.deliveryAddress && (
            <Text style={[styles.errorText, { color: colors.danger }]}>
              {errors.deliveryAddress.message}
            </Text>
          )}
        </View>

        {/* Feature #11: Payment Method Selection + Card Validation */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Payment Method
          </Text>

          <View style={styles.paymentOptions}>
            <TouchableOpacity
              onPress={() => setPaymentMethod('cod')}
              style={[
                styles.paymentOption,
                {
                  borderColor:
                    paymentMethod === 'cod' ? colors.primary : colors.border,
                  backgroundColor:
                    paymentMethod === 'cod'
                      ? 'rgba(37, 99, 235, 0.08)'
                      : colors.inputBg,
                },
              ]}
            >
              <Ionicons
                name="cash-outline"
                size={20}
                color={
                  paymentMethod === 'cod' ? colors.primary : colors.subtext
                }
              />
              <Text style={[styles.paymentLabel, { color: colors.text }]}>
                Cash on Delivery
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setPaymentMethod('card')}
              style={[
                styles.paymentOption,
                {
                  borderColor:
                    paymentMethod === 'card' ? colors.primary : colors.border,
                  backgroundColor:
                    paymentMethod === 'card'
                      ? 'rgba(37, 99, 235, 0.08)'
                      : colors.inputBg,
                },
              ]}
            >
              <Ionicons
                name="card-outline"
                size={20}
                color={
                  paymentMethod === 'card' ? colors.primary : colors.subtext
                }
              />
              <Text style={[styles.paymentLabel, { color: colors.text }]}>
                Card
              </Text>
            </TouchableOpacity>
          </View>

          {paymentMethod === 'card' && (
            <View style={styles.cardForm}>
              <Text style={[styles.fieldLabel, { color: colors.text }]}>
                Card Number (16 digits)
              </Text>
              <Controller
                control={control}
                name="cardNumber"
                rules={{
                  required: 'Card number is required',
                  validate: (val) =>
                    /^\d{16}$/.test(val.replace(/\s+/g, '')) ||
                    'Enter a valid 16-digit card number',
                }}
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    value={value}
                    onChangeText={onChange}
                    placeholder="1234 5678 9012 3456"
                    placeholderTextColor={colors.subtext}
                    keyboardType="number-pad"
                    maxLength={19}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: errors.cardNumber
                          ? colors.danger
                          : colors.border,
                        color: colors.text,
                      },
                    ]}
                  />
                )}
              />
              {errors.cardNumber && (
                <Text style={[styles.errorText, { color: colors.danger }]}>
                  {errors.cardNumber.message}
                </Text>
              )}

              <View style={styles.cardRow}>
                <View style={styles.halfCol}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>
                    Expiry (MM/YY)
                  </Text>
                  <Controller
                    control={control}
                    name="expiry"
                    rules={{
                      required: 'Expiry is required',
                      validate: isFutureExpiry,
                    }}
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        value={value}
                        onChangeText={onChange}
                        placeholder="12/28"
                        placeholderTextColor={colors.subtext}
                        maxLength={5}
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.inputBg,
                            borderColor: errors.expiry
                              ? colors.danger
                              : colors.border,
                            color: colors.text,
                          },
                        ]}
                      />
                    )}
                  />
                  {errors.expiry && (
                    <Text style={[styles.errorText, { color: colors.danger }]}>
                      {errors.expiry.message}
                    </Text>
                  )}
                </View>

                <View style={styles.halfCol}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>
                    CVV (3 digits)
                  </Text>
                  <Controller
                    control={control}
                    name="cvv"
                    rules={{
                      required: 'CVV is required',
                      pattern: {
                        value: /^\d{3}$/,
                        message: 'CVV must be 3 digits',
                      },
                    }}
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        value={value}
                        onChangeText={onChange}
                        placeholder="123"
                        placeholderTextColor={colors.subtext}
                        keyboardType="number-pad"
                        secureTextEntry
                        maxLength={3}
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.inputBg,
                            borderColor: errors.cvv
                              ? colors.danger
                              : colors.border,
                            color: colors.text,
                          },
                        ]}
                      />
                    )}
                  />
                  {errors.cvv && (
                    <Text style={[styles.errorText, { color: colors.danger }]}>
                      {errors.cvv.message}
                    </Text>
                  )}
                </View>
              </View>

              <Text style={[styles.securityNote, { color: colors.subtext }]}>
                Payment simulation only — card details are never stored.
              </Text>
            </View>
          )}
        </View>

        {/* Feature #20: Disable checkout button while offline */}
        <TouchableOpacity
          disabled={submitting || isOffline || items.length === 0}
          onPress={() => handleSubmit(onSubmit)()}
          style={[
            styles.placeOrderBtn,
            {
              backgroundColor:
                isOffline || items.length === 0
                  ? colors.subtext
                  : colors.primary,
            },
          ]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.placeOrderText}>
              {isOffline
                ? 'Offline - Cannot Place Order'
                : `Place Order ($${subtotal.toFixed(2)})`}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
  },
  card: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  summaryName: {
    flex: 1,
    fontSize: 14,
  },
  summaryPrice: {
    fontSize: 14,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '700',
  },
  totalValue: {
    fontSize: 19,
    fontWeight: '800',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  multiline: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  paymentOptions: {
    flexDirection: 'row',
    gap: 10,
  },
  paymentOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  paymentLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  cardForm: {
    marginTop: 6,
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  cardRow: {
    flexDirection: 'row',
    gap: 10,
  },
  halfCol: {
    flex: 1,
    gap: 6,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  securityNote: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 4,
  },
  placeOrderBtn: {
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  placeOrderText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
