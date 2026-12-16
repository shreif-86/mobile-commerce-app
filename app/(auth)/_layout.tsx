import React from 'react';
import { Stack } from 'expo-router';

// Feature #2: Stack navigator for authentication screens
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
