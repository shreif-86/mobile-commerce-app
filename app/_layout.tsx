import React, { useEffect, useState } from 'react';
import { Platform, StatusBar, StyleSheet, View } from 'react-native';
import { Redirect, Stack, useSegments } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { CartProvider } from '../src/contexts/CartContext';
import { ThemeProvider, useTheme } from '../src/contexts/ThemeContext';
import OfflineBanner from '../src/components/OfflineBanner';
import { supabase } from '../src/lib/supabase';

// Configure foreground notification behavior safely
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
} catch (err) {
  console.log('Notifications handler skipped:', err);
}

function RootLayoutNav() {
  const { session, user, loading } = useAuth();
  const { colors, isDark } = useTheme();
  const segments = useSegments();
  const [isOffline, setIsOffline] = useState(false);

  // Feature #20: Listen for network connectivity changes
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(state.isConnected === false);
    });
    return () => unsubscribe();
  }, []);

  // Feature #17: Register Expo push token and store it in profiles.push_token
  useEffect(() => {
    const registerPushToken = async () => {
      if (!user) return;
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'default',
            importance: Notifications.AndroidImportance.MAX,
          });
        }

        const { status: existingStatus } =
          await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;

        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }

        if (finalStatus !== 'granted') {
          return;
        }

        const tokenResponse = await Notifications.getExpoPushTokenAsync();
        const pushToken = tokenResponse?.data;

        if (pushToken) {
          await supabase
            .from('profiles')
            .update({ push_token: pushToken })
            .eq('id', user.id);
        }
      } catch (err) {
        // Safe fallback on simulators or Expo Go without push projectId
        console.log('Push token registration skipped:', err);
      }
    };

    registerPushToken();
  }, [user?.id]);

  const inAuthGroup = segments[0] === '(auth)';

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top']}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <OfflineBanner visible={isOffline} />

      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="product/[id]"
          options={{ title: 'Product Details' }}
        />
        <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
        <Stack.Screen name="scanner" options={{ title: 'Scan Barcode / QR' }} />
        <Stack.Screen name="stores" options={{ title: 'Store Locator' }} />
      </Stack>

      {/* Feature #2: Redirect logged-out users to login screen */}
      {!loading && !session && !inAuthGroup && (
        <Redirect href="/(auth)/login" />
      )}

      {/* Feature #2: Redirect logged-in users away from auth screens */}
      {!loading && session && inAuthGroup && <Redirect href="/(tabs)" />}
    </SafeAreaView>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <RootLayoutNav />
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
