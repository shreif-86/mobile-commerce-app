import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import MapView, { Marker } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { useTheme } from '../src/contexts/ThemeContext';

interface Branch {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm?: number;
}

// Haversine formula to compute distance in kilometers between two coordinates
function getDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const DEFAULT_COORDS = {
  latitude: 37.7897,
  longitude: -122.4014,
};

// Feature #19: Store Locator with MapView markers and Haversine distance sorting
export default function StoresScreen() {
  const { colors } = useTheme();
  const mapRef = useRef<MapView | null>(null);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [userCoords, setUserCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [locationDenied, setLocationDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStoresAndLocation = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);

    try {
      // 1. Safely request foreground location
      let coords: { latitude: number; longitude: number } | null = null;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const position = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          coords = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
          setUserCoords(coords);
          setLocationDenied(false);
        } else {
          setLocationDenied(true);
        }
      } catch (locErr) {
        console.log('Location unavailable on device/emulator:', locErr);
        setLocationDenied(true);
      }

      // 2. Fetch store branches from Supabase
      const { data, error } = await supabase
        .from('branches')
        .select('id, name, address, lat, lng');

      if (error) {
        setErrorMsg(error.message);
        Alert.alert('Error Loading Stores', error.message);
        return;
      }

      const rawBranches = (data ?? []) as Branch[];

      // 3. Calculate Haversine distance and sort nearest first
      if (coords) {
        const withDistance = rawBranches
          .map((branch) => ({
            ...branch,
            distanceKm: getDistanceKm(
              coords!.latitude,
              coords!.longitude,
              branch.lat,
              branch.lng
            ),
          }))
          .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
        setBranches(withDistance);
      } else {
        setBranches(rawBranches);
      }
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Failed to load store branches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStoresAndLocation();
  }, [loadStoresAndLocation]);

  const focusBranchOnMap = (branch: Branch) => {
    mapRef.current?.animateToRegion(
      {
        latitude: branch.lat,
        longitude: branch.lng,
        latitudeDelta: 0.03,
        longitudeDelta: 0.03,
      },
      500
    );
  };

  if (loading) {
    return (
      <View style={[styles.centerBox, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.subtext, marginTop: 8 }}>
          Finding nearby store branches...
        </Text>
      </View>
    );
  }

  if (errorMsg) {
    return (
      <View style={[styles.centerBox, { backgroundColor: colors.background }]}>
        <Ionicons name="alert-circle-outline" size={44} color={colors.danger} />
        <Text style={{ color: colors.text, textAlign: 'center' }}>
          {errorMsg}
        </Text>
        <TouchableOpacity
          onPress={loadStoresAndLocation}
          style={[styles.retryBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const initialRegion = {
    latitude: userCoords?.latitude ?? branches[0]?.lat ?? DEFAULT_COORDS.latitude,
    longitude:
      userCoords?.longitude ?? branches[0]?.lng ?? DEFAULT_COORDS.longitude,
    latitudeDelta: 0.18,
    longitudeDelta: 0.18,
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        showsUserLocation={Boolean(userCoords)}
      >
        {branches.map((branch) => (
          <Marker
            key={branch.id}
            coordinate={{ latitude: branch.lat, longitude: branch.lng }}
            title={branch.name}
            description={branch.address}
          />
        ))}
      </MapView>

      {locationDenied && (
        <View
          style={[
            styles.noticeBar,
            { backgroundColor: colors.card, borderBottomColor: colors.border },
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={16}
            color={colors.warning}
          />
          <Text style={[styles.noticeText, { color: colors.subtext }]}>
            Location permission unavailable. Showing all store branches.
          </Text>
        </View>
      )}

      <FlatList
        data={branches}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => focusBranchOnMap(item)}
            style={[
              styles.branchCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.branchInfo}>
              <Text style={[styles.branchName, { color: colors.text }]}>
                {item.name}
              </Text>
              <Text style={[styles.branchAddress, { color: colors.subtext }]}>
                {item.address}
              </Text>
            </View>
            {item.distanceKm !== undefined && (
              <View style={styles.distanceBadge}>
                <Text style={[styles.distanceText, { color: colors.primary }]}>
                  {item.distanceKm.toFixed(1)} km
                </Text>
              </View>
            )}
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={{ color: colors.subtext }}>
              No store branches found.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    width: '100%',
    height: 260,
  },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  noticeText: {
    fontSize: 12,
    flex: 1,
  },
  listContent: {
    padding: 14,
    gap: 10,
  },
  branchCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  branchInfo: {
    flex: 1,
    gap: 4,
  },
  branchName: {
    fontSize: 15,
    fontWeight: '700',
  },
  branchAddress: {
    fontSize: 13,
  },
  distanceBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(37, 99, 235, 0.1)',
  },
  distanceText: {
    fontSize: 13,
    fontWeight: '700',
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
    paddingVertical: 32,
  },
  retryBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
