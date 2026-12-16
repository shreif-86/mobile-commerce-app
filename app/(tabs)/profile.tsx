import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import StatusBadge, { OrderStatus } from '../../src/components/StatusBadge';

interface OrderItemRow {
  id: string;
  product_name: string;
  qty: number;
  price_at_purchase: number;
}

interface OrderRow {
  id: string;
  total: number;
  status: OrderStatus;
  delivery_address: string;
  payment_method: string;
  created_at: string;
  order_items: OrderItemRow[];
}

// Features #1, #3, #12, #13, #16, #19, #20: Profile, Avatar Upload, Order History + Realtime, Dark Mode, Store Locator, Logout
export default function ProfileScreen() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { colors, isDark, toggleTheme } = useTheme();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  // Feature #3: Sync form fields with loaded profile
  useEffect(() => {
    if (profile) {
      setName(profile.name ?? '');
      setPhone(profile.phone ?? '');
      setAddress(profile.address ?? '');
    }
  }, [profile]);

  // Feature #12: Fetch user's order history sorted newest first
  const fetchOrders = useCallback(async () => {
    if (!user) return;

    setLoadingOrders(true);
    setOrdersError(null);

    try {
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, total, status, delivery_address, payment_method, created_at, order_items(id, product_name, qty, price_at_purchase)'
        )
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        setOrdersError(error.message);
        return;
      }

      setOrders((data ?? []) as OrderRow[]);
    } catch (err: any) {
      setOrdersError(err?.message ?? 'Failed to load orders.');
    } finally {
      setLoadingOrders(false);
    }
  }, [user]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Feature #13: Live order status updates via Supabase Realtime postgres_changes
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel((`orders-user-${user.id}`) + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const updated = payload.new as {
            id: string;
            status: OrderStatus;
          };
          setOrders((prev) =>
            prev.map((order) =>
              order.id === updated.id
                ? { ...order, status: updated.status }
                : order
            )
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Feature #3: Save profile changes
  const handleSaveProfile = async () => {
    if (!user) return;
    setSavingProfile(true);

    const { error } = await supabase
      .from('profiles')
      .update({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
      })
      .eq('id', user.id);

    setSavingProfile(false);

    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }

    await refreshProfile();
    Alert.alert('Saved', 'Your profile details have been updated.');
  };

  // Feature #16: Upload chosen avatar image to Supabase Storage 'avatars' bucket
  const base64ToUint8Array = (base64: string): Uint8Array => {
    const clean = base64.replace(/^data:image\/\w+;base64,/, "");
    const binary = globalThis.atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  };

  // Feature #16: Upload chosen avatar image (base64 -> Uint8Array) to Supabase Storage
  const uploadAvatarBase64 = async (base64?: string | null) => {
    if (!user) return;
    if (!base64) {
      Alert.alert("Image Error", "Could not read image data from device.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const fileBytes = base64ToUint8Array(base64);
      const filePath = `${user.id}/avatar.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, fileBytes, {
          contentType: "image/jpeg",
          upsert: true,
        });

      if (uploadError) {
        Alert.alert("Upload Failed", uploadError.message);
        return;
      }

      const { data: urlData } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      const publicUrl = `${urlData.publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", user.id);

      if (updateError) {
        Alert.alert("Profile Error", updateError.message);
        return;
      }

      await refreshProfile();
      Alert.alert("Success", "Profile photo updated!");
    } catch (err: any) {
      Alert.alert("Upload Error", err?.message ?? "Could not upload avatar.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Feature #16: Pick image from Gallery or Camera
  const handlePickAvatar = () => {
    Alert.alert('Change Profile Photo', 'Choose an image source', [
      {
        text: 'Photo Library',
        onPress: async () => {
          try {
            const permission =
              await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!permission.granted) {
              Alert.alert(
                'Permission Required',
                'Please allow access to your photo library.'
              );
              return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.7,
              base64: true,
            });
            if (!result.canceled && result.assets[0]?.base64) {
              await uploadAvatarBase64(result.assets[0].base64);
            }
          } catch (err: any) {
            Alert.alert('Error', err?.message ?? 'Unable to open gallery.');
          }
        },
      },
      {
        text: 'Camera',
        onPress: async () => {
          try {
            const permission =
              await ImagePicker.requestCameraPermissionsAsync();
            if (!permission.granted) {
              Alert.alert(
                'Permission Required',
                'Please allow camera access to take a photo.'
              );
              return;
            }
            const result = await ImagePicker.launchCameraAsync({
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.7,
              base64: true,
            });
            if (!result.canceled && result.assets[0]?.base64) {
              await uploadAvatarBase64(result.assets[0].base64);
            }
          } catch (err: any) {
            Alert.alert('Error', err?.message ?? 'Unable to open camera.');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Profile Avatar & Email */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.avatarSection}>
          <TouchableOpacity
            onPress={handlePickAvatar}
            disabled={uploadingAvatar}
            style={styles.avatarContainer}
          >
            {profile?.avatar_url ? (
              <Image
                source={{ uri: profile.avatar_url }}
                style={styles.avatarImage}
                onError={(e) =>
                  Alert.alert(
                    "Avatar Load Error",
                    e.nativeEvent?.error || "Could not load avatar image URL."
                  )
                }
              />
            ) : (
              <View
                style={[
                  styles.avatarPlaceholder,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Ionicons name="person" size={38} color="#FFFFFF" />
              </View>
            )}
            <View
              style={[styles.cameraBadge, { backgroundColor: colors.primary }]}
            >
              {uploadingAvatar ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="camera" size={14} color="#FFFFFF" />
              )}
            </View>
          </TouchableOpacity>

          <Text style={[styles.emailText, { color: colors.subtext }]}>
            {user?.email}
          </Text>
        </View>

        {/* Feature #3: Editable Profile Fields */}
        <Text style={[styles.label, { color: colors.text }]}>Full Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          placeholderTextColor={colors.subtext}
          style={[
            styles.input,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <Text style={[styles.label, { color: colors.text }]}>Phone</Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          placeholder="+1 555 123 4567"
          placeholderTextColor={colors.subtext}
          keyboardType="phone-pad"
          style={[
            styles.input,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <Text style={[styles.label, { color: colors.text }]}>
          Delivery Address
        </Text>
        <TextInput
          value={address}
          onChangeText={setAddress}
          placeholder="123 Campus Way, Apt 4B"
          placeholderTextColor={colors.subtext}
          multiline
          style={[
            styles.input,
            styles.multilineInput,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        <TouchableOpacity
          onPress={handleSaveProfile}
          disabled={savingProfile}
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
        >
          {savingProfile ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>Save Profile</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Feature #20 & #19: App Preferences & Store Locator */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Ionicons
              name={isDark ? 'moon' : 'sunny-outline'}
              size={20}
              color={colors.primary}
            />
            <Text style={[styles.settingText, { color: colors.text }]}>
              Dark Mode
            </Text>
          </View>
          <Switch value={isDark} onValueChange={toggleTheme} />
        </View>

        <View
          style={[styles.divider, { backgroundColor: colors.border }]}
        />

        <TouchableOpacity
          onPress={() => router.push('/stores')}
          style={styles.settingRow}
        >
          <View style={styles.settingLeft}>
            <Ionicons
              name="location-outline"
              size={20}
              color={colors.primary}
            />
            <Text style={[styles.settingText, { color: colors.text }]}>
              Store Locator & Nearby Branches
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={colors.subtext}
          />
        </TouchableOpacity>
      </View>

      {/* Feature #12 & #13: Order History with Live Status Updates */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Order History
          </Text>
          <TouchableOpacity onPress={fetchOrders}>
            <Ionicons name="refresh" size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {loadingOrders ? (
          <ActivityIndicator
            color={colors.primary}
            style={{ marginVertical: 16 }}
          />
        ) : ordersError ? (
          <Text style={{ color: colors.danger, marginVertical: 8 }}>
            {ordersError}
          </Text>
        ) : orders.length === 0 ? (
          <Text style={{ color: colors.subtext, marginVertical: 8 }}>
            You haven&apos;t placed any orders yet.
          </Text>
        ) : (
          <View style={styles.ordersList}>
            {orders.map((order) => (
              <View
                key={order.id}
                style={[styles.orderCard, { borderColor: colors.border }]}
              >
                <View style={styles.orderTopRow}>
                  <Text style={[styles.orderId, { color: colors.text }]}>
                    Order #{order.id.slice(0, 8)}
                  </Text>
                  <StatusBadge status={order.status} />
                </View>

                <Text style={[styles.orderMeta, { color: colors.subtext }]}>
                  {new Date(order.created_at).toLocaleDateString()} •{' '}
                  {order.payment_method === 'card'
                    ? 'Card'
                    : 'Cash on Delivery'}
                </Text>

                <Text style={[styles.orderMeta, { color: colors.subtext }]}>
                  Ship to: {order.delivery_address}
                </Text>

                {order.order_items?.map((item) => (
                  <Text
                    key={item.id}
                    style={[styles.orderItemText, { color: colors.text }]}
                  >
                    • {item.qty}x {item.product_name} ($
                    {Number(item.price_at_purchase).toFixed(2)})
                  </Text>
                ))}

                <Text style={[styles.orderTotal, { color: colors.primary }]}>
                  Total: ${Number(order.total).toFixed(2)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Feature #1: Logout Button */}
      <TouchableOpacity
        onPress={signOut}
        style={[styles.logoutBtn, { borderColor: colors.danger }]}
      >
        <Ionicons name="log-out-outline" size={20} color={colors.danger} />
        <Text style={[styles.logoutText, { color: colors.danger }]}>
          Log Out
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  card: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 16,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  avatarContainer: {
    position: 'relative',
  },
  avatarImage: {
    width: 88,
    height: 88,
    borderRadius: 44,
  },
  avatarPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  emailText: {
    fontSize: 13,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 64,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    marginTop: 14,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  settingText: {
    fontSize: 15,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    marginVertical: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  ordersList: {
    gap: 10,
  },
  orderCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  orderTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderId: {
    fontSize: 14,
    fontWeight: '700',
  },
  orderMeta: {
    fontSize: 12,
  },
  orderItemText: {
    fontSize: 13,
    marginTop: 2,
  },
  orderTotal: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 6,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
