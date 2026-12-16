import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type OrderStatus = 'pending' | 'shipped' | 'delivered';

interface StatusBadgeProps {
  status: OrderStatus;
}

// Feature #12: Colored status badge for pending, shipped, and delivered orders
export default function StatusBadge({ status }: StatusBadgeProps) {
  const badgeConfig = {
    pending: {
      bg: '#FEF3C7',
      text: '#B45309',
      label: 'Pending',
    },
    shipped: {
      bg: '#DBEAFE',
      text: '#1D4ED8',
      label: 'Shipped',
    },
    delivered: {
      bg: '#DCFCE7',
      text: '#15803D',
      label: 'Delivered',
    },
  }[status] ?? {
    bg: '#E2E8F0',
    text: '#475569',
    label: status,
  };

  return (
    <View style={[styles.badge, { backgroundColor: badgeConfig.bg }]}>
      <Text style={[styles.text, { color: badgeConfig.text }]}>
        {badgeConfig.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
  },
});
